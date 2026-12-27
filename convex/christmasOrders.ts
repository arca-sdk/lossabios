import { byOrg, contact, publishedRestaurant } from "./restaurants";
import { paymentFor, readiness } from "./lib/restaurantConfig";
import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireOrg, requireOrgId, restaurantOrgId } from "./auth";
import { queueConfirmation } from "./christmasWhatsapp";
import {
  report,
  reportAfterCommit,
  reportedAction,
  reportedInternalAction,
  type Report,
} from "./monitoring";
import {
  mercadoPagoCheckoutValidator,
  orderLineValidator,
  orderStatusValidator,
  paymentMethodValidator,
  pickupValidator,
} from "./schema";
// Order pages are keyed like the cancel links: 256 random bits, made in an
// action where randomness is real.
import { isCancelToken as isOrderToken, newCancelToken as newOrderToken } from "./lib/cancelLink";
import { orderTotal, validateLines, validateStaffLines } from "./lib/christmasMenu";
import {
  ORDERS_CLOSED_MESSAGE,
  PICKUP_DATE,
  ordersOpen,
  pickupStartMs,
  validatePickupTime,
  validateStaffPickup,
  type Pickup,
} from "./lib/christmasPickup";
import {
  canChangePaymentMethod,
  hasEnded,
  holdsNoMoney,
  isCheckoutId,
  mercadoPagoStatus,
  mayStartRefundRun,
  paymentStatusOf,
  refundRunOutOfTime,
  refundRunning,
  refundableCheckouts,
  timesPaid,
  withCheckout,
} from "./lib/christmasPayments";
import {
  cancelCheckout,
  checkoutRequest,
  createCheckout,
  fetchCheckout,
  orderPageUrl,
  readSiteUrl,
  refundCheckout,
  type MercadoPagoConfig,
} from "./lib/mercadoPago";
import { formatWhatsappNumber, normalizeWhatsappNumber } from "./lib/phone";
import { restaurantNow, validateName, validateNotes } from "./lib/reservationRules";
import { whatsappFailureReason } from "./lib/whatsappStatus";

/**
 * Abuse limits, as for bookings: each order is a row the staff read and a
 * checkout created on the restaurant's Mercado Pago account.
 */
const MAX_ORDERS_PER_PHONE_PER_DAY = 3;
const MAX_ORDERS_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;
/** Don't open a checkout that would expire before it can be paid. */
const MIN_CHECKOUT_MS = 10 * 60 * 1000;

const ONLINE_PAYMENT_UNAVAILABLE =
  "No pudimos abrir Mercado Pago. Probá de nuevo en un rato o escribinos por WhatsApp.";
const ONLINE_PAYMENT_OFF =
  "En este momento no podemos tomar pedidos online. Escribinos por WhatsApp.";
const CHECKOUT_CHANGED =
  "Este pedido cambió mientras abríamos Mercado Pago. Recargá la página para ver cómo quedó.";

/** The form's id for one submission (`src/routes/navidad.tsx`): 128 random bits, hex. */
const REQUEST_ID = /^[0-9a-f]{32}$/;

/**
 * Shape of `ConvexError.data` thrown to the order form; it shows `message`,
 * under `field` when there is one.
 */
export type ChristmasOrderError = {
  kind: "invalid" | "rate_limited" | "unavailable";
  message: string;
  field?: "lines" | "name" | "phone" | "time" | "notes";
};

function reject(error: ChristmasOrderError): never {
  throw new ConvexError(error);
}

/* --------------------------------------------------------------------------
 * Placing an order (/navidad)
 * ------------------------------------------------------------------------ */

/**
 * Saves the order and opens its Mercado Pago checkout. Returns the token of
 * the order's page and, if the checkout opened, where to send the customer.
 * Without `checkoutUrl` the order is saved anyway and its page offers the
 * checkout again.
 *
 * With online payment off on this deployment, the order is refused before
 * it's saved, so the customer isn't left with one they can't pay.
 *
 * `requestId` names the submission: sent again (the form retries after a
 * timeout, and Convex resends calls queued while offline), it returns the
 * order it already saved instead of placing a second one.
 */
export const place = reportedAction("christmasOrders:place", {
  args: {
    slug: v.optional(v.string()),
    requestId: v.optional(v.string()),
    name: v.string(),
    phone: v.string(),
    lines: v.array(orderLineValidator),
    /** The slot on `PICKUP_DATE`, `HH:MM`. */
    pickupTime: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ token: string; checkoutUrl?: string }> => {
    const order: { orderId: Id<"christmasOrders">; token: string; paymentMethod: string } =
      await ctx.runMutation(internal.christmasOrders.insert, { ...args, token: newOrderToken() });
    // Sent again after the staff marked it paid outside Mercado Pago: no checkout.
    if (order.paymentMethod === "transfer") return { token: order.token };
    const checkout = await openCheckout(ctx, order.orderId);
    return { token: order.token, checkoutUrl: checkout.kind === "ok" ? checkout.url : undefined };
  },
});

/** A restaurant needs its own access token for online payments. */
function mercadoPagoOff(consequence: string): Report {
  return {
    level: "error",
    message: `Mercado Pago access token is missing; ${consequence}`,
    fingerprint: ["mercadopago-off"],
    tags: { area: "mercadopago" },
  };
}

export const insert = internalMutation({
  args: {
    slug: v.optional(v.string()),
    token: v.string(),
    requestId: v.optional(v.string()),
    name: v.string(),
    phone: v.string(),
    lines: v.array(orderLineValidator),
    pickupTime: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ orderId: Id<"christmasOrders">; token: string; paymentMethod: string }> => {
    const site = args.slug === undefined ? null : await publishedRestaurant(ctx, { slug: args.slug });
    const orgId = args.slug === undefined ? await restaurantOrgId(ctx) : site?.orgId;
    if (!orgId || (site && !site.profile.christmas) || !(await readiness(ctx, orgId)).payments) {
      reject({ kind: "unavailable", message: ONLINE_PAYMENT_OFF });
    }
    const nowMs = Date.now();
    const name = args.name.replace(/\s+/g, " ").trim();
    const notes = (args.notes ?? "").trim();
    const phoneResult = normalizeWhatsappNumber(args.phone);
    const requestId = args.requestId && REQUEST_ID.test(args.requestId) ? args.requestId : undefined;

    // A retry still succeeds past the deadline or phone limit. The same
    // 24-hour window also tells us the count for a new submission.
    const recent = requestId && phoneResult.ok
      ? await phoneOrders(ctx, orgId, phoneResult.e164, nowMs).collect()
      : undefined;
    const saved = recent?.find((order) => order.requestId === requestId);
    if (saved) return { orderId: saved._id, token: saved.token, paymentMethod: saved.paymentMethod };

    // The page stops offering the form by itself; a stale page or a direct
    // call must not get an order in.
    if (!ordersOpen(nowMs)) reject({ kind: "unavailable", message: ORDERS_CLOSED_MESSAGE });

    const checks: Array<[ChristmasOrderError["field"], string | undefined]> = [
      ["lines", validateLines(args.lines)],
      ["name", validateName(name)],
      ["time", validatePickupTime(args.pickupTime)],
      ["notes", validateNotes(notes)],
    ];
    for (const [field, message] of checks) {
      if (message) reject({ kind: "invalid", field, message });
    }
    if (!phoneResult.ok) {
      reject({ kind: "invalid", field: "phone", message: phoneResult.error });
    }
    const phone = phoneResult.e164;

    const recentForPhone = recent ??
      await phoneOrders(ctx, orgId, phone, nowMs).take(MAX_ORDERS_PER_PHONE_PER_DAY);
    if (recentForPhone.length >= MAX_ORDERS_PER_PHONE_PER_DAY) {
      reject({
        kind: "rate_limited",
        message: "Ya hiciste varios pedidos hoy con este número. Escribinos por WhatsApp y te ayudamos.",
      });
    }
    const recentOverall = await ctx.db
      .query("christmasOrders")
      .withIndex("by_org", (q) => q.eq("orgId", orgId).gt("_creationTime", nowMs - HOUR_MS))
      .take(MAX_ORDERS_PER_HOUR);
    if (recentOverall.length >= MAX_ORDERS_PER_HOUR) {
      reject({
        kind: "rate_limited",
        message: "Estamos recibiendo muchos pedidos en este momento. Escribinos por WhatsApp.",
      });
    }

    const total = orderTotal(args.lines);
    const orderId = await ctx.db.insert("christmasOrders", {
      orgId,
      number: await nextNumber(ctx, orgId),
      token: args.token,
      requestId,
      name,
      phone,
      lines: args.lines,
      total,
      pickup: { date: PICKUP_DATE, time: args.pickupTime },
      notes: notes || undefined,
      paymentMethod: "mercadopago",
      paymentStatus: "unpaid",
      mercadoPago: { checkouts: [] },
      status: "active",
    });
    // Its WhatsApp goes out once it's paid (`applyCheckout`).
    return { orderId, token: args.token, paymentMethod: "mercadopago" };
  },
});

/**
 * Orders saved for this phone and restaurant in the last 24 hours. Mutations
 * are serializable, so a retry racing the first call still sees it.
 */
function phoneOrders(
  ctx: MutationCtx,
  orgId: string,
  phone: string,
  nowMs: number,
) {
  return ctx.db
    .query("christmasOrders")
    .withIndex("by_org_and_phone", (q) =>
      q.eq("orgId", orgId).eq("phone", phone).gt("_creationTime", nowMs - 24 * HOUR_MS),
    );
}

/** The next order's number. Mutations are serializable, so two orders never get the same. */
async function nextNumber(ctx: MutationCtx, orgId: string): Promise<number> {
  const last = await ctx.db
    .query("christmasOrders")
    .withIndex("by_org_and_number", (q) => q.eq("orgId", orgId))
    .order("desc")
    .first();
  return (last?.number ?? 0) + 1;
}

/* --------------------------------------------------------------------------
 * Orders the staff add (/admin/navidad)
 * ------------------------------------------------------------------------ */

/** Shape of `ConvexError.data` thrown to the staff's form; `field` is where it shows. */
export type StaffOrderError = {
  message: string;
  field?: "lines" | "name" | "phone" | "date" | "time" | "notes";
};

const staffOrderArgs = {
  name: v.string(),
  phone: v.string(),
  lines: v.array(orderLineValidator),
  pickup: pickupValidator,
  notes: v.optional(v.string()),
  /** The customer already paid (say, they sent the transfer with the order). */
  paid: v.boolean(),
  /**
   * Names the form's submission, as for `place`: sent again (a retry after
   * a lost answer), it gets the order already saved, not a second one.
   */
  requestId: v.optional(v.string()),
};

/**
 * An order taken over WhatsApp or the phone, for a customer who can't order
 * on /navidad. As for the bookings the staff add (`reservations.add`), the
 * online limits don't apply: up to `STAFF_MAX_QUANTITY_PER_LINE` of each
 * combo, the pickup agreed with the customer (`validateStaffPickup`), after
 * orders close too, and no rate limit.
 *
 * It's paid outside Mercado Pago, as agreed in the chat, and the staff mark
 * it received in /admin (`paid` when it already is): no checkout, and no
 * WhatsApp template, since the staff are already in the chat. An action, so
 * the order's token is made where randomness is real.
 */
export const add = reportedAction("christmasOrders:add", {
  args: staffOrderArgs,
  handler: async (ctx, args): Promise<{ number: number; phone: string }> =>
    await ctx.runMutation(internal.christmasOrders.insertByStaff, {
      ...args,
      token: newOrderToken(),
    }),
});

export const insertByStaff = internalMutation({
  args: { ...staffOrderArgs, token: v.string() },
  handler: async (ctx, args): Promise<{ number: number; phone: string }> => {
    // The staff member who called `add`: actions pass their caller on.
    const { orgId, userId } = await requireOrg(ctx);
    const nowMs = Date.now();
    const phone = normalizeWhatsappNumber(args.phone);
    const requestId = args.requestId && REQUEST_ID.test(args.requestId) ? args.requestId : undefined;
    // An action's answer can be lost after it saved (the phone's connection
    // drops), and the staff then save again: the order it saved.
    if (requestId && phone.ok) {
      const saved = await phoneOrders(ctx, orgId, phone.e164, nowMs)
        .filter((q) => q.eq(q.field("requestId"), requestId))
        .first();
      if (saved) return { number: saved.number, phone: saved.phone };
    }

    const name = args.name.replace(/\s+/g, " ").trim();
    const notes = (args.notes ?? "").trim();
    const pickupError = validateStaffPickup(args.pickup.date, args.pickup.time, restaurantNow());
    const checks: Array<[StaffOrderError["field"], string | undefined]> = [
      ["name", validateName(name)],
      ["lines", validateStaffLines(args.lines)],
      [pickupError?.field, pickupError?.message],
      ["notes", validateNotes(notes)],
    ];
    for (const [field, message] of checks) {
      if (message) throw new ConvexError<StaffOrderError>({ field, message });
    }
    if (!phone.ok) throw new ConvexError<StaffOrderError>({ field: "phone", message: phone.error });

    const number = await nextNumber(ctx, orgId);
    const total = orderTotal(args.lines);
    const transferPaidAt = args.paid ? nowMs : undefined;
    await ctx.db.insert("christmasOrders", {
      orgId,
      number,
      token: args.token,
      requestId,
      name,
      phone: phone.e164,
      lines: args.lines,
      total,
      pickup: { date: args.pickup.date, time: args.pickup.time },
      notes: notes || undefined,
      addedBy: userId,
      paymentMethod: "transfer",
      paymentStatus: paymentStatusOf({
        paymentMethod: "transfer",
        transferPaidAt,
        checkouts: [],
        total,
      }),
      transferPaidAt,
      transferPaidBy: args.paid ? userId : undefined,
      mercadoPago: { checkouts: [] },
      status: "active",
    });
    return { number, phone: phone.e164 };
  },
});

/* --------------------------------------------------------------------------
 * The order's page (/navidad/pedido/<token>)
 * ------------------------------------------------------------------------ */

async function orderForToken(ctx: QueryCtx, token: string) {
  if (!isOrderToken(token)) return null;
  return await ctx.db
    .query("christmasOrders")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
}

/**
 * What the order's page shows; live, so a payment shows up as soon as it is
 * applied. Null for an unknown token.
 */
export const byToken = query({
  args: { token: v.string(), domain: v.optional(v.string()) },
  handler: async (ctx, { token, domain }) => {
    const order = await orderForToken(ctx, token);
    if (!order) return null;
    const restaurant = await contact(ctx, order.orgId);
    if (restaurant === undefined || (domain !== undefined && restaurant?.domain !== domain)) return null;
    // Never its number: numbers go up with every order, so a customer could
    // read how many orders the restaurant gets. Only /admin shows them.
    return {
      restaurant,
      name: order.name,
      phone: formatWhatsappNumber(order.phone),
      lines: order.lines,
      total: order.total,
      pickup: order.pickup,
      notes: order.notes,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      status: order.status,
      pickedUp: order.pickedUpAt !== undefined,
      /** Delivery of its WhatsApp confirmation, live like the rest. */
      whatsapp: order.whatsapp?.status,
      whatsappFailureReason: whatsappFailureReason(order.whatsapp),
    };
  },
});

/** The customer goes (back) to Mercado Pago from the order's page. */
export const checkout = reportedAction("christmasOrders:checkout", {
  args: { token: v.string() },
  handler: async (ctx, { token }): Promise<{ checkoutUrl: string }> => {
    const order = await ctx.runQuery(internal.christmasOrders.loadByToken, { token });
    if (!order) throw new ConvexError({ message: "Este pedido no existe." });
    const result = await openCheckout(ctx, order._id);
    if (result.kind !== "ok") throw new ConvexError({ message: result.message });
    return { checkoutUrl: result.url };
  },
});

/**
 * The customer is back from Mercado Pago. Looking the checkout up right away
 * shows the result without waiting for the webhook, which also covers
 * deployments Mercado Pago can't notify (a local dev server).
 *
 * `checkoutId` is the `order_id` Mercado Pago adds to the address; it counts
 * only if that checkout is for this order. Without it, the checkout the
 * order has open is the one looked up.
 */
export const confirmReturn = reportedAction("christmasOrders:confirmReturn", {
  args: { token: v.string(), checkoutId: v.optional(v.string()) },
  handler: async (ctx, { token, checkoutId }): Promise<void> => {
    const order = await ctx.runQuery(internal.christmasOrders.loadByToken, { token });
    if (!order) return;
    const id = checkoutId && isCheckoutId(checkoutId) ? checkoutId : order.mercadoPago.checkoutId;
    if (id) await syncMercadoPagoCheckout(ctx, id, order.orgId, order._id);
  },
});

/* --------------------------------------------------------------------------
 * Mercado Pago
 * ------------------------------------------------------------------------ */

async function orderSiteUrl(ctx: QueryCtx, orgId: string) {
  const domain = orgId === (await restaurantOrgId(ctx)) ? undefined : (await byOrg(ctx, orgId))?.domain;
  return domain ? `https://${domain}` : readSiteUrl();
}

export const load = internalQuery({
  args: { orderId: v.id("christmasOrders") },
  handler: async (ctx, { orderId }) => {
    const order = await ctx.db.get(orderId);
    return order && { ...order, siteUrl: await orderSiteUrl(ctx, order.orgId) };
  },
});

export const loadByToken = internalQuery({
  args: { token: v.string() },
  handler: (ctx, { token }) => orderForToken(ctx, token),
});

/**
 * The latest a checkout for `pickup` may be paid: when it is picked up. A
 * pickup that can't be read is one nobody can pay for.
 */
function checkoutDeadline(pickup: Pickup): number {
  return pickupStartMs(pickup.date, pickup.time) ?? 0;
}

type CheckoutResult = { kind: "ok"; url: string } | { kind: "error"; message: string };

const unavailable: CheckoutResult = { kind: "error", message: ONLINE_PAYMENT_UNAVAILABLE };

/** Why `order` can't be paid online right now, or null. */
function checkoutRefusal(order: Doc<"christmasOrders"> | null, nowMs: number): CheckoutResult | null {
  if (!order || order.status !== "active") {
    return { kind: "error", message: "Este pedido fue cancelado. Escribinos por WhatsApp." };
  }
  if (!canChangePaymentMethod(order.paymentStatus)) {
    return { kind: "error", message: "Este pedido ya tiene un pago en curso." };
  }
  if (checkoutDeadline(order.pickup) - nowMs < MIN_CHECKOUT_MS) {
    return {
      kind: "error",
      message: "El horario de retiro de este pedido ya pasó. Escribinos por WhatsApp.",
    };
  }
  return null;
}

/**
 * Where to send the customer to pay: the order's Mercado Pago checkout,
 * reused while it can still be paid, or a new one.
 *
 * The stored checkout is looked up first. It may have ended at Mercado Pago
 * without a notification reaching us (a rejected payment, its expiry), and
 * its link would then be a dead end; or it may have been paid, and the
 * customer must not be sent to pay again.
 */
async function openCheckout(
  ctx: ActionCtx,
  orderId: Id<"christmasOrders">,
): Promise<CheckoutResult> {
  const nowMs = Date.now();
  let order = await ctx.runQuery(internal.christmasOrders.load, { orderId });
  let refusal = checkoutRefusal(order, nowMs);
  if (!order || refusal) return refusal ?? unavailable;
  const config = await paymentFor(ctx, order.orgId);
  if (!config) {
    await report(mercadoPagoOff("online payment is off"));
    return unavailable;
  }

  const openId = order.mercadoPago.checkoutId;
  if (openId) {
    const synced = await syncWithConfig(ctx, config, openId, order.orgId, orderId);
    if (synced === "error") return unavailable;
    // Mercado Pago doesn't have it (made with other credentials), or it
    // isn't this order's: nothing to reuse.
    if (synced !== "applied") {
      console.warn(`Order ${order.number}'s checkout ${openId} is gone (${synced}); making another.`);
      await ctx.runMutation(internal.christmasOrders.forgetCheckout, { orderId, checkoutId: openId });
    }
    order = await ctx.runQuery(internal.christmasOrders.load, { orderId });
    refusal = checkoutRefusal(order, nowMs);
    if (!order || refusal) return refusal ?? unavailable;
  }

  const expiresAtMs = checkoutDeadline(order.pickup);
  const stored = order.mercadoPago;
  let { checkoutId, checkoutUrl } = stored;
  if (!checkoutId || !checkoutUrl) {
    // A new checkout charges today's prices (`checkoutRequest`): if they
    // changed since the order was placed, the staff agree the difference.
    if (orderTotal(order.lines) !== order.total) {
      await report({
        level: "warning",
        message: "An order's prices changed since it was placed; no checkout",
        fingerprint: ["checkout-prices-changed"],
        tags: { area: "mercadopago" },
        extra: { order: order.number, total: order.total, now: orderTotal(order.lines) },
      });
      return {
        kind: "error",
        message: "Los precios cambiaron desde que hiciste el pedido. Escribinos por WhatsApp.",
      };
    }
    const result = await createCheckout(
      config,
      checkoutRequest(
        { id: orderId, lines: order.lines },
        { pageUrl: orderPageUrl(order.siteUrl, order.token), nowMs, expiresAtMs, descriptor: config.descriptor },
      ),
      crypto.randomUUID(),
    );
    if (result.kind !== "ok") {
      // The customer can't pay.
      await report({
        level: "error",
        message: "Mercado Pago didn't make a checkout",
        fingerprint: ["mercadopago-checkout-failed"],
        tags: { area: "mercadopago" },
        extra: { order: order.number, error: "message" in result ? result.message : "not found" },
      });
      return unavailable;
    }
    ({ id: checkoutId, checkoutUrl } = result.value);
  }
  const url = await ctx.runMutation(internal.christmasOrders.useMercadoPago, {
    orderId,
    checkoutId,
    checkoutUrl,
    expiresAtMs,
    read: { paymentMethod: order.paymentMethod, checkoutId: stored.checkoutId },
  });
  return url ? { kind: "ok", url } : { kind: "error", message: CHECKOUT_CHANGED };
}

/**
 * Keeps the checkout on the order and records that it's paid with Mercado
 * Pago, unless the order changed since `openCheckout` read it (`read`): it
 * was cancelled, paid (outside Mercado Pago too), its pickup moved past the
 * checkout's `expiresAtMs`, or another tab stored its own checkout first.
 * Then the checkout made meanwhile is ended, since nothing would find it,
 * and the customer gets the stored one if it can still be paid. Returns
 * where to send the customer, or null.
 */
export const useMercadoPago = internalMutation({
  args: {
    orderId: v.id("christmasOrders"),
    checkoutId: v.string(),
    checkoutUrl: v.string(),
    expiresAtMs: v.number(),
    read: v.object({
      paymentMethod: paymentMethodValidator,
      checkoutId: v.optional(v.string()),
    }),
  },
  handler: async (
    ctx,
    { orderId, checkoutId, checkoutUrl, expiresAtMs, read },
  ): Promise<string | null> => {
    const order = await ctx.db.get(orderId);
    if (!order) return null;
    const payable = order.status === "active" && canChangePaymentMethod(order.paymentStatus);
    if (
      payable &&
      order.paymentMethod === read.paymentMethod &&
      order.mercadoPago.checkoutId === read.checkoutId &&
      checkoutDeadline(order.pickup) === expiresAtMs
    ) {
      await ctx.db.patch(
        orderId,
        withStatus(order, {
          paymentMethod: "mercadopago",
          mercadoPago: { ...order.mercadoPago, checkoutId, checkoutUrl },
        }),
      );
      return checkoutUrl;
    }
    if (checkoutId !== read.checkoutId) {
      await ctx.scheduler.runAfter(0, internal.christmasOrders.endCheckout, {
        orgId: order.orgId,
        checkoutId,
        attempt: 1,
      });
    }
    const current = order.mercadoPago.checkoutUrl;
    return payable && order.paymentMethod === "mercadopago" && current ? current : null;
  },
});

/** Drops a checkout Mercado Pago no longer has from the order (`openCheckout`). */
export const forgetCheckout = internalMutation({
  args: { orderId: v.id("christmasOrders"), checkoutId: v.string() },
  handler: async (ctx, { orderId, checkoutId }) => {
    const order = await ctx.db.get(orderId);
    if (!order || order.mercadoPago.checkoutId !== checkoutId) return;
    await ctx.db.patch(orderId, { mercadoPago: { checkouts: order.mercadoPago.checkouts } });
  },
});

export type SyncResult = "applied" | "ignored" | "not_found" | "not_configured" | "error";

/**
 * Fetches `checkoutId` from Mercado Pago and applies it to its order (the
 * checkout's `external_reference`). With `expectedOrderId`, a checkout for
 * any other order is ignored. Used by the webhook (`http.ts`), by
 * `confirmReturn` and before reusing a checkout; they only say which
 * checkout to look at.
 */
export async function syncMercadoPagoCheckout(
  ctx: ActionCtx,
  checkoutId: string,
  orgId: string,
  expectedOrderId?: Id<"christmasOrders">,
): Promise<SyncResult> {
  const config = await paymentFor(ctx, orgId);
  if (!config) return "not_configured";
  return syncWithConfig(ctx, config, checkoutId, orgId, expectedOrderId);
}

/** Reuse the same account for a provider operation and its follow-up read.
 * Webhooks, returns and later attempts still load their own credentials. */
async function syncWithConfig(
  ctx: ActionCtx,
  config: MercadoPagoConfig,
  checkoutId: string,
  orgId: string,
  expectedOrderId?: Id<"christmasOrders">,
): Promise<Exclude<SyncResult, "not_configured">> {
  const result = await fetchCheckout(config, checkoutId);
  if (result.kind === "not_found") return "not_found";
  if (result.kind === "error") {
    // The caller tries again later: Mercado Pago resends its notification,
    // the page looks again.
    await report({
      level: "warning",
      message: "Looking up a Mercado Pago checkout failed",
      fingerprint: ["mercadopago-fetch-failed"],
      tags: { area: "mercadopago" },
      extra: { checkout: checkoutId, error: result.message },
    });
    return "error";
  }
  const { externalReference, ...checkout } = result.value;
  const applied = await ctx.runMutation(internal.christmasOrders.applyCheckout, {
    orgId,
    externalReference: externalReference ?? "",
    expectedOrderId,
    checkout,
  });
  return applied ? "applied" : "ignored";
}

/**
 * Records a checkout as Mercado Pago reported it. A payment under way or
 * approved also makes Mercado Pago the order's method, even for one to be
 * paid outside it (the staff added it): that's how it was paid. Not once
 * the staff marked a payment received outside it, though: then it was paid
 * twice, which /admin shows. Checkouts of cancelled orders are recorded
 * too, so the staff see what to return.
 *
 * The order lets go of its open checkout once that one has ended without a
 * payment, so paying again makes a new one.
 */
export const applyCheckout = internalMutation({
  args: {
    orgId: v.string(),
    externalReference: v.string(),
    expectedOrderId: v.optional(v.id("christmasOrders")),
    checkout: mercadoPagoCheckoutValidator,
  },
  handler: async (ctx, { orgId, externalReference, expectedOrderId, checkout }): Promise<boolean> => {
    const orderId = ctx.db.normalizeId("christmasOrders", externalReference);
    if (!orderId || (expectedOrderId && orderId !== expectedOrderId)) return false;
    const order = await ctx.db.get(orderId);
    if (!order || order.orgId !== orgId) return false;
    const checkouts = withCheckout(order.mercadoPago.checkouts, checkout);
    if (!checkouts) return true; // Older than what we have.
    const onlineStatus = mercadoPagoStatus(checkouts, order.total);
    const paidOnline =
      order.transferPaidAt === undefined && onlineStatus !== "unpaid" && onlineStatus !== "rejected";
    const over = checkout.id === order.mercadoPago.checkoutId && hasEnded(checkout);
    const change = withStatus(order, {
      paymentMethod: paidOnline ? "mercadopago" : order.paymentMethod,
      mercadoPago: over ? { checkouts } : { ...order.mercadoPago, checkouts },
    });
    await ctx.db.patch(orderId, change);
    // Only when this payment is what paid it, not a transfer received before.
    if (change.paymentStatus === "paid" && order.paymentStatus !== "paid") {
      await queueConfirmation(ctx, orderId);
    }
    return true;
  },
});

/**
 * The order's Mercado Pago fields without its open checkout, which is ended
 * right after (`endCheckout`): a cancelled order must not be paid there,
 * nor one paid outside Mercado Pago, nor a moved one past its new pickup,
 * from a tab left open. Paying online again makes a new checkout. What the
 * checkouts reported stays.
 */
async function withoutCheckout(
  ctx: MutationCtx,
  order: Doc<"christmasOrders">,
): Promise<Doc<"christmasOrders">["mercadoPago"]> {
  const { checkoutId, checkouts } = order.mercadoPago;
  if (checkoutId) {
    await ctx.scheduler.runAfter(0, internal.christmasOrders.endCheckout, {
      orgId: order.orgId,
      checkoutId,
      attempt: 1,
    });
  }
  return { checkouts };
}

/** Delays before trying again to end a checkout while Mercado Pago is down. */
const END_RETRY_DELAYS_MS = [30_000, 5 * 60_000];

/**
 * Ends a checkout's link (see `withoutCheckout`). Mercado Pago refuses when
 * a payment was made or tried there: then the checkout is looked up, so what
 * happened is on the order at once. If ending fails for good, a payment made
 * there still reaches the order, and /admin says it was paid twice so the
 * staff return one.
 */
export const endCheckout = reportedInternalAction("christmasOrders:endCheckout", {
  // Jobs queued before the migration belong to the original restaurant.
  args: { checkoutId: v.string(), attempt: v.number(), orgId: v.optional(v.string()) },
  handler: async (ctx, { checkoutId, attempt, orgId: owner }) => {
    const orgId = owner ?? await ctx.runQuery(internal.integrations.primary, {});
    if (!orgId) return;
    const config = await paymentFor(ctx, orgId);
    if (!config) {
      await report(mercadoPagoOff(`checkout ${checkoutId} stays open`));
      return;
    }
    const result = await cancelCheckout(config, checkoutId, crypto.randomUUID());
    if (result.kind === "ok") return;
    let retry: boolean;
    if (result.kind === "in_use") {
      // The lookup can fail too. A later attempt gets "in use" again and
      // looks it up again.
      retry = (await syncWithConfig(ctx, config, checkoutId, orgId)) === "error";
    } else {
      console.error(
        `Ending Mercado Pago checkout ${checkoutId} failed (attempt ${attempt}): ${result.message}`,
      );
      retry = result.retryable;
      if (!retry || attempt > END_RETRY_DELAYS_MS.length) {
        await report({
          level: "warning",
          message: "A Mercado Pago checkout stays open: a payment there shows in /admin as paid twice",
          fingerprint: ["mercadopago-end-checkout-failed"],
          tags: { area: "mercadopago" },
          extra: { checkout: checkoutId, error: result.message },
        });
      }
    }
    if (retry && attempt <= END_RETRY_DELAYS_MS.length) {
      await ctx.scheduler.runAfter(
        END_RETRY_DELAYS_MS[attempt - 1],
        internal.christmasOrders.endCheckout,
        { orgId, checkoutId, attempt: attempt + 1 },
      );
    }
  },
});

/** `change`, plus the payment status it leads to. */
function withStatus(
  order: Doc<"christmasOrders">,
  change: Partial<
    Pick<Doc<"christmasOrders">, "paymentMethod" | "mercadoPago" | "transferPaidAt" | "transferPaidBy">
  >,
) {
  const next = { ...order, ...change };
  return {
    ...change,
    paymentStatus: paymentStatusOf({
      paymentMethod: next.paymentMethod,
      transferPaidAt: next.transferPaidAt,
      checkouts: next.mercadoPago.checkouts,
      total: next.total,
    }),
  };
}

/* --------------------------------------------------------------------------
 * Admin (/admin/navidad)
 * ------------------------------------------------------------------------ */

/**
 * Every order of the restaurant, newest first, with what /admin shows. All
 * of them, uncapped: a cap would silently drop orders still to prepare from
 * the list and the kitchen totals. A season brings dozens, and the hourly
 * limit keeps it far below what one query can read.
 *
 * Except those the staff deleted (`remove`), unless a payment turned up
 * there after all: then it's back, to be returned.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const orgId = await requireOrgId(ctx);
    const rows = await ctx.db
      .query("christmasOrders")
      .withIndex("by_org_and_number", (q) => q.eq("orgId", orgId))
      .order("desc")
      .collect();
    const siteUrl = await orderSiteUrl(ctx, orgId);
    const nowMs = Date.now();
    return rows
      .filter((row) => row.deletedAt === undefined || !holdsNoMoney(row.paymentStatus))
      .map((row) => ({
        _id: row._id,
        _creationTime: row._creationTime,
        number: row.number,
        name: row.name,
        phone: row.phone,
        lines: row.lines,
        total: row.total,
        pickup: row.pickup,
        notes: row.notes,
        paymentMethod: row.paymentMethod,
        paymentStatus: row.paymentStatus,
        transferPaidAt: row.transferPaidAt,
        timesPaid: timesPaid({ ...row, checkouts: row.mercadoPago.checkouts }),
        status: row.status,
        cancelledAt: row.cancelledAt,
        pickedUpAt: row.pickedUpAt,
        editedAt: row.editedAt,
        /** It has a Mercado Pago payment `refundPayment` can return. */
        refundable: refundableCheckouts(row.mercadoPago.checkouts).length > 0,
        refund: row.refund && { status: row.refund.status, error: row.refund.error },
        whatsapp: row.whatsapp && { status: row.whatsapp.status, error: row.whatsapp.error },
        addedByStaff: row.addedBy !== undefined,
        /**
         * What the staff send a customer who didn't finish paying: the order's
         * page, which opens a checkout that can still be paid (the open one, or
         * a new one once that ended). Mercado Pago's own link would stop
         * working after a rejected payment. Only while the page can still
         * open a checkout (`checkoutRefusal`: active, unpaid, and its pickup
         * far enough off), so a token is out here no longer than it's needed.
         * The time is when the query ran: a link sent later from a page left
         * open gets the order page's own refusal.
         */
        paymentUrl:
          row.paymentMethod === "mercadopago" && checkoutRefusal(row, nowMs) === null
            ? orderPageUrl(siteUrl, row.token)
            : undefined,
      }));
  },
});

/** The order `id` of `orgId`. Someone else's reads as missing, not as forbidden. */
async function staffOrder(ctx: MutationCtx, id: Id<"christmasOrders">, orgId: string) {
  const order = await ctx.db.get(id);
  if (!order || order.orgId !== orgId) throw new Error("Ese pedido ya no existe.");
  return order;
}

export const setNotes = mutation({
  args: { id: v.id("christmasOrders"), notes: v.string() },
  handler: async (ctx, { id, notes }) => {
    const { orgId, userId } = await requireOrg(ctx);
    await staffOrder(ctx, id, orgId);
    const message = validateNotes(notes);
    if (message) throw new ConvexError({ field: "notes", message });
    await ctx.db.patch(id, {
      notes: notes.trim() || undefined,
      editedBy: userId,
      editedAt: Date.now(),
    });
  },
});

/**
 * A payment outside Mercado Pago arrived (or, `paid: false`, was marked by
 * mistake). The orders the staff add are paid that way. So can be one
 * placed on /navidad that nobody paid with Mercado Pago yet, when its
 * customer pays by transfer or in cash instead: it moves off Mercado Pago.
 *
 * Either way the order's open checkout is ended (`withoutCheckout`), so it
 * isn't paid there too from a tab or link left open; the order's page
 * doesn't open another for a paid order. A payment already under way there
 * still reaches the order, and /admin says it was paid twice.
 */
export const setTransferPaid = mutation({
  args: { id: v.id("christmasOrders"), paid: v.boolean() },
  handler: async (ctx, { id, paid }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    if (paid) {
      if (order.paymentMethod === "mercadopago") {
        if (order.status !== "active") {
          throw new ConvexError({ message: "Restaurá el pedido antes de marcarlo como pagado." });
        }
        if (!canChangePaymentMethod(order.paymentStatus)) {
          throw new ConvexError({ message: "Este pedido ya tiene un pago de Mercado Pago." });
        }
      }
      await ctx.db.patch(
        id,
        withStatus(order, {
          paymentMethod: "transfer",
          transferPaidAt: Date.now(),
          transferPaidBy: userId,
          mercadoPago: await withoutCheckout(ctx, order),
        }),
      );
      // No "confirmed" WhatsApp: the staff are already in the chat where the
      // payment was agreed, and confirm it there (/admin opens the chat with
      // the message typed), which is free; a template would be a paid repeat.
      return;
    }

    if (order.transferPaidAt === undefined) return;
    // Undoing a mistaken receipt. A Mercado Pago payment that arrived after
    // it (`applyCheckout` kept the transfer) is now how the order is paid;
    // one placed on /navidad goes back to waiting for one, with its payment
    // link (a new checkout).
    const online = mercadoPagoStatus(order.mercadoPago.checkouts, order.total);
    const backToMercadoPago =
      order.addedBy === undefined || (online !== "unpaid" && online !== "rejected");
    await ctx.db.patch(
      id,
      withStatus(order, {
        transferPaidAt: undefined,
        transferPaidBy: undefined,
        ...(backToMercadoPago ? { paymentMethod: "mercadopago" as const } : {}),
      }),
    );
  },
});

/** The customer took the order away (or, `pickedUp: false`, not yet). */
export const setPickedUp = mutation({
  args: { id: v.id("christmasOrders"), pickedUp: v.boolean() },
  handler: async (ctx, { id, pickedUp }) => {
    const { orgId, userId } = await requireOrg(ctx);
    await staffOrder(ctx, id, orgId);
    await ctx.db.patch(
      id,
      pickedUp
        ? { pickedUpAt: Date.now(), pickedUpBy: userId }
        : { pickedUpAt: undefined, pickedUpBy: undefined },
    );
  },
});

/** What cancelling `order` changes on it. */
async function cancelled(ctx: MutationCtx, order: Doc<"christmasOrders">, userId: string) {
  return {
    status: "cancelled" as const,
    cancelledBy: userId,
    cancelledAt: Date.now(),
    // A cancelled order can't be paid; restored, it gets a new checkout
    // when the customer pays.
    mercadoPago: await withoutCheckout(ctx, order),
  };
}

/**
 * Cancels an order (or restores one cancelled by mistake). Nothing is
 * refunded here: the staff return a Mercado Pago payment with
 * `refundPayment`, or from Mercado Pago, whose webhook then marks the order
 * as refunded.
 *
 * An order isn't restored while its refund is being sent to Mercado Pago
 * (`refundRunning`): the money would go back for an order that is on
 * again. Restoring one whose refund waits to be tried again drops that
 * request, so it isn't.
 */
export const setStatus = mutation({
  args: { id: v.id("christmasOrders"), status: orderStatusValidator },
  handler: async (ctx, { id, status }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    const restoring = status === "active" && order.status === "cancelled";
    if (restoring && refundRunning(order.refund, Date.now())) {
      throw new ConvexError({
        message:
          "Le estamos devolviendo el pago de este pedido. Esperá a que termine para restaurarlo.",
      });
    }
    await ctx.db.patch(
      id,
      status === "cancelled"
        ? await cancelled(ctx, order, userId)
        : {
            status,
            cancelledBy: undefined,
            cancelledAt: undefined,
            // Restored after a payment brought it back to the list.
            deletedAt: undefined,
            deletedBy: undefined,
            ...(restoring && order.refund?.status === "requested"
              ? {
                  refund: {
                    status: "failed" as const,
                    requestedAt: order.refund.requestedAt,
                    requestedBy: order.refund.requestedBy,
                    error: "The order was restored before the refund was sent",
                  },
                }
              : {}),
          },
    );
  },
});

/**
 * Returns the order's Mercado Pago payment to the customer, cancelling the
 * order first if it's still on: money goes back only for an order that's
 * off. What the staff ask for in /admin, never a side effect of cancelling.
 *
 * The return itself is made in the background (`sendRefund`), and the order
 * says how it went (`refund`). Asked again, it replaces a request that
 * waits to be tried again, but not one being sent right now. A payment made
 * outside Mercado Pago is the staff's to return.
 */
export const refundPayment = mutation({
  args: { id: v.id("christmasOrders") },
  handler: async (ctx, { id }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    if (refundableCheckouts(order.mercadoPago.checkouts).length === 0) {
      throw new ConvexError({
        message: "Este pedido no tiene un pago de Mercado Pago para devolver.",
      });
    }
    if (!(await readiness(ctx, orgId)).payments) {
      throw new ConvexError({
        message: "Mercado Pago no está configurado acá. Devolvé el pago desde Mercado Pago.",
      });
    }
    const nowMs = Date.now();
    if (refundRunning(order.refund, nowMs)) {
      throw new ConvexError({
        message: "Ya le estamos pidiendo la devolución a Mercado Pago. Esperá un momento.",
      });
    }
    await ctx.db.patch(id, {
      ...(order.status === "active" ? await cancelled(ctx, order, userId) : {}),
      refund: { status: "requested", requestedAt: nowMs, requestedBy: userId },
    });
    await ctx.scheduler.runAfter(0, internal.christmasOrders.sendRefund, {
      orderId: id,
      requestedAt: nowMs,
      attempt: 1,
    });
  },
});

/** Delays before asking again for a refund while Mercado Pago is down. */
const REFUND_RETRY_DELAYS_MS = [30_000, 5 * 60_000];

/**
 * Asks Mercado Pago to return every payment of the order it can return
 * whole (`refundableCheckouts`; one, unless the customer paid twice), then
 * looks each checkout up so the order shows the return at once, without
 * waiting for the webhook. A retry sends the same idempotency key, so a
 * request that did arrive isn't made twice, and a checkout returned
 * meanwhile is no longer asked about.
 *
 * Nothing is sent before `beginRefund` lets this run have the request, and
 * while it has it the order can't be restored nor the refund asked for
 * again. The run sends nothing once that hold is about to end
 * (`refundRunOutOfTime`), however long the action is let run. So money
 * never goes back for an order that is on, and two runs never send for the
 * same order at once.
 */
export const sendRefund = reportedInternalAction("christmasOrders:sendRefund", {
  args: { orderId: v.id("christmasOrders"), requestedAt: v.number(), attempt: v.number() },
  handler: async (ctx, { orderId, requestedAt, attempt }) => {
    const run = await ctx.runMutation(internal.christmasOrders.beginRefund, { orderId, requestedAt });
    if (!run) return;
    const end = (outcome: { error?: string; retryInMs?: number }) =>
      ctx.runMutation(internal.christmasOrders.endRefund, {
        orderId,
        requestedAt,
        attempt,
        ...outcome,
      });
    try {
      const config = await paymentFor(ctx, run.orgId);
      if (!config) {
        await end({ error: "Mercado Pago access token is missing" });
        return;
      }

      let failure: { message: string; retryable: boolean } | undefined;
      // Apart from `failure`: a checkout Mercado Pago refused for good must
      // not keep another one, which only failed for now, from being retried.
      let retry = false;
      for (const checkoutId of run.checkoutIds) {
        // Past its time, the hold no longer keeps the order cancelled.
        if (refundRunOutOfTime(run.startedAt, Date.now())) {
          retry = true;
          failure ??= { message: "Ran out of time before asking for every payment", retryable: true };
          break;
        }
        const result = await refundCheckout(config, checkoutId, `refund-${checkoutId}-${requestedAt}`);
        if (result.kind === "error") {
          console.error(
            `Refunding Mercado Pago checkout ${checkoutId} of order ${run.number} failed (attempt ${attempt}): ${result.message}`,
          );
          retry ||= result.retryable;
          // One that can't be retried is what the staff need to read.
          if (!failure || failure.retryable) failure = result;
        }
        await syncWithConfig(ctx, config, checkoutId, run.orgId, orderId);
      }

      await end({
        error: failure?.message,
        retryInMs: retry ? REFUND_RETRY_DELAYS_MS[attempt - 1] : undefined,
      });
    } catch (error) {
      // Never leave the request held: the order couldn't be restored.
      await end({ error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  },
});

/**
 * Lets a run of `sendRefund` have the request it was sent for, if it may
 * (`mayStartRefundRun`), and says which checkouts to ask Mercado Pago
 * about. Null when it may not: the run then sends nothing.
 */
export const beginRefund = internalMutation({
  args: { orderId: v.id("christmasOrders"), requestedAt: v.number() },
  handler: async (ctx, { orderId, requestedAt }) => {
    const order = await ctx.db.get(orderId);
    const nowMs = Date.now();
    if (!order?.refund || !mayStartRefundRun(order, requestedAt, nowMs)) return null;
    await ctx.db.patch(orderId, { refund: { ...order.refund, runningSince: nowMs } });
    return {
      orgId: order.orgId,
      number: order.number,
      startedAt: nowMs,
      checkoutIds: refundableCheckouts(order.mercadoPago.checkouts).map((c) => c.id),
    };
  },
});

/**
 * A run of `sendRefund` lets go of its request and says how it went: with
 * `retryInMs`, to be tried again then; else it's over, accepted or (with
 * `error`) failed. Nothing changes if the request is no longer this one.
 */
export const endRefund = internalMutation({
  args: {
    orderId: v.id("christmasOrders"),
    requestedAt: v.number(),
    attempt: v.number(),
    error: v.optional(v.string()),
    retryInMs: v.optional(v.number()),
  },
  handler: async (ctx, { orderId, requestedAt, attempt, error, retryInMs }) => {
    const order = await ctx.db.get(orderId);
    const request = order?.refund;
    if (!order || request?.status !== "requested" || request.requestedAt !== requestedAt) return;
    const { runningSince: _, ...released } = request;
    if (retryInMs !== undefined) {
      await ctx.db.patch(orderId, { refund: released });
      await ctx.scheduler.runAfter(retryInMs, internal.christmasOrders.sendRefund, {
        orderId,
        requestedAt,
        attempt: attempt + 1,
      });
      return;
    }
    await ctx.db.patch(orderId, {
      refund: {
        ...released,
        status: error === undefined ? "accepted" : "failed",
        error: error?.slice(0, 500),
      },
    });
    if (error !== undefined) {
      // /admin shows it too; the money is still the customer's.
      await reportAfterCommit(ctx, {
        level: "error",
        message: "A refund failed: return it from Mercado Pago",
        fingerprint: ["refund-failed"],
        tags: { area: "mercadopago" },
        extra: { order: order.number, error },
      });
    }
  },
});

/**
 * Deletes a cancelled order from /admin's list. It stays in the database
 * (`deletedAt`): a payment made before its checkout ended can still arrive,
 * and its order must be there to return it; `list` then shows it again.
 * Its page still tells the customer it was cancelled.
 *
 * Only once the restaurant holds none of the customer's money, so a payment
 * to return never leaves the list.
 */
export const remove = mutation({
  args: { id: v.id("christmasOrders") },
  handler: async (ctx, { id }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    if (order.status !== "cancelled") {
      throw new ConvexError({ message: "Cancelá el pedido antes de borrarlo." });
    }
    if (!holdsNoMoney(order.paymentStatus)) {
      throw new ConvexError({
        message: "Este pedido tiene un pago. Devolvelo desde Mercado Pago antes de borrarlo.",
      });
    }
    if (order.deletedAt !== undefined) return;
    await ctx.db.patch(id, { deletedAt: Date.now(), deletedBy: userId });
  },
});

/**
 * The pickup the staff agreed with the customer on WhatsApp. Closures don't
 * apply, as for the bookings the staff add (`reservations.add`): they
 * agreed it with the customer.
 *
 * Orders are never deleted, only cancelled: a payment made just before its
 * checkout ended can still arrive, and needs its order to be returned.
 */
export const setPickup = mutation({
  args: { id: v.id("christmasOrders"), pickup: pickupValidator },
  handler: async (ctx, { id, pickup }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    const error = validateStaffPickup(pickup.date, pickup.time, restaurantNow());
    if (error) throw new ConvexError(error);
    // Its checkout expires at the old pickup; paying again makes one that
    // expires at the new one.
    const newDeadline =
      order.mercadoPago.checkoutUrl !== undefined &&
      checkoutDeadline(pickup) !== checkoutDeadline(order.pickup);
    await ctx.db.patch(id, {
      pickup: { date: pickup.date, time: pickup.time },
      ...(newDeadline ? { mercadoPago: await withoutCheckout(ctx, order) } : {}),
      editedBy: userId,
      editedAt: Date.now(),
    });
  },
});

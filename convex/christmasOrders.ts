import { ConvexError, v } from "convex/values";
import {
  action,
  internalAction,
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
import { queueOrderMessage } from "./christmasWhatsapp";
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
import { orderTotal, validateLines } from "./lib/christmasMenu";
import {
  ORDERS_CLOSED_MESSAGE,
  PICKUP_LAST_DATE,
  lastPickupStartMs,
  pickupDates,
  pickupStartMs,
  validatePickupDate,
  validatePickupTime,
  validateStaffPickup,
  type Pickup,
} from "./lib/christmasPickup";
import {
  canChangePaymentMethod,
  hasEnded,
  isCheckoutId,
  mercadoPagoStatus,
  paymentStatusOf,
  timesPaid,
  withCheckout,
} from "./lib/christmasPayments";
import {
  cancelCheckout,
  checkoutRequest,
  createCheckout,
  fetchCheckout,
  orderPageUrl,
  readMercadoPagoConfig,
} from "./lib/mercadoPago";
import { formatWhatsappNumber, normalizeWhatsappNumber } from "./lib/phone";
import { restaurantNow, validateName, validateNotes } from "./lib/reservationRules";

/**
 * Abuse limits, as for bookings: a transfer order sends a paid WhatsApp
 * message from the restaurant's number at once, and spam to strangers would
 * hurt the number's quality rating. Each order is also a row the staff read
 * and, with Mercado Pago, a checkout created on the restaurant's account.
 */
const MAX_ORDERS_PER_PHONE_PER_DAY = 3;
const MAX_ORDERS_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;
/** Don't open a checkout that would expire before it can be paid. */
const MIN_CHECKOUT_MS = 10 * 60 * 1000;

const ONLINE_PAYMENT_UNAVAILABLE =
  "No pudimos abrir Mercado Pago. Probá de nuevo en un rato o pagá por transferencia.";
const ONLINE_PAYMENT_OFF =
  "En este momento no podemos cobrar con Mercado Pago. Elegí transferencia, o probá de nuevo más tarde.";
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
  field?: "lines" | "name" | "phone" | "date" | "time" | "notes" | "payment";
};

function reject(error: ChristmasOrderError): never {
  throw new ConvexError(error);
}

/* --------------------------------------------------------------------------
 * Placing an order (/navidad)
 * ------------------------------------------------------------------------ */

/**
 * Saves the order and, when paying with Mercado Pago, opens its checkout.
 * Returns the token of the order's page and, if the checkout opened, where
 * to send the customer. Without `checkoutUrl` the order is saved anyway and
 * its page offers the checkout again, or a transfer.
 *
 * With online payment off on this deployment, a Mercado Pago order is
 * refused before it's saved, so the customer can pick a transfer on the
 * form instead of finding an unpayable order.
 *
 * `requestId` names the submission: sent again (the form retries after a
 * timeout, and Convex resends calls queued while offline), it returns the
 * order it already saved instead of placing a second one.
 */
export const place = action({
  args: {
    requestId: v.optional(v.string()),
    name: v.string(),
    phone: v.string(),
    lines: v.array(orderLineValidator),
    pickup: pickupValidator,
    notes: v.optional(v.string()),
    paymentMethod: paymentMethodValidator,
  },
  handler: async (ctx, args): Promise<{ token: string; checkoutUrl?: string }> => {
    if (args.paymentMethod === "mercadopago" && !readMercadoPagoConfig()) {
      console.warn("MERCADOPAGO_ACCESS_TOKEN is not set; refusing a Mercado Pago order.");
      reject({ kind: "unavailable", field: "payment", message: ONLINE_PAYMENT_OFF });
    }
    const order: { orderId: Id<"christmasOrders">; token: string; paymentMethod: string } =
      await ctx.runMutation(internal.christmasOrders.insert, { ...args, token: newOrderToken() });
    if (order.paymentMethod === "transfer") return { token: order.token };
    const checkout = await openCheckout(ctx, order.orderId);
    return { token: order.token, checkoutUrl: checkout.kind === "ok" ? checkout.url : undefined };
  },
});

export const insert = internalMutation({
  args: {
    token: v.string(),
    requestId: v.optional(v.string()),
    name: v.string(),
    phone: v.string(),
    lines: v.array(orderLineValidator),
    pickup: pickupValidator,
    notes: v.optional(v.string()),
    paymentMethod: paymentMethodValidator,
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ orderId: Id<"christmasOrders">; token: string; paymentMethod: string }> => {
    const orgId = restaurantOrgId();
    if (!orgId) {
      console.error("RESTAURANT_ORG_ID is not set; refusing the order.");
      reject({
        kind: "unavailable",
        message: "No podemos tomar pedidos online en este momento. Escribinos por WhatsApp.",
      });
    }
    const nowMs = Date.now();
    const name = args.name.replace(/\s+/g, " ").trim();
    const notes = (args.notes ?? "").trim();
    const phoneResult = normalizeWhatsappNumber(args.phone);
    const requestId = args.requestId && REQUEST_ID.test(args.requestId) ? args.requestId : undefined;

    // The same submission again: the order it saved (see `place`). Mutations
    // are serializable, so a retry racing the first call still sees it.
    if (requestId && phoneResult.ok) {
      const recent = await ctx.db
        .query("christmasOrders")
        .withIndex("by_phone", (q) =>
          q.eq("phone", phoneResult.e164).gt("_creationTime", nowMs - 24 * HOUR_MS),
        )
        .collect();
      const saved = recent.find((order) => order.requestId === requestId);
      if (saved) return { orderId: saved._id, token: saved.token, paymentMethod: saved.paymentMethod };
    }

    // The staff's closures from /admin; the page hides closed slots, but a
    // stale page or a direct call must not get one.
    const closures = await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) =>
        q.eq("orgId", orgId).gte("date", restaurantNow(nowMs).date).lte("date", PICKUP_LAST_DATE),
      )
      .collect();
    if (pickupDates(nowMs, closures).length === 0) {
      reject({ kind: "unavailable", message: ORDERS_CLOSED_MESSAGE });
    }

    const { pickup } = args;
    const checks: Array<[ChristmasOrderError["field"], string | undefined]> = [
      ["lines", validateLines(args.lines)],
      ["name", validateName(name)],
    ];
    if (pickup.kind === "scheduled") {
      const closure = closures.find((c) => c.date === pickup.date);
      checks.push(
        ["date", validatePickupDate(pickup.date, nowMs)],
        ["time", validatePickupTime(pickup.time, pickup.date, nowMs, closure)],
      );
    }
    checks.push(["notes", validateNotes(notes)]);
    for (const [field, message] of checks) {
      if (message) reject({ kind: "invalid", field, message });
    }
    if (!phoneResult.ok) {
      reject({ kind: "invalid", field: "phone", message: phoneResult.error });
    }
    const phone = phoneResult.e164;

    const recentForPhone = await ctx.db
      .query("christmasOrders")
      .withIndex("by_phone", (q) => q.eq("phone", phone).gt("_creationTime", nowMs - 24 * HOUR_MS))
      .take(MAX_ORDERS_PER_PHONE_PER_DAY);
    if (recentForPhone.length >= MAX_ORDERS_PER_PHONE_PER_DAY) {
      reject({
        kind: "rate_limited",
        message: "Ya hiciste varios pedidos hoy con este número. Escribinos por WhatsApp y te ayudamos.",
      });
    }
    const recentOverall = await ctx.db
      .query("christmasOrders")
      .withIndex("by_creation_time", (q) => q.gt("_creationTime", nowMs - HOUR_MS))
      .take(MAX_ORDERS_PER_HOUR);
    if (recentOverall.length >= MAX_ORDERS_PER_HOUR) {
      reject({
        kind: "rate_limited",
        message: "Estamos recibiendo muchos pedidos en este momento. Escribinos por WhatsApp.",
      });
    }

    // Mutations are serializable, so two orders never get the same number.
    const last = await ctx.db
      .query("christmasOrders")
      .withIndex("by_org_and_number", (q) => q.eq("orgId", orgId))
      .order("desc")
      .first();
    const total = orderTotal(args.lines);
    const orderId = await ctx.db.insert("christmasOrders", {
      orgId,
      number: (last?.number ?? 0) + 1,
      token: args.token,
      requestId,
      name,
      phone,
      lines: args.lines,
      total,
      pickup: pickup.kind === "scheduled" ? pickup : { kind: "coordinate" },
      notes: notes || undefined,
      paymentMethod: args.paymentMethod,
      paymentStatus: "unpaid",
      mercadoPago: { checkouts: [] },
      status: "active",
    });
    // Mercado Pago orders get their message once paid (`applyCheckout`).
    if (args.paymentMethod === "transfer") await queueOrderMessage(ctx, orderId, "received");
    return { orderId, token: args.token, paymentMethod: args.paymentMethod };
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
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const order = await orderForToken(ctx, token);
    if (!order) return null;
    // Never its number: numbers go up with every order, so a customer could
    // read how many orders the restaurant gets. Only /admin shows them.
    return {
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
      /** Delivery of its WhatsApp messages, live like the rest. */
      whatsapp: {
        received: order.whatsapp?.received?.status,
        confirmed: order.whatsapp?.confirmed?.status,
      },
    };
  },
});

/** The customer goes (back) to Mercado Pago from the order's page. */
export const checkout = action({
  args: { token: v.string() },
  handler: async (ctx, { token }): Promise<{ checkoutUrl: string }> => {
    const order = await ctx.runQuery(internal.christmasOrders.loadByToken, { token });
    if (!order) throw new ConvexError({ message: "Este pedido no existe." });
    const result = await openCheckout(ctx, order._id);
    if (result.kind !== "ok") throw new ConvexError({ message: result.message });
    return { checkoutUrl: result.url };
  },
});

/** The customer switches to paying by transfer, agreed on WhatsApp. */
export const payByTransfer = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const order = await orderForToken(ctx, token);
    if (!order) throw new ConvexError({ message: "Este pedido no existe." });
    if (order.paymentMethod === "transfer") return;
    if (order.status !== "active" || !canChangePaymentMethod(order.paymentStatus)) {
      throw new ConvexError({ message: "Este pedido ya tiene un pago en curso." });
    }
    await ctx.db.patch(
      order._id,
      withStatus(order, {
        paymentMethod: "transfer",
        mercadoPago: await withoutCheckout(ctx, order),
      }),
    );
    // Replying to it is how the transfer is agreed.
    await queueOrderMessage(ctx, order._id, "received");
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
export const confirmReturn = action({
  args: { token: v.string(), checkoutId: v.optional(v.string()) },
  handler: async (ctx, { token, checkoutId }): Promise<void> => {
    const order = await ctx.runQuery(internal.christmasOrders.loadByToken, { token });
    if (!order) return;
    const id = checkoutId && isCheckoutId(checkoutId) ? checkoutId : order.mercadoPago.checkoutId;
    if (id) await syncMercadoPagoCheckout(ctx, id, order._id);
  },
});

/* --------------------------------------------------------------------------
 * Mercado Pago
 * ------------------------------------------------------------------------ */

export const load = internalQuery({
  args: { orderId: v.id("christmasOrders") },
  handler: (ctx, { orderId }) => ctx.db.get(orderId),
});

export const loadByToken = internalQuery({
  args: { token: v.string() },
  handler: (ctx, { token }) => orderForToken(ctx, token),
});

/** The latest a checkout for `pickup` may be paid: when it is picked up. */
function checkoutDeadline(pickup: Pickup): number {
  return pickup.kind === "scheduled"
    ? (pickupStartMs(pickup.date, pickup.time) ?? lastPickupStartMs())
    : lastPickupStartMs();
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
  const config = readMercadoPagoConfig();
  if (!config) {
    console.warn("MERCADOPAGO_ACCESS_TOKEN is not set; online payment is off.");
    return unavailable;
  }

  const openId = order.mercadoPago.checkoutId;
  if (openId) {
    const synced = await syncMercadoPagoCheckout(ctx, openId, orderId);
    if (synced === "error" || synced === "not_configured") return unavailable;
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
      console.error(`Order ${order.number}'s prices changed since it was placed; no checkout.`);
      return {
        kind: "error",
        message: "Los precios cambiaron desde que hiciste el pedido. Escribinos por WhatsApp.",
      };
    }
    const result = await createCheckout(
      config,
      checkoutRequest(
        { id: orderId, lines: order.lines },
        { pageUrl: orderPageUrl(config.siteUrl, order.token), nowMs, expiresAtMs },
      ),
      crypto.randomUUID(),
    );
    if (result.kind !== "ok") {
      console.error(
        `Mercado Pago checkout for order ${order.number} failed: ${"message" in result ? result.message : "not found"}`,
      );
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
 * was cancelled, paid, switched to a transfer, its pickup moved past the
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
  expectedOrderId?: Id<"christmasOrders">,
): Promise<SyncResult> {
  const config = readMercadoPagoConfig();
  if (!config) return "not_configured";
  const result = await fetchCheckout(config, checkoutId);
  if (result.kind === "not_found") return "not_found";
  if (result.kind === "error") {
    console.error(`Fetching Mercado Pago checkout ${checkoutId} failed: ${result.message}`);
    return "error";
  }
  const { externalReference, ...checkout } = result.value;
  const applied = await ctx.runMutation(internal.christmasOrders.applyCheckout, {
    externalReference: externalReference ?? "",
    expectedOrderId,
    checkout,
  });
  return applied ? "applied" : "ignored";
}

/**
 * Records a checkout as Mercado Pago reported it. A payment under way or
 * approved also makes Mercado Pago the order's method, even if the customer
 * had switched to a transfer in another tab: that's how they paid. Not once
 * the staff received the transfer, though: then it was paid twice, which
 * /admin shows. Checkouts of cancelled orders are recorded too, so the staff
 * see what to return.
 *
 * The order lets go of its open checkout once that one has ended without a
 * payment, so paying again makes a new one.
 */
export const applyCheckout = internalMutation({
  args: {
    externalReference: v.string(),
    expectedOrderId: v.optional(v.id("christmasOrders")),
    checkout: mercadoPagoCheckoutValidator,
  },
  handler: async (ctx, { externalReference, expectedOrderId, checkout }): Promise<boolean> => {
    const orderId = ctx.db.normalizeId("christmasOrders", externalReference);
    if (!orderId || (expectedOrderId && orderId !== expectedOrderId)) return false;
    const order = await ctx.db.get(orderId);
    if (!order) return false;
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
      await queueOrderMessage(ctx, orderId, "confirmed");
    }
    return true;
  },
});

/**
 * The order's Mercado Pago fields without its open checkout, which is ended
 * right after (`endCheckout`): an order switched to a transfer, or
 * cancelled, must not be paid there too, from a tab left open. Paying online
 * again makes a new checkout. What the checkouts reported stays.
 */
async function withoutCheckout(
  ctx: MutationCtx,
  order: Doc<"christmasOrders">,
): Promise<Doc<"christmasOrders">["mercadoPago"]> {
  const { checkoutId, checkouts } = order.mercadoPago;
  if (checkoutId) {
    await ctx.scheduler.runAfter(0, internal.christmasOrders.endCheckout, {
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
export const endCheckout = internalAction({
  args: { checkoutId: v.string(), attempt: v.number() },
  handler: async (ctx, { checkoutId, attempt }) => {
    const config = readMercadoPagoConfig();
    if (!config) {
      console.error(`MERCADOPAGO_ACCESS_TOKEN is not set; checkout ${checkoutId} stays open.`);
      return;
    }
    const result = await cancelCheckout(config, checkoutId, crypto.randomUUID());
    if (result.kind === "ok") return;
    if (result.kind === "in_use") {
      await syncMercadoPagoCheckout(ctx, checkoutId);
      return;
    }
    console.error(
      `Ending Mercado Pago checkout ${checkoutId} failed (attempt ${attempt}): ${result.message}`,
    );
    if (result.retryable && attempt <= END_RETRY_DELAYS_MS.length) {
      await ctx.scheduler.runAfter(
        END_RETRY_DELAYS_MS[attempt - 1],
        internal.christmasOrders.endCheckout,
        { checkoutId, attempt: attempt + 1 },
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
    return rows.map((row) => ({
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
      whatsapp: {
        received: row.whatsapp?.received && {
          status: row.whatsapp.received.status,
          error: row.whatsapp.received.error,
        },
        confirmed: row.whatsapp?.confirmed && {
          status: row.whatsapp.confirmed.status,
          error: row.whatsapp.confirmed.error,
        },
      },
    }));
  },
});

/** The order `id` of `orgId`. Someone else's reads as missing, not as forbidden. */
async function staffOrder(ctx: MutationCtx, id: Id<"christmasOrders">, orgId: string) {
  const order = await ctx.db.get(id);
  if (!order || order.orgId !== orgId) throw new Error("Ese pedido ya no existe.");
  return order;
}

/** The transfer arrived (or, `paid: false`, was marked by mistake). */
export const setTransferPaid = mutation({
  args: { id: v.id("christmasOrders"), paid: v.boolean() },
  handler: async (ctx, { id, paid }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    // A Mercado Pago order is switched first (`switchToTransfer`), which
    // ends its checkout.
    if (paid && order.paymentMethod !== "transfer") {
      throw new ConvexError({
        message: "Este pedido se paga con Mercado Pago. Pasalo a transferencia primero.",
      });
    }
    // Undoing a mistaken receipt: a Mercado Pago payment that arrived after
    // it (`applyCheckout` kept the transfer) is now how the order is paid.
    const online = mercadoPagoStatus(order.mercadoPago.checkouts, order.total);
    await ctx.db.patch(
      id,
      withStatus(
        order,
        paid
          ? { transferPaidAt: Date.now(), transferPaidBy: userId }
          : {
              transferPaidAt: undefined,
              transferPaidBy: undefined,
              ...(online !== "unpaid" && online !== "rejected"
                ? { paymentMethod: "mercadopago" as const }
                : {}),
            },
      ),
    );
    // No "confirmed" WhatsApp: the staff are already in the chat where the
    // transfer was agreed, and confirm it there (/admin opens the chat with
    // the message typed), which is free; a template would be a paid repeat.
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

/**
 * Cancels an order (or restores one cancelled by mistake). Nothing is
 * refunded here: a Mercado Pago payment is returned from Mercado Pago, and
 * its webhook then marks the order as refunded.
 */
export const setStatus = mutation({
  args: { id: v.id("christmasOrders"), status: orderStatusValidator },
  handler: async (ctx, { id, status }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    await ctx.db.patch(
      id,
      status === "cancelled"
        ? {
            status,
            cancelledBy: userId,
            cancelledAt: Date.now(),
            // A cancelled order can't be paid; restored, it gets a new
            // checkout when the customer pays.
            mercadoPago: await withoutCheckout(ctx, order),
          }
        : { status, cancelledBy: undefined, cancelledAt: undefined },
    );
  },
});

/**
 * The customer agreed on WhatsApp to pay a Mercado Pago order by transfer
 * instead. Ends its checkout like the customer's own switch
 * (`payByTransfer`), but sends no WhatsApp: the staff are already in the
 * chat.
 */
export const switchToTransfer = mutation({
  args: { id: v.id("christmasOrders") },
  handler: async (ctx, { id }) => {
    const { orgId } = await requireOrg(ctx);
    const order = await staffOrder(ctx, id, orgId);
    if (order.paymentMethod === "transfer") return;
    if (order.status !== "active" || !canChangePaymentMethod(order.paymentStatus)) {
      throw new ConvexError({ message: "Este pedido ya tiene un pago de Mercado Pago en curso." });
    }
    await ctx.db.patch(
      id,
      withStatus(order, {
        paymentMethod: "transfer",
        mercadoPago: await withoutCheckout(ctx, order),
      }),
    );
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
    if (pickup.kind === "scheduled") {
      const error = validateStaffPickup(pickup.date, pickup.time, restaurantNow());
      if (error) throw new ConvexError(error);
    }
    const next: Pickup = pickup.kind === "scheduled" ? pickup : { kind: "coordinate" };
    // Its checkout expires at the old pickup; paying again makes one that
    // expires at the new one.
    const newDeadline =
      order.mercadoPago.checkoutUrl !== undefined &&
      checkoutDeadline(next) !== checkoutDeadline(order.pickup);
    await ctx.db.patch(id, {
      pickup: next,
      ...(newDeadline ? { mercadoPago: await withoutCheckout(ctx, order) } : {}),
      editedBy: userId,
      editedAt: Date.now(),
    });
  },
});

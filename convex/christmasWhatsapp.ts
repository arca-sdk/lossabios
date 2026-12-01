import { v } from "convex/values";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { orderMessageKindValidator, whatsappStatus } from "./schema";
import { orderMessage, type OrderMessageKind } from "./lib/orderTemplates";
import { describeMessageError, readSending, sendTemplateMessage } from "./lib/ycloud";
import { mergeWhatsappStatus, parseYCloudStatus, type WhatsappStatus } from "./lib/whatsappStatus";

/**
 * The WhatsApp messages of the Christmas orders (`lib/orderTemplates.ts`),
 * sent like the booking confirmations (`whatsapp.ts`): from a background
 * action, with the same retries, and with their delivery status kept up to
 * date by YCloud's webhook (`whatsapp.applyStatusUpdate`).
 */

/** Delays before the 2nd and 3rd attempt when YCloud is down or throttling. */
const RETRY_DELAYS_MS = [30_000, 5 * 60_000];
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/**
 * Queues the order's `kind` message unless it already has one, so a
 * customer switching payment methods back and forth gets it once. One that
 * was skipped never reached YCloud, so it can be queued again (a switch to
 * Mercado Pago skipped it, then the customer came back to the transfer).
 * Only active orders get messages. Call it after the change that warrants
 * the message is written.
 */
export async function queueOrderMessage(
  ctx: MutationCtx,
  orderId: Id<"christmasOrders">,
  kind: OrderMessageKind,
): Promise<void> {
  const order = await ctx.db.get(orderId);
  const existing = order?.whatsapp?.[kind];
  if (!order || order.status !== "active" || (existing && existing.status !== "skipped")) return;
  await ctx.db.patch(orderId, {
    whatsapp: {
      ...order.whatsapp,
      [kind]: { status: "queued", attempts: 0, updatedAt: Date.now() },
    },
  });
  await ctx.scheduler.runAfter(0, internal.christmasWhatsapp.send, { orderId, kind });
}

/** YCloud's `externalId`, which lets its webhooks find the message. */
function externalIdOf(orderId: Id<"christmasOrders">, kind: OrderMessageKind): string {
  return `${orderId}:${kind}`;
}

/**
 * Sends one queued message. Retries itself on network errors, HTTP 429 and
 * 5xx; other errors (template not approved yet, invalid number, no balance…)
 * are stored on the order and /admin shows them.
 */
export const send = internalAction({
  args: { orderId: v.id("christmasOrders"), kind: orderMessageKindValidator },
  handler: async (ctx, { orderId, kind }) => {
    const order = await ctx.runQuery(internal.christmasOrders.load, { orderId });
    const message = order?.whatsapp?.[kind];
    // Only queued messages still need sending (guards against re-runs).
    if (!order || !message || message.status !== "queued") return;
    // What the message says must still be true, as a retry can run minutes
    // later: "received" asks for a transfer, so not for an order now paid or
    // paying with Mercado Pago; "confirmed" says it's paid, so not once the
    // payment was refunded or went to review.
    const stale =
      order.status !== "active" ||
      (kind === "received"
        ? order.paymentMethod !== "transfer" || order.paymentStatus === "paid"
        : order.paymentStatus !== "paid");
    if (stale) {
      await ctx.runMutation(internal.christmasWhatsapp.recordSendResult, {
        orderId,
        kind,
        status: "skipped",
        attempts: message.attempts,
      });
      return;
    }

    const sending = readSending();
    if (sending.kind === "off") {
      console.warn(`${sending.reason}; skipping the order's WhatsApp.`);
      await ctx.runMutation(internal.christmasWhatsapp.recordSendResult, {
        orderId,
        kind,
        status: "not_configured",
        attempts: message.attempts,
      });
      return;
    }

    const attempts = message.attempts + 1;
    const { template, parameters } = orderMessage(kind, order);
    const result = await sendTemplateMessage(sending.config, {
      to: order.phone,
      externalId: externalIdOf(orderId, kind),
      templateName: template.name,
      parameters,
      buttonParameter: order.token,
    });

    if (result.kind === "ok") {
      const status = parseYCloudStatus(result.body?.status) ?? "accepted";
      await ctx.runMutation(internal.christmasWhatsapp.recordSendResult, {
        orderId,
        kind,
        status,
        attempts,
        messageId: typeof result.body?.id === "string" ? result.body.id : undefined,
        error: status === "failed" ? describeMessageError(result.body) : undefined,
      });
      return;
    }

    console.error(`Order ${order.number} ${kind} WhatsApp attempt ${attempts} failed: ${result.message}`);
    const retry = result.retryable && attempts < MAX_ATTEMPTS;
    const stored = await ctx.runMutation(internal.christmasWhatsapp.recordSendResult, {
      orderId,
      kind,
      status: retry ? "queued" : "failed",
      attempts,
      error: result.message,
    });
    // Not queued: a webhook showed YCloud got the message after all.
    if (retry && stored === "queued") {
      await ctx.scheduler.runAfter(RETRY_DELAYS_MS[attempts - 1], internal.christmasWhatsapp.send, {
        orderId,
        kind,
      });
    }
  },
});

export const recordSendResult = internalMutation({
  args: {
    orderId: v.id("christmasOrders"),
    kind: orderMessageKindValidator,
    status: whatsappStatus,
    attempts: v.number(),
    messageId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<WhatsappStatus | null> => {
    const order = await ctx.db.get(args.orderId);
    const current = order?.whatsapp?.[args.kind];
    if (!order || !current) return null;
    // A status webhook may have landed before this write; never move back
    // (see `whatsapp.recordSendResult`).
    const status =
      args.status === "not_configured" || args.status === "skipped"
        ? current.status === "queued"
          ? args.status
          : current.status
        : mergeWhatsappStatus(current.status, args.status);
    await ctx.db.patch(args.orderId, {
      whatsapp: {
        ...order.whatsapp,
        [args.kind]: {
          status,
          attempts: args.attempts,
          messageId: args.messageId ?? current.messageId,
          error:
            status === "queued" || status === "failed" ? (args.error ?? current.error) : undefined,
          updatedAt: Date.now(),
        },
      },
    });
    return status;
  },
});

/**
 * Applies a YCloud status update to an order's message, when the message is
 * one; `whatsapp.applyStatusUpdate` calls it for messages that aren't a
 * booking's. Returns whether it found the message.
 */
export async function applyOrderMessageStatus(
  ctx: MutationCtx,
  update: { messageId: string; externalId?: string; status: WhatsappStatus; error?: string },
): Promise<boolean> {
  let found: { order: Doc<"christmasOrders">; kind: OrderMessageKind } | null = null;
  for (const kind of ["received", "confirmed"] as const) {
    const order = await ctx.db
      .query("christmasOrders")
      .withIndex(kind === "received" ? "by_received_message" : "by_confirmed_message", (q) =>
        q.eq(`whatsapp.${kind}.messageId`, update.messageId),
      )
      .first();
    if (order) {
      found = { order, kind };
      break;
    }
  }
  if (!found && update.externalId) {
    // The webhook can beat recordSendResult; externalId is "<order id>:<kind>".
    const [rawId, kind] = update.externalId.split(":");
    const id = ctx.db.normalizeId("christmasOrders", rawId ?? "");
    const order = id ? await ctx.db.get(id) : null;
    if (order && (kind === "received" || kind === "confirmed")) found = { order, kind };
  }
  const current = found?.order.whatsapp?.[found.kind];
  if (!found || !current) return false;

  const status = mergeWhatsappStatus(current.status, update.status);
  if (status === current.status && current.messageId === update.messageId) return true;
  await ctx.db.patch(found.order._id, {
    whatsapp: {
      ...found.order.whatsapp,
      [found.kind]: {
        ...current,
        status,
        messageId: current.messageId ?? update.messageId,
        error: status === "failed" ? (update.error ?? current.error) : current.error,
        updatedAt: Date.now(),
      },
    },
  });
  return true;
}

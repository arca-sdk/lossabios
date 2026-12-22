import * as Effect from "effect/Effect";
import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  report,
  reportAfterCommit,
  reportedInternalAction,
  whatsappFailed,
  whatsappOff,
} from "./monitoring";
import { whatsappStatus } from "./schema";
import { orderMessage } from "./lib/orderTemplates";
import { deliver } from "./lib/whatsappDelivery";
import { readiness, sendingFor } from "./lib/restaurantConfig";
import { sendTemplateMessage } from "./lib/ycloud";
import { mergeWhatsappStatus, type WhatsappStatus } from "./lib/whatsappStatus";

/**
 * The WhatsApp confirmation of a Christmas order (`lib/orderTemplates.ts`),
 * sent like the booking confirmations (`whatsapp.ts`): from a background
 * action, with the same retries, and with its delivery status kept up to
 * date by YCloud's webhook (`whatsapp.applyStatusUpdate`).
 */

/**
 * Queues the order's confirmation unless it already has one, so it is sent
 * once. One that was skipped never reached YCloud, so it can be queued again
 * (the payment was refunded before it went out, then the order was paid
 * again). Only active orders get it. Call it after the payment is written.
 */
export async function queueConfirmation(
  ctx: MutationCtx,
  orderId: Id<"christmasOrders">,
): Promise<void> {
  const order = await ctx.db.get(orderId);
  const existing = order?.whatsapp;
  if (!order || order.status !== "active" || (existing && existing.status !== "skipped")) return;
  if (!(await readiness(ctx, order.orgId)).orderWhatsapp) return;
  await ctx.db.patch(orderId, {
    whatsapp: { status: "queued", attempts: 0, updatedAt: Date.now() },
  });
  await ctx.scheduler.runAfter(0, internal.christmasWhatsapp.send, { orderId });
}

/**
 * Sends the queued confirmation. Retries itself on network errors, HTTP 429
 * and 5xx; other errors (template not approved yet, invalid number, no
 * balance…) are stored on the order and /admin shows them.
 */
export const send = reportedInternalAction("christmasWhatsapp:send", {
  args: { orderId: v.id("christmasOrders") },
  handler: async (ctx, { orderId }) => {
    const order = await ctx.runQuery(internal.christmasOrders.load, { orderId });
    const message = order?.whatsapp;
    // Only a queued message still needs sending (guards against re-runs).
    if (!order || !message || message.status !== "queued") return;
    // It says the order is paid, which must still be true, as a retry can
    // run minutes later: not once the payment was refunded or went to
    // review, or the order was cancelled.
    if (order.status !== "active" || order.paymentStatus !== "paid") {
      await ctx.runMutation(internal.christmasWhatsapp.recordSendResult, {
        orderId,
        status: "skipped",
        attempts: message.attempts,
      });
      return;
    }

    const sending = await sendingFor(ctx, order.orgId, true);
    if (sending.kind === "off") {
      await report(whatsappOff(sending.reason));
      await ctx.runMutation(internal.christmasWhatsapp.recordSendResult, {
        orderId,
        status: "not_configured",
        attempts: message.attempts,
      });
      return;
    }

    const attempts = message.attempts + 1;
    const { template, parameters } = orderMessage(order);
    const confirmation = sendTemplateMessage(sending.config, {
      to: order.phone,
      // Lets YCloud's webhooks find the message (`applyOrderMessageStatus`).
      externalId: orderId,
      templateName: template.withNotes ? sending.config.notesTemplateName : sending.config.templateName,
      parameters,
      buttonParameter: order.token,
    });

    await Effect.runPromise(
      deliver(confirmation, {
        attempts,
        label: `Order ${order.number} WhatsApp`,
        record: (result) =>
          ctx.runMutation(internal.christmasWhatsapp.recordSendResult, { orderId, ...result }),
        schedule: (delay) =>
          ctx.scheduler.runAfter(delay, internal.christmasWhatsapp.send, { orderId }),
      }),
    );
  },
});

export const recordSendResult = internalMutation({
  args: {
    orderId: v.id("christmasOrders"),
    status: whatsappStatus,
    attempts: v.number(),
    messageId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<WhatsappStatus | null> => {
    const order = await ctx.db.get(args.orderId);
    const current = order?.whatsapp;
    if (!order || !current) return null;
    // A status webhook may have landed before this write; never move back
    // (see `whatsapp.recordSendResult`).
    const status =
      args.status === "not_configured" || args.status === "skipped"
        ? current.status === "queued"
          ? args.status
          : current.status
        : mergeWhatsappStatus(current.status, args.status);
    if (status === "failed" && current.status !== "failed") {
      await reportAfterCommit(
        ctx,
        whatsappFailed({ order: order.number }, args.error ?? current.error),
      );
    }
    await ctx.db.patch(args.orderId, {
      whatsapp: {
        status,
        attempts: args.attempts,
        messageId: args.messageId ?? current.messageId,
        error: status === "queued" || status === "failed" ? (args.error ?? current.error) : undefined,
        updatedAt: Date.now(),
      },
    });
    return status;
  },
});

/**
 * Applies a YCloud status update to an order's confirmation, when the
 * message is one; `whatsapp.applyStatusUpdate` calls it for messages that
 * aren't a booking's. Returns whether it found the message.
 */
export async function applyOrderMessageStatus(
  ctx: MutationCtx,
  update: { orgId: string; messageId: string; externalId?: string; status: WhatsappStatus; error?: string },
): Promise<boolean> {
  let order = await ctx.db
    .query("christmasOrders")
    .withIndex("by_whatsapp_message", (q) => q.eq("whatsapp.messageId", update.messageId))
    .filter(q => q.eq(q.field("orgId"), update.orgId))
    .first();
  if (!order && update.externalId) {
    // The webhook can beat recordSendResult; externalId is the order's id.
    const id = ctx.db.normalizeId("christmasOrders", update.externalId);
    order = id ? await ctx.db.get(id) : null;
  }
  const current = order?.whatsapp;
  if (!order || order.orgId !== update.orgId || !current) return false;

  const status = mergeWhatsappStatus(current.status, update.status);
  if (status === current.status && current.messageId === update.messageId) return true;
  if (status === "failed" && current.status !== "failed") {
    await reportAfterCommit(
      ctx,
      whatsappFailed({ order: order.number }, update.error ?? current.error),
    );
  }
  await ctx.db.patch(order._id, {
    whatsapp: {
      ...current,
      status,
      messageId: current.messageId ?? update.messageId,
      error: status === "failed" ? (update.error ?? current.error) : current.error,
      updatedAt: Date.now(),
    },
  });
  return true;
}

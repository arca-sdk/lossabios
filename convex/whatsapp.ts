import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { applyOrderMessageStatus } from "./christmasWhatsapp";
import {
  report,
  reportAfterCommit,
  reportedInternalAction,
  whatsappFailed,
  whatsappOff,
} from "./monitoring";
import { whatsappStatus } from "./schema";
import { newCancelToken } from "./lib/cancelLink";
import { confirmationMessage } from "./lib/confirmationTemplate";
import { describeMessageError, readSending, sendTemplateMessage } from "./lib/ycloud";
import { mergeWhatsappStatus, parseYCloudStatus, type WhatsappStatus } from "./lib/whatsappStatus";

/** Delays before the 2nd and 3rd attempt when YCloud is down or throttling. */
const RETRY_DELAYS_MS = [30_000, 5 * 60_000];
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/**
 * Sends the confirmation template for a new booking. Scheduled by
 * `reservations.create` and `reservations.add`; retries itself on network
 * errors, HTTP 429 and 5xx.
 * Other errors (template not approved yet, invalid number, no balance…) are
 * stored on the reservation and the confirmation screen tells the customer.
 */
export const sendConfirmation = reportedInternalAction("whatsapp:sendConfirmation", {
  args: { reservationId: v.id("reservations") },
  handler: async (ctx, { reservationId }) => {
    const reservation = await ctx.runQuery(internal.whatsapp.loadReservation, {
      reservationId,
    });
    if (!reservation || reservation.status !== "confirmed") return;
    // Only queued bookings still need a message (guards against re-runs).
    if (reservation.whatsapp.status !== "queued") return;

    const sending = readSending();
    if (sending.kind === "off") {
      await report(whatsappOff(sending.reason));
      await ctx.runMutation(internal.whatsapp.recordSendResult, {
        reservationId,
        status: "not_configured",
        attempts: reservation.whatsapp.attempts,
      });
      return;
    }

    // Made here rather than when booking: actions get real randomness. Kept
    // for retries, so every attempt carries the same link.
    const cancelToken =
      reservation.cancelToken ??
      (await ctx.runMutation(internal.whatsapp.storeCancelToken, {
        reservationId,
        token: newCancelToken(),
      }));
    if (!cancelToken) return; // Deleted in the meantime.
    const { config } = sending;

    const attempts = reservation.whatsapp.attempts + 1;
    const message = confirmationMessage(reservation);
    const result = await sendTemplateMessage(config, {
      to: reservation.phone,
      externalId: reservationId,
      templateName: message.withNotes ? config.notesTemplateName : config.templateName,
      parameters: message.parameters,
      buttonParameter: cancelToken,
    });

    if (result.kind === "ok") {
      const status = parseYCloudStatus(result.body?.status) ?? "accepted";
      await ctx.runMutation(internal.whatsapp.recordSendResult, {
        reservationId,
        status,
        attempts,
        messageId: typeof result.body?.id === "string" ? result.body.id : undefined,
        error: status === "failed" ? describeMessageError(result.body) : undefined,
      });
      return;
    }

    console.error(`WhatsApp confirmation attempt ${attempts} failed: ${result.message}`);
    const retry = result.retryable && attempts < MAX_ATTEMPTS;
    const stored = await ctx.runMutation(internal.whatsapp.recordSendResult, {
      reservationId,
      status: retry ? "queued" : "failed",
      attempts,
      error: result.message,
    });
    // Not queued: a webhook showed YCloud got the message after all.
    if (retry && stored === "queued") {
      await ctx.scheduler.runAfter(
        RETRY_DELAYS_MS[attempts - 1],
        internal.whatsapp.sendConfirmation,
        { reservationId },
      );
    }
  },
});

export const loadReservation = internalQuery({
  args: { reservationId: v.id("reservations") },
  handler: (ctx, { reservationId }) => ctx.db.get(reservationId),
});

/** Stores `token` unless the booking already has one; returns the one kept. */
export const storeCancelToken = internalMutation({
  args: { reservationId: v.id("reservations"), token: v.string() },
  handler: async (ctx, { reservationId, token }): Promise<string | null> => {
    const reservation = await ctx.db.get(reservationId);
    if (!reservation) return null;
    if (reservation.cancelToken) return reservation.cancelToken;
    await ctx.db.patch(reservationId, { cancelToken: token });
    return token;
  },
});

export const recordSendResult = internalMutation({
  args: {
    reservationId: v.id("reservations"),
    status: whatsappStatus,
    attempts: v.number(),
    messageId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<WhatsappStatus | null> => {
    const reservation = await ctx.db.get(args.reservationId);
    if (!reservation) return null;
    const current = reservation.whatsapp;
    // A status webhook may have landed before this write (it finds the
    // booking by externalId); never move back. In particular, a lost response
    // must not turn a message YCloud reported back into "queued" and send it
    // again.
    const status =
      args.status === "not_configured"
        ? current.status === "queued"
          ? args.status
          : current.status
        : mergeWhatsappStatus(current.status, args.status);
    if (status === "failed" && current.status !== "failed") {
      await reportAfterCommit(
        ctx,
        whatsappFailed({ booking: args.reservationId }, args.error ?? current.error),
      );
    }
    await ctx.db.patch(args.reservationId, {
      whatsapp: {
        status,
        attempts: args.attempts,
        messageId: args.messageId ?? current.messageId,
        error:
          status === "queued" || status === "failed" ? (args.error ?? current.error) : undefined,
        updatedAt: Date.now(),
      },
    });
    return status;
  },
});

/**
 * Applies a `whatsapp.message.updated` webhook from YCloud (see http.ts) to
 * the booking or Christmas order whose message it is.
 */
export const applyStatusUpdate = internalMutation({
  args: {
    messageId: v.string(),
    externalId: v.optional(v.string()),
    status: v.string(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const next = parseYCloudStatus(args.status);
    if (!next) return;

    let reservation = await ctx.db
      .query("reservations")
      .withIndex("by_whatsapp_message", (q) => q.eq("whatsapp.messageId", args.messageId))
      .first();
    if (!reservation && args.externalId) {
      // The webhook can beat recordSendResult; externalId is the booking id.
      const id = ctx.db.normalizeId("reservations", args.externalId);
      reservation = id ? await ctx.db.get(id) : null;
    }
    if (!reservation) {
      // A Christmas order's message, or one this app didn't send (e.g. from
      // the phone), which is ignored.
      await applyOrderMessageStatus(ctx, {
        messageId: args.messageId,
        externalId: args.externalId,
        status: next,
        error: args.error,
      });
      return;
    }

    const current = reservation.whatsapp;
    const status: WhatsappStatus = mergeWhatsappStatus(current.status, next);
    if (status === current.status && current.messageId === args.messageId) return;
    if (status === "failed" && current.status !== "failed") {
      await reportAfterCommit(
        ctx,
        whatsappFailed({ booking: reservation._id }, args.error ?? current.error),
      );
    }
    await ctx.db.patch(reservation._id, {
      whatsapp: {
        ...current,
        status,
        messageId: current.messageId ?? args.messageId,
        error: status === "failed" ? (args.error ?? current.error) : current.error,
        updatedAt: Date.now(),
      },
    });
  },
});

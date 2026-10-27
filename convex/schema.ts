import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** The two services a day can be booked for (see `src/lib/booking.ts`). */
export const serviceValidator = v.union(v.literal("lunch"), v.literal("dinner"));

/**
 * Why a service can't be booked online. Each one has its own wording on the
 * booking page (`src/lib/booking-closures.ts`):
 *
 * - `nearly_full`: it might still have room, so customers are sent to
 *   WhatsApp to ask.
 * - `private_event`: the restaurant is booked for an event.
 * - `closed`: the restaurant is closed (holiday, vacation, …).
 */
export const closureReasonValidator = v.union(
  v.literal("nearly_full"),
  v.literal("private_event"),
  v.literal("closed"),
);

/**
 * Delivery state of the WhatsApp confirmation, from YCloud.
 * - queued: saved, the send action hasn't run yet (or is retrying).
 * - accepted/sent/delivered/read/failed: YCloud's message status.
 * - not_configured: no YCLOUD_API_KEY on this deployment, nothing was sent.
 * - skipped: added in /admin without a confirmation, nothing was sent.
 */
export const whatsappStatus = v.union(
  v.literal("queued"),
  v.literal("accepted"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("read"),
  v.literal("failed"),
  v.literal("not_configured"),
  v.literal("skipped"),
);

/**
 * Customers cancel with the link in their WhatsApp confirmation; staff cancel
 * in /admin when a customer asks in the chat.
 */
export const reservationStatusValidator = v.union(v.literal("confirmed"), v.literal("cancelled"));

export default defineSchema({
  /**
   * Services of a specific day that can't be booked online. One row per
   * restaurant and date; a row closing both services closes the whole day.
   */
  bookingClosures: defineTable({
    orgId: v.string(),
    /** `YYYY-MM-DD`, in the restaurant's (Argentina) calendar. */
    date: v.string(),
    services: v.array(serviceValidator),
    reason: closureReasonValidator,
    /** Internal note for the staff; never shown on the booking page. */
    note: v.optional(v.string()),
    /** Clerk user id of whoever created it; informational only. */
    createdBy: v.string(),
  }).index("by_org_and_date", ["orgId", "date"]),

  /**
   * Bookings made on /reserva, confirmed on the spot, and those the staff add
   * in /admin (`reservations.ts`).
   */
  reservations: defineTable({
    /** The restaurant's Clerk organization (`RESTAURANT_ORG_ID`). */
    orgId: v.string(),
    name: v.string(),
    /** WhatsApp number in E.164, e.g. "+5491128845383". */
    phone: v.string(),
    /** Restaurant-local date, `YYYY-MM-DD`. */
    date: v.string(),
    /** Slot start, `HH:MM`. */
    time: v.string(),
    people: v.number(),
    notes: v.optional(v.string()),
    status: reservationStatusValidator,
    /**
     * Clerk user id of the staff member who added it in /admin. Unset for
     * bookings made on /reserva.
     */
    addedBy: v.optional(v.string()),
    /** Clerk user id of the staff member who cancelled it, from /admin. */
    cancelledBy: v.optional(v.string()),
    /** Set when the customer cancelled it with the link in the WhatsApp. */
    cancelledByCustomer: v.optional(v.boolean()),
    cancelledAt: v.optional(v.number()),
    /**
     * Clerk user id of the staff member who last changed it in /admin
     * (`reservations.update`), and when. Set on the booking, not its repeats.
     */
    editedBy: v.optional(v.string()),
    editedAt: v.optional(v.number()),
    /**
     * Ends the "Cancelar reserva" link in this row's WhatsApp confirmation
     * (`lib/cancelLink.ts`). Made when the confirmation is first sent, so
     * bookings that never got one have none.
     */
    cancelToken: v.optional(v.string()),
    /**
     * Set when the same phone, date and time was already booked: the same
     * table submitted again, not a second one. Never exposed to the browser.
     */
    duplicateOf: v.optional(v.id("reservations")),
    whatsapp: v.object({
      status: whatsappStatus,
      /** YCloud message id, used to match status webhooks. */
      messageId: v.optional(v.string()),
      attempts: v.number(),
      /** Last error from YCloud or WhatsApp, for the Convex dashboard. */
      error: v.optional(v.string()),
      updatedAt: v.number(),
    }),
  })
    .index("by_phone", ["phone"])
    .index("by_phone_and_slot", ["phone", "date", "time"])
    .index("by_org_and_date_and_time", ["orgId", "date", "time"])
    .index("by_whatsapp_message", ["whatsapp.messageId"])
    .index("by_cancel_token", ["cancelToken"]),
});

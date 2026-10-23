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
});

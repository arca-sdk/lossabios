import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { restaurantOrgId } from "./auth";
import {
  restaurantNow,
  validateDate,
  validateName,
  validateNotes,
  validatePeople,
  validateTime,
} from "./lib/reservationRules";
import { formatWhatsappNumber, normalizeWhatsappNumber } from "./lib/phone";

/**
 * Abuse limits. Every booking sends a paid WhatsApp message from the
 * restaurant's number, and spam to strangers would hurt the number's quality
 * rating, so creation is capped per phone number and overall.
 */
const MAX_BOOKINGS_PER_PHONE_PER_DAY = 3;
const MAX_BOOKINGS_PER_HOUR = 40;
const HOUR_MS = 60 * 60 * 1000;

/** Shape of `ConvexError.data` thrown by `create`; the form shows `message`. */
export type CreateReservationError = {
  kind: "invalid" | "rate_limited";
  message: string;
  field?: "name" | "phone" | "date" | "time" | "people" | "notes";
};

function reject(error: CreateReservationError): never {
  throw new ConvexError(error);
}

/**
 * Books a table and queues the WhatsApp confirmation.
 *
 * Every submission takes the same path and gets its own row and message, so
 * the response never reveals whether someone already booked that phone, date
 * and time. A repeat is only marked with `duplicateOf`; it also re-sends the
 * confirmation, which is what a customer whose first message failed needs.
 * Accidental double submits don't get here: the button is disabled while the
 * request is pending and Convex runs each client request once.
 */
export const create = mutation({
  args: {
    name: v.string(),
    phone: v.string(),
    date: v.string(),
    time: v.string(),
    people: v.number(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const clock = restaurantNow();
    const name = args.name.replace(/\s+/g, " ").trim();
    const notes = (args.notes ?? "").trim();

    // The staff's closures from /admin; the page hides closed slots, but a
    // stale page or a direct call must not book one.
    const orgId = restaurantOrgId();
    const closure = orgId
      ? await ctx.db
          .query("bookingClosures")
          .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).eq("date", args.date))
          .unique()
      : null;

    const checks: Array<[CreateReservationError["field"], string | undefined]> = [
      ["name", validateName(name)],
      ["date", validateDate(args.date, clock)],
      ["time", validateTime(args.time, args.date, clock, closure ?? undefined)],
      ["people", validatePeople(args.people)],
      ["notes", validateNotes(notes)],
    ];
    for (const [field, message] of checks) {
      if (message) reject({ kind: "invalid", field, message });
    }
    const phoneResult = normalizeWhatsappNumber(args.phone);
    if (!phoneResult.ok) {
      reject({ kind: "invalid", field: "phone", message: phoneResult.error });
    }
    const phone = phoneResult.e164;

    const now = Date.now();
    const recentForPhone = await ctx.db
      .query("reservations")
      .withIndex("by_phone", (q) => q.eq("phone", phone).gt("_creationTime", now - 24 * HOUR_MS))
      .take(MAX_BOOKINGS_PER_PHONE_PER_DAY);
    if (recentForPhone.length >= MAX_BOOKINGS_PER_PHONE_PER_DAY) {
      reject({
        kind: "rate_limited",
        message:
          "Ya hiciste varias reservas hoy con este número. Escribinos por WhatsApp y te ayudamos.",
      });
    }
    const recentOverall = await ctx.db
      .query("reservations")
      .withIndex("by_creation_time", (q) => q.gt("_creationTime", now - HOUR_MS))
      .take(MAX_BOOKINGS_PER_HOUR);
    if (recentOverall.length >= MAX_BOOKINGS_PER_HOUR) {
      reject({
        kind: "rate_limited",
        message:
          "Estamos recibiendo muchas reservas en este momento. Escribinos por WhatsApp y te confirmamos.",
      });
    }

    // After the limits, so a repeat is limited exactly like a new booking.
    const original = await ctx.db
      .query("reservations")
      .withIndex("by_phone_and_slot", (q) =>
        q.eq("phone", phone).eq("date", args.date).eq("time", args.time),
      )
      .filter((q) =>
        q.and(q.eq(q.field("status"), "confirmed"), q.eq(q.field("duplicateOf"), undefined)),
      )
      .first();

    const reservationId = await ctx.db.insert("reservations", {
      name,
      phone,
      date: args.date,
      time: args.time,
      people: args.people,
      notes: notes || undefined,
      status: "confirmed",
      duplicateOf: original?._id,
      whatsapp: { status: "queued", attempts: 0, updatedAt: now },
    });
    await ctx.scheduler.runAfter(0, internal.whatsapp.sendConfirmation, {
      reservationId,
    });

    return { reservationId, phone: formatWhatsappNumber(phone) };
  },
});

/**
 * Live delivery status of this submission's WhatsApp, for the confirmation
 * screen. Returns nothing else: the screen already has what was typed, and
 * the stored booking is only ever sent to the customer's WhatsApp.
 */
export const confirmation = query({
  args: { reservationId: v.id("reservations") },
  handler: async (ctx, { reservationId }) => {
    const reservation = await ctx.db.get(reservationId);
    if (!reservation) return null;
    return { whatsappStatus: reservation.whatsapp.status };
  },
});

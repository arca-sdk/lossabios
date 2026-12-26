import { byOrg, contact, publicOrg, publishedRestaurant } from "./restaurants";
import { availableTimes } from "./lib/restaurant";
import { readiness } from "./lib/restaurantConfig";
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireOrg, requireOrgId, restaurantOrgId } from "./auth";
import { reservationStatusValidator, whatsappStatus } from "./schema";
import {
  BOOKING_NOTES_MAX_LENGTH,
  STAFF_BOOKING_NOTES_MAX_LENGTH,
  restaurantNow,
  validateDate,
  validateName,
  validateNotes,
  validatePeople,
  validateStaffDate,
  validateStaffPeople,
  validateStaffTime,
  validateTime,
} from "./lib/reservationRules";
import { formatWhatsappNumber, normalizeWhatsappNumber } from "./lib/phone";
import { cancelLinkState, isCancelToken } from "./lib/cancelLink";
import { groupRepeats, latestSubmission } from "./lib/repeats";
import { MAX_BOOKINGS_PER_DAY_LIST, takeWholeDays } from "./lib/upcoming";
import { bookingDelivery, isUndelivered, whatsappFailureReason } from "./lib/whatsappStatus";

/**
 * Abuse limits. Every booking sends a paid WhatsApp message from the
 * restaurant's number, and spam to strangers would hurt the number's quality
 * rating, so creation is capped per phone number and overall.
 */
const MAX_BOOKINGS_PER_PHONE_PER_DAY = 3;
const MAX_BOOKINGS_PER_HOUR = 40;
const HOUR_MS = 60 * 60 * 1000;
/** Far more bookings than the 90-day booking window holds without spam. */
const MAX_UPCOMING_BOOKINGS_LIST = 1000;

/**
 * Shape of `ConvexError.data` thrown by `create`, `add` and `update`; the
 * forms show `message`, under `field` when there is one.
 */
export type CreateReservationError = {
  kind: "invalid" | "rate_limited" | "unavailable";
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
    slug: v.optional(v.string()),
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

    // Every booking belongs to the restaurant's organization, like every
    // other row. Without it the admin couldn't list the booking, so refuse
    // rather than save one nobody sees.
    const site = args.slug === undefined ? null : await publishedRestaurant(ctx, { slug: args.slug });
    const orgId = args.slug === undefined ? await restaurantOrgId(ctx) : site?.orgId;
    if (!orgId) {
      if (args.slug !== undefined) reject({ kind: "unavailable", message: "Este restaurante no está disponible." });
      reject({
        kind: "unavailable",
        message:
          "No podemos tomar reservas online en este momento. Escribinos por WhatsApp y te ayudamos.",
      });
    }

    // The staff's closures from /admin; the page hides closed slots, but a
    // stale page or a direct call must not book one.
    const closure = await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).eq("date", args.date))
      .unique();

    const profile = site?.profile;
    const timeError = profile
      ? availableTimes(profile, args.date, clock, closure ?? undefined).includes(args.time)
        ? undefined : "Elegí un horario disponible."
      : validateTime(args.time, args.date, clock, closure ?? undefined);
    const checks: Array<[CreateReservationError["field"], string | undefined]> = [
      ["name", validateName(name)],
      ["date", validateDate(args.date, clock, !profile)],
      ["time", timeError],
      ["people", validatePeople(args.people)],
      ["notes", validateNotes(notes, BOOKING_NOTES_MAX_LENGTH)],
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
      .withIndex("by_org_and_phone", (q) =>
        q.eq("orgId", orgId).eq("phone", phone).gt("_creationTime", now - 24 * HOUR_MS),
      )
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
      .withIndex("by_org", (q) => q.eq("orgId", orgId).gt("_creationTime", now - HOUR_MS))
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
      .withIndex("by_org_phone_and_slot", (q) =>
        q.eq("orgId", orgId).eq("phone", phone).eq("date", args.date).eq("time", args.time),
      )
      .filter((q) =>
        q.and(q.eq(q.field("status"), "confirmed"), q.eq(q.field("duplicateOf"), undefined)),
      )
      .first();

    const send = (await readiness(ctx, orgId)).whatsapp;
    const reservationId = await ctx.db.insert("reservations", {
      orgId,
      name,
      phone,
      date: args.date,
      time: args.time,
      people: args.people,
      notes: notes || undefined,
      status: "confirmed",
      duplicateOf: original?._id,
      whatsapp: { status: send ? "queued" : "not_configured", attempts: 0, updatedAt: now },
    });
    if (send) await ctx.scheduler.runAfter(0, internal.whatsapp.sendConfirmation, {
      reservationId,
    });

    return { reservationId, phone: formatWhatsappNumber(phone) };
  },
});

/** Validate a staff booking's number and check for a second booking at the same slot. */
async function staffBookingPhone(
  ctx: QueryCtx,
  orgId: string,
  { phone, date, time }: { phone?: string; date: string; time: string },
  current?: Doc<"reservations">,
): Promise<string | undefined> {
  // A booking without a number can stay that way. Keep existing numbers required.
  if (!current?.phone && !phone?.trim()) return undefined;
  const result = normalizeWhatsappNumber(phone ?? "");
  if (!result.ok) {
    reject({ kind: "invalid", field: "phone", message: result.error });
  }
  if (current?.phone === result.e164 && current.date === date && current.time === time) {
    return result.e164;
  }

  const existing = await ctx.db
    .query("reservations")
    .withIndex("by_org_phone_and_slot", (q) =>
      q.eq("orgId", orgId).eq("phone", result.e164).eq("date", date).eq("time", time),
    )
    .filter((q) => q.eq(q.field("status"), "confirmed"))
    .first();
  if (existing) {
    reject({
      kind: "invalid",
      field: "phone",
      message: "Este número ya tiene una reserva para ese día y horario.",
    });
  }
  return result.e164;
}

/**
 * A booking the staff take over the phone or WhatsApp and add in /admin. They
 * already talked to the customer, so the online limits don't apply: no
 * closures, no minimum party size, a longer window and no rate limits (see
 * `validateStaffDate`). The WhatsApp confirmation is optional and never
 * repeats the notes, which are for the staff.
 */
export const add = mutation({
  args: {
    name: v.string(),
    phone: v.optional(v.string()),
    date: v.string(),
    time: v.string(),
    people: v.number(),
    notes: v.optional(v.string()),
    sendConfirmation: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { orgId, userId } = await requireOrg(ctx);
    const clock = restaurantNow();
    const name = args.name.replace(/\s+/g, " ").trim();
    const notes = (args.notes ?? "").trim();

    const checks: Array<[CreateReservationError["field"], string | undefined]> = [
      ["name", validateName(name)],
      ["date", validateStaffDate(args.date, clock, orgId === (await restaurantOrgId(ctx)))],
      ["time", validateStaffTime(args.time)],
      ["people", validateStaffPeople(args.people)],
      ["notes", validateNotes(notes, STAFF_BOOKING_NOTES_MAX_LENGTH)],
    ];
    for (const [field, message] of checks) {
      if (message) reject({ kind: "invalid", field, message });
    }
    const phone = await staffBookingPhone(ctx, orgId, args);
    const sendConfirmation = Boolean(phone) && args.sendConfirmation;

    if (
      sendConfirmation &&
      (!(await readiness(ctx, orgId)).whatsapp ||
        (orgId !== (await restaurantOrgId(ctx)) && !(await byOrg(ctx, orgId))))
    ) {
      reject({ kind: "invalid", message: "Este restaurante no tiene WhatsApp automático." });
    }
    const reservationId = await ctx.db.insert("reservations", {
      orgId,
      name,
      phone,
      date: args.date,
      time: args.time,
      people: args.people,
      notes: notes || undefined,
      status: "confirmed",
      addedBy: userId,
      whatsapp: {
        status: sendConfirmation ? "queued" : "skipped",
        attempts: 0,
        updatedAt: Date.now(),
      },
    });
    if (sendConfirmation) {
      await ctx.scheduler.runAfter(0, internal.whatsapp.sendConfirmation, {
        reservationId,
      });
    }
    return { reservationId };
  },
});

/**
 * Live delivery status of this submission's WhatsApp, for the confirmation
 * screen. Keep the booking details and raw delivery errors private.
 */
export const confirmation = query({
  args: { reservationId: v.id("reservations"), slug: v.optional(v.string()) },
  handler: async (ctx, { reservationId, slug }) => {
    const reservation = await ctx.db.get(reservationId);
    if (!reservation || reservation.orgId !== await publicOrg(ctx, slug)) return null;
    return {
      whatsappStatus: reservation.whatsapp.status,
      whatsappFailureReason: whatsappFailureReason(reservation.whatsapp),
    };
  },
});

/**
 * What the admin shows of each row, with repeat submissions grouped under the
 * booking they repeat, so each table appears once.
 */
function adminBookings(rows: Doc<"reservations">[]) {
  return groupRepeats(
    rows.map((row) => ({
      _id: row._id,
      _creationTime: row._creationTime,
      duplicateOf: row.duplicateOf,
      name: row.name,
      phone: row.phone,
      date: row.date,
      time: row.time,
      people: row.people,
      notes: row.notes,
      status: row.status,
      cancelledByCustomer: row.cancelledByCustomer === true,
      cancelledAt: row.cancelledAt,
      addedByStaff: row.addedBy !== undefined,
      editedAt: row.editedAt,
      whatsappStatus: row.whatsapp.status,
      whatsappError: row.whatsapp.error,
      confirmationResolvedAt: row.confirmationResolution?.status === row.whatsapp.status
        ? row.confirmationResolution.at
        : undefined,
    })),
  );
}

/**
 * The staff's view of one day (`YYYY-MM-DD`), by time. `truncated` means rows
 * past the limit were left out (only spam gets there), so the admin can say
 * the list and its totals are incomplete.
 */
export const listForDay = query({
  args: { date: v.string() },
  handler: async (ctx, { date }) => {
    const orgId = await requireOrgId(ctx);
    const rows = await ctx.db
      .query("reservations")
      .withIndex("by_org_and_date_and_time", (q) => q.eq("orgId", orgId).eq("date", date))
      .take(MAX_BOOKINGS_PER_DAY_LIST + 1);
    const truncated = rows.length > MAX_BOOKINGS_PER_DAY_LIST;
    return { bookings: adminBookings(rows.slice(0, MAX_BOOKINGS_PER_DAY_LIST)), truncated };
  },
});

/**
 * Every booking from `from` (`YYYY-MM-DD`, the restaurant's today) onwards,
 * by date and time, so the admin shows everything ahead at once. Cancelled
 * bookings are included, like in `listForDay`. Past the limit, the latest
 * days are left out whole and `missingFrom` is the first of them, so every
 * day listed is complete.
 */
export const listUpcoming = query({
  args: { from: v.string() },
  handler: async (ctx, { from }) => {
    const orgId = await requireOrgId(ctx);
    const rows = await ctx.db
      .query("reservations")
      .withIndex("by_org_and_date_and_time", (q) => q.eq("orgId", orgId).gte("date", from))
      .take(MAX_UPCOMING_BOOKINGS_LIST + 1);
    const listed = takeWholeDays(rows, MAX_UPCOMING_BOOKINGS_LIST);
    return { bookings: adminBookings(listed.rows), missingFrom: listed.missingFrom };
  },
});

/**
 * The booking `id` of `orgId` and the repeat submissions grouped under it,
 * which are the same table. A repeat's id stands for its whole booking, so
 * the submissions of a table never end up with different statuses. Someone
 * else's row reads as missing, not as forbidden.
 */
async function bookingWithRepeats(
  ctx: QueryCtx,
  id: Id<"reservations">,
  orgId: string,
): Promise<Doc<"reservations">[]> {
  const row = await ctx.db.get(id);
  if (!row || row.orgId !== orgId) throw new Error("Esa reserva ya no existe.");
  const reservation = row.duplicateOf ? ((await ctx.db.get(row.duplicateOf)) ?? row) : row;
  if (reservation.orgId !== orgId) {
    throw new Error("Esa reserva ya no existe.");
  }
  if (!reservation.phone) return [reservation];
  const repeats = await ctx.db
    .query("reservations")
    .withIndex("by_org_phone_and_slot", (q) =>
      q.eq("orgId", orgId)
        .eq("phone", reservation.phone)
        .eq("date", reservation.date)
        .eq("time", reservation.time),
    )
    .filter((q) => q.eq(q.field("duplicateOf"), reservation._id))
    .collect();
  return [reservation, ...repeats];
}

/**
 * Resolve the alert for the submission the staff member saw. A delayed click
 * mustn't clear a newer failure, or override a successful delivery.
 */
export const setConfirmationResolved = mutation({
  args: { id: v.id("reservations"), expectedStatus: whatsappStatus, resolved: v.boolean() },
  handler: async (ctx, { id, expectedStatus, resolved }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const [booking] = adminBookings(await bookingWithRepeats(ctx, id, orgId));
    const { latest, status } = bookingDelivery(booking);
    if (
      booking.status !== "confirmed" ||
      latest._id !== id ||
      latest.whatsappStatus !== expectedStatus ||
      !isUndelivered(expectedStatus) ||
      !isUndelivered(status)
    ) {
      throw new ConvexError("La confirmación cambió. Revisá la reserva antes de continuar.");
    }
    if ((latest.confirmationResolvedAt !== undefined) === resolved) return;
    await ctx.db.patch("reservations", id, {
      confirmationResolution: resolved ? { by: userId, at: Date.now(), status: expectedStatus } : undefined,
    });
  },
});

/**
 * Cancels a booking (or restores one cancelled by mistake), with its repeat
 * submissions. The customer isn't notified; the staff answer in the WhatsApp
 * chat where they asked.
 */
export const setStatus = mutation({
  args: { id: v.id("reservations"), status: reservationStatusValidator },
  handler: async (ctx, { id, status }) => {
    const { orgId, userId } = await requireOrg(ctx);
    const rows = await bookingWithRepeats(ctx, id, orgId);
    const change =
      status === "cancelled"
        ? { status, cancelledBy: userId, cancelledByCustomer: undefined, cancelledAt: Date.now() }
        : {
            status,
            cancelledBy: undefined,
            cancelledByCustomer: undefined,
            cancelledAt: undefined,
          };
    for (const row of rows) {
      await ctx.db.patch(row._id, change);
    }
  },
});

/**
 * Changes a booking from /admin: the staff fix a detail, or move it when the
 * customer asks in the chat. The staff rules of `add` apply, but only a new
 * date or time is checked against the clock, so a booking whose time has
 * passed can still be corrected.
 *
 * Its repeat submissions move with it to the new number, date and time,
 * since they are the same table. The name, party size and notes go on the
 * latest submission, the one /admin shows and counts; the earlier ones keep
 * what the customer sent. The customer isn't notified; /admin offers the
 * chat when available. Returns the number in E.164 if present.
 */
export const update = mutation({
  args: {
    id: v.id("reservations"),
    name: v.string(),
    phone: v.string(),
    date: v.string(),
    time: v.string(),
    people: v.number(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { orgId, userId } = await requireOrg(ctx);
    const [reservation, ...repeats] = await bookingWithRepeats(ctx, args.id, orgId);
    if (reservation.status !== "confirmed") {
      reject({
        kind: "invalid",
        message: "Esta reserva está cancelada. Restaurala antes de modificarla.",
      });
    }
    const clock = restaurantNow();
    const name = args.name.replace(/\s+/g, " ").trim();
    const notes = (args.notes ?? "").trim();
    const slotChanged = args.date !== reservation.date || args.time !== reservation.time;

    const checks: Array<[CreateReservationError["field"], string | undefined]> = [
      ["name", validateName(name)],
      ["date", slotChanged ? validateStaffDate(args.date, clock, orgId === (await restaurantOrgId(ctx))) : undefined],
      ["time", slotChanged ? validateStaffTime(args.time) : undefined],
      ["people", validateStaffPeople(args.people)],
      ["notes", validateNotes(notes, STAFF_BOOKING_NOTES_MAX_LENGTH)],
    ];
    for (const [field, message] of checks) {
      if (message) reject({ kind: "invalid", field, message });
    }
    const phone = await staffBookingPhone(ctx, orgId, args, reservation);

    const latest = latestSubmission({ ...reservation, repeats });
    for (const row of [reservation, ...repeats]) {
      await ctx.db.patch(row._id, {
        phone,
        date: args.date,
        time: args.time,
        ...(row._id === latest._id
          ? {
              name,
              people: args.people,
              notes: notes || undefined,
              ...(notes !== (row.notes ?? "") ? { notesEditedByStaff: true } : {}),
            }
          : {}),
        ...(row._id === reservation._id ? { editedBy: userId, editedAt: Date.now() } : {}),
      });
    }
    return { phone };
  },
});

/**
 * Deletes a cancelled booking and its repeat submissions for good, so it no
 * longer shows in /admin (a test, or one added by mistake). Only cancelled
 * ones: cancelling first, which can be undone, keeps a slip from deleting a
 * live booking. A confirmation still being sent finds nothing and stops.
 */
export const remove = mutation({
  args: { id: v.id("reservations") },
  handler: async (ctx, { id }) => {
    const { orgId } = await requireOrg(ctx);
    const rows = await bookingWithRepeats(ctx, id, orgId);
    if (rows.some((row) => row.status !== "cancelled")) {
      throw new Error("Cancelá la reserva antes de eliminarla.");
    }
    for (const row of rows) {
      await ctx.db.delete(row._id);
    }
  },
});

/** The booking whose WhatsApp confirmation carried `token`, if any. */
async function rowForCancelToken(ctx: QueryCtx, token: string) {
  if (!isCancelToken(token)) return null;
  return await ctx.db
    .query("reservations")
    .withIndex("by_cancel_token", (q) => q.eq("cancelToken", token))
    .unique();
}

/**
 * The cancel page (`/reserva/cancelar/$token`): what the confirmation with
 * this link said, and whether it can still be cancelled. Never the notes,
 * which on bookings the staff added are theirs. Null for an unknown link,
 * including one whose booking the staff deleted.
 */
export const cancelLink = query({
  args: { token: v.string(), domain: v.optional(v.string()) },
  handler: async (ctx, { token, domain }) => {
    const row = await rowForCancelToken(ctx, token);
    if (!row) return null;
    const restaurant = await contact(ctx, row.orgId);
    if (restaurant === undefined || (domain !== undefined && restaurant?.domain !== domain)) return null;
    return {
      name: row.name,
      date: row.date,
      time: row.time,
      people: row.people,
      state: cancelLinkState(row, restaurantNow().date),
      restaurant,
    };
  },
});

/**
 * Cancels the booking from the link in its WhatsApp confirmation, with its
 * repeat submissions: they are the same table, whichever message the link
 * came from. Staff see it in /admin as cancelled by the customer, and can
 * restore it. Cancelling twice is fine.
 */
export const cancelWithLink = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const row = await rowForCancelToken(ctx, token);
    if (!row) {
      throw new ConvexError({ message: "Este link no corresponde a ninguna reserva." });
    }
    const rows = await bookingWithRepeats(ctx, row._id, row.orgId);
    if (rows.every((r) => r.status === "cancelled")) return;
    if (cancelLinkState(rows[0], restaurantNow().date) === "past") {
      throw new ConvexError({ message: "Esta reserva ya pasó." });
    }
    const cancelledAt = Date.now();
    for (const r of rows) {
      await ctx.db.patch(r._id, {
        status: "cancelled",
        cancelledBy: undefined,
        cancelledByCustomer: true,
        cancelledAt,
      });
    }
  },
});

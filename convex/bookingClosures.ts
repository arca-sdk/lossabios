import { publicOrg } from "./restaurants";
import { v } from "convex/values";
import { requireOrg, requireOrgId, restaurantOrgId } from "./auth";
import { MAX_CLOSURE_DAYS, closableDays, daysInSpan } from "../src/lib/booking-closures";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { closureReasonValidator, serviceValidator } from "./schema";

/** More rows than the booking window (90 days) can ever hold. */
const MAX_UPCOMING = 200;
const MAX_NOTE_LENGTH = 200;
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** `YYYY-MM-DD` naming a day that exists (no 2026-02-30). */
function isCalendarDate(date: string) {
  if (!ISO_DATE.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day;
}

/**
 * Closures from `from` (`YYYY-MM-DD`, the visitor's today) onwards, for the
 * booking page. Public: only what the page needs, never the internal note
 * or who created it.
 */
export const listUpcoming = query({
  args: { from: v.string(), slug: v.optional(v.string()) },
  handler: async (ctx, { from, slug }) => {
    const orgId = await publicOrg(ctx, slug);
    if (!orgId) return [];
    const rows = await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from))
      .take(MAX_UPCOMING);
    return rows.map(({ date, services, reason }) => ({ date, services, reason }));
  },
});

/**
 * The staff's view of the same closures, note included: in Cierres, and the
 * private events among the upcoming bookings.
 */
export const list = query({
  args: { from: v.string() },
  handler: async (ctx, { from }) => {
    const orgId = await requireOrgId(ctx);
    return await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from))
      .take(MAX_UPCOMING);
  },
});

/**
 * The closure of `date`, if it has one, past days included: the staff's day
 * view of the bookings shows its private event.
 */
export const forDay = query({
  args: { date: v.string() },
  handler: async (ctx, { date }) => {
    const orgId = await requireOrgId(ctx);
    return await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).eq("date", date))
      .unique();
  },
});

/**
 * Checks `from` to `to` names real days, in order, and no more than one
 * save may close at once.
 */
function checkSpan(from: string, to: string) {
  if (!isCalendarDate(from) || !isCalendarDate(to) || to < from) {
    throw new Error("Fechas inválidas.");
  }
  if (daysInSpan(from, to) > MAX_CLOSURE_DAYS) {
    throw new Error(`Se pueden cerrar hasta ${MAX_CLOSURE_DAYS} días de una vez.`);
  }
}

/** The closures from `from` to `to`, both included (a checked span). */
function closuresBetween({ db }: QueryCtx, orgId: string, from: string, to: string) {
  return db
    .query("bookingClosures")
    .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from).lte("date", to))
    .take(MAX_CLOSURE_DAYS);
}

/**
 * Closes `services` on every day from `from` to `to` (both included; one
 * day is `from === to`). Only Los Sabios skips Tuesdays. Each day gets its
 * own closure, replacing whatever it had, so a date never has two
 * conflicting ones.
 */
export const save = mutation({
  args: {
    from: v.string(),
    to: v.string(),
    services: v.array(serviceValidator),
    reason: closureReasonValidator,
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { orgId, userId } = await requireOrg(ctx);

    checkSpan(args.from, args.to);
    const days = closableDays(args.from, args.to, orgId === (await restaurantOrgId(ctx)));
    if (days.length === 0) {
      throw new Error("Esos días el restaurante ya está cerrado.");
    }
    const services = [...new Set(args.services)];
    if (services.length === 0) {
      throw new Error("Elegí al menos un servicio.");
    }
    const note = args.note?.trim() || undefined;
    if (note && note.length > MAX_NOTE_LENGTH) {
      throw new Error(`La nota puede tener hasta ${MAX_NOTE_LENGTH} caracteres.`);
    }

    const existing = new Map(
      (await closuresBetween(ctx, orgId, args.from, args.to)).map((c) => [c.date, c]),
    );
    for (const date of days) {
      const closure = existing.get(date);
      if (closure) {
        await ctx.db.patch(closure._id, { services, reason: args.reason, note });
      } else {
        await ctx.db.insert("bookingClosures", {
          orgId,
          date,
          services,
          reason: args.reason,
          note,
          createdBy: userId,
        });
      }
    }
  },
});

/**
 * Reopens online booking from `from` to `to`, both included: removes their
 * closures. Days already without one stay as they are.
 */
export const remove = mutation({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, { from, to }) => {
    const orgId = await requireOrgId(ctx);
    checkSpan(from, to);
    for (const closure of await closuresBetween(ctx, orgId, from, to)) {
      await ctx.db.delete(closure._id);
    }
  },
});

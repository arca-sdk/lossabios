import { v } from "convex/values";
import { requireOrg, requireOrgId } from "./auth";
import { mutation, query } from "./_generated/server";
import { closureReasonValidator, serviceValidator } from "./schema";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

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
 * The organization whose closures the public booking page shows. Visitors
 * aren't signed in, so there is no token to take it from; it is set on each
 * deployment instead (the Clerk development and production instances give
 * the restaurant different ids):
 *
 *   npx convex env set RESTAURANT_ORG_ID org_...
 */
function restaurantOrgId(): string | undefined {
  return process.env.RESTAURANT_ORG_ID || undefined;
}

/**
 * Closures from `from` (`YYYY-MM-DD`, the visitor's today) onwards, for the
 * booking page. Public: only what the page needs, never the internal note
 * or who created it.
 */
export const listUpcoming = query({
  args: { from: v.string() },
  handler: async (ctx, { from }) => {
    const orgId = restaurantOrgId();
    if (!orgId) return [];
    const rows = await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from))
      .take(MAX_UPCOMING);
    return rows.map(({ date, services, reason }) => ({ date, services, reason }));
  },
});

/**
 * The staff's view of the same closures, note included, plus whether they
 * are the ones the booking page shows: a session in an organization other
 * than `RESTAURANT_ORG_ID` edits closures nobody sees.
 */
export const list = query({
  args: { from: v.string() },
  handler: async (ctx, { from }) => {
    const orgId = await requireOrgId(ctx);
    const closures = await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from))
      .take(MAX_UPCOMING);
    return { closures, shownOnSite: orgId === restaurantOrgId() };
  },
});

/**
 * Closes `services` on `date`, replacing whatever closure the date already
 * had, so a date never has two conflicting ones.
 */
export const save = mutation({
  args: {
    date: v.string(),
    services: v.array(serviceValidator),
    reason: closureReasonValidator,
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { orgId, userId } = await requireOrg(ctx);

    if (!isCalendarDate(args.date)) {
      throw new Error("Fecha inválida.");
    }
    const services = [...new Set(args.services)];
    if (services.length === 0) {
      throw new Error("Elegí al menos un servicio.");
    }
    const note = args.note?.trim() || undefined;
    if (note && note.length > MAX_NOTE_LENGTH) {
      throw new Error(`La nota puede tener hasta ${MAX_NOTE_LENGTH} caracteres.`);
    }

    const existing = await ctx.db
      .query("bookingClosures")
      .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).eq("date", args.date))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { services, reason: args.reason, note });
      return existing._id;
    }
    return await ctx.db.insert("bookingClosures", {
      orgId,
      date: args.date,
      services,
      reason: args.reason,
      note,
      createdBy: userId,
    });
  },
});

/** Reopens online booking for the closure's date. */
export const remove = mutation({
  args: { id: v.id("bookingClosures") },
  handler: async (ctx, { id }) => {
    const orgId = await requireOrgId(ctx);
    const closure = await ctx.db.get(id);
    // Someone else's row reads as missing, not as forbidden.
    if (!closure || closure.orgId !== orgId) {
      throw new Error("Ese cierre ya no existe.");
    }
    await ctx.db.delete(id);
  },
});

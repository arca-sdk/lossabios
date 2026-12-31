import { publicOrg } from "./restaurants";
import { ConvexError, v } from "convex/values";
import { requireOrg, requireOrgId, restaurantOrgId } from "./auth";
import {
  MAX_CLOSURE_DAYS,
  closableDays,
  continuesClosure,
  daysInSpan,
  groupClosures,
  sameClosure,
  sharedClosure,
  type BookingClosure,
} from "../src/lib/booking-closures";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { closureReasonValidator, serviceValidator } from "./schema";
import { MAX_UPCOMING_CLOSURES } from "./lib/upcoming";
import { publicClosures } from "./lib/siteContent";
import { deleteNotice, linkedNotices, markClosureChanged } from "./lib/closureNotices";
import { restaurantNow } from "./lib/reservationRules";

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
  handler: async (ctx, { from, slug }): Promise<BookingClosure[]> => {
    const orgId = await publicOrg(ctx, slug);
    if (!orgId) return [];
    if (slug !== undefined) return publicClosures(ctx, orgId, from);

    // Los Sabios shows the full period in Reservas. Read enough to finish
    // the last group, then return only upcoming slots and public dates.
    const rows = await upcomingWithStart(ctx, orgId, from, true, MAX_UPCOMING_CLOSURES + MAX_CLOSURE_DAYS - 1);
    return groupClosures(rows).flatMap((group) => {
      const range = group.length > 1
        ? { from: group[0].date, to: group[group.length - 1].date }
        : undefined;
      return group.filter((day) => day.date >= from)
        .map(({ date, services, reason }) => ({ date, services, reason, range }));
    }).slice(0, MAX_UPCOMING_CLOSURES);
  },
});

/**
 * The 90-day groups start at the first matching day in a sequence. Walk
 * back to that day so advancing the calendar never shifts the boundaries.
 */
async function groupThrough(ctx: QueryCtx, day: Doc<"bookingClosures">, primary: boolean) {
  const days = [day];
  const earlier = ctx.db.query("bookingClosures")
    .withIndex("by_org_and_date", (q) => q.eq("orgId", day.orgId).lt("date", day.date))
    .order("desc");
  for await (const previous of earlier) {
    if (!continuesClosure(previous, days[days.length - 1], primary)) break;
    days.push(previous);
  }
  const groups = groupClosures(days.reverse(), primary);
  return groups[groups.length - 1];
}

/** Include the original start of an ongoing closure without using up the upcoming quota. */
async function upcomingWithStart(ctx: QueryCtx, orgId: string, from: string, primary: boolean, limit: number) {
  const upcoming = await ctx.db.query("bookingClosures")
    .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from))
    .take(limit);
  if (!upcoming.length) return upcoming;
  const current = await groupThrough(ctx, upcoming[0], primary);
  return [...current, ...upcoming.slice(1)];
}

/** Staff need the whole range for editing and drafting notices. */
export const list = query({
  args: { from: v.string() },
  handler: async (ctx, { from }) => {
    const orgId = await requireOrgId(ctx);
    const primary = orgId === (await restaurantOrgId(ctx));
    return upcomingWithStart(ctx, orgId, from, primary, MAX_UPCOMING_CLOSURES);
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
export function checkSpan(from: string, to: string) {
  if (!isCalendarDate(from) || !isCalendarDate(to) || to < from) {
    throw new ConvexError("Fechas inválidas.");
  }
  if (daysInSpan(from, to) > MAX_CLOSURE_DAYS) {
    throw new ConvexError(`Se pueden cerrar hasta ${MAX_CLOSURE_DAYS} días de una vez.`);
  }
}

/** The closures from `from` to `to`, both included (a checked span). */
export function closuresBetween({ db }: QueryCtx, orgId: string, from: string, to: string) {
  return db
    .query("bookingClosures")
    .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from).lte("date", to))
    .take(MAX_CLOSURE_DAYS);
}

/** A stale selection can start partway through a completed group hidden from staff. */
export async function includesFinishedClosure(
  ctx: QueryCtx, rows: Doc<"bookingClosures">[], today: string, primary: boolean,
) {
  if (!rows.length || rows[0].date >= today) return false;
  const upcoming = rows.find((row) => row.date >= today);
  if (!upcoming) return true;
  const current = await groupThrough(ctx, upcoming, primary);
  return rows[0].date < current[0].date;
}

async function checkPastClosures(ctx: QueryCtx, rows: Doc<"bookingClosures">[], today: string, primary: boolean) {
  if (await includesFinishedClosure(ctx, rows, today, primary)) {
    throw new ConvexError("Hay otro cierre que ya terminó en esas fechas. Revisá la fecha de inicio.");
  }
}

/**
 * Closes `services` on every day from `from` to `to` (both included; one
 * day is `from === to`). Store both endpoints even when the restaurant
 * is normally closed. A date never has two conflicting closures.
 */
export const save = mutation({
  args: {
    from: v.string(),
    to: v.string(),
    services: v.array(serviceValidator),
    reason: closureReasonValidator,
    note: v.optional(v.string()),
    // An explicit date change replaces the original selection in one transaction.
    replace: v.optional(v.object({
      from: v.string(),
      to: v.string(),
      reason: closureReasonValidator,
      services: v.array(serviceValidator),
      note: v.optional(v.string()),
      noticeId: v.optional(v.id("notices")),
    })),
  },
  handler: async (ctx, args) => {
    const { orgId, userId } = await requireOrg(ctx);

    checkSpan(args.from, args.to);
    const primary = orgId === (await restaurantOrgId(ctx));
    const today = restaurantNow().date;
    if (args.to < today) {
      throw new ConvexError("Elegí un cierre que incluya hoy o algún día futuro.");
    }
    const services = [...new Set(args.services)];
    if (services.length === 0) {
      throw new Error("Elegí al menos un servicio.");
    }
    const note = args.note?.trim() || undefined;
    if (note && note.length > MAX_NOTE_LENGTH) {
      throw new Error(`La nota puede tener hasta ${MAX_NOTE_LENGTH} caracteres.`);
    }

    const rows = await closuresBetween(ctx, orgId, args.from, args.to);
    const existing = new Map(rows.map((c) => [c.date, c]));
    const days = closableDays(args.from, args.to, primary, existing);
    const { replace } = args;
    let affected = rows.filter((day) =>
      !sameClosure(day, { ...day, services, reason: args.reason }),
    );
    if (replace) {
      checkSpan(replace.from, replace.to);
      const original = await closuresBetween(ctx, orgId, replace.from, replace.to);
      const previous = sharedClosure(replace.from, replace.to, original, primary);
      if (
        !previous ||
        !sameClosure(previous, { ...replace, date: replace.from }) ||
        original[original.length - 1].date < today
      ) {
        throw new ConvexError("El cierre cambió. Volvé a elegirlo antes de moverlo.");
      }
      if (days.some((date) => existing.has(date) && (date < replace.from || date > replace.to))) {
        throw new ConvexError("Ya hay otro cierre en esas fechas. Elegí otras fechas para moverlo.");
      }
      await checkPastClosures(ctx, original, today, primary);
      affected = original;
      for (const day of original) {
        if (!days.includes(day.date)) await ctx.db.delete(day._id);
      }
    } else {
      await checkPastClosures(ctx, rows, today, primary);
    }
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
          noticeId: replace?.noticeId,
          createdBy: userId,
        });
      }
    }
    const linked = await linkedNotices(ctx, orgId, affected);
    for (const notice of linked.values()) await markClosureChanged(ctx, notice);
    return { review: [...linked.keys()] };
  },
});

/**
 * Reopens online booking from `from` to `to`, both included: removes their
 * closures. Days already without one stay as they are.
 */
export const remove = mutation({
  args: {
    from: v.string(),
    to: v.string(),
    notices: v.optional(v.object({
      ids: v.array(v.id("notices")),
      action: v.union(v.literal("keep"), v.literal("remove")),
    })),
  },
  handler: async (ctx, { from, to, notices }) => {
    const orgId = await requireOrgId(ctx);
    checkSpan(from, to);
    const days = await closuresBetween(ctx, orgId, from, to);
    const today = restaurantNow().date;
    if (from < today) await checkPastClosures(ctx, days, today, orgId === (await restaurantOrgId(ctx)));
    const linked = await linkedNotices(ctx, orgId, days);
    // Never remove an announcement the staff didn't see in the confirmation.
    const confirmed = new Set(notices?.ids);
    if (confirmed.size !== linked.size || [...linked.keys()].some((id) => !confirmed.has(id))) {
      throw new ConvexError("Los avisos vinculados cambiaron. Revisalos y volvé a intentar.");
    }
    for (const notice of linked.values()) {
      if (notices?.action === "remove") await deleteNotice(ctx, orgId, notice._id);
      else await markClosureChanged(ctx, notice);
    }
    for (const closure of days) {
      await ctx.db.delete(closure._id);
    }
  },
});

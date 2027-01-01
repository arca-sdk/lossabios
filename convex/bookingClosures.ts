import { publicOrg } from "./restaurants";
import { ConvexError, v } from "convex/values";
import { requireOrg, requireOrgId, restaurantOrgId } from "./auth";
import {
  MAX_CLOSURE_DAYS,
  backdatedExtension,
  closableDays,
  closureAcrossDayOff,
  closureForEdit,
  continuesClosure,
  daysInSpan,
  groupClosures,
  isOpenWeekday,
  sameClosure,
  type BookingClosure,
} from "../src/lib/booking-closures";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { closureReasonValidator, serviceValidator } from "./schema";
import { MAX_UPCOMING_CLOSURES } from "./lib/upcoming";
import { activeClosures, publicClosures } from "./lib/siteContent";
import { deleteNotice, linkedNotices, markClosureChanged } from "./lib/closureNotices";
import { addDays, formatShortDate, restaurantNow } from "./lib/reservationRules";

const MAX_NOTE_LENGTH = 200;
const HISTORY_PAGE_DAYS = 20;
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

function closuresBefore(ctx: QueryCtx, orgId: string, before: string) {
  return activeClosures(ctx, orgId, (q) => q.lt("date", before)).order("desc");
}

/**
 * The 90-day groups start at the first matching day in a sequence. Walk
 * back to that day so advancing the calendar never shifts the boundaries.
 */
async function groupThrough(ctx: QueryCtx, day: Doc<"bookingClosures">, primary: boolean) {
  const days = [day];
  for await (const previous of closuresBefore(ctx, day.orgId, day.date)) {
    if (!continuesClosure(previous, days[days.length - 1], primary)) break;
    days.push(previous);
  }
  const groups = groupClosures(days.reverse(), primary);
  return groups[groups.length - 1];
}

/** Anchor the first group without using up the quota for the requested dates. */
async function withGroupStart(ctx: QueryCtx, rows: Doc<"bookingClosures">[], primary: boolean) {
  if (!rows.length) return rows;
  const current = await groupThrough(ctx, rows[0], primary);
  return [...current, ...rows.slice(1)];
}

async function upcomingWithStart(ctx: QueryCtx, orgId: string, from: string, primary: boolean, limit: number) {
  const upcoming = await activeClosures(ctx, orgId, (q) => q.gte("date", from)).take(limit);
  return withGroupStart(ctx, upcoming, primary);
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

/** The range picker needs every saved day that could be part of a backdated edit. */
export const recent = query({
  args: { before: v.string() },
  handler: async (ctx, { before }) => {
    const orgId = await requireOrgId(ctx);
    const earliest = addDays(before, 1 - MAX_CLOSURE_DAYS);
    const rows = await activeClosures(ctx, orgId, (q) => q.gte("date", earliest).lt("date", before))
      .take(MAX_CLOSURE_DAYS - 1);
    if (!rows.length) return rows;
    return withGroupStart(ctx, rows, orgId === (await restaurantOrgId(ctx)));
  },
});

function historyEntry(first: Doc<"bookingClosures">, to: string) {
  const { _id, date, reason, services, note, deleted } = first;
  return { id: _id, from: date, to, reason, services, note, deletedAt: deleted?.at };
}

/** Page backwards from the start of the ongoing closure, or today if there isn't one. */
export const history = query({
  args: { before: v.string() },
  handler: async (ctx, { before }) => {
    const orgId = await requireOrgId(ctx);
    const rows = await closuresBefore(ctx, orgId, before).take(HISTORY_PAGE_DAYS);
    if (!rows.length) return { entries: [], nextBefore: null };
    const primary = orgId === (await restaurantOrgId(ctx));
    // Complete the oldest group before choosing the next page boundary.
    const days = await withGroupStart(ctx, rows.reverse(), primary);
    const entries = groupClosures(days, primary).reverse().map((run) =>
      historyEntry(run[0], run[run.length - 1].date),
    );
    const oldest = days[0].date;
    const hasMore = rows.length === HISTORY_PAGE_DAYS && (await closuresBefore(ctx, orgId, oldest).first()) !== null;
    return { entries, nextBefore: hasMore ? oldest : null };
  },
});

/** A deleted range has one listing even when its dates have since been reused. */
export const trash = query({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const orgId = await requireOrgId(ctx);
    const { page, isDone, continueCursor } = await ctx.db.query("bookingClosures")
      .withIndex("by_org_deleted_end", (q) => q.eq("orgId", orgId).gt("deleted.through", undefined))
      .order("desc")
      .paginate({ cursor, numItems: HISTORY_PAGE_DAYS });
    return {
      entries: page.map((day) => historyEntry(day, day.deleted!.through!)),
      nextBefore: isDone ? null : continueCursor,
    };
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
    return activeClosures(ctx, orgId, (q) => q.eq("date", date)).unique();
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
export function closuresBetween(ctx: QueryCtx, orgId: string, from: string, to: string) {
  return activeClosures(ctx, orgId, (q) => q.gte("date", from).lte("date", to))
    .take(MAX_CLOSURE_DAYS + 2);
}

/** Only the whole, still-finished group the staff confirmed can go to the trash. */
export const softDelete = mutation({
  args: { id: v.id("bookingClosures"), from: v.string(), to: v.string() },
  handler: async (ctx, { id, from, to }) => {
    const { orgId, userId } = await requireOrg(ctx);
    checkSpan(from, to);
    if (to >= restaurantNow().date) {
      throw new ConvexError("Solo podés eliminar cierres que ya terminaron.");
    }
    const primary = orgId === (await restaurantOrgId(ctx));
    // Check both boundaries, including a continuation across an unsaved Tuesday.
    const nearby = await closuresBetween(ctx, orgId, from, addDays(to, 2));
    const [run] = groupClosures(await withGroupStart(ctx, nearby, primary), primary);
    if (!run || run[0]._id !== id || run[0].date !== from || run[run.length - 1].date !== to) {
      throw new ConvexError("El cierre cambió o ya no está en el historial. Volvé a revisarlo.");
    }
    const deletion = { at: Date.now(), by: userId, groupId: id };
    for (const day of run) {
      await ctx.db.patch(day._id, { deleted: day._id === id ? { ...deletion, through: to } : deletion });
    }
  },
});

/** Restore the original rows together without replacing a newer closure. */
export const restore = mutation({
  args: { id: v.id("bookingClosures"), deletedAt: v.number() },
  handler: async (ctx, { id, deletedAt }) => {
    const orgId = await requireOrgId(ctx);
    const first = await ctx.db.get(id);
    if (!first || first.orgId !== orgId || !first.deleted?.through || first.deleted.at !== deletedAt) {
      throw new ConvexError("El cierre ya no está en la papelera. Volvé a revisarla.");
    }
    const to = first.deleted.through;
    const today = restaurantNow().date;
    if (to >= today || (await closuresBetween(ctx, orgId, first.date, to)).length) {
      throw new ConvexError("Ya hay otro cierre en esas fechas. No se pudo restaurar.");
    }
    const primary = orgId === (await restaurantOrgId(ctx));
    const [before] = await upcomingWithStart(ctx, orgId, today, primary, 1);
    const days = await ctx.db.query("bookingClosures")
      .withIndex("by_org_deletion_date", (q) => q.eq("orgId", orgId).eq("deleted.groupId", id))
      .take(MAX_CLOSURE_DAYS);
    for (const day of days) await ctx.db.patch(day._id, { deleted: undefined });

    // Restoring earlier days can shift a later 90-day boundary even without overlap.
    const [after] = await upcomingWithStart(ctx, orgId, today, primary, 1);
    if (after && (after.date <= to || after.date !== before?.date)) {
      throw new ConvexError("No se pudo restaurar porque cambiaría un cierre en curso.");
    }
  },
});

/** Read one neighbour past a Tuesday endpoint, but never edit that extra row. */
async function selectionForEdit(
  ctx: QueryCtx, orgId: string, from: string, to: string, primary: boolean,
) {
  const start = primary && !isOpenWeekday(from) ? addDays(from, -1) : from;
  const end = primary && !isOpenWeekday(to) ? addDays(to, 1) : to;
  const nearby = await closuresBetween(ctx, orgId, start, end);
  const rows = nearby.filter((row) => row.date >= from && row.date <= to);
  const match = closureForEdit(from, to, nearby, primary);
  // When today is an unsaved Tuesday, Wednesday lets groupThrough verify
  // that Monday belongs to an ongoing closure, even if the pick ends today.
  const history = nearby.filter((row) => row.date >= from);
  return { rows, nearby, match, history };
}

/** A stale selection can start partway through a completed group. */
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
    throw new ConvexError(`El ${formatShortDate(rows[0].date)} tiene un cierre que ya terminó. Revisá la fecha de inicio.`);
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

    const { rows, nearby, match, history } = await selectionForEdit(ctx, orgId, args.from, args.to, primary);
    const existing = new Map(rows.map((c) => [c.date, c]));
    const days = closableDays(args.from, args.to, primary, existing);
    const { replace } = args;
    // A matching first day may have dropped out of the upcoming list before
    // staff entered the rest. Reuse it only as part of a complete group,
    // never when a stale selection cuts into a previous 90-day group.
    const source = !match || match.extendsRange
      ? backdatedExtension(args.from, args.to, nearby, today, primary)
      : undefined;
    const extension = source &&
      sameClosure(source, { ...source, services, reason: args.reason, note }) &&
      (rows[0].date >= today || (await groupThrough(ctx, rows[0], primary))[0].date >= args.from)
      ? source : undefined;
    let affected = rows.filter((day) =>
      !sameClosure(day, { ...day, services, reason: args.reason }),
    );
    if (replace) {
      checkSpan(replace.from, replace.to);
      const { rows: original, match: previous, history: originalHistory } =
        await selectionForEdit(ctx, orgId, replace.from, replace.to, primary);
      if (
        !previous || previous.extendsRange || !original.length ||
        !sameClosure(previous.closure, { ...replace, date: replace.from }) ||
        replace.to < today
      ) {
        throw new ConvexError("El cierre cambió. Volvé a elegirlo antes de moverlo.");
      }
      const overlap = rows.filter(({ date }) => date < replace.from || date > replace.to);
      if (overlap.length) {
        // Only an earlier start can include matching, completed days. Moving
        // a selection onto the rest of its own closure is still a conflict.
        const start = (await groupThrough(ctx, original[0], primary))[0].date;
        if (!extension || args.to < replace.to || overlap.some(({ date }) => date >= today || date >= start)) {
          throw new ConvexError("Ya hay otro cierre en esas fechas. Elegí otras fechas para moverlo.");
        }
      }
      await checkPastClosures(ctx, originalHistory, today, primary);
      affected = original;
      for (const day of original) {
        if (!days.includes(day.date)) await ctx.db.delete(day._id);
      }
    } else if (extension) {
      affected.push(extension);
    } else {
      await checkPastClosures(ctx, history, today, primary);
    }
    for (const date of days) {
      const closure = existing.get(date);
      if (closure) {
        if (!extension) await ctx.db.patch(closure._id, { services, reason: args.reason, note });
        else if (extension.noticeId && !closure.noticeId) {
          await ctx.db.patch(closure._id, { noticeId: extension.noticeId });
        }
      } else {
        // Infer the link from the original rows, before applying any edits.
        // An explicit move always carries its own link to the new dates.
        let noticeId = replace?.noticeId ?? extension?.noticeId;
        if (!replace && !extension && primary && !isOpenWeekday(date)) {
          const inside = closureAcrossDayOff(date, nearby);
          const source = inside ?? match?.closure;
          noticeId = source?.noticeId;
          if (source && (!inside || !sameClosure(source, { ...source, services, reason: args.reason }))) {
            affected.push(source);
          }
        }
        await ctx.db.insert("bookingClosures", {
          orgId,
          date,
          services,
          reason: args.reason,
          note,
          noticeId,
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
    const today = restaurantNow().date;
    const primary = from < today && to >= today && orgId === (await restaurantOrgId(ctx));
    const { rows: days, history } = await selectionForEdit(ctx, orgId, from, to, primary);
    if (from < today) await checkPastClosures(ctx, history, today, primary);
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

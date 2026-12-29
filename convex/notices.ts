import { publicOrg } from "./restaurants";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireOrg, requireOrgId, restaurantOrgId } from "./auth";
import { normalizeNotice, noticeIndicatorValidator, validateNotice, type NoticeField } from "./lib/notices";
import { restaurantNow } from "./lib/reservationRules";
import { closureReasonValidator, noticeDisplayValidator, serviceValidator } from "./schema";
import { checkSpan, closuresBetween } from "./bookingClosures";
import { deleteNotice, linkedNotices } from "./lib/closureNotices";
import { closableDays, sameClosure, sharedClosure } from "../src/lib/booking-closures";

/**
 * Staff manage public notices in Avisos. What one may say and
 * when is in `lib/notices.ts`.
 *
 * Each notice is drawn in the browser only (it depends on the visitor's
 * cookies), so the prerendered pages never hold a notice: each page asks
 * `current` once it loads, and follows it live.
 */

/**
 * How many notices can be on or still to come at once; far more than the
 * staff ever need. `save` refuses one more, so the queries below, which read
 * up to this many, never leave one out.
 */
const MAX_NOTICES = 50;

/**
 * Notices that show on `from` (`YYYY-MM-DD`, the visitor's today in the
 * restaurant's calendar). Public.
 */
export const current = query({
  args: { from: v.string(), slug: v.optional(v.string()) },
  handler: async (ctx, { from, slug }) => {
    const orgId = await publicOrg(ctx, slug);
    if (!orgId) return [];
    const rows = await ctx.db
      .query("notices")
      .withIndex("by_org_and_end", (q) => q.eq("orgId", orgId).gte("endDate", from))
      .take(MAX_NOTICES);
    // Not the ones still to come: they'd be in every visitor's data before
    // their day. The public pages update `from` after restaurant midnight.
    return rows
      .filter((row) => row.startDate <= from)
      .map(({ _id, display, message, shortMessage, indicator, startDate, endDate }) => ({
        _id,
        display: display ?? "banner",
        message,
        shortMessage,
        indicator,
        startDate,
        endDate,
      }));
  },
});

/** Current and future notices for the staff on both admin pages. */
export const list = query({
  args: { from: v.string() },
  handler: async (ctx, { from }) => {
    const orgId = await requireOrgId(ctx);
    return await ctx.db
      .query("notices")
      .withIndex("by_org_and_end", (q) => q.eq("orgId", orgId).gte("endDate", from))
      .take(MAX_NOTICES);
  },
});

/** Shape of `ConvexError.data` thrown by `save` and `remove`; the form shows `message` under `field`. */
export type NoticeError = { field?: NoticeField; kind?: "conflict"; message: string };

/** Adds a notice, or changes notice `id`. Returns its id. */
export const save = mutation({
  args: {
    id: v.optional(v.id("notices")),
    version: v.optional(v.number()),
    display: v.optional(noticeDisplayValidator),
    message: v.string(),
    shortMessage: v.optional(v.string()),
    // Older editors omit this field. Only an explicit null turns it off.
    indicator: v.optional(v.union(noticeIndicatorValidator, v.null())),
    closure: v.optional(v.object({
      from: v.string(),
      to: v.string(),
      reason: closureReasonValidator,
      services: v.array(serviceValidator),
    })),
    closureRevision: v.optional(v.number()),
    reviewedChange: v.optional(v.number()),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"notices">> => {
    const { id, version, display, indicator, closure, closureRevision, reviewedChange, ...input } = args;
    const { orgId, userId } = await requireOrg(ctx);
    const existing = id === undefined ? null : await ctx.db.get(id);
    // Someone else's row reads as missing, not as forbidden.
    if (id !== undefined && (!existing || existing.orgId !== orgId)) {
      throw new ConvexError<NoticeError>({ message: "Ese aviso ya no existe." });
    }
    if (existing && version !== existing.version) {
      throw new ConvexError<NoticeError>({
        kind: "conflict",
        message: "El aviso cambió mientras lo editabas. Volvé a abrirlo para ver la última versión.",
      });
    }
    // The revision protects pre-change drafts even after review. The pending
    // marker also rejects a second reviewer saving over the first one.
    if (
      existing &&
      (closureRevision !== existing.closureRevision || reviewedChange !== existing.closureChangedAt)
    ) {
      throw new ConvexError<NoticeError>({ message: "El cierre cambió. Volvé a abrir el aviso para revisar las fechas." });
    }
    const notice = normalizeNotice({
      ...input,
      indicator: indicator === undefined ? existing?.indicator : indicator ?? undefined,
    });
    const invalid = validateNotice(notice, restaurantNow());
    if (invalid) throw new ConvexError<NoticeError>(invalid);

    if (id === undefined) {
      const unexpired = await ctx.db
        .query("notices")
        .withIndex("by_org_and_end", (q) => q.eq("orgId", orgId).gte("endDate", restaurantNow().date))
        .take(MAX_NOTICES);
      if (unexpired.length >= MAX_NOTICES) {
        throw new ConvexError<NoticeError>({
          message: `Ya hay ${MAX_NOTICES} avisos. Borrá alguno antes de agregar otro.`,
        });
      }
      const created = await ctx.db.insert("notices", { orgId, ...notice, display, createdBy: userId });
      if (closure) {
        const { from, to } = closure;
        checkSpan(from, to);
        const days = closableDays(from, to, orgId === (await restaurantOrgId(ctx)));
        const rows = await closuresBetween(ctx, orgId, from, to);
        const saved = sharedClosure(days, rows);
        if (!saved || !sameClosure(saved, { ...saved, reason: closure.reason, services: closure.services })) {
          throw new ConvexError<NoticeError>({
            message: "El cierre cambió o ya no existe. Volvé a Cierres para revisar las fechas.",
          });
        }
        if ((await linkedNotices(ctx, orgId, rows)).size > 0) {
          throw new ConvexError<NoticeError>({ message: "El cierre ya tiene un aviso. Editá el aviso vinculado." });
        }
        for (const day of rows) await ctx.db.patch(day._id, { noticeId: created });
      }
      return created;
    }
    // `shortMessage: undefined` (taken out) removes it.
    // A form opened before display was configurable can still edit the text.
    await ctx.db.patch(id, {
      ...notice,
      version: (existing?.version ?? 0) + 1,
      display: display ?? existing?.display,
      // A review already pending when revisions were introduced has no counter yet.
      ...(reviewedChange !== undefined && closureRevision === undefined ? { closureRevision: 1 } : {}),
      closureChangedAt: undefined,
      updatedBy: userId,
    });
    return id;
  },
});

/** Takes a notice down for good. */
export const remove = mutation({
  args: { id: v.id("notices") },
  handler: async (ctx, { id }) => {
    const orgId = await requireOrgId(ctx);
    await deleteNotice(ctx, orgId, id);
  },
});

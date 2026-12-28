import { publicOrg } from "./restaurants";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireOrg, requireOrgId } from "./auth";
import { normalizeNotice, validateNotice, type NoticeField } from "./lib/notices";
import { restaurantNow } from "./lib/reservationRules";
import { noticeDisplayValidator } from "./schema";

/**
 * Staff manage public notices in Avisos and Cierres. What one may say and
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
      .map(({ _id, display, message, shortMessage, startDate, endDate }) => ({
        _id,
        display: display ?? "banner",
        message,
        shortMessage,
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
export type NoticeError = { field?: NoticeField; message: string };

/** Adds a notice, or changes notice `id`. Returns its id. */
export const save = mutation({
  args: {
    id: v.optional(v.id("notices")),
    display: v.optional(noticeDisplayValidator),
    message: v.string(),
    shortMessage: v.optional(v.string()),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, { id, display, ...input }): Promise<Id<"notices">> => {
    const { orgId, userId } = await requireOrg(ctx);
    const notice = normalizeNotice(input);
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
      return await ctx.db.insert("notices", { orgId, ...notice, display, createdBy: userId });
    }
    const existing = await ctx.db.get(id);
    // Someone else's row reads as missing, not as forbidden.
    if (!existing || existing.orgId !== orgId) {
      throw new ConvexError<NoticeError>({ message: "Ese aviso ya no existe." });
    }
    // `shortMessage: undefined` (taken out) removes it.
    // A form opened before display was configurable can still edit the text.
    await ctx.db.patch(id, { ...notice, display: display ?? existing.display, updatedBy: userId });
    return id;
  },
});

/** Takes a notice down for good. */
export const remove = mutation({
  args: { id: v.id("notices") },
  handler: async (ctx, { id }) => {
    const orgId = await requireOrgId(ctx);
    const existing = await ctx.db.get(id);
    if (!existing || existing.orgId !== orgId) {
      throw new ConvexError<NoticeError>({ message: "Ese aviso ya no existe." });
    }
    await ctx.db.delete(id);
  },
});

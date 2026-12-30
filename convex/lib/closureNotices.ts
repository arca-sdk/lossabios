import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { restaurantNow } from "./reservationRules";

export async function linkedNotices(
  ctx: MutationCtx,
  orgId: string,
  days: Doc<"bookingClosures">[],
) {
  const ids = new Set(days.flatMap((day) => day.noticeId ? [day.noticeId] : []));
  const today = restaurantNow().date;
  const notices = new Map<Id<"notices">, Doc<"notices">>();
  for (const id of ids) {
    const notice = await ctx.db.get(id);
    if (notice?.orgId === orgId && notice.endDate >= today) notices.set(id, notice);
  }
  return notices;
}

/** A timestamp alone cannot distinguish two changes within the same millisecond. */
export function markClosureChanged(ctx: MutationCtx, notice: Doc<"notices">) {
  return ctx.db.patch(notice._id, {
    closureRevision: (notice.closureRevision ?? 0) + 1,
    closureChangedAt: Date.now(),
  });
}

/** Detaching a notice never reopens a service, including the other days of a split range. */
export async function deleteNotice(ctx: MutationCtx, orgId: string, id: Id<"notices">) {
  const notice = await ctx.db.get(id);
  if (!notice || notice.orgId !== orgId) {
    throw new ConvexError({ message: "Ese aviso ya no existe." });
  }
  const days = await ctx.db.query("bookingClosures")
    .withIndex("by_org_and_notice", (q) => q.eq("orgId", orgId).eq("noticeId", id))
    .collect();
  for (const day of days) await ctx.db.patch(day._id, { noticeId: undefined });
  await ctx.db.delete(id);
}

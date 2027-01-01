import type { IndexRange, IndexRangeBuilder } from "convex/server";
import type { DataModel, Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { MAX_UPCOMING_CLOSURES } from "./upcoming";

/** Shared indexed reads for the initial document and subsequent live queries. */
export function savedMenu(ctx: QueryCtx, orgId: string) {
  return ctx.db
    .query("menus")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

type ClosureDateRange = IndexRangeBuilder<
  Doc<"bookingClosures">, DataModel["bookingClosures"]["indexes"]["by_org_deletion_date"], 2
>;

/** Exclude deleted groups in the index, before applying any date limit or uniqueness check. */
export function activeClosures(
  { db }: QueryCtx,
  orgId: string,
  dates: (q: ClosureDateRange) => IndexRange,
) {
  return db.query("bookingClosures").withIndex("by_org_deletion_date", (q) =>
    dates(q.eq("orgId", orgId).eq("deleted.groupId", undefined)),
  );
}

/** The public projection must never include the staff's notes or identity. */
export async function publicClosures(ctx: QueryCtx, orgId: string, from: string) {
  const rows = await activeClosures(ctx, orgId, (q) => q.gte("date", from))
    .take(MAX_UPCOMING_CLOSURES);
  return rows.map(({ date, services, reason }) => ({ date, services, reason }));
}

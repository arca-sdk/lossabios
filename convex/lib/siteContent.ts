import type { QueryCtx } from "../_generated/server";
import { MAX_UPCOMING_CLOSURES } from "./upcoming";

/** Shared indexed reads for the initial document and subsequent live queries. */
export function savedMenu(ctx: QueryCtx, orgId: string) {
  return ctx.db
    .query("menus")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

/** The public projection must never include the staff's notes or identity. */
export async function publicClosures(ctx: QueryCtx, orgId: string, from: string) {
  const rows = await ctx.db
    .query("bookingClosures")
    .withIndex("by_org_and_date", (q) => q.eq("orgId", orgId).gte("date", from))
    .take(MAX_UPCOMING_CLOSURES);
  return rows.map(({ date, services, reason }) => ({ date, services, reason }));
}

import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireAdminOrgId, requireOrgId, restaurantOrgId } from "./auth";
import { feedbackFields, normalizeAnswer, statusValidator } from "./lib/feedback";
import { normalizeWhatsappNumber } from "./lib/phone";
import { restaurantNow } from "./lib/reservationRules";

function publicOrg() {
  const orgId = restaurantOrgId();
  if (!orgId) throw new ConvexError("unavailable");
  return orgId;
}

// Separate limits so a burst of survey responses cannot block the signup form.
async function checkLimit(ctx: MutationCtx, table: "feedback" | "launchSignups", orgId: string) {
  const recent = await ctx.db
    .query(table)
    .withIndex("by_org", (q) => q.eq("orgId", orgId).gt("_creationTime", Date.now() - 60000))
    .take(60);
  if (recent.length >= 60) throw new ConvexError("busy");
}

export const submit = mutation({
  args: { requestId: v.string(), ...feedbackFields },
  handler: async (ctx, { requestId, ...input }) => {
    const orgId = publicOrg();
    const answer = normalizeAnswer(input);
    if (!answer || !/^[a-f0-9]{32}$/.test(requestId)) throw new ConvexError("invalid");
    // A timed-out mutation may still be queued when the customer retries.
    const existing = await ctx.db
      .query("feedback")
      .withIndex("by_org_request", (q) => q.eq("orgId", orgId).eq("requestId", requestId))
      .first();
    if (existing) return;
    await checkLimit(ctx, "feedback", orgId);
    await ctx.db.insert("feedback", {
      ...answer,
      orgId,
      requestId,
      date: restaurantNow().date,
      status: "new",
    });
  },
});

export const subscribe = mutation({
  args: {
    phone: v.string(),
    consent: v.literal(true),
    language: v.union(v.literal("es"), v.literal("zh")),
  },
  handler: async (ctx, { phone, language }) => {
    const orgId = publicOrg();
    if (phone.length > 40) throw new ConvexError("invalid");
    const number = normalizeWhatsappNumber(phone);
    if (!number.ok) throw new ConvexError("invalid");
    await checkLimit(ctx, "launchSignups", orgId);
    const existing = await ctx.db
      .query("launchSignups")
      .withIndex("by_org_phone", (q) => q.eq("orgId", orgId).eq("phone", number.e164))
      .first();
    // A repeat sees the same success message and never changes an existing signup.
    if (!existing)
      await ctx.db.insert("launchSignups", {
        orgId,
        phone: number.e164,
        language,
        consent: "online-orders-launch-v1",
      });
  },
});

export const list = query({
  args: { from: v.string(), to: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { from, to, paginationOpts }) => {
    const orgId = await requireOrgId(ctx);
    const results = await ctx.db
      .query("feedback")
      .withIndex("by_org_date", (q) => q.eq("orgId", orgId).gte("date", from).lte("date", to))
      .order("desc")
      .paginate(paginationOpts);
    // The dashboard needs the restaurant day, not the exact submission time or retry id.
    return {
      ...results,
      page: results.page.map(({ _creationTime, requestId, orgId, ...response }) => response),
    };
  },
});

export const setStatus = mutation({
  args: { id: v.id("feedback"), status: statusValidator },
  handler: async (ctx, { id, status }) => {
    const orgId = await requireOrgId(ctx);
    if ((await ctx.db.get(id))?.orgId !== orgId) throw new ConvexError("missing");
    await ctx.db.patch(id, { status });
  },
});

export const signups = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const orgId = await requireAdminOrgId(ctx);
    const results = await ctx.db
      .query("launchSignups")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...results,
      page: results.page.map(({ _id, phone, language, _creationTime }) => ({
        _id,
        phone,
        language,
        date: restaurantNow(_creationTime).date,
      })),
    };
  },
});

export const removeSignup = mutation({
  args: { id: v.id("launchSignups") },
  handler: async (ctx, { id }) => {
    const orgId = await requireAdminOrgId(ctx);
    if ((await ctx.db.get(id))?.orgId !== orgId) throw new ConvexError("missing");
    await ctx.db.delete(id);
  },
});

import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { ordersOpen } from "./lib/christmasPickup";
import { restaurantDomain } from "./lib/domains";
import { EMPTY_MENU } from "./lib/menu";
import { publicClosures, savedMenu } from "./lib/siteContent";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { requireAdminOrgId, requireOrgId, restaurantOrgId } from "./auth";
import { profileError, profileValidator } from "./lib/restaurant";
import { readiness } from "./lib/restaurantConfig";

export function byOrg(ctx: QueryCtx, orgId: string) {
  return ctx.db
    .query("restaurants")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

function bySlug(ctx: QueryCtx, slug: string) {
  return ctx.db
    .query("restaurants")
    .withIndex("by_slug", (q) => q.eq("profile.slug", slug))
    .unique();
}

function byDomain(ctx: QueryCtx, host: string) {
  const domain = restaurantDomain(host);
  if (!domain) return null;
  return ctx.db
    .query("restaurants")
    .withIndex("by_domain", (q) => q.eq("domain", domain))
    .unique();
}

// Only a deployment operator can assign a hostname after verifying ownership in
// Vercel. A public profile edit must never be able to redirect customer links.
export const setDomain = internalMutation({
  args: { slug: v.string(), domain: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    const row = await bySlug(ctx, args.slug);
    if (!row || row.orgId === (await restaurantOrgId(ctx))) throw new Error("Unknown restaurant");
    if (args.domain === null) {
      await ctx.db.patch(row._id, { domain: undefined });
      return;
    }
    const domain = restaurantDomain(args.domain);
    if (!domain) throw new Error("Invalid or reserved hostname");
    const assigned = await byDomain(ctx, domain);
    if (assigned && assigned._id !== row._id) throw new Error("Domain already assigned");
    await ctx.db.patch(row._id, { domain });
  },
});

const address = { slug: v.optional(v.string()), domain: v.optional(v.string()) };

export async function publishedRestaurant(
  ctx: QueryCtx,
  { slug, domain }: { slug?: string; domain?: string },
) {
  if ((slug === undefined) === (domain === undefined)) return null;
  const row = domain !== undefined ? await byDomain(ctx, domain) : await bySlug(ctx, slug!);
  return row?.profile.published && row.orgId !== (await restaurantOrgId(ctx))
    ? row
    : null;
}

/** An absent slug is the original website. Unknown or unpublished slugs never fall back. */
export async function publicOrg(ctx: QueryCtx, slug?: string) {
  if (slug === undefined) return await restaurantOrgId(ctx);
  return (await publishedRestaurant(ctx, { slug }))?.orgId;
}

/** Token links still work after unpublishing. Never return integration secrets. */
export async function contact(ctx: QueryCtx, orgId: string) {
  if (orgId === (await restaurantOrgId(ctx))) return null;
  const row = await byOrg(ctx, orgId);
  const p = row?.profile;
  return p
    ? {
        name: p.name,
        address: p.address,
        whatsapp: p.whatsapp,
        logo: p.logo,
        domain: row?.domain ?? null,
        slug: p.published ? p.slug : null,
      }
    : undefined;
}

export const lookup = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => (await bySlug(ctx, slug))?.orgId ?? null,
});

async function publicProfile(ctx: QueryCtx, row: Doc<"restaurants">) {
  return {
    ...row.profile,
    domain: row.domain ?? null,
    payments: (await readiness(ctx, row.orgId)).payments,
  };
}

export const get = query({
  args: address,
  handler: async (ctx, args) => {
    const row = await publishedRestaurant(ctx, args);
    return row ? publicProfile(ctx, row) : null;
  },
});

/** Resolve the published address once and read the requested view in the
 * same snapshot. The browser keeps using the individual live queries. */
export const page = query({
  args: {
    ...address,
    vista: v.optional(v.union(v.literal("reserva"), v.literal("navidad"))),
    from: v.string(),
  },
  handler: async (ctx, args) => {
    const row = await publishedRestaurant(ctx, args);
    if (!row) return null;
    if (args.vista === "reserva") {
      const [profile, closures] = await Promise.all([
        publicProfile(ctx, row), publicClosures(ctx, row.orgId, args.from),
      ]);
      return { kind: "reserva" as const, profile, closures };
    }
    const profile = await publicProfile(ctx, row);
    if (args.vista === "navidad" && profile.christmas && profile.payments && ordersOpen(Date.now())) {
      return { kind: "navidad" as const, profile };
    }
    const menu = (await savedMenu(ctx, row.orgId))?.content ?? EMPTY_MENU;
    return { kind: "menu" as const, profile, menu };
  },
});

export const forStaff = query({
  args: {},
  handler: async (ctx) => {
    const orgId = await requireOrgId(ctx);
    const row = await byOrg(ctx, orgId);
    return {
      domain: row?.domain ?? null,
      profile: row?.profile ?? null,
      ...(await readiness(ctx, orgId)),
    };
  },
});

export const save = mutation({
  args: { profile: profileValidator, expectedOrgId: v.string() },
  handler: async (ctx, { profile, expectedOrgId }) => {
    const orgId = await requireAdminOrgId(ctx);
    if (orgId !== expectedOrgId || orgId === (await restaurantOrgId(ctx))) {
      throw new ConvexError("Este restaurante no se puede cambiar desde acá.");
    }
    const error = profileError(profile);
    if (error) throw new ConvexError(error);
    const existing = await byOrg(ctx, orgId);
    // Permanent even when unpublished: old links and signed webhooks must keep their owner.
    if (existing && existing.profile.slug !== profile.slug)
      throw new ConvexError("El enlace ya está reservado para este restaurante.");
    if (!existing && (await bySlug(ctx, profile.slug)))
      throw new ConvexError("Otro restaurante ya usa ese enlace.");
    if (existing) await ctx.db.patch(existing._id, { profile });
    else await ctx.db.insert("restaurants", { orgId, profile });
  },
});

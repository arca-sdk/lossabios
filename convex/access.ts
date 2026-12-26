import { sitePath } from "./lib/domains";
import { byOrg } from "./restaurants";
import { readiness } from "./lib/restaurantConfig";
import { query } from "./_generated/server";
import { requireOrg, restaurantOrgId } from "./auth";

/** A fresh subscription can confirm a round trip without reading any staff data. */
export const checkConnection = query({
  args: {},
  handler: () => null,
});

/** The server checks the same membership and role as staff queries and mutations. */
export const adminAccess = query({
  args: {},
  handler: async (ctx) => {
    try {
      const { orgId, role } = await requireOrg(ctx);
      const isPrimary = orgId === (await restaurantOrgId(ctx));
      const row = isPrimary ? undefined : await byOrg(ctx, orgId);
      const profile = row?.profile;
      return {
        orgId,
        role,
        isPrimary,
        site: profile?.published ? sitePath(profile.slug, row?.domain) : null,
        name: profile?.name ?? null,
        address: profile?.address ?? null,
        whatsappReady: (isPrimary || !!profile) && (await readiness(ctx, orgId)).whatsapp,
      };
    } catch {
      return null;
    }
  },
});

// Older app servers still use these queries while Vercel rolls out the new
// admin. Keep them limited to the original public restaurant.
export const canUseAdmin = query({
  args: {},
  handler: async (ctx) => {
    try {
      return (await requireOrg(ctx)).orgId === (await restaurantOrgId(ctx));
    } catch {
      return false;
    }
  },
});

export const restaurantOrganization = query({
  args: {},
  handler: async (ctx) => (await restaurantOrgId(ctx)) ?? null,
});

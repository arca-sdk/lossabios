import { query } from "./_generated/server";
import { requireOrg, restaurantOrgId } from "./auth";

/**
 * Whether the caller may use the admin at all. Asked by the admin's route
 * guard on the server before any page renders (src/server/functions.ts), so
 * an account outside the restaurant gets the "no access" page instead of an
 * admin whose every query fails.
 */
export const canUseAdmin = query({
  args: {},
  handler: async (ctx) => {
    try {
      await requireOrg(ctx);
      return true;
    } catch {
      return false;
    }
  },
});

/**
 * The restaurant's Clerk organization id, for the app server: someone the
 * owner added before they had an account joins on their first sign-in, when
 * they have no organization yet to read it from (src/server/members.ts). Not
 * a secret: it travels in every staff member's token.
 */
export const restaurantOrganization = query({
  args: {},
  handler: async () => restaurantOrgId() ?? null,
});

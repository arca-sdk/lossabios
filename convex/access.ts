import { query } from "./_generated/server";
import { requireOrg } from "./auth";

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

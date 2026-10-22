import { createFileRoute, redirect } from "@tanstack/react-router";

import { getAuthState } from "#/server/functions";

/**
 * Pathless layout that gates the admin: every route nested under it requires
 * a Clerk session in the restaurant's organization. The check runs on the
 * server (via `getAuthState`) so a signed out visitor never gets an SSR
 * render of the admin, a session without an organization goes to pick one,
 * and one in any other organization (Convex decides, from
 * `RESTAURANT_ORG_ID`) gets the "no access" page.
 */
export const Route = createFileRoute("/admin/_authed")({
  beforeLoad: async () => {
    const { userId, orgId, isAdmin, hasAccess } = await getAuthState();
    if (!userId) {
      throw redirect({ href: "/admin/sign-in" });
    }
    if (!orgId) {
      throw redirect({ to: "/admin/business" });
    }
    if (!hasAccess) {
      throw redirect({ to: "/admin/no-access" });
    }
    return { userId, orgId, isAdmin };
  },
});

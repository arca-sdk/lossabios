import { createFileRoute, redirect } from "@tanstack/react-router";

import { getAuthState } from "#/server/functions";

/**
 * Pathless layout that gates the admin: every route nested under it requires
 * a Clerk session with an active restaurant. The check runs on the server
 * (via `getAuthState`) so a signed out visitor never gets an SSR render of
 * the admin, and a session without a restaurant goes to pick one instead of
 * rendering pages whose every query would fail.
 */
export const Route = createFileRoute("/admin/_authed")({
  beforeLoad: async () => {
    const { userId, orgId, isAdmin } = await getAuthState();
    if (!userId) {
      throw redirect({ href: "/admin/sign-in" });
    }
    if (!orgId) {
      throw redirect({ to: "/admin/business" });
    }
    return { userId, orgId, isAdmin };
  },
});

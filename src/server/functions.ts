import { createServerFn } from "@tanstack/react-start";
import { auth } from "@clerk/tanstack-react-start/server";
import { ConvexHttpClient } from "convex/browser";

import { api } from "../../convex/_generated/api";

/**
 * The auth + membership state, read on the server so the admin's route
 * guards run before any SSR render of its pages (see
 * routes/admin._authed.tsx).
 */
export const getAuthState = createServerFn({ method: "GET" }).handler(
  async () => {
    const { userId, orgId, orgRole, getToken } = await auth();
    return {
      userId,
      orgId: orgId ?? null,
      isAdmin: orgRole === "org:admin",
      hasAccess: orgId ? await canUseAdmin(await getToken()) : false,
    };
  },
);

/**
 * Asks Convex, which holds `RESTAURANT_ORG_ID`, whether the session's
 * organization is the restaurant. With Clerk's Convex integration the
 * session token is what Convex accepts, the same one ConvexProviderWithClerk
 * sends from the browser.
 */
async function canUseAdmin(token: string | null): Promise<boolean> {
  if (!token) return false;
  // One client per request: `setAuth` binds it to this caller.
  const convex = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
  convex.setAuth(token);
  try {
    return await convex.query(api.access.canUseAdmin, {});
  } catch (error) {
    // Convex unreachable, or rejecting the token (a wrong
    // CLERK_FRONTEND_API_URL): deny, but keep the "no access" page and its
    // sign-out reachable instead of failing every admin route.
    console.error("Could not ask Convex for admin access:", error);
    return false;
  }
}

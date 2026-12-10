import { createServerFn } from "@tanstack/react-start";
import { auth, clerkClient } from "@clerk/tanstack-react-start/server";
import { ConvexHttpClient } from "convex/browser";

import { api } from "../../convex/_generated/api";
import { TEST_ERROR } from "../lib/monitoring";
import * as members from "./members";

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

/** An email address from the client; anything else counts as invalid. */
const emailInput = (input: { email: string }) => ({
  email: typeof input?.email === "string" ? input.email : "",
});

/**
 * Adds a staff member to the restaurant by the email of their Google account,
 * or leaves them pending until they first sign in (see ./members.ts).
 */
export const addMemberByEmail = createServerFn({ method: "POST" })
  .validator(emailInput)
  .handler(async ({ data }) => {
    const organizationId = await requireRestaurantAdmin();
    return members.addMemberByEmail(clerkClient(), {
      organizationId,
      email: data.email,
    });
  });

/** The addresses the owner added that haven't signed in yet. */
export const listPendingMembers = createServerFn({ method: "GET" }).handler(
  async () => {
    const organizationId = await requireRestaurantAdmin();
    return members.listPendingMembers(clerkClient(), organizationId);
  },
);

export const removePendingMember = createServerFn({ method: "POST" })
  .validator(emailInput)
  .handler(async ({ data }) => {
    const organizationId = await requireRestaurantAdmin();
    await members.removePendingMember(clerkClient(), {
      organizationId,
      email: data.email,
    });
  });

/**
 * Joins the signed-in user to the restaurant if the owner added their
 * address before they had an account, then says whether they are in it: the
 * restaurant's organization id if so, for the browser to make it the
 * session's active one. Asked by /admin/business, where a session without an
 * organization lands.
 */
export const checkMembership = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ organizationId: string | null }> => {
    const { userId } = await auth();
    if (!userId) return { organizationId: null };
    const organizationId = await restaurantOrganization();
    if (!organizationId) return { organizationId: null };
    const isMember = await members.checkMembership(clerkClient(), {
      organizationId,
      userId,
    });
    return { organizationId: isMember ? organizationId : null };
  },
);

/**
 * Fails on purpose, for the owner to see an error from the app's server
 * arrive in Sentry (the /admin/sentry page). Without SENTRY_DSN nothing
 * would arrive, and it says so instead.
 */
export const failForSentry = createServerFn({ method: "POST" }).handler(
  async (): Promise<"off"> => {
    await requireRestaurantAdmin();
    if (!process.env.SENTRY_DSN) return "off";
    throw new Error(`${TEST_ERROR}: an error on the app's server`);
  },
);

/**
 * The organization of the caller's session, provided they are an owner
 * (`org:admin`) of the restaurant. Staff are always managed in it, never in
 * an organization named by the client.
 */
async function requireRestaurantAdmin(): Promise<string> {
  const { userId, orgId, orgRole, getToken } = await auth();
  if (
    !userId ||
    !orgId ||
    orgRole !== "org:admin" ||
    !(await canUseAdmin(await getToken()))
  ) {
    throw new Error("Solo un administrador del restaurante puede hacer esto.");
  }
  return orgId;
}

/** `RESTAURANT_ORG_ID`, which only the Convex deployment holds. */
async function restaurantOrganization(): Promise<string | null> {
  const convex = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
  return convex.query(api.access.restaurantOrganization, {});
}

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

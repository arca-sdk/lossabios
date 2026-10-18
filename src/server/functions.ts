import { createServerFn } from "@tanstack/react-start";
import { auth } from "@clerk/tanstack-react-start/server";

/**
 * The auth + membership state, read on the server so the admin's route
 * guards run before any SSR render of its pages (see
 * routes/admin._authed.tsx).
 */
export const getAuthState = createServerFn({ method: "GET" }).handler(
  async () => {
    const { userId, orgId, orgRole } = await auth();
    return {
      userId,
      orgId: orgId ?? null,
      isAdmin: orgRole === "org:admin",
    };
  },
);

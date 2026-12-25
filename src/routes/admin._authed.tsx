import { createFileRoute, redirect } from "@tanstack/react-router";
import { createRef } from "react";

import { getAuthState } from "#/server/functions";

type AuthState = Awaited<ReturnType<typeof getAuthState>>;
type AdminContext = Omit<AuthState, "hasAccess"> & { userId: string; orgId: string };

/**
 * Pathless layout that gates the admin: every route nested under it requires
 * a Clerk session in the restaurant's organization. Always check on the
 * server on entry (including SSR) and on explicit router invalidation.
 * Between tabs the mounted shell already has Convex's live decision.
 */
export const Route = createFileRoute("/admin/_authed")({
  context: () => ({
    liveSession: createRef<AuthState>(),
  }),
  beforeLoad: async ({ context, matches, routeId }): Promise<AdminContext> => {
    const match = matches.find((m) => m.routeId === routeId);
    const live = match?.cause === "stay" && !match.invalid ? context.liveSession.current : null;
    const { userId, orgId, hasAccess, ...restaurant } = live ?? (await getAuthState());
    if (!userId) {
      throw redirect({ href: "/admin/sign-in" });
    }
    if (!orgId) {
      throw redirect({ to: "/admin/business" });
    }
    if (!hasAccess) {
      throw redirect({ to: "/admin/no-access" });
    }
    return { userId, orgId, ...restaurant };
  },
});

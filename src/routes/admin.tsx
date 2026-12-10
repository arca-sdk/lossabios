import { Outlet, createFileRoute } from "@tanstack/react-router";
import { ClerkProvider, useAuth } from "@clerk/tanstack-react-start";
import { ConvexProviderWithClerk } from "convex/react-clerk";

import { withTokenRetry } from "@/lib/outage-auth";
import { stopPostHog } from "@/lib/posthog";

/**
 * Clerk's `useAuth` as Convex sees it: a token request that fails because
 * the network is down is repeated instead of signing the page out of Convex.
 */
const useConvexAuth = withTokenRetry(useAuth);

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin · Los Sabios" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  // Before any staff page renders: a replay started on a public page must
  // not record them. (On the server there is no PostHog to stop.)
  beforeLoad: () => {
    if (!import.meta.env.SSR) stopPostHog();
  },
  component: AdminRoot,
});

/**
 * Clerk owns the session and `ConvexProviderWithClerk` hands its token to the
 * Convex client (refreshing it as needed), so reactive queries run as the
 * signed-in staff member. Mounted here rather than in `__root.tsx`, so the
 * public pages never load Clerk.
 */
function AdminRoot() {
  const { convexClient } = Route.useRouteContext();

  return (
    <ClerkProvider
      signInUrl="/admin/sign-in"
      signUpUrl="/admin/sign-up"
      signInFallbackRedirectUrl="/admin"
      signUpFallbackRedirectUrl="/admin"
      afterSignOutUrl="/admin/sign-in"
    >
      <ConvexProviderWithClerk client={convexClient} useAuth={useConvexAuth}>
        <Outlet />
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

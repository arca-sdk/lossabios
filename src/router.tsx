import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { ConvexQueryClient } from "@convex-dev/react-query";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { liveQueryFn } from "./lib/live-query";
import { reportUnexpected } from "./lib/monitoring";
import { routeTree } from "./routeTree.gen";

/**
 * Read straight from Vite rather than through a zod-validated env module:
 * zod would add ~20 KB (gzipped) to every public page. A missing value still
 * fails the build, because prerendering creates this client.
 */
const CONVEX_URL: string = import.meta.env.VITE_CONVEX_URL;

export function getRouter() {
  const convexQueryClient = new ConvexQueryClient(CONVEX_URL);
  const queryClient = new QueryClient({
    // The admin shows a failed query or mutation as a message on the page;
    // Sentry hears of those the page didn't expect.
    queryCache: new QueryCache({ onError: reportUnexpected }),
    mutationCache: new MutationCache({ onError: reportUnexpected }),
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: liveQueryFn(convexQueryClient),
      },
      /**
       * React Query's default holds a mutation back while the browser says
       * it is offline and sends it by itself when the network returns, minutes
       * after anyone was waiting for it. Sent at once, it fails at once and
       * the staff member decides whether to retry.
       */
      mutations: { networkMode: "always" },
    },
  });
  convexQueryClient.connect(queryClient);

  const router = createTanStackRouter({
    routeTree,
    /**
     * The Convex client is passed through the router context because the
     * providers live in route components: Clerk's `<ClerkProvider>` needs the
     * router (it navigates on sign-in), so it cannot wrap the router itself.
     */
    context: { queryClient, convexClient: convexQueryClient.convexClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  setupRouterSsrQueryIntegration({ router, queryClient });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

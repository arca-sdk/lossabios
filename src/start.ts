import { clerkMiddleware } from "@clerk/tanstack-react-start/server";
import {
  sentryGlobalFunctionMiddleware,
  sentryGlobalRequestMiddleware,
} from "@sentry/tanstackstart-react";
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

/**
 * Port the dev server listens on. `vite.config.ts` exports it as `PORT` (a
 * worktree's .env.local overrides the default), and Clerk must trust that
 * exact localhost origin or it rejects every request.
 */
const devPort = process.env.PORT ?? "3000";

/**
 * Pages rendered on request (the admin) must not be kept by any cache: a page
 * served from a cache after a deploy is an old client talking to new Convex
 * functions. Vercel's default for a function response is `max-age=0,
 * must-revalidate`, which a proxy or a browser may still satisfy from its
 * copy; `no-store` leaves no copy to satisfy it from. Server functions keep
 * their own headers, and the prerendered public pages are static files that
 * never pass through here.
 */
const noStoreMiddleware = createMiddleware({ type: "request" }).server(
  async ({ next, handlerType }) => {
    const result = await next();
    if (
      handlerType === "router" &&
      !result.response.headers.has("cache-control")
    ) {
      result.response.headers.set("cache-control", "no-store");
    }
    return result;
  },
);

/**
 * Global request middleware. `clerkMiddleware()` parses the session cookie and
 * publishes the auth state for the request, which is what makes `auth()`
 * (see src/server/functions.ts) work inside server functions and route
 * loaders. Sentry's come first, so they see errors from all the others
 * (see src/instrument.server.ts).
 */
export const startInstance = createStart(() => ({
  functionMiddleware: [sentryGlobalFunctionMiddleware],
  requestMiddleware: [
    sentryGlobalRequestMiddleware,
    noStoreMiddleware,
    csrfMiddleware,
    clerkMiddleware({
      authorizedParties: [
        "https://lossabios.com.ar",
        // Preview deployments answer on their own URLs.
        process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
          ? `https://${process.env.VERCEL_URL}`
          : "",
        process.env.VERCEL_ENV === "preview" && process.env.VERCEL_BRANCH_URL
          ? `https://${process.env.VERCEL_BRANCH_URL}`
          : "",
        process.env.NODE_ENV === "development"
          ? `http://localhost:${devPort}`
          : "",
        // A dev server opened from another machine through a proxy, e.g.
        // `tailscale serve` (DEV_PUBLIC_ORIGIN=https://<machine>.ts.net:8443).
        process.env.NODE_ENV === "development"
          ? (process.env.DEV_PUBLIC_ORIGIN ?? "")
          : "",
      ],
    }),
  ],
}));

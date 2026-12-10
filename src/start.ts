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
import { isIsrPage } from "#/lib/isr";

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
 *
 * The ISR pages (src/lib/isr.ts) are the exception: Vercel keeps them on
 * purpose, and is the one to ask each time, since its copy changes when the
 * menu does. A new deploy starts its own copies.
 */
const cacheControlMiddleware = createMiddleware({ type: "request" }).server(
  async ({ next, handlerType, pathname }) => {
    const result = await next();
    if (
      handlerType === "router" &&
      !result.response.headers.has("cache-control")
    ) {
      result.response.headers.set(
        "cache-control",
        isIsrPage(pathname) ? "public, max-age=0, must-revalidate" : "no-store",
      );
    }
    return result;
  },
);

/**
 * `clerkMiddleware()` parses the session cookie and publishes the auth state
 * for the request, which is what makes `auth()` (see src/server/functions.ts)
 * work inside server functions and route loaders.
 */
const clerk = clerkMiddleware({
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
});

/**
 * Clerk, except on the ISR pages. Vercel keeps what one of those renders and
 * serves it to everyone, and with Clerk it would depend on the visitor: for a
 * signed-in admin whose session token just expired Clerk answers with a
 * redirect to itself (the "handshake") instead of the page, and it adds its
 * headers, cookies among them, to the responses it lets through. Those pages
 * need no auth.
 */
const clerkExceptIsrPages = createMiddleware({ type: "request" }).server(
  (options) => {
    if (options.handlerType === "router" && isIsrPage(options.pathname)) {
      return options.next();
    }
    // `clerkMiddleware()` has no option to skip a path: run its handler.
    return clerk.options.server!(options);
  },
);

/**
 * Global request middleware. Sentry's come first, so they see errors from
 * all the others (see src/instrument.server.ts).
 */
export const startInstance = createStart(() => ({
  functionMiddleware: [sentryGlobalFunctionMiddleware],
  requestMiddleware: [
    sentryGlobalRequestMiddleware,
    cacheControlMiddleware,
    csrfMiddleware,
    clerkExceptIsrPages,
  ],
}));

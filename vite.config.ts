import { defineConfig, loadEnv } from "vite";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";

import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";

/** Dev server port when `PORT` is not set (see `resolveDevPort`). */
const DEFAULT_PORT = 3000;

/**
 * Variables the deployed site can't run without. Checked up front, so a build
 * missing one fails naming it rather than halfway through the prerender.
 */
const REQUIRED_BUILD_ENV = [
  "VITE_CONVEX_URL",
  "VITE_CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
];

const config = defineConfig(({ command, mode, isPreview }) => {
  if (command === "build") assertBuildEnv(mode);
  const port = resolveDevPort(mode);
  // Server code (src/start.ts) derives the origin Clerk must trust from the
  // same variable, so keep it visible in this process.
  process.env.PORT = String(port);
  exposeSentryToBrowser(mode);
  const sentryAuthToken = readEnv(mode, "SENTRY_AUTH_TOKEN");

  return {
    resolve: { tsconfigPaths: true },
    plugins: [
      devtools(),
      tailwindcss(),
      tanstackStart({
        // The public pages are prerendered to static HTML; the admin is
        // rendered per request, behind Clerk. `/` only redirects to /menu
        // (see src/routes/index.tsx), so it has no page to prerender.
        prerender: {
          enabled: true,
          filter: ({ path }) => path !== "/" && !path.startsWith("/admin"),
          // Prerender the routes themselves, not every link found in them: a
          // link to a page that doesn't exist fails the build.
          crawlLinks: false,
        },
      }),
      nitro(),
      viteReact(),
      babel({ presets: [reactCompilerPreset()] }),
      // Last, as Sentry asks. In a build it loads src/instrument.server.ts
      // into the server and, given SENTRY_AUTH_TOKEN, SENTRY_ORG and
      // SENTRY_PROJECT, uploads the source maps and deletes them from the
      // output, so Sentry shows the source of each error without the site
      // serving it.
      sentryTanstackStart({
        org: readEnv(mode, "SENTRY_ORG"),
        project: readEnv(mode, "SENTRY_PROJECT"),
        authToken: sentryAuthToken,
        sourcemaps: { disable: !sentryAuthToken },
        // Tracing and replay are off (src/lib/monitoring.ts): leave their
        // code out of the bundle, and the SDK's debug logging with it.
        autoInstrumentMiddleware: false,
        bundleSizeOptimizations: {
          excludeDebugStatements: true,
          excludeTracing: true,
          excludeReplayIframe: true,
          excludeReplayShadowDom: true,
          excludeReplayWorker: true,
        },
        release: { create: Boolean(sentryAuthToken) },
        telemetry: false,
      }),
    ],
    // Only for `vite dev`: the build's prerender pass runs `vite preview` on
    // a random port from this same config.
    server: isPreview
      ? undefined
      : {
          port,
          // Drifting to a free port would leave Clerk rejecting every
          // request from the new origin; fail loudly instead.
          strictPort: true,
        },
  };
});

/**
 * The browser's Sentry settings (src/instrument.client.ts): the same DSN as
 * the server's SENTRY_DSN, which is what Sentry's Vercel integration sets,
 * and Vercel's environment (production, preview). Vite hands the browser
 * the VITE_ variables of this process, read after this config runs.
 */
function exposeSentryToBrowser(mode: string) {
  process.env.VITE_SENTRY_DSN ??= readEnv(mode, "SENTRY_DSN") ?? "";
  process.env.VITE_SENTRY_ENVIRONMENT ??= process.env.VERCEL_ENV ?? mode;
}

/** A variable from the shell or the `.env*` files, as Vite would read it. */
function readEnv(mode: string, name: string): string | undefined {
  return process.env[name] || loadEnv(mode, process.cwd(), "")[name] || undefined;
}

function assertBuildEnv(mode: string) {
  const fileEnv = loadEnv(mode, process.cwd(), "");
  const missing = REQUIRED_BUILD_ENV.filter(
    (name) => !(process.env[name] || fileEnv[name]),
  );
  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(", ")}: set ${missing.length > 1 ? "them" : "it"} in .env.local or in the Vercel project (see README.md).`,
    );
  }
}

/**
 * `PORT` (from the shell or `.env*` files) wins over the default, which is
 * how each git worktree runs its own dev server next to the main checkout's
 * — see `scripts/worktree-setup.mjs`.
 */
function resolveDevPort(mode: string): number {
  const raw = process.env.PORT ?? loadEnv(mode, process.cwd(), "").PORT;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_PORT;
}

export default config;

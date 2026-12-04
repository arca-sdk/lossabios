import { defineConfig, loadEnv } from "vite";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { ISR_BYPASS_TOKEN_MIN_LENGTH, ISR_PAGES } from "./src/lib/isr";

/** Dev server port when `PORT` is not set (see `resolveDevPort`). */
const DEFAULT_PORT = 3000;

/**
 * What `vite dev` transforms as soon as it starts. Left to the first page
 * load, that work makes it wait several seconds after every restart of the
 * dev server; the files these import are transformed along with them.
 */
const DEV_WARMUP_FILES = [
  "./src/router.tsx",
  "./src/routes/**/*.tsx",
  "./src/components/**/*.tsx",
];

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
  // Vercel's secret for rendering an ISR page again (see `nitro()` below).
  // Set in the Vercel project; local builds don't need it.
  const isrBypassToken = process.env.ISR_BYPASS_TOKEN?.trim() || undefined;
  const port = resolveDevPort(mode);
  // Server code (src/start.ts) derives the origin Clerk must trust from the
  // same variable, so keep it visible in this process.
  process.env.PORT = String(port);

  return {
    resolve: { tsconfigPaths: true },
    plugins: [
      devtools(),
      tailwindcss(),
      tanstackStart({
        // The public pages are prerendered to static HTML, except the ISR
        // ones (see `nitro()` below); the admin is rendered per request,
        // behind Clerk. `/` only redirects to /menu (see
        // src/routes/index.tsx), so it has no page to prerender.
        prerender: {
          enabled: true,
          filter: ({ path }) =>
            path !== "/" &&
            !path.startsWith("/admin") &&
            !ISR_PAGES.includes(path),
          // Prerender the routes themselves, not every link found in them: a
          // link to a page that doesn't exist fails the build.
          crawlLinks: false,
        },
      }),
      nitro({
        // On Vercel, the ISR pages (src/lib/isr.ts) are rendered by the
        // server when first asked for, and Vercel keeps that HTML for every
        // visitor. A request carrying `x-prerender-revalidate:
        // <ISR_BYPASS_TOKEN>` has Vercel render the page again: Convex sends
        // one after each menu save (`convex/menu.ts`), so the HTML has the
        // new menu within seconds, without a deploy. The hourly expiration
        // only covers a refresh that failed to arrive. Other hosts (and
        // `vite dev`) ignore `isr` and render these pages on every request.
        routeRules: Object.fromEntries(
          ISR_PAGES.map((path) => [
            path,
            {
              isr: {
                expiration: 60 * 60,
                // `?fbclid=…` and the like would each be a page of its own.
                allowQuery: [],
              },
            },
          ]),
        ),
        vercel: { config: { version: 3, bypassToken: isrBypassToken } },
      }),
      viteReact(),
      babel({ presets: [reactCompilerPreset()] }),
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
          warmup: {
            clientFiles: DEV_WARMUP_FILES,
            ssrFiles: [...DEV_WARMUP_FILES, "./src/start.ts"],
          },
        },
  };
});

function assertBuildEnv(mode: string) {
  const fileEnv = loadEnv(mode, process.cwd(), "");
  const required = [...REQUIRED_BUILD_ENV];
  // Without it a menu save would reach the production HTML only an hour
  // later. Previews may go without it.
  if (process.env.VERCEL_ENV === "production") required.push("ISR_BYPASS_TOKEN");
  const missing = required.filter(
    (name) => !(process.env[name] || fileEnv[name]),
  );
  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(", ")}: set ${missing.length > 1 ? "them" : "it"} in .env.local or in the Vercel project (see README.md).`,
    );
  }
  const isrBypassToken = process.env.ISR_BYPASS_TOKEN?.trim();
  if (isrBypassToken && isrBypassToken.length < ISR_BYPASS_TOKEN_MIN_LENGTH) {
    throw new Error(
      `ISR_BYPASS_TOKEN must be at least ${ISR_BYPASS_TOKEN_MIN_LENGTH} characters: make one with \`openssl rand -hex 32\`.`,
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

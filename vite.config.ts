import { defineConfig, loadEnv } from "vite";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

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

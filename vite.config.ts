import { existsSync } from "node:fs";
import path from "node:path";
import { gzip } from "node:zlib";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { sentryTanstackStart } from "@sentry/tanstackstart-react/vite";

import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { ISR_BYPASS_TOKEN_MIN_LENGTH, ISR_PAGES } from "./src/lib/isr.ts";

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
  // The dev proxy is a shared site in both SSR and browser navigation.
  // Never embed a developer's proxy address in a build.
  const devOrigin = command === "serve" && !isPreview && mode === "development"
    ? readEnv(mode, "DEV_PUBLIC_ORIGIN") ?? ""
    : "";
  if (devOrigin) process.env.DEV_PUBLIC_ORIGIN = devOrigin;
  exposeSentryToBrowser(mode);
  const sentryAuthToken = readEnv(mode, "SENTRY_AUTH_TOKEN");

  return {
    define: { "import.meta.env.DEV_PUBLIC_ORIGIN": JSON.stringify(devOrigin) },
    resolve: { tsconfigPaths: true },
    plugins: [
      devCompression(),
      dependencySourceMapsOnRequest(),
      devtools(),
      tailwindcss(),
      tanstackStart({
        // The public pages are prerendered to static HTML, except the ISR
        // ones (see `nitro()` below); the admin is rendered per request,
        // behind Clerk. The homepage depends on the incoming domain.
        prerender: {
          enabled: true,
          filter: ({ path }) =>
            path !== "/" &&
            !path.startsWith("/admin") &&
            !path.startsWith("/r/") &&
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
      // Last, as Sentry asks. In a build it loads src/instrument.server.ts
      // into the server and, given SENTRY_AUTH_TOKEN, SENTRY_ORG and
      // SENTRY_PROJECT, uploads the source maps and deletes them from the
      // output, so Sentry shows the source of each error without the site
      // serving it.
      sentryTanstackStart({
        org: readEnv(mode, "SENTRY_ORG"),
        project: readEnv(mode, "SENTRY_PROJECT"),
        authToken: sentryAuthToken,
        sourcemaps: { injectDebugIds: Boolean(sentryAuthToken) },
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
          warmup: {
            clientFiles: DEV_WARMUP_FILES,
            ssrFiles: [...DEV_WARMUP_FILES, "./src/start.ts"],
          },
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
  // The shell's values and the `.env*` files', the shell's first: a VITE_
  // variable set in either wins over what is derived here.
  const env = loadEnv(mode, process.cwd(), "");
  process.env.VITE_SENTRY_DSN = env.VITE_SENTRY_DSN ?? env.SENTRY_DSN ?? "";
  process.env.VITE_SENTRY_ENVIRONMENT =
    env.VITE_SENTRY_ENVIRONMENT ?? process.env.VERCEL_ENV ?? mode;
}

/** A variable from the shell or the `.env*` files, as Vite would read it. */
function readEnv(mode: string, name: string): string | undefined {
  return process.env[name] || loadEnv(mode, process.cwd(), "")[name] || undefined;
}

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
 * `vite dev` sends a page its modules one by one, unminified and
 * uncompressed: about 240 requests and 17 MB before a public page comes to
 * life. On localhost that is nothing; on a phone reaching the dev server
 * over Tailscale it is most of the wait (half a minute at 5 Mbps), with the
 * page drawn but nothing in it working yet, and the promo banner missing.
 * The two plugins below bring it to about 2 MB. Neither touches the build,
 * which Vercel has always compressed.
 */

/** A dependency's module, as the browser asks for it (`?v=` is Vite's). */
const DEPENDENCY_MODULE = /\/node_modules\/.+\.m?js(\?v=[\w-]+)?$/;

/**
 * Keeps the dependencies' source maps out of their modules. Vite writes
 * each map into the module it sends, sources included, which makes
 * `lucide-react` 5.5 MB instead of 1.7 MB and `react-dom` 3.1 MB instead of
 * 0.9 MB. Here the module names its map instead, the file already next to
 * it, and the browser fetches that only while its DevTools are open. The
 * app's own modules keep their maps.
 */
function dependencySourceMapsOnRequest(): Plugin {
  return {
    name: "lossabios:dependency-source-maps-on-request",
    apply: "serve",
    applyToEnvironment: (environment) => environment.name === "client",
    transform: {
      filter: { id: DEPENDENCY_MODULE },
      handler(code, id) {
        const file = id.replace(/\?.*$/, "");
        const named = existsSync(`${file}.map`)
          ? `${code}\n//# sourceMappingURL=${path.basename(file)}.map`
          : code;
        // Empty mappings tell Vite the module has no map to write into it.
        return { code: named, map: { mappings: "" } };
      },
    },
  };
}

/** What `devCompression` compresses: modules, and the JSON they fetch. */
const COMPRESSIBLE_TYPE = /^(text\/(javascript|css)|application\/json)\b/;

/** An `Accept-Encoding` that takes gzip: named, and not as `gzip;q=0`. */
const ACCEPTS_GZIP =
  /(^|,)\s*gzip\s*(;\s*q=(?!0(\.0*)?\s*(,|$))[^,]*)?(,|$)/i;

/** Smaller than this, a response fits in one packet either way. */
const COMPRESSION_MIN_BYTES = 1024;

/**
 * Gzips what `vite dev` serves, which Vite itself only does in
 * `vite preview`.
 *
 * Only a response sent in one piece is compressed, which is how Vite sends
 * every module. The page's HTML is streamed, and goes out as it is written.
 */
function devCompression(): Plugin {
  return {
    name: "lossabios:dev-compression",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const accepted = String(req.headers["accept-encoding"] ?? "");
        if (req.method !== "GET" || !ACCEPTS_GZIP.test(accepted)) return next();

        const end = res.end.bind(res) as (...args: unknown[]) => typeof res;
        res.end = ((...args: unknown[]) => {
          const [chunk, encoding] = args;
          const done = args.find((arg) => typeof arg === "function");
          const type = String(res.getHeader("Content-Type") ?? "");
          const compressible =
            (typeof chunk === "string" || Buffer.isBuffer(chunk)) &&
            !res.headersSent &&
            res.statusCode === 200 &&
            !res.hasHeader("Content-Encoding") &&
            COMPRESSIBLE_TYPE.test(type);
          if (!compressible) return end(...args);
          const body = Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk, typeof encoding === "string" ? (encoding as BufferEncoding) : "utf8");
          if (body.length < COMPRESSION_MIN_BYTES) return end(...args);

          gzip(body, (error, zipped) => {
            if (error) {
              end(body, done);
              return;
            }
            const vary = [res.getHeader("Vary"), "Accept-Encoding"];
            res.setHeader("Vary", vary.filter(Boolean).join(", "));
            res.setHeader("Content-Encoding", "gzip");
            res.removeHeader("Content-Length");
            end(zipped, done);
          });
          return res;
        }) as typeof res.end;
        next();
      });
    },
  };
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

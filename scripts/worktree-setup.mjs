#!/usr/bin/env node
/**
 * Prepares a git worktree so `pnpm dev` works in it side by side with the main
 * checkout (and with other worktrees), without sharing ports or data:
 *
 *   1. Copies `.env.local` (Convex URLs, Clerk keys, …) from the main checkout.
 *   2. Copies the local Convex deployment (SQLite database + file storage)
 *      with a consistent SQLite backup, so the data is there from the first
 *      run — then gives the copy its own deployment name, admin key and free
 *      ports so it never collides with the backend running in the main
 *      checkout.
 *   3. Picks a free Vite port and writes it as `PORT` to `.env.local`;
 *      `vite.config.ts` and `src/start.ts` honour it, so Clerk trusts the new
 *      localhost origin.
 *   4. Boots the copied deployment once to set `CLERK_FRONTEND_API_URL` on it
 *      (derived from the publishable key), then shuts it down.
 *
 * Adapted from new-arca-sdk's `scripts/worktree-setup.mjs` (single app).
 *
 * Usage (from anywhere inside the worktree):
 *
 *   pnpm worktree:setup [--force] [--no-install] [--skip-clerk]
 *                       [--from <main checkout>]
 *
 *   --force      Replace `.env.local` and the Convex state even if the
 *                worktree already has them.
 *   --no-install Do not run `pnpm install`; node_modules must already exist.
 *   --skip-clerk Do not boot the deployment to set CLERK_FRONTEND_API_URL.
 *   --from <dir> Main checkout to copy from (default: the worktree's
 *                `git rev-parse --git-common-dir` parent).
 */

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync, backup } from "node:sqlite";

const CONVEX_STATE_DIR = path.join(".convex", "local", "default");
const CLERK_ENV_VAR = "CLERK_FRONTEND_API_URL";
/** Where `convex dev` caches the backend binaries it downloads. */
const CONVEX_BINARIES_DIR = path.join(os.homedir(), ".cache", "convex", "binaries");
const MAX_SLOTS = 60;

main().catch((error) => {
  console.error(`\n✖ ${error.message}`);
  process.exit(1);
});

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const worktreeRoot = git(["rev-parse", "--show-toplevel"]);
  const mainRoot = options.from ?? path.dirname(path.resolve(git(["rev-parse", "--git-common-dir"])));

  if (path.resolve(mainRoot) === path.resolve(worktreeRoot)) {
    throw new Error(
      `${worktreeRoot} is the main checkout, not a worktree. Run this from a worktree, or pass --from <main checkout>.`,
    );
  }
  for (const dir of [mainRoot, worktreeRoot]) {
    if (!fs.existsSync(path.join(dir, "convex", "schema.ts"))) {
      throw new Error(`${dir} does not look like the lossabios repo root.`);
    }
  }
  const sourceEnvPath = path.join(mainRoot, ".env.local");
  if (!fs.existsSync(sourceEnvPath)) {
    throw new Error(`${sourceEnvPath} does not exist; nothing to copy.`);
  }

  const slug = worktreeSlug(worktreeRoot);
  console.log(`Main checkout: ${mainRoot}`);
  console.log(`Worktree:      ${worktreeRoot} (slug "${slug}")\n`);

  if (!fs.existsSync(path.join(worktreeRoot, "node_modules"))) {
    if (options.install) {
      console.log("▸ pnpm install (node_modules is missing)");
      execFileSync("pnpm", ["install", "--prefer-offline"], { cwd: worktreeRoot, stdio: "inherit" });
      console.log();
    } else {
      throw new Error("`--no-install` requires node_modules: run `pnpm install` first or omit the flag.");
    }
  }

  const targetEnvPath = path.join(worktreeRoot, ".env.local");
  const sourceEnvText = fs.readFileSync(sourceEnvPath, "utf8");
  const sourceEnv = parseEnv(sourceEnvText);

  // 1. Convex state ------------------------------------------------------------
  const sourceState = path.join(mainRoot, CONVEX_STATE_DIR);
  const targetState = path.join(worktreeRoot, CONVEX_STATE_DIR);
  const sourceConfig = readJson(path.join(sourceState, "config.json"));

  // config.json (backend ports, deployment name) and .env.local (the URLs the
  // app dials, PORT) describe one setup. Whatever survives a re-run dictates the
  // values for whatever gets (re)generated, so they can never point at
  // different backends.
  const keptConfig = options.force ? null : readJson(path.join(targetState, "config.json"));
  const keptEnv = options.force || !fs.existsSync(targetEnvPath) ? null : parseEnv(fs.readFileSync(targetEnvPath, "utf8"));
  const kept = keptConfig
    ? { deploymentName: keptConfig.deploymentName, cloud: keptConfig.ports?.cloud, site: keptConfig.ports?.site, app: Number(keptEnv?.PORT) }
    : keptEnv
      ? { deploymentName: keptEnv.CONVEX_DEPLOYMENT?.replace(/^anonymous:/, ""), cloud: urlPort(keptEnv.VITE_CONVEX_URL), site: urlPort(keptEnv.VITE_CONVEX_SITE_URL), app: Number(keptEnv.PORT) }
      : {};
  const fresh = portsFor(await pickSlot(slug, worktreeRoot));
  const ports = { app: kept.app || fresh.app, cloud: kept.cloud || fresh.cloud, site: kept.site || fresh.site };
  let deploymentName = kept.deploymentName || sourceConfig?.deploymentName || "anonymous-lossabios";
  let wroteState = false;

  if (keptConfig) {
    console.log(`▸ Convex state already present (${deploymentName}); keeping it. Use --force to replace.`);
  } else if (sourceConfig === null) {
    console.log("▸ The main checkout has no local Convex deployment; `npx convex dev` will create an empty one.");
  } else {
    fs.rmSync(targetState, { recursive: true, force: true });
    fs.mkdirSync(targetState, { recursive: true });
    fs.writeFileSync(path.join(path.dirname(path.dirname(targetState)), ".gitignore"), "/*\n");

    const sourceDb = path.join(sourceState, "convex_local_backend.sqlite3");
    if (fs.existsSync(sourceDb)) {
      await backupSqlite(sourceDb, path.join(targetState, "convex_local_backend.sqlite3"));
    }
    const sourceStorage = path.join(sourceState, "convex_local_storage");
    if (fs.existsSync(sourceStorage)) {
      fs.cpSync(sourceStorage, path.join(targetState, "convex_local_storage"), { recursive: true });
    }

    const credentials = renameDeployment(sourceConfig, kept.deploymentName || `anonymous-lossabios-${slug}`);
    deploymentName = credentials.deploymentName;
    const config = {
      ...sourceConfig,
      ports: { cloud: ports.cloud, site: ports.site },
      adminKey: credentials.adminKey,
      instanceSecret: credentials.instanceSecret,
      deploymentName,
    };
    fs.writeFileSync(path.join(targetState, "config.json"), JSON.stringify(config));
    wroteState = true;
    console.log(`▸ Convex data copied as deployment ${deploymentName} on ports ${ports.cloud}/${ports.site}`);
  }

  // 2. .env.local (after the deployment name is final) -------------------------
  const portComment = "# Dev server port for this worktree (see scripts/worktree-setup.mjs)";
  if (keptEnv) {
    if (keptEnv.PORT) {
      console.log("▸ .env.local already present; keeping it. Use --force to replace.");
    } else {
      // Set up before worktrees had their own Vite port.
      fs.writeFileSync(targetEnvPath, setEnvVar(fs.readFileSync(targetEnvPath, "utf8"), "PORT", String(ports.app), portComment));
      console.log(`▸ .env.local already present; added PORT=${ports.app}. Use --force to replace it.`);
    }
  } else {
    let text = sourceEnvText;
    text = setEnvVar(text, "CONVEX_DEPLOYMENT", `anonymous:${deploymentName}`);
    text = setEnvVar(text, "VITE_CONVEX_URL", `http://127.0.0.1:${ports.cloud}`);
    text = setEnvVar(text, "VITE_CONVEX_SITE_URL", `http://127.0.0.1:${ports.site}`);
    text = setEnvVar(text, "PORT", String(ports.app), portComment);
    fs.writeFileSync(targetEnvPath, text);
    console.log(`▸ .env.local written (PORT=${ports.app})`);
  }

  // 3. CLERK_FRONTEND_API_URL on the copied deployment --------------------------
  let clerkCommand = null;
  // The keys the app will actually run with: a kept .env.local may use
  // another Clerk instance than the source checkout.
  const frontendApiUrl = clerkFrontendApiUrl((keptEnv ?? sourceEnv).VITE_CLERK_PUBLISHABLE_KEY);
  if (frontendApiUrl === null) {
    console.log(`▸ No Clerk publishable key in .env.local; skipping ${CLERK_ENV_VAR}.`);
  } else if (!wroteState) {
    console.log(`▸ Convex state unchanged; not touching ${CLERK_ENV_VAR}.`);
  } else if (options.skipClerk) {
    clerkCommand = `pnpm convex env set ${CLERK_ENV_VAR} ${frontendApiUrl}`;
    console.log(`▸ Skipping the Clerk step; run later: ${clerkCommand}`);
  } else {
    console.log(`▸ Booting the deployment once to set ${CLERK_ENV_VAR}=${frontendApiUrl} …`);
    try {
      await withConvexBackend({ appDir: worktreeRoot, cloudPort: ports.cloud, deploymentName, backendVersion: sourceConfig.backendVersion }, () => {
        execFileSync("pnpm", ["exec", "convex", "env", "set", CLERK_ENV_VAR, frontendApiUrl], {
          cwd: worktreeRoot,
          stdio: ["ignore", "inherit", "inherit"],
        });
      });
      console.log(`  · ${CLERK_ENV_VAR} set.`);
    } catch (error) {
      clerkCommand = `pnpm convex env set ${CLERK_ENV_VAR} ${frontendApiUrl}`;
      console.log(`  ⚠ Could not set ${CLERK_ENV_VAR} automatically: ${error.message}`);
    }
  }

  console.log(`\nReady. App http://localhost:${ports.app}   Convex http://127.0.0.1:${ports.cloud} (${deploymentName})\n`);
  console.log("Start with:  pnpm dev");
  if (clerkCommand) {
    console.log(`\nStill needed once \`pnpm dev\` is running (Convex backend up):\n  ${clerkCommand}`);
  }
}

/**
 * Gives the copied deployment its own name and admin key (the key is an HMAC
 * of the instance name, so a rename needs the backend's `keygen`). Falls back
 * to the source credentials when no cached backend binary can sign a new one;
 * the copy still gets its own ports, so it never collides with the original.
 */
function renameDeployment(sourceConfig, deploymentName) {
  const binary = findBackendBinary(sourceConfig.backendVersion);
  if (binary === null) {
    console.log("  ⚠ No cached Convex backend binary; keeping the original deployment name and admin key.");
    return {
      deploymentName: sourceConfig.deploymentName,
      adminKey: sourceConfig.adminKey,
      instanceSecret: sourceConfig.instanceSecret,
    };
  }
  const instanceSecret = sourceConfig.instanceSecret;
  const adminKey = execFileSync(
    binary,
    ["keygen", "admin-key", "--instance-name", deploymentName, "--instance-secret", instanceSecret],
    { encoding: "utf8" },
  ).trim();
  return { deploymentName, adminKey, instanceSecret };
}

function findBackendBinary(preferredVersion) {
  const exe = process.platform === "win32" ? "convex-local-backend.exe" : "convex-local-backend";
  const candidates = [];
  if (preferredVersion) candidates.push(preferredVersion);
  if (fs.existsSync(CONVEX_BINARIES_DIR)) {
    candidates.push(...fs.readdirSync(CONVEX_BINARIES_DIR).sort().reverse());
  }
  for (const version of candidates) {
    const file = path.join(CONVEX_BINARIES_DIR, version, exe);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/**
 * Runs `convex dev` in the worktree until its first push has finished,
 * executes `task`, then shuts the whole process group down (SIGINT is what
 * the CLI listens to for a clean stop; it takes the backend with it).
 *
 * The backend version is pinned to the one the data was copied from: the CLI
 * would otherwise upgrade the deployment (export, swap binaries, import) on
 * this boot, and a backend answering on the port does not mean that dance is
 * over. The user's own `pnpm dev` performs the upgrade, exactly as it would
 * in the main checkout.
 */
async function withConvexBackend({ appDir, cloudPort, deploymentName, backendVersion }, task) {
  const args = ["exec", "convex", "dev", "--typecheck", "disable", "--tail-logs", "disable"];
  if (backendVersion) args.push("--local-backend-version", backendVersion);
  const child = spawn("pnpm", args, {
    cwd: appDir,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  let done = false;
  exited.then(() => (done = true));

  const stop = async () => {
    if (!done) {
      try {
        process.kill(-child.pid, "SIGINT");
      } catch {
        child.kill("SIGINT");
      }
      await Promise.race([exited, sleep(15_000)]);
      if (!done) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          /* already gone */
        }
      }
    }
    await waitFor(() => isPortFree(cloudPort), 15_000);
  };

  try {
    const up = await waitFor(async () => {
      // A failed push leaves the CLI watching for changes forever; bail out.
      // (The very variable this step sets is missing on a fresh copy, so a
      // push that fails on it still means the backend is up.)
      if (/\[ERROR\]/.test(output)) return true;
      const pushed = /Convex functions ready/.test(output) || output.includes(CLERK_ENV_VAR);
      if (done || !pushed) return done;
      try {
        const response = await fetch(`http://127.0.0.1:${cloudPort}/instance_name`, {
          signal: AbortSignal.timeout(2_000),
        });
        return response.ok && (await response.text()) === deploymentName;
      } catch {
        return false;
      }
    }, 120_000);
    if (done || !up || /\[ERROR\]/.test(output)) {
      throw new Error(`convex dev did not bring up ${deploymentName} on port ${cloudPort}.\n${indent(output)}`);
    }
    await task();
  } finally {
    await stop();
  }
}

// ---------------------------------------------------------------------------
// Ports

/**
 * Every worktree gets a "slot" derived from its directory name, which maps to
 * a Vite port and a pair of Convex ports away from the defaults the main
 * checkout uses (3000, and 3210/3211). If any port of the slot is taken, the
 * next slot is tried.
 */
async function pickSlot(slug, worktreeRoot) {
  const hash = createHash("sha256").update(slug).digest();
  const start = (hash.readUInt16BE(0) % MAX_SLOTS) + 1;
  // Ports this same worktree already uses count as ours (re-runs while it is up).
  const ours = currentWorktreePorts(worktreeRoot);
  for (let attempt = 0; attempt < MAX_SLOTS; attempt++) {
    const slot = ((start - 1 + attempt) % MAX_SLOTS) + 1;
    const { app, cloud, site } = portsFor(slot);
    const busy = [];
    for (const port of [app, cloud, site]) {
      if (!(await isPortFree(port))) busy.push(port);
    }
    if (busy.every((port) => ours.includes(port))) return slot;
  }
  throw new Error("Could not find a free set of ports for this worktree.");
}

function portsFor(slot) {
  return { app: 3000 + slot, cloud: 3210 + 10 * slot, site: 3210 + 10 * slot + 1 };
}

function currentWorktreePorts(worktreeRoot) {
  const envPath = path.join(worktreeRoot, ".env.local");
  if (!fs.existsSync(envPath)) return [];
  const env = parseEnv(fs.readFileSync(envPath, "utf8"));
  return [Number(env.PORT), urlPort(env.VITE_CONVEX_URL), urlPort(env.VITE_CONVEX_SITE_URL)].filter(Boolean);
}

/** Port of a URL such as `http://127.0.0.1:3470`, or null when unusable. */
function urlPort(url) {
  try {
    return url ? Number(new URL(url).port) || null : null;
  } catch {
    return null;
  }
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    // "::" is dual-stack on Linux/macOS, so it also collides with 0.0.0.0 and
    // ::1 listeners (the Convex backend and Vite respectively).
    server.listen({ port, host: "::" }, () => server.close(() => resolve(true)));
  }).then((free) =>
    free
      ? new Promise((resolve) => {
          const server = net.createServer();
          server.unref();
          server.once("error", () => resolve(false));
          server.listen({ port, host: "0.0.0.0" }, () => server.close(() => resolve(true)));
        })
      : false,
  );
}

// ---------------------------------------------------------------------------
// Helpers

function parseArgs(argv) {
  const options = { force: false, install: true, skipClerk: false, from: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") options.force = true;
    else if (arg === "--no-install") options.install = false;
    else if (arg === "--skip-clerk") options.skipClerk = true;
    else if (arg === "--from") options.from = path.resolve(argv[++i] ?? "");
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: pnpm worktree:setup [--force] [--no-install] [--skip-clerk] [--from <main checkout>]");
      process.exit(0);
    } else throw new Error(`Unknown argument ${arg}`);
  }
  return options;
}

function worktreeSlug(worktreeRoot) {
  return path
    .basename(worktreeRoot)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(-20);
}

/**
 * Clerk publishable keys are `pk_<env>_<base64(frontend-api-host + "$")>`,
 * which is exactly the domain Convex's auth.config.ts needs.
 */
function clerkFrontendApiUrl(publishableKey) {
  const match = publishableKey?.match(/^pk_(?:test|live)_(.+)$/);
  if (!match) return null;
  const host = Buffer.from(match[1], "base64").toString("utf8").replace(/\$$/, "");
  return /^[a-z0-9.-]+$/i.test(host) ? `https://${host}` : null;
}

/** Consistent copy of a SQLite database that another process may be writing. */
async function backupSqlite(source, target) {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, target);
  } finally {
    db.close();
  }
}

function parseEnv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || line.trim().startsWith("#")) continue;
    let value = match[2];
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "");
    env[match[1]] = value;
  }
  return env;
}

/** Replaces `NAME=…` in place, or appends it, keeping everything else intact. */
function setEnvVar(text, name, value, comment = null) {
  const line = `${name}=${value}`;
  const pattern = new RegExp(`^${name}\\s*=.*$`, "m");
  if (pattern.test(text)) return text.replace(pattern, line);
  const separator = text.length === 0 || text.endsWith("\n") ? "\n" : "\n\n";
  return `${text}${separator}${comment ? `${comment}\n` : ""}${line}\n`;
}

function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Runs git against the repository that contains the current directory. Git
 * hooks and some tools export GIT_DIR / GIT_WORK_TREE, which would redirect
 * `rev-parse` to a different checkout and make the script copy state between
 * the wrong trees, so those overrides are dropped.
 */
function git(args) {
  const env = { ...process.env };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ]) {
    delete env[key];
  }
  return execFileSync("git", args, { encoding: "utf8", env }).trim();
}

async function waitFor(predicate, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(intervalMs);
  }
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function indent(text) {
  return text
    .trim()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}

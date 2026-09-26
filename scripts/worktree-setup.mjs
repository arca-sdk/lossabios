#!/usr/bin/env node
/**
 * Prepares a git worktree so `pnpm dev` + `npx convex dev` work in it side by
 * side with the main checkout (and with other worktrees), without sharing
 * ports or data:
 *
 *   1. Copies `.env.local` from the main checkout.
 *   2. Copies the local Convex deployment (SQLite database + file storage)
 *      with a consistent SQLite backup, so the data is there from the first
 *      run — then gives the copy its own deployment name, admin key and free
 *      ports so it never collides with the backend running in the main
 *      checkout.
 *
 * Vite needs no port of its own: `vite dev` moves to the next free port when
 * 3000 is taken.
 *
 * Adapted from new-arca-sdk's `scripts/worktree-setup.mjs` (single app, no
 * Clerk).
 *
 * Usage (from anywhere inside the worktree):
 *
 *   pnpm worktree:setup [--force] [--no-install] [--from <main checkout>]
 *
 *   --force      Replace `.env.local` and the Convex state even if the
 *                worktree already has them.
 *   --no-install Do not run `pnpm install`; node_modules must already exist.
 *   --from <dir> Main checkout to copy from (default: the worktree's
 *                `git rev-parse --git-common-dir` parent).
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync, backup } from "node:sqlite";

const CONVEX_STATE_DIR = path.join(".convex", "local", "default");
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

  // 1. Convex state ------------------------------------------------------------
  const sourceState = path.join(mainRoot, CONVEX_STATE_DIR);
  const targetState = path.join(worktreeRoot, CONVEX_STATE_DIR);
  const sourceConfig = readJson(path.join(sourceState, "config.json"));

  // config.json (backend ports, deployment name) and .env.local (the URLs the
  // app dials) describe one setup. Whatever survives a re-run dictates the
  // values for whatever gets (re)generated, so they can never point at
  // different backends.
  const keptConfig = options.force ? null : readJson(path.join(targetState, "config.json"));
  const keptEnv = options.force || !fs.existsSync(targetEnvPath) ? null : parseEnv(fs.readFileSync(targetEnvPath, "utf8"));
  const kept = keptConfig
    ? { deploymentName: keptConfig.deploymentName, cloud: keptConfig.ports?.cloud, site: keptConfig.ports?.site }
    : keptEnv
      ? { deploymentName: keptEnv.CONVEX_DEPLOYMENT?.replace(/^anonymous:/, ""), cloud: urlPort(keptEnv.VITE_CONVEX_URL), site: urlPort(keptEnv.VITE_CONVEX_SITE_URL) }
      : {};
  const fresh = portsFor(await pickSlot(slug, worktreeRoot));
  const ports = { cloud: kept.cloud || fresh.cloud, site: kept.site || fresh.site };
  let deploymentName = kept.deploymentName || sourceConfig?.deploymentName || "anonymous-lossabios";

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
    console.log(`▸ Convex data copied as deployment ${deploymentName} on ports ${ports.cloud}/${ports.site}`);
  }

  // 2. .env.local (after the deployment name is final) -------------------------
  if (keptEnv) {
    console.log("▸ .env.local already present; keeping it. Use --force to replace.");
  } else {
    let text = sourceEnvText;
    text = setEnvVar(text, "CONVEX_DEPLOYMENT", `anonymous:${deploymentName}`);
    text = setEnvVar(text, "VITE_CONVEX_URL", `http://127.0.0.1:${ports.cloud}`);
    text = setEnvVar(text, "VITE_CONVEX_SITE_URL", `http://127.0.0.1:${ports.site}`);
    fs.writeFileSync(targetEnvPath, text);
    console.log("▸ .env.local written");
  }

  console.log(`\nReady. Convex http://127.0.0.1:${ports.cloud} (${deploymentName})\n`);
  console.log("Start with:  npx convex dev   and   pnpm dev");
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

// ---------------------------------------------------------------------------
// Ports

/**
 * Every worktree gets a "slot" derived from its directory name, which maps to
 * a pair of Convex ports well away from the defaults the main checkout uses
 * (3210/3211). If either port of the slot is taken, the next slot is tried.
 */
async function pickSlot(slug, worktreeRoot) {
  const hash = createHash("sha256").update(slug).digest();
  const start = (hash.readUInt16BE(0) % MAX_SLOTS) + 1;
  // Ports this same worktree already uses count as ours (re-runs while it is up).
  const ours = currentWorktreePorts(worktreeRoot);
  for (let attempt = 0; attempt < MAX_SLOTS; attempt++) {
    const slot = ((start - 1 + attempt) % MAX_SLOTS) + 1;
    const { cloud, site } = portsFor(slot);
    const busy = [];
    for (const port of [cloud, site]) {
      if (!(await isPortFree(port))) busy.push(port);
    }
    if (busy.every((port) => ours.includes(port))) return slot;
  }
  throw new Error("Could not find a free pair of ports for this worktree.");
}

function portsFor(slot) {
  return { cloud: 3210 + 10 * slot, site: 3210 + 10 * slot + 1 };
}

function currentWorktreePorts(worktreeRoot) {
  const envPath = path.join(worktreeRoot, ".env.local");
  if (!fs.existsSync(envPath)) return [];
  const env = parseEnv(fs.readFileSync(envPath, "utf8"));
  return [urlPort(env.VITE_CONVEX_URL), urlPort(env.VITE_CONVEX_SITE_URL)].filter(Boolean);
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
  const options = { force: false, install: true, from: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") options.force = true;
    else if (arg === "--no-install") options.install = false;
    else if (arg === "--from") options.from = path.resolve(argv[++i] ?? "");
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: pnpm worktree:setup [--force] [--no-install] [--from <main checkout>]");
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
function setEnvVar(text, name, value) {
  const line = `${name}=${value}`;
  const pattern = new RegExp(`^${name}\\s*=.*$`, "m");
  if (pattern.test(text)) return text.replace(pattern, line);
  const separator = text.length === 0 || text.endsWith("\n") ? "" : "\n";
  return `${text}${separator}${line}\n`;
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

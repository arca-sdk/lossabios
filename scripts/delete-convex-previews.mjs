#!/usr/bin/env node
/**
 * Deletes the Convex preview deployments of this project that belong to the
 * given git branches. Vercel's `npx convex deploy` claims one preview per
 * branch and Convex only expires them days later, so merged branches keep
 * eating the team's deployment quota until then.
 *
 * `.github/workflows/convex-preview-cleanup.yml` runs this when a pull request
 * closes. It also works by hand, e.g. to clear every already-merged branch:
 *
 *   gh pr list --state merged --limit 200 --json headRefName --jq '.[].headRefName' \
 *     | xargs pnpm convex:delete-previews --dry-run
 *
 * Usage:
 *
 *   CONVEX_TEAM_ACCESS_TOKEN=... pnpm convex:delete-previews <branch ...> [--dry-run]
 *
 *   branch     Git branch whose previews are deleted. `convex deploy` uses the
 *              raw branch name as the preview identifier, so it must match
 *              exactly.
 *   --dry-run  List what would be deleted without deleting it.
 *
 * Only deployments of type `preview` in the `lossabios` project are ever
 * listed or deleted. The token reaches every project of the team, and the
 * team's other projects get previews for their own branches, which may share
 * a name with one here; dev and prod deployments are out of reach too.
 *
 * Adapted from new-arca-sdk's `scripts/delete-convex-previews.mjs`, which
 * covers every project of its team (one per app).
 */

const API = "https://api.convex.dev/v1";
const TOKEN_ENV_VAR = "CONVEX_TEAM_ACCESS_TOKEN";
/** This repo's Convex project, as in dashboard.convex.dev/t/<team>/<project>. */
const PROJECT_SLUG = "lossabios";

main().catch((error) => {
  console.error(`\n✖ ${error.message}`);
  process.exit(1);
});

async function main() {
  const { branches, dryRun } = parseArgs(process.argv.slice(2));
  const token = process.env[TOKEN_ENV_VAR];
  if (!token) {
    throw new Error(
      `${TOKEN_ENV_VAR} is not set. Create a token in the Convex dashboard under Team Settings → Access Tokens, in the team that owns the ${PROJECT_SLUG} project.`,
    );
  }

  const details = await api(token, "GET", "/token_details");
  if (details.type !== "teamToken") {
    throw new Error(`${TOKEN_ENV_VAR} must be a team access token, got a "${details.type}".`);
  }

  const project = await findProject(token, details.teamId);
  const previews = await listPreviews(token, project.id);
  const matches = previews.filter((preview) => branches.has(preview.previewIdentifier));
  console.log(
    `${previews.length} preview deployment(s) in ${project.teamSlug}/${project.slug}, ${matches.length} for ${[...branches].join(", ")}.`,
  );

  let failed = 0;
  for (const preview of matches) {
    const label = `${preview.name} (${preview.previewIdentifier})`;
    if (dryRun) {
      console.log(`  · Would delete ${label}`);
      continue;
    }
    try {
      await api(token, "POST", `/deployments/${preview.name}/delete`);
      console.log(`  ✔ Deleted ${label}`);
    } catch (error) {
      // Convex expired it, or another run deleted it, since it was listed.
      if (error.status === 404) {
        console.log(`  · ${label} was already gone`);
        continue;
      }
      failed += 1;
      console.error(`  ✖ ${label}: ${error.message}`);
    }
  }
  if (failed > 0) {
    throw new Error(`${failed} preview deployment(s) could not be deleted.`);
  }
}

function parseArgs(args) {
  const branches = new Set();
  let dryRun = false;
  for (const arg of args) {
    if (arg === "--dry-run") dryRun = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}.`);
    else branches.add(arg);
  }
  if (branches.size === 0) {
    throw new Error("Pass at least one branch name.");
  }
  return { branches, dryRun };
}

async function findProject(token, teamId) {
  try {
    return await api(token, "GET", `/teams/${teamId}/projects/${PROJECT_SLUG}`);
  } catch (error) {
    if (error.status === 404) {
      throw new Error(
        `The team of ${TOKEN_ENV_VAR} has no "${PROJECT_SLUG}" project; the token must belong to the team that owns it.`,
      );
    }
    throw error;
  }
}

/** Every preview deployment of the project. */
async function listPreviews(token, projectId) {
  const deployments = await api(token, "GET", `/projects/${projectId}/list_deployments?deploymentType=preview`);
  // The filter is applied server-side; checking again keeps a dev or prod
  // deployment, or another project's, from ever reaching the delete call.
  return deployments.filter((item) => item.deploymentType === "preview" && item.projectId === projectId);
}

async function api(token, method, path) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await response.text();
  if (!response.ok) {
    throw Object.assign(new Error(`${method} ${path} → ${response.status} ${body}`), {
      status: response.status,
    });
  }
  return body ? JSON.parse(body) : null;
}

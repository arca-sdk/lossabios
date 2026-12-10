import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, mutation, query, type QueryCtx } from "./_generated/server";
import { requireOrg, requireOrgId, restaurantOrgId } from "./auth";
import { DEFAULT_MENU, menuContentValidator, normalizeMenu, validateMenu } from "./lib/menu";
import { readSiteUrl } from "./lib/mercadoPago";
import { report, type Report } from "./monitoring";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

/**
 * The menu (/menu), which the staff edit in /admin/menu. Its shape and rules
 * are in `lib/menu.ts`.
 *
 * On Vercel, /menu is an ISR page: the server renders it with `get`, and
 * Vercel keeps that HTML for every visitor. Each save has Vercel render it
 * again (`renderPage`), and the page follows `get` live once it loads, so a
 * save shows up everywhere within seconds, without a deploy (README, "The
 * menu").
 */

function savedMenu(ctx: QueryCtx, orgId: string) {
  return ctx.db
    .query("menus")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

/**
 * The menu /menu shows: the one the staff saved, or `DEFAULT_MENU` until
 * they do (or on a deployment without `RESTAURANT_ORG_ID`, so /menu is never
 * rendered empty). Public.
 */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const orgId = restaurantOrgId();
    if (!orgId) return DEFAULT_MENU;
    return (await savedMenu(ctx, orgId))?.content ?? DEFAULT_MENU;
  },
});

/**
 * The same for /admin/menu, with the version a save must name. Version 0 is
 * `DEFAULT_MENU`, before the first save.
 */
export const forStaff = query({
  args: {},
  handler: async (ctx) => {
    const orgId = await requireOrgId(ctx);
    const saved = await savedMenu(ctx, orgId);
    return saved
      ? { content: saved.content, version: saved.version, updatedAt: saved.updatedAt }
      : { content: DEFAULT_MENU, version: 0, updatedAt: null };
  },
});

/**
 * Shape of `ConvexError.data` thrown by `save`. `conflict`: someone saved the
 * menu after this edit started, and saving it would undo their changes.
 */
export type SaveMenuError = { kind: "invalid" | "conflict"; message: string };

/**
 * Replaces the menu with `content`, edited from `version` (`forStaff`).
 * Returns the new version.
 */
export const save = mutation({
  args: { content: menuContentValidator, version: v.number() },
  handler: async (ctx, args) => {
    const { orgId, userId } = await requireOrg(ctx);

    const content = normalizeMenu(args.content);
    const invalid = validateMenu(content);
    if (invalid) {
      throw new ConvexError<SaveMenuError>({ kind: "invalid", message: invalid });
    }

    const saved = await savedMenu(ctx, orgId);
    const current = saved?.version ?? 0;
    if (args.version !== current) {
      throw new ConvexError<SaveMenuError>({
        kind: "conflict",
        message:
          "Alguien guardó cambios en el menú mientras lo editabas. Descartá los tuyos para ver los suyos, y volvé a hacerlos.",
      });
    }

    const fields = { content, version: current + 1, updatedAt: Date.now(), updatedBy: userId };
    if (saved) {
      await ctx.db.patch(saved._id, fields);
    } else {
      await ctx.db.insert("menus", { orgId, ...fields });
    }
    // Runs only if the save commits.
    await ctx.scheduler.runAfter(0, internal.menu.renderPage, {});
    return fields.version;
  },
});

/** How long Vercel gets to take the request to render /menu again. */
const RENDER_PAGE_TIMEOUT_MS = 15_000;

/**
 * Asks Vercel to render /menu (at `SITE_URL`) again, so its HTML has the menu
 * just saved. `ISR_BYPASS_TOKEN` is the same secret as in the Vercel project;
 * without it (local and preview deployments) there is nothing to ask, and a
 * page left as it was still gets the new menu once it loads, and is rendered
 * again within the hour.
 */
export const renderPage = internalAction({
  args: {},
  handler: async () => {
    const token = process.env.ISR_BYPASS_TOKEN?.trim();
    if (!token) return;
    const url = `${readSiteUrl()}/menu`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RENDER_PAGE_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method: "HEAD",
        headers: { "x-prerender-revalidate": token },
        signal: controller.signal,
      });
      if (!response.ok) await report(renderFailed(url, `HTTP ${response.status}`));
    } catch (error) {
      await report(renderFailed(url, error instanceof Error ? error.message : String(error)));
    } finally {
      clearTimeout(timer);
    }
  },
});

/** The saved menu is live, but /menu's stored HTML stays old for up to an hour. */
function renderFailed(url: string, reason: string): Report {
  return {
    level: "warning",
    message: `Asking Vercel to render /menu again failed: ${reason}`,
    fingerprint: ["menu-render-failed"],
    tags: { area: "menu" },
    extra: { url },
  };
}

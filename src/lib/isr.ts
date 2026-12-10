/**
 * Pages Vercel renders on request and then keeps, serving the same HTML to
 * every visitor until it is rendered again (Incremental Static Regeneration;
 * see `vite.config.ts` and README, "The menu"). Saving the menu in
 * /admin/menu has /menu rendered again (`convex/menu.ts`).
 *
 * Whatever such a page renders reaches everyone, so it must not depend on
 * who asked: `src/start.ts` keeps Clerk out of these requests.
 */
export const ISR_PAGES: readonly string[] = ["/menu"];

/** Whether `pathname` is one of `ISR_PAGES`. */
export function isIsrPage(pathname: string): boolean {
  return ISR_PAGES.includes(pathname);
}

/**
 * The shortest `ISR_BYPASS_TOKEN` a production build accepts. Whoever has
 * the token can make Vercel skip its copy of the pages, so it must not be
 * guessable: `openssl rand -hex 32` gives 64 characters.
 */
export const ISR_BYPASS_TOKEN_MIN_LENGTH = 32;

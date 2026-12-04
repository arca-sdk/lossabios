import {
  AnalyticsExtensions,
  SessionReplayExtensions,
  ToolbarExtensions,
} from "posthog-js/dist/extension-bundles";
import posthog from "posthog-js/dist/module.slim";

/**
 * PostHog's slim build with only the parts the site uses, about 70 KB
 * gzipped against the 130 KB of the default `posthog-js`, which also
 * carries feature flags, surveys, experiments, product tours and more.
 *
 * Both imports are in this one module, loaded as a whole by
 * `src/lib/posthog.ts`, so the bundler can drop the extensions not named
 * here: importing `extension-bundles` on its own would keep them all.
 */
export const client = posthog;

/** For `__extensionClasses`. */
export const extensions = {
  // Clicks, and a page view per navigation (without it, only the first).
  ...AnalyticsExtensions,
  ...SessionReplayExtensions,
  // PostHog's toolbar, opened from its dashboard to see clicks on the page.
  ...ToolbarExtensions,
};

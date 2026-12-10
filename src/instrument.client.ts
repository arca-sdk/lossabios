import { captureException, init } from "@sentry/tanstackstart-react";

import { connectSentry, sentryOptions } from "./lib/monitoring";

/**
 * Sentry in the browser, loaded by src/client.tsx once the page is up.
 * `vite.config.ts` sets both values from the build's environment. Named
 * imports only, so the bundle leaves out the parts of the SDK not used.
 */
init({
  ...sentryOptions,
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.VITE_SENTRY_ENVIRONMENT,
});

connectSentry({ captureException });

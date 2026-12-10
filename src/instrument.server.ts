import * as Sentry from "@sentry/tanstackstart-react";

import { sentryOptions } from "./lib/monitoring";

/**
 * Sentry on the server (admin pages, server functions, the order pages
 * rendered on request). Sentry's Vite plugin finds this file by its name and
 * loads it when the production server starts; `vite dev` doesn't load it.
 * Without SENTRY_DSN nothing is sent.
 */
Sentry.init({
  ...sentryOptions,
  dsn: process.env.SENTRY_DSN,
  environment: process.env.VERCEL_ENV ?? "production",
});

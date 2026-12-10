import { StartClient } from "@tanstack/react-start/client";
import { StrictMode, startTransition, type ErrorInfo } from "react";
import { hydrateRoot } from "react-dom/client";

import { whenIdle } from "./lib/idle";
import { captureError, holdEarlyErrors } from "./lib/monitoring";
import { startPostHog } from "./lib/posthog";

/**
 * TanStack Start's default client entry, plus monitoring. Sentry loads in
 * its own chunk once the page is up (without VITE_SENTRY_DSN, a local dev
 * server, never), and what fails before then waits for it.
 */
if (import.meta.env.VITE_SENTRY_DSN) {
  const stopHolding = holdEarlyErrors();
  // If the chunk doesn't load (the connection dropped), stop keeping them
  // too: nothing will come for them.
  whenIdle(() => void import("./instrument.client").then(stopHolding, stopHolding));
}

/**
 * Render errors: those a route's error boundary catches never reach the
 * window's error handlers, where Sentry would see them.
 */
function onRenderError(error: unknown, info: ErrorInfo) {
  console.error(error);
  captureError(error, { contexts: { react: { componentStack: info.componentStack } } });
}

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
    { onCaughtError: onRenderError, onUncaughtError: onRenderError },
  );
});

startPostHog();

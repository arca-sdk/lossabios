import type * as SentrySdk from "@sentry/tanstackstart-react";
import { isNotFound, isRedirect } from "@tanstack/react-router";
import { ConvexError } from "convex/values";

import { redactPrivateDeep } from "./analytics";
import { TimeoutError } from "./with-timeout";

/**
 * Sentry settings shared by the browser (`src/instrument.client.ts`) and the
 * server (`src/instrument.server.ts`). Errors only: tracing and replay would
 * add their code to every public page.
 *
 * What Sentry collects by default (cookies, headers, request bodies, the
 * variables of each stack frame) can hold a customer's details or the staff's
 * session, so it is off. An error's stack and message are what it needs.
 */
export const sentryOptions = {
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    stackFrameVariables: false,
  },
  beforeSend(event: SentrySdk.ErrorEvent, hint: SentrySdk.EventHint) {
    // The router throws these to navigate; they aren't failures.
    const error = hint.originalException;
    if (isRedirect(error) || isNotFound(error) || isExpected(error)) return null;
    return redactPrivateDeep(event);
  },
  beforeBreadcrumb(breadcrumb: SentrySdk.Breadcrumb) {
    return redactPrivateDeep(breadcrumb);
  },
} satisfies SentrySdk.BrowserOptions;

/** How the errors made on purpose at /admin/sentry start. */
export const TEST_ERROR = "Sentry test";

type CaptureContext = { contexts: Record<string, Record<string, unknown>> };
type Sdk = Pick<typeof SentrySdk, "captureException">;

/**
 * In the browser Sentry loads after the page is up, in its own chunk
 * (src/client.tsx), so the public pages don't wait for its ~30 KB. Errors
 * caught before then wait here; a page broken from the start keeps a few.
 */
let browserSdk: Sdk | undefined;
const waiting: [unknown, CaptureContext | undefined][] = [];
const MAX_WAITING = 10;

/** Sends `error` to Sentry, now or once it has loaded. */
export function captureError(error: unknown, context?: CaptureContext): void {
  if (import.meta.env.SSR) {
    // src/instrument.server.ts set it up when the server started.
    void import("@sentry/tanstackstart-react").then((sdk) => sdk.captureException(error, context));
  } else if (browserSdk) {
    browserSdk.captureException(error, context);
  } else if (waiting.length < MAX_WAITING) {
    waiting.push([error, context]);
  }
}

/** Hands over the browser's SDK, once loaded, and what waited for it. */
export function connectSentry(sdk: Sdk): void {
  browserSdk = sdk;
  for (const [error, context] of waiting.splice(0)) sdk.captureException(error, context);
}

/**
 * Keeps the page's uncaught errors until Sentry loads and catches them
 * itself. Returns what stops keeping them.
 */
export function holdEarlyErrors(): () => void {
  const onError = (event: ErrorEvent) => captureError(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => captureError(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

/**
 * Errors the pages expect: a ConvexError carries a message meant for the
 * visitor, and a timeout means the connection is down. `beforeSend` drops
 * them however they were caught (an error boundary, an unhandled rejection).
 */
function isExpected(error: unknown): boolean {
  return error instanceof ConvexError || error instanceof TimeoutError;
}

/**
 * Sends Sentry an error that the page caught and turned into a message for
 * the visitor, unless it's one the page expects (`isExpected`). Anything
 * else (a bug in a Convex function shows up as "Server Error") is otherwise
 * only seen by whoever got the message.
 */
export function reportUnexpected(error: unknown): void {
  // Checked here too, so an expected one doesn't wait in the queue.
  if (isExpected(error)) return;
  captureError(error);
}

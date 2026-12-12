import type { PostHog } from "posthog-js/dist/module.slim";

import { redactPrivate, redactPrivateDeep } from "./analytics";
import { whenIdle } from "./idle";

/**
 * PostHog: page views, clicks and, if the project turns it on, session
 * replays of the public pages. Without VITE_POSTHOG_KEY (a local dev
 * server) it never loads.
 */
const KEY: string | undefined = import.meta.env.VITE_POSTHOG_KEY;
const HOST: string = import.meta.env.VITE_POSTHOG_HOST || "https://us.i.posthog.com";

/**
 * Text a replay shows as asterisks: elements marked `ph-mask` hold what the
 * customer typed or what we know about them (phone, booking, order). Typed
 * values are masked anyway (`maskAllInputs`). Attributes aren't text: see
 * `maskAttributeFn` below.
 */
const MASKED_TEXT = ".ph-mask, .ph-mask *";

let posthog: PostHog | undefined;

/** Funnel steps recorded while PostHog was still loading. */
const waiting: Parameters<typeof track>[] = [];
const MAX_WAITING = 10;

/**
 * The staff's pages aren't for analytics, and they show every customer's
 * details: PostHog doesn't start on them, and entering them from a public
 * page stops it (`stopPostHog`).
 */
function onAdmin(): boolean {
  return window.location.pathname.startsWith("/admin");
}

/** Set by `stopPostHog`, until a public page is loaded afresh. */
let stopped = false;

/**
 * Stops PostHog for the rest of this page's life: nothing more is sent, the
 * replay stops recording, and what it had not sent yet is dropped. The
 * /admin route calls it before any of its pages render (src/routes/admin.tsx).
 * Dropping by the address at the time of sending isn't enough: a replay sends
 * what it recorded a couple of seconds later, by when the staff may be back
 * on a public page.
 */
export function stopPostHog(): void {
  if (stopped) return;
  stopped = true;
  waiting.length = 0;
  posthog?.stopSessionRecording();
}

/**
 * Loads PostHog once the page is idle, in its own chunk (about 70 KB
 * gzipped, see `posthog-client.ts`), so it never delays the page itself. A
 * page view is still recorded for the address it loads on.
 */
export function startPostHog(): void {
  const key = KEY;
  if (!key || onAdmin()) {
    stopped = true;
    return;
  }
  whenIdle(() => {
    void import("./posthog-client").then(({ client, extensions }) => {
      if (stopped) return;
      client.init(key, {
        __extensionClasses: extensions,
        api_host: HOST,
        defaults: "2026-08-30",
        person_profiles: "identified_only",
        // Sentry has the errors.
        capture_exceptions: false,
        session_recording: {
          maskAllInputs: true,
          maskTextSelector: MASKED_TEXT,
          // A replay keeps each element's attributes, out of `before_send`'s
          // reach (it gets them compressed): a link's address can hold a
          // token or the WhatsApp message with the customer's details.
          maskAttributeFn: (_name, value) => redactPrivate(value),
          // Nor does `before_send` reach the addresses a replay keeps: the
          // page's own, shown above the recording, and, with network timing
          // on in the project, each request's. Both pass through here.
          maskCapturedNetworkRequestFn: (request) => ({
            ...request,
            name: redactPrivate(request.name),
          }),
          // What the customer typed travels in request bodies, and with a
          // function above PostHog no longer scrubs them itself: they stay
          // out even if the project's settings ask for them.
          recordHeaders: false,
          recordBody: false,
        },
        before_send: (event) => {
          // In case /admin was reached some way that skipped `stopPostHog`.
          if (onAdmin()) stopPostHog();
          return event && !stopped ? redactPrivateDeep(event) : null;
        },
      });
      posthog = client;
      for (const step of waiting.splice(0)) track(...step);
    });
  });
}

/**
 * Records one of the steps the funnels are made of. Sent at once rather than
 * batched, as the page may leave for Mercado Pago right after. A step taken
 * before PostHog has loaded (the first seconds of a visit) waits for it.
 */
export function track(
  event: AnalyticsEvent,
  properties?: Record<string, string | number | boolean>,
): void {
  if (stopped) return;
  if (posthog) posthog.capture(event, properties, { send_instantly: true });
  else if (waiting.length < MAX_WAITING) waiting.push([event, properties]);
}

export type AnalyticsEvent =
  /** /reserva saved a booking. */
  | "reservation_confirmed"
  /** /navidad saved an order. */
  | "christmas_order_placed"
  /** An order's page sends the customer to Mercado Pago. */
  | "christmas_checkout_opened";

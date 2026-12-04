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

/**
 * The staff's pages aren't for analytics, and they show every customer's
 * details: PostHog doesn't start on them, and drops what it would send from
 * them after a navigation there.
 */
function onAdmin(): boolean {
  return window.location.pathname.startsWith("/admin");
}

/**
 * Loads PostHog once the page is idle, in its own chunk (about 70 KB
 * gzipped, see `posthog-client.ts`), so it never delays the page itself. A
 * page view is still recorded for the address it loads on.
 */
export function startPostHog(): void {
  const key = KEY;
  if (!key || onAdmin()) return;
  whenIdle(() => {
    void import("./posthog-client").then(({ client, extensions }) => {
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
        },
        before_send: (event) => (event && !onAdmin() ? redactPrivateDeep(event) : null),
      });
      posthog = client;
    });
  });
}

/**
 * Records one of the steps the funnels are made of. Sent at once rather than
 * batched, as the page may leave for Mercado Pago right after. Before
 * PostHog has loaded (the first seconds of a visit) the step isn't recorded.
 */
export function track(
  event: AnalyticsEvent,
  properties?: Record<string, string | number | boolean>,
): void {
  posthog?.capture(event, properties, { send_instantly: true });
}

export type AnalyticsEvent =
  /** /reserva saved a booking. */
  | "reservation_confirmed"
  /** /navidad saved an order. */
  | "christmas_order_placed"
  /** An order's page sends the customer to Mercado Pago. */
  | "christmas_checkout_opened";

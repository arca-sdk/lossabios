/**
 * Speed Insights, PostHog and Sentry record the addresses the visitor goes
 * through. Some carry what only the customer should see:
 *
 * - A cancel link (`/reserva/cancelar/<token>`) is enough to cancel that
 *   booking, and an order's page (`/navidad/pedido/<token>`) shows the order.
 * - A WhatsApp link's `text` is the message the page typed for the customer,
 *   which can name them and their booking.
 *
 * Those parts are replaced before an event leaves the page.
 */
const TOKEN_PATH = /(\/reserva\/cancelar\/|\/navidad\/pedido\/)[^/?#&\s"']+/g;
const WHATSAPP_TEXT = /((?:wa\.me|api\.whatsapp\.com)\/[^\s"']*?[?&]text=)[^&#\s"']*/g;

export function redactPrivate(text: string): string {
  return text.replace(TOKEN_PATH, "$1[token]").replace(WHATSAPP_TEXT, "$1[message]");
}

/**
 * `redactPrivate` applied to every string in `value`, for events whose
 * fields aren't known ahead (PostHog's properties, Sentry's breadcrumbs).
 */
export function redactPrivateDeep<T>(value: T): T {
  return redactValue(value, 0) as T;
}

/** Events are shallow; this only guards against a cycle. */
const MAX_DEPTH = 12;

function redactValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") return redactPrivate(value);
  if (depth >= MAX_DEPTH || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  // Plain objects only: an Error or a DOM node stays as it is.
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, redactValue(item, depth + 1)]),
  );
}

/** Speed Insights' `beforeSend`. */
export function redactEventUrl<T extends { url: string }>(event: T): T {
  return { ...event, url: redactPrivate(event.url) };
}

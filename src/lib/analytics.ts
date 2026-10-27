/**
 * Vercel Analytics and Speed Insights record each page's URL. A cancel link
 * (`/reserva/cancelar/<token>`) is enough to cancel that booking, so its token
 * is replaced before the event leaves the browser.
 */
export function redactCancelToken<T extends { url: string }>(event: T): T {
  return {
    ...event,
    url: event.url.replace(/(\/reserva\/cancelar\/)[^/?#]+/, "$1[token]"),
  };
}

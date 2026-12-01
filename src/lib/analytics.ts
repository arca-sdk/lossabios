/**
 * Vercel Analytics and Speed Insights record each page's URL. A cancel link
 * (`/reserva/cancelar/<token>`) is enough to cancel that booking, and an
 * order's page (`/navidad/pedido/<token>`) shows the order, so their tokens
 * are replaced before the event leaves the browser.
 */
export function redactCancelToken<T extends { url: string }>(event: T): T {
  return {
    ...event,
    url: event.url.replace(
      /(\/reserva\/cancelar\/|\/navidad\/pedido\/)[^/?#]+/,
      "$1[token]",
    ),
  };
}

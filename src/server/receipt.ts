import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType, OptionalRestArgs } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { isCancelToken } from "../../convex/lib/cancelLink";
import { withTimeout } from "../lib/with-timeout";

type ReceiptQuery = typeof api.reservations.cancelLink | typeof api.christmasOrders.byToken;

/** Link scanners can open these pages. Only run the same public, host-checked
 * read as the browser, with a fresh client and a short document budget. */
export async function preloadReceipt<Q extends ReceiptQuery>(
  query: Q,
  ...args: OptionalRestArgs<Q>
): Promise<FunctionReturnType<Q> | null | undefined> {
  if (!args[0] || !isCancelToken(args[0].token)) return null;
  const controller = new AbortController();
  try {
    const client = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL, {
      logger: false,
      fetch: (url, options) => fetch(url, { ...options, cache: "no-store", signal: controller.signal }),
    });
    return await withTimeout(client.query(query, ...args), 250);
  } catch {
    // Never log errors that may include a private token. Undefined lets the
    // browser retry, while null above and from Convex means an invalid link.
    return undefined;
  } finally {
    controller.abort();
  }
}

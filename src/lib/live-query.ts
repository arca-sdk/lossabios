import type { ConvexQueryClient, convexQuery } from "@convex-dev/react-query";
import type { QueryFunctionContext } from "@tanstack/react-query";

export const privateQueryOptions = { gcTime: 0, meta: { releaseOnUnmount: true } };

/**
 * The adapter keeps a live watch and uses ConvexReactClient.query for the
 * first answer. That extra listener waits indefinitely while offline. Even
 * gcTime: 0 can't remove a query that's still fetching. For private reads,
 * let TanStack cancel the initial wait when the last observer leaves.
 */
export function liveQueryFn(adapter: ConvexQueryClient) {
  const fallback = adapter.queryFn();
  return async (context: QueryFunctionContext) => {
    const { meta, queryKey } = context;
    if (
      import.meta.env.SSR ||
      !meta?.releaseOnUnmount ||
      queryKey[0] !== "convexQuery" ||
      queryKey[2] === "skip"
    ) {
      return fallback(context);
    }
    const [, fn, args] = queryKey as ReturnType<typeof convexQuery>["queryKey"];
    const watch = adapter.convexClient.watchQuery(fn, args);
    const { signal } = context;
    signal.throwIfAborted();
    const current = watch.localQueryResult();
    if (current !== undefined) return current;

    await new Promise<void>((resolve, reject) => {
      const stop = watch.onUpdate(() => {
        signal.removeEventListener("abort", cancel);
        stop();
        resolve();
      });
      function cancel() {
        stop();
        reject(signal.reason);
      }
      signal.addEventListener("abort", cancel, { once: true });
    });
    return watch.localQueryResult();
  };
}

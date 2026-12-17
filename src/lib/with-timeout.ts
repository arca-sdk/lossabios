/**
 * Convex queues a call while it can't reach the backend and sends it once it
 * can, so a call made while the connection is down never fails on its own.
 * The public pages stop waiting after a while and tell the customer, rather
 * than spin forever.
 */

import * as Effect from "effect/Effect";
import { TimeoutError } from "./timeout-error";

/**
 * `promise`, or a TimeoutError after `ms`. The call itself goes on: it may
 * still succeed later.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Effect.tryPromise({ try: () => promise, catch: (cause) => cause }).pipe(
    Effect.timeoutOrElse({ duration: ms, orElse: () => Effect.fail(new TimeoutError(ms)) }),
    Effect.runPromise,
  );
}

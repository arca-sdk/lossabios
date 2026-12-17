// Adapted from new-arca-sdk's `@arca-sdk/ui/lib/outage-auth`.
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import { useCallback, useEffect, useMemo, useRef } from "react";

/** The first wait between two attempts; doubles up to {@link MAX_RETRY_MS}. */
export const FIRST_RETRY_MS = 1000;

/** The longest wait between two attempts while the link is down. */
export const MAX_RETRY_MS = 10_000;

/**
 * Whether a token request failed because the server could not be reached,
 * as opposed to the server refusing it. Clerk reports the former as a
 * `ClerkOfflineError` (code `clerk_offline`) or a runtime error with code
 * `network_error`; a bare `fetch` rejects with a TypeError whose message
 * varies by engine. Matched by shape so this module does not depend on
 * Clerk.
 *
 * While the browser itself reports no network, every failure counts: the
 * server was not reached, so whatever was thrown is not its answer, and an
 * outage reported in a shape not listed here must not blank the page. A
 * real refusal is not lost, the first attempt after the link returns gets
 * it again.
 */
export function isOutageError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "clerk_offline" || code === "network_error") return true;
  return (
    error instanceof TypeError &&
    /fetch|network|load failed/i.test(error.message)
  );
}

/** Interruption removes the listener when the delay wins. */
const backOnline = Effect.callback<void>((resume, signal) => {
  window.addEventListener("online", () => resume(Effect.void), {
    once: true,
    signal,
  });
});

const outageRetry = Schedule.exponential(FIRST_RETRY_MS).pipe(
  Schedule.while(({ input }) => isOutageError(input)),
  // Do the waiting here so the browser can wake us early. The schedule
  // then has no additional delay to sleep before the next attempt.
  Schedule.modifyDelay(({ duration }) =>
    backOnline.pipe(
      Effect.timeoutOption(
        Duration.min(duration, Duration.millis(MAX_RETRY_MS)),
      ),
      Effect.as(0),
    ),
  ),
);

/**
 * Asks for a token until the server answers. A request that fails because
 * the server is unreachable is repeated for as long as `isSignedIn` holds;
 * any other failure is rethrown and a `null` answer is returned as is,
 * because those are the server's word (signed out, no such JWT template)
 * and repeating them changes nothing.
 */
export function fetchTokenThroughOutage(
  fetchToken: () => Promise<string | null>,
  { isSignedIn }: { isSignedIn: () => boolean },
): Promise<string | null> {
  return Effect.gen(function* () {
    // Clerk owns the first request. Before a retry the session may have ended.
    const { attempt } = yield* Schedule.CurrentMetadata;
    if (attempt > 0 && !isSignedIn()) return null;
    return yield* Effect.tryPromise({
      try: fetchToken,
      catch: (cause) => cause,
    });
  }).pipe(Effect.retry(outageRetry), Effect.runPromise);
}

/** The part of Clerk's `useAuth` that {@link withTokenRetry} touches. */
interface AuthSource {
  isSignedIn: boolean | undefined;
  getToken: (...args: never[]) => Promise<string | null>;
}

/**
 * Wraps Clerk's `useAuth` for `ConvexProviderWithClerk` so that losing the
 * network does not sign the page out of Convex.
 *
 * Clerk's tokens live for a minute and Convex asks for a fresh one before
 * each expires. Offline, that request fails; Convex reads the failure as
 * "signed out", clears its auth and never asks again, so everything under
 * `<Authenticated>` unmounts (the admin goes blank, losing whatever form
 * was half filled) and stays unmounted until a reload, even once the link is
 * back. With this wrapper the request is repeated until it is answered, so
 * Convex keeps waiting instead: the page stays as it is through the outage
 * and the socket authenticates again when the network returns.
 *
 * Call it once at module scope: `ConvexProviderWithClerk` needs the same
 * hook on every render.
 */
export function withTokenRetry<TAuth extends AuthSource>(
  useAuth: () => TAuth,
): () => TAuth {
  return function useAuthWithTokenRetry() {
    const auth = useAuth();
    // Convex keeps the first `getToken` it sees for a session, so the
    // wrapper reads the current one (and the current session) through refs.
    const latest = useRef(auth);
    useEffect(() => {
      latest.current = auth;
    });
    const getToken = useCallback(
      (...args: Parameters<TAuth["getToken"]>) =>
        fetchTokenThroughOutage(() => latest.current.getToken(...args), {
          isSignedIn: () => latest.current.isSignedIn === true,
        }),
      [],
    );
    return useMemo(() => ({ ...auth, getToken }), [auth, getToken]);
  };
}

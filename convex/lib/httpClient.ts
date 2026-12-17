import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/** No headers arrived, so we don't know whether the service acted. */
export class RequestError extends Schema.TaggedError<RequestError>()("RequestError", {
  cause: Schema.Defect(),
}) {}

/** The HTTP status is authoritative even if the body never finishes. */
export class ResponseBodyError extends Schema.TaggedError<ResponseBodyError>()(
  "ResponseBodyError",
  {
    status: Schema.Number,
    cause: Schema.Defect(),
  },
) {}

/**
 * Convex actions have fetch and AbortSignal. Keep the body read in the same
 * interruptible operation so one deadline covers both, and interruption
 * aborts the connection even after fetch has resolved.
 */
export const request = Effect.fn("HttpClient.request")(function* (
  url: string,
  init: Omit<RequestInit, "signal">,
  { timeoutMs = 15_000, readSuccessBody = true } = {},
) {
  let status: number | undefined;
  return yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, { ...init, signal });
      status = response.status;
      const text = response.ok && !readSuccessBody ? "" : await response.text();
      return { status, ok: response.ok, text };
    },
    catch: (cause) => cause,
  }).pipe(
    Effect.timeout(timeoutMs),
    Effect.mapError((cause) =>
      status === undefined ? new RequestError({ cause }) : new ResponseBodyError({ status, cause }),
    ),
  );
});

export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

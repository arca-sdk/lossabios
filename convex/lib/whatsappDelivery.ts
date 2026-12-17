import * as Effect from "effect/Effect";
import { describeMessageError, type sendTemplateMessage } from "./ycloud";
import { parseYCloudStatus, type WhatsappStatus } from "./whatsappStatus";

/** Delays before the 2nd and 3rd attempt when YCloud is down or throttling. */
const RETRY_DELAYS_MS = [30_000, 5 * 60_000];

type SendResult = {
  attempts: number;
  status: WhatsappStatus;
  messageId?: string;
  error?: string;
};

/**
 * One attempt for either a booking or an order. Convex schedules the next
 * action so it survives a restart and rechecks the booking or payment.
 */
export const deliver = Effect.fn("WhatsApp.deliver")(function* (
  send: ReturnType<typeof sendTemplateMessage>,
  options: {
    attempts: number;
    label: string;
    record: (result: SendResult) => Promise<WhatsappStatus | null>;
    schedule: (delayMs: number) => Promise<unknown>;
  },
) {
  const { attempts, label, record, schedule } = options;
  const result = yield* send;
  if (result.kind === "ok") {
    const status = parseYCloudStatus(result.body?.status) ?? "accepted";
    yield* Effect.promise(() =>
      record({
        status,
        attempts,
        messageId: result.body?.id ?? undefined,
        error: status === "failed" ? describeMessageError(result.body) : undefined,
      }),
    );
    return;
  }

  console.error(`${label} attempt ${attempts} failed: ${result.message}`);
  const delay = result.retryable ? RETRY_DELAYS_MS[attempts - 1] : undefined;
  const stored = yield* Effect.promise(() =>
    record({
      status: delay === undefined ? "failed" : "queued",
      attempts,
      error: result.message,
    }),
  );
  // A webhook may already have shown that YCloud got the message after all.
  if (delay !== undefined && stored === "queued") {
    yield* Effect.promise(() => schedule(delay));
  }
});

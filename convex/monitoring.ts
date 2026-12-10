import { ConvexError, v, type ObjectType, type PropertyValidators } from "convex/values";
import {
  action,
  internalAction,
  internalQuery,
  type ActionCtx,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { requireAdminOrgId } from "./auth";
import {
  checkInEnvelope,
  envelopeHeaders,
  eventEnvelope,
  parseDsn,
  scrubDeep,
  scrubPhoneNumbers,
  type Report,
  type SentryDsn,
} from "./lib/sentry";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

/**
 * What the backend does on its own (WhatsApp messages, Mercado Pago
 * checkouts and refunds, webhooks) reported to Sentry: failures as they
 * happen, and every 15 minutes a check for work that should have finished
 * and didn't (`checkHealth`).
 *
 * SENTRY_DSN, set on the production deployment only, says where to send.
 * Without it (dev and preview deployments) reports only reach the logs.
 * SENTRY_ENVIRONMENT names the deployment in Sentry (default "production").
 */

export type { Report } from "./lib/sentry";

/**
 * Logs `report` and sends it to Sentry. For actions and HTTP actions; a
 * mutation can't reach Sentry and uses `reportAfterCommit`. Never throws.
 */
export async function report(event: Report): Promise<void> {
  log(event);
  await sendEvent(event);
}

/**
 * `report` from a mutation: logged now, sent by an action once the mutation
 * is saved. Nothing is sent if the mutation fails after this.
 */
export async function reportAfterCommit(ctx: MutationCtx, event: Report): Promise<void> {
  log(event);
  if (!parseDsn(process.env.SENTRY_DSN)) return;
  // A round trip through JSON drops the `undefined` fields Convex refuses.
  await ctx.scheduler.runAfter(0, internal.monitoring.send, {
    event: JSON.parse(JSON.stringify(event)),
  });
}

const reportValidator = v.object({
  level: v.union(v.literal("error"), v.literal("warning"), v.literal("info")),
  message: v.string(),
  fingerprint: v.optional(v.array(v.string())),
  tags: v.optional(v.record(v.string(), v.string())),
  extra: v.optional(v.record(v.string(), v.any())),
  error: v.optional(v.object({ type: v.string(), value: v.string(), stack: v.optional(v.string()) })),
});

export const send = internalAction({
  args: { event: reportValidator },
  handler: async (_ctx, { event }) => {
    await sendEvent(event);
  },
});

/**
 * Sends Sentry an error made on purpose and says how it went, for the owner
 * to see one arrive from Convex (the /admin/sentry page).
 */
export const sendTest = action({
  args: {},
  handler: async (ctx): Promise<Delivery> => {
    await requireAdminOrgId(ctx);
    return sendEvent({
      level: "error",
      message: "Sentry test: an error in Convex",
      fingerprint: ["sentry-test"],
      tags: { function: "monitoring:sendTest" },
    });
  },
});

/**
 * Wraps an action's handler so an error it throws reaches Sentry before it
 * goes on as it did (to the page that called, or to the scheduler's log,
 * which nobody reads). A ConvexError is an answer for the page, such as a
 * refused order, not a failure.
 */
export function reportingErrors<Args extends unknown[], Result>(
  name: string,
  handler: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      if (!(error instanceof ConvexError)) {
        await report({
          level: "error",
          message: `${name} failed`,
          tags: { function: name },
          error:
            error instanceof Error
              ? { type: error.name, value: error.message, stack: error.stack }
              : { type: "Error", value: String(error) },
        });
      }
      throw error;
    }
  };
}

type ActionDefinition<Args extends PropertyValidators, Result> = {
  args: Args;
  handler: (ctx: ActionCtx, args: ObjectType<Args>) => Promise<Result>;
};

/** `action`, with what its handler throws reported (`reportingErrors`). */
export function reportedAction<Args extends PropertyValidators, Result>(
  name: string,
  { args, handler }: ActionDefinition<Args, Result>,
) {
  return action({ args, handler: reportingErrors(name, handler) });
}

/** `internalAction`, with what its handler throws reported (`reportingErrors`). */
export function reportedInternalAction<Args extends PropertyValidators, Result>(
  name: string,
  { args, handler }: ActionDefinition<Args, Result>,
) {
  return internalAction({ args, handler: reportingErrors(name, handler) });
}

/**
 * A WhatsApp message that won't reach the customer. One Sentry issue per
 * reason, so a number that isn't on WhatsApp stays apart from a YCloud
 * account out of balance.
 */
export function whatsappFailed(
  message: { booking: string } | { order: number },
  error: string | undefined,
): Report {
  const reason = (error ?? "no reason given").replace(/^YCloud \S+ \S+ → /, "");
  const what = "booking" in message ? "booking confirmation" : `order #${message.order}'s message`;
  return {
    level: "error",
    message: `WhatsApp ${what} failed: ${reason}`,
    fingerprint: ["whatsapp-failed", reason],
    tags: { area: "whatsapp" },
    extra: { ...message, error },
  };
}

/**
 * WhatsApp sending is off on this deployment: on purpose on a dev one,
 * which has no SENTRY_DSN, but on production the confirmations stop.
 */
export function whatsappOff(reason: string): Report {
  return {
    level: "warning",
    message: `WhatsApp messages are off: ${reason}`,
    fingerprint: ["whatsapp-off"],
    tags: { area: "whatsapp" },
  };
}

/* --------------------------------------------------------------------------
 * Health check
 * ------------------------------------------------------------------------ */

export const HEALTH_CHECK_MINUTES = 15;

const MINUTE_MS = 60_000;
/**
 * How long each step takes at most when things work. A send runs at once,
 * and its retries 30 s and 5 min apart.
 */
const QUEUED_MS = 15 * MINUTE_MS;
/** YCloud's webhook reports "sent" seconds after YCloud accepts a message. */
const ACCEPTED_MS = 30 * MINUTE_MS;
/** Up to three runs of 5 min each, 30 s and 5 min apart. */
const REFUND_MS = 30 * MINUTE_MS;
/**
 * Only things that got stuck in the last day count: older ones were reported
 * every 15 minutes meanwhile, and stuck for a day they're history.
 */
const LOOK_BACK_MS = 24 * 60 * MINUTE_MS;
/** How many of each the report lists. */
const SAMPLE = 10;

/**
 * Looks for work that should have finished and didn't, which no error
 * reports: a send that stopped without recording how it went, delivery
 * updates that stopped coming (YCloud's webhook broken), a refund never
 * sent. Then tells Sentry's cron monitor it ran, so Sentry also notices if
 * this check itself stops.
 */
export const checkHealth = reportedInternalAction("monitoring:checkHealth", {
  args: {},
  handler: async (ctx) => {
    const startedAt = Date.now();
    let status: "ok" | "error" = "error";
    try {
      const problems = await ctx.runQuery(internal.monitoring.findStuck, { nowMs: startedAt });
      for (const problem of problems) await report(problem);
      status = "ok";
    } finally {
      await sendToSentry((dsn) =>
        checkInEnvelope(
          dsn,
          {
            checkInId: newId(),
            monitorSlug: "convex-health-check",
            status,
            durationS: (Date.now() - startedAt) / 1000,
            environment: environment(),
            schedule: { everyMinutes: HEALTH_CHECK_MINUTES, marginMinutes: 5, maxRuntimeMinutes: 5 },
          },
          Date.now(),
        ),
      );
    }
  },
});

export const findStuck = internalQuery({
  args: { nowMs: v.number() },
  handler: async (ctx, { nowMs }): Promise<Report[]> => {
    const since = nowMs - LOOK_BACK_MS;
    const bookingsWith = (status: "queued" | "accepted", olderThanMs: number) =>
      ctx.db
        .query("reservations")
        .withIndex("by_whatsapp_status", (q) =>
          q
            .eq("whatsapp.status", status)
            .gt("whatsapp.updatedAt", since)
            .lt("whatsapp.updatedAt", nowMs - olderThanMs),
        )
        // A booking cancelled before its send ran keeps "queued".
        .filter((q) => q.eq(q.field("status"), "confirmed"))
        .take(SAMPLE);
    const ordersWith = (status: "queued" | "accepted", olderThanMs: number) =>
      ctx.db
        .query("christmasOrders")
        .withIndex("by_whatsapp_status", (q) =>
          q
            .eq("whatsapp.status", status)
            .gt("whatsapp.updatedAt", since)
            .lt("whatsapp.updatedAt", nowMs - olderThanMs),
        )
        .take(SAMPLE);

    const problems: Report[] = [];
    const stuck = (
      fingerprint: string,
      message: string,
      bookings: { _id: string }[],
      orders: { number: number }[],
    ) => {
      if (bookings.length + orders.length === 0) return;
      problems.push({
        level: "error",
        message,
        fingerprint: ["health", fingerprint],
        tags: { area: "whatsapp" },
        extra: {
          bookings: bookings.map((b) => b._id),
          orders: orders.map((o) => `#${o.number}`),
          ...(bookings.length === SAMPLE || orders.length === SAMPLE ? { more: true } : {}),
        },
      });
    };
    stuck(
      "whatsapp-queued",
      "WhatsApp messages stuck in the queue: their send stopped without saying how it went",
      await bookingsWith("queued", QUEUED_MS),
      await ordersWith("queued", QUEUED_MS),
    );
    stuck(
      "whatsapp-no-updates",
      "No delivery updates from YCloud: is its webhook still registered, with the right secret?",
      await bookingsWith("accepted", ACCEPTED_MS),
      await ordersWith("accepted", ACCEPTED_MS),
    );

    const refunds = await ctx.db
      .query("christmasOrders")
      .withIndex("by_refund_status", (q) =>
        q
          .eq("refund.status", "requested")
          .gt("refund.requestedAt", since)
          .lt("refund.requestedAt", nowMs - REFUND_MS),
      )
      .take(SAMPLE);
    if (refunds.length > 0) {
      problems.push({
        level: "error",
        message: "Refunds asked for in /admin never reached Mercado Pago",
        fingerprint: ["health", "refund-stuck"],
        tags: { area: "mercadopago" },
        extra: { orders: refunds.map((o) => `#${o.number}`) },
      });
    }
    return problems;
  },
});

/* ------------------------------------------------------------------------ */

function environment(): string {
  return process.env.SENTRY_ENVIRONMENT || "production";
}

function newId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

/** The deployment's log gets what Sentry gets: no phone numbers. */
function log(event: Report): void {
  const write =
    event.level === "error" ? console.error : event.level === "warning" ? console.warn : console.log;
  const message = scrubPhoneNumbers(event.message);
  const details = scrubDeep(event.error?.stack ?? event.extra);
  if (details === undefined) write(message);
  else write(message, details);
}

function sendEvent(event: Report): Promise<Delivery> {
  return sendToSentry((dsn) =>
    eventEnvelope(dsn, event, { eventId: newId(), nowMs: Date.now(), environment: environment() }),
  );
}

const TIMEOUT_MS = 5_000;

/**
 * What became of a report: Sentry took it, there is no SENTRY_DSN to send it
 * to ("off"), or it didn't get there.
 */
export type Delivery = "sent" | "off" | "failed";

/** POSTs an envelope to Sentry, if SENTRY_DSN is set. Failures are logged. */
async function sendToSentry(build: (dsn: SentryDsn) => string): Promise<Delivery> {
  const dsn = parseDsn(process.env.SENTRY_DSN);
  if (!dsn) return "off";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(dsn.envelopeUrl, {
      method: "POST",
      headers: envelopeHeaders(dsn),
      body: build(dsn),
      signal: controller.signal,
    });
    if (response.ok) return "sent";
    console.error(`Sentry answered HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  } catch (error) {
    console.error("Could not reach Sentry:", error);
  } finally {
    clearTimeout(timer);
  }
  return "failed";
}

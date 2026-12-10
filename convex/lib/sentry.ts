/**
 * Events and cron check-ins for Sentry, from Convex functions. Convex sends
 * exceptions to Sentry by itself only on its Pro plan, and Sentry's SDKs
 * expect Node or a browser, so each one is an envelope POSTed to the
 * project's endpoint (https://develop.sentry.dev/sdk/data-model/envelopes/).
 * Built here, sent from `monitoring.ts`.
 */

export type SentryDsn = {
  /** As configured, which an envelope repeats in its header. */
  dsn: string;
  /** Where envelopes go. */
  envelopeUrl: string;
  publicKey: string;
};

/** `https://<key>@<host>/<project id>`, as Sentry's project settings show it. */
export function parseDsn(dsn: string | undefined): SentryDsn | null {
  if (!dsn) return null;
  let url: URL;
  try {
    url = new URL(dsn.trim());
  } catch {
    return null;
  }
  const slash = url.pathname.lastIndexOf("/");
  const projectId = url.pathname.slice(slash + 1);
  if (!url.username || !/^\d+$/.test(projectId)) return null;
  const prefix = url.pathname.slice(0, slash);
  return {
    dsn: dsn.trim(),
    envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
    publicKey: url.username,
  };
}

export type Level = "error" | "warning" | "info";

/** Something to tell Sentry about: one event. */
export type Report = {
  level: Level;
  /** What happened, in a line. Becomes the issue's title. */
  message: string;
  /**
   * Events with the same fingerprint are one issue in Sentry, which alerts
   * once for it. Without it, Sentry groups by the message (or the error's
   * stack), so a message naming an order would make an issue per order.
   */
  fingerprint?: string[];
  /** Searchable in Sentry, e.g. `area: "whatsapp"`. */
  tags?: Record<string, string>;
  /** Shown with the event. Ids, counts, Mercado Pago's or YCloud's words. */
  extra?: Record<string, unknown>;
  /** The exception, when there is one: its stack groups the issue. */
  error?: { type: string; value: string; stack?: string };
};

export type EventContext = {
  eventId: string;
  nowMs: number;
  environment: string;
};

/** The envelope that carries `report` as one event. */
export function eventEnvelope(dsn: SentryDsn, report: Report, context: EventContext): string {
  const { error } = report;
  const event = {
    event_id: context.eventId,
    timestamp: context.nowMs / 1000,
    platform: "javascript",
    level: report.level,
    logger: "convex",
    server_name: "convex",
    environment: context.environment,
    ...(error
      ? {
          exception: {
            values: [
              {
                type: error.type,
                value: scrubPhoneNumbers(error.value),
                ...(error.stack ? { stacktrace: { frames: stackFrames(error.stack) } } : {}),
              },
            ],
          },
          extra: scrubDeep({ ...report.extra, message: report.message }),
        }
      : { message: { formatted: scrubPhoneNumbers(report.message) }, extra: scrubDeep(report.extra ?? {}) }),
    ...(report.fingerprint ? { fingerprint: report.fingerprint.map(scrubPhoneNumbers) } : {}),
    tags: { runtime: "convex", ...scrubDeep(report.tags ?? {}) },
    sdk: { name: "lossabios.convex", version: "1.0.0" },
  };
  return envelope(dsn, { event_id: context.eventId }, "event", event, context.nowMs);
}

export type CheckIn = {
  checkInId: string;
  monitorSlug: string;
  status: "in_progress" | "ok" | "error";
  durationS?: number;
  environment: string;
  /** Creates the monitor, or updates it, so it needs no setting up in Sentry. */
  schedule: { everyMinutes: number; marginMinutes: number; maxRuntimeMinutes: number };
};

/**
 * The envelope that tells a Sentry cron monitor a run happened. Sentry opens
 * an issue when the check-ins stop coming, or say `error`.
 */
export function checkInEnvelope(dsn: SentryDsn, checkIn: CheckIn, nowMs: number): string {
  const { schedule } = checkIn;
  const payload = {
    check_in_id: checkIn.checkInId,
    monitor_slug: checkIn.monitorSlug,
    status: checkIn.status,
    ...(checkIn.durationS === undefined ? {} : { duration: checkIn.durationS }),
    environment: checkIn.environment,
    monitor_config: {
      schedule: { type: "interval", value: schedule.everyMinutes, unit: "minute" },
      checkin_margin: schedule.marginMinutes,
      max_runtime: schedule.maxRuntimeMinutes,
    },
  };
  return envelope(dsn, {}, "check_in", payload, nowMs);
}

function envelope(
  dsn: SentryDsn,
  header: Record<string, unknown>,
  type: string,
  payload: unknown,
  nowMs: number,
): string {
  // JSON.stringify writes no newlines, so items need no length.
  return [
    JSON.stringify({ ...header, dsn: dsn.dsn, sent_at: new Date(nowMs).toISOString() }),
    JSON.stringify({ type }),
    JSON.stringify(payload),
  ].join("\n");
}

/** The headers an envelope is sent with. */
export function envelopeHeaders(dsn: SentryDsn): Record<string, string> {
  return {
    "Content-Type": "application/x-sentry-envelope",
    "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=lossabios.convex/1.0.0`,
  };
}

type Frame = { function?: string; filename: string; lineno: number; colno: number; in_app: boolean };

/**
 * A V8 stack (`    at fn (file:line:col)`) as Sentry's frames, oldest
 * call first. Lines that aren't frames (the message) are skipped.
 */
export function stackFrames(stack: string): Frame[] {
  const frames: Frame[] = [];
  for (const line of stack.split("\n")) {
    const match = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (!match) continue;
    const [, fn, filename, lineno, colno] = match;
    frames.push({
      ...(fn ? { function: fn.replace(/^async /, "") } : {}),
      filename,
      lineno: Number(lineno),
      colno: Number(colno),
      in_app: !filename.includes("node_modules") && !filename.includes("_deps"),
    });
  }
  return frames.reverse();
}

/**
 * Hides phone numbers: YCloud's and WhatsApp's errors can quote the
 * customer's. A run of 10 or more digits (spaces, dashes, dots and brackets
 * in between) counts as one; prices are shorter. A date and its time are
 * read first and kept, so a number next to them is still a run of its own.
 */
export function scrubPhoneNumbers(text: string): string {
  return text.replace(DATE_TIME_OR_DIGITS, (run, dateTime: string | undefined) =>
    dateTime === undefined && run.replace(/\D/g, "").length >= 10 ? "[number]" : run,
  );
}

/**
 * `2026-12-24`, with ` 20:30`, `T20:30:15` or `T20:30:15.123` if it follows.
 * Whole, not the start or the end of a longer number.
 */
const DATE_TIME = String.raw`(?<!\d)\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?(?!\d)`;

/** A date and time (the group), or a run of digits that stops before one. */
const DATE_TIME_OR_DIGITS = new RegExp(
  String.raw`(${DATE_TIME})|\+?\d(?:(?!\s*${DATE_TIME})[\d\s().-]){8,}\d`,
  "g",
);

/** `scrubPhoneNumbers` on every string in `value`. */
export function scrubDeep<T>(value: T, depth = 0): T {
  if (typeof value === "string") return scrubPhoneNumbers(value) as T;
  if (value === null || typeof value !== "object") return value;
  // Deeper than any report goes: left out rather than passed on unread.
  if (depth > 8) return "[nested]" as T;
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, depth + 1)) as T;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, scrubDeep(item, depth + 1)]),
  ) as T;
}

import { describe, expect, it } from "vitest";
import {
  checkInEnvelope,
  envelopeHeaders,
  eventEnvelope,
  parseDsn,
  scrubDeep,
  scrubPhoneNumbers,
  stackFrames,
} from "../convex/lib/sentry";

const DSN = "https://abc123@o42.ingest.us.sentry.io/4507";
const dsn = parseDsn(DSN)!;
const context = { eventId: "e".repeat(32), nowMs: Date.UTC(2026, 11, 24, 12), environment: "production" };

function items(envelope: string) {
  return envelope.split("\n").map((line) => JSON.parse(line));
}

describe("parseDsn", () => {
  it("finds the envelope endpoint and the key", () => {
    expect(dsn).toEqual({
      dsn: DSN,
      envelopeUrl: "https://o42.ingest.us.sentry.io/api/4507/envelope/",
      publicKey: "abc123",
    });
    expect(envelopeHeaders(dsn)["X-Sentry-Auth"]).toContain("sentry_key=abc123");
  });

  it("keeps a path in front of the project id", () => {
    expect(parseDsn("http://key@localhost:9000/sentry/12")?.envelopeUrl).toBe(
      "http://localhost:9000/sentry/api/12/envelope/",
    );
  });

  it("rejects what isn't a DSN", () => {
    expect(parseDsn(undefined)).toBeNull();
    expect(parseDsn("")).toBeNull();
    expect(parseDsn("not a url")).toBeNull();
    expect(parseDsn("https://o42.ingest.sentry.io/4507")).toBeNull(); // no key
    expect(parseDsn("https://abc@o42.ingest.sentry.io/")).toBeNull(); // no project
  });
});

describe("eventEnvelope", () => {
  it("carries a message as one event", () => {
    const [header, item, event] = items(
      eventEnvelope(
        dsn,
        {
          level: "warning",
          message: "WhatsApp booking confirmation failed: 131026 · Message undeliverable",
          fingerprint: ["whatsapp-failed", "131026 · Message undeliverable"],
          tags: { area: "whatsapp" },
          extra: { booking: "k57abc", error: "to +54 9 11 2884-5383" },
        },
        context,
      ),
    );
    expect(header).toEqual({
      event_id: context.eventId,
      dsn: DSN,
      sent_at: "2026-12-24T12:00:00.000Z",
    });
    expect(item).toEqual({ type: "event" });
    expect(event).toMatchObject({
      event_id: context.eventId,
      timestamp: context.nowMs / 1000,
      level: "warning",
      environment: "production",
      message: { formatted: "WhatsApp booking confirmation failed: 131026 · Message undeliverable" },
      fingerprint: ["whatsapp-failed", "131026 · Message undeliverable"],
      tags: { runtime: "convex", area: "whatsapp" },
      extra: { booking: "k57abc", error: "to [number]" },
    });
    expect(event.exception).toBeUndefined();
  });

  it("carries an error with its stack, oldest call first", () => {
    const error = new Error("boom");
    error.stack = [
      "Error: boom",
      "    at handler (../convex/whatsapp.ts:40:11)",
      "    at async invokeAction (../../node_modules/convex/dist/server.js:10:3)",
    ].join("\n");
    const [, , event] = items(
      eventEnvelope(
        dsn,
        {
          level: "error",
          message: "whatsapp:sendConfirmation failed",
          error: { type: error.name, value: error.message, stack: error.stack },
        },
        context,
      ),
    );
    expect(event.message).toBeUndefined();
    expect(event.extra).toEqual({ message: "whatsapp:sendConfirmation failed" });
    expect(event.exception.values).toEqual([
      {
        type: "Error",
        value: "boom",
        stacktrace: {
          frames: [
            {
              function: "invokeAction",
              filename: "../../node_modules/convex/dist/server.js",
              lineno: 10,
              colno: 3,
              in_app: false,
            },
            {
              function: "handler",
              filename: "../convex/whatsapp.ts",
              lineno: 40,
              colno: 11,
              in_app: true,
            },
          ],
        },
      },
    ]);
  });
});

describe("checkInEnvelope", () => {
  it("tells the cron monitor about a run, and how it's scheduled", () => {
    const [header, item, checkIn] = items(
      checkInEnvelope(
        dsn,
        {
          checkInId: "c".repeat(32),
          monitorSlug: "convex-health-check",
          status: "ok",
          durationS: 0.4,
          environment: "production",
          schedule: { everyMinutes: 15, marginMinutes: 5, maxRuntimeMinutes: 5 },
        },
        context.nowMs,
      ),
    );
    expect(header).toEqual({ dsn: DSN, sent_at: "2026-12-24T12:00:00.000Z" });
    expect(item).toEqual({ type: "check_in" });
    expect(checkIn).toEqual({
      check_in_id: "c".repeat(32),
      monitor_slug: "convex-health-check",
      status: "ok",
      duration: 0.4,
      environment: "production",
      monitor_config: {
        schedule: { type: "interval", value: 15, unit: "minute" },
        checkin_margin: 5,
        max_runtime: 5,
      },
    });
  });
});

describe("stackFrames", () => {
  it("reads frames with and without a function name", () => {
    expect(stackFrames("Error: x\n    at ../convex/http.ts:3:4\n    at async run (a.js:1:2)")).toEqual([
      { function: "run", filename: "a.js", lineno: 1, colno: 2, in_app: true },
      { filename: "../convex/http.ts", lineno: 3, colno: 4, in_app: true },
    ]);
  });
});

describe("scrubPhoneNumbers", () => {
  it("hides phone numbers however they're written", () => {
    expect(scrubPhoneNumbers("Invalid number +5491128845383.")).toBe("Invalid number [number].");
    expect(scrubPhoneNumbers("to +54 9 11 2884-5383, retry")).toBe("to [number], retry");
    expect(scrubPhoneNumbers("011 15 2884-5383")).toBe("[number]");
  });

  it("keeps dates, times, prices and error codes", () => {
    const text = "131026 · order #12 for 2026-12-24 21:30, $45.000 (HTTP 400)";
    expect(scrubPhoneNumbers(text)).toBe(text);
    expect(scrubPhoneNumbers("at 2026-12-24T21:30:15.123Z")).toBe("at 2026-12-24T21:30:15.123Z");
  });

  it("hides a number written like a date, and keeps a date after a number", () => {
    expect(scrubPhoneNumbers("Invalid number 2026-12-2456")).toBe("Invalid number [number]");
    expect(scrubPhoneNumbers("1123456789 2026-12-24")).toBe("[number] 2026-12-24");
    expect(scrubPhoneNumbers("+54 9 11 2884-5383 at 2026-12-24T21:30:15")).toBe(
      "[number] at 2026-12-24T21:30:15",
    );
  });

  it("hides a number that follows a date", () => {
    expect(scrubPhoneNumbers("2026-12-24 011 15 2884-5383")).toBe("2026-12-24 [number]");
    expect(scrubPhoneNumbers("2026-12-24 21:30 5491128845383 failed")).toBe(
      "2026-12-24 21:30 [number] failed",
    );
  });
});

describe("scrubDeep", () => {
  it("scrubs nested strings, and leaves out what is deeper than it reads", () => {
    expect(scrubDeep({ a: ["to +5491128845383"], n: 3 })).toEqual({ a: ["to [number]"], n: 3 });
    let deep: unknown = { phone: "+5491128845383" };
    for (let i = 0; i < 12; i++) deep = { deep };
    expect(JSON.stringify(scrubDeep(deep))).not.toContain("5491128845383");
  });
});

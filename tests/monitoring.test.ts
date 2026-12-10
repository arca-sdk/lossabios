import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConvexError } from "convex/values";
import { report, reportingErrors, sendTest, whatsappFailed } from "../convex/monitoring";

describe("report", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps phone numbers out of the log too", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await report({
      level: "warning",
      message: "Invalid number +5491128845383",
      extra: { error: "to +54 9 11 2884-5383", order: 12 },
    });
    expect(warn).toHaveBeenCalledWith("Invalid number [number]", {
      error: "to [number]",
      order: 12,
    });
  });
});

describe("reportingErrors", () => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));

  beforeEach(() => {
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.sentry.io/7");
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockClear();
  });

  it("passes results through untouched", async () => {
    const handler = reportingErrors("test:ok", async (a: number, b: number) => a + b);
    await expect(handler(1, 2)).resolves.toBe(3);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports an error to Sentry, then throws it on", async () => {
    const boom = new Error("boom");
    const handler = reportingErrors("whatsapp:sendConfirmation", async () => {
      throw boom;
    });
    await expect(handler()).rejects.toBe(boom);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://o1.ingest.sentry.io/api/7/envelope/");
    const event = JSON.parse(String(init.body).split("\n")[2]);
    expect(event).toMatchObject({
      level: "error",
      tags: { runtime: "convex", function: "whatsapp:sendConfirmation" },
      exception: { values: [{ type: "Error", value: "boom" }] },
    });
  });

  it("doesn't report a ConvexError, which is an answer for the page", async () => {
    const refusal = new ConvexError({ message: "Ya no tomamos pedidos." });
    const handler = reportingErrors("christmasOrders:place", async () => {
      throw refusal;
    });
    await expect(handler()).rejects.toBe(refusal);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("only logs without SENTRY_DSN", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const handler = reportingErrors("test:fail", async () => {
      throw new Error("x");
    });
    await expect(handler()).rejects.toThrow("x");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("sendTest", () => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
  /** The action's handler, called as a session with `role` in the restaurant. */
  const run = (role: "admin" | "member"): Promise<string> =>
    (sendTest as any)._handler(
      { auth: { getUserIdentity: async () => ({ subject: "user_1", o: { id: "org_1", rol: role } }) } },
      {},
    );

  beforeEach(() => {
    vi.stubEnv("RESTAURANT_ORG_ID", "org_1");
    vi.stubEnv("SENTRY_DSN", "https://key@o1.ingest.sentry.io/7");
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockClear();
  });

  it("sends Sentry an error and says it got there", async () => {
    await expect(run("admin")).resolves.toBe("sent");
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init.body).split("\n")[2])).toMatchObject({
      level: "error",
      message: { formatted: "Sentry test: an error in Convex" },
    });
  });

  it("says so when SENTRY_DSN isn't set", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    await expect(run("admin")).resolves.toBe("off");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when Sentry refuses the report or can't be reached", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad key", { status: 403 }));
    await expect(run("admin")).resolves.toBe("failed");
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(run("admin")).resolves.toBe("failed");
  });

  it("is for owners only", async () => {
    await expect(run("member")).rejects.toThrow("Solo un administrador");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("whatsappFailed", () => {
  it("makes one issue per reason, whatever the message", () => {
    const a = whatsappFailed({ booking: "k1" }, "YCloud POST /whatsapp/messages/sendDirectly → HTTP 400: 1006 · Invalid");
    const b = whatsappFailed({ order: 7 }, "YCloud POST /whatsapp/messages/sendDirectly → HTTP 400: 1006 · Invalid");
    expect(a.fingerprint).toEqual(["whatsapp-failed", "HTTP 400: 1006 · Invalid"]);
    expect(b.fingerprint).toEqual(a.fingerprint);
    expect(a.message).toBe("WhatsApp booking confirmation failed: HTTP 400: 1006 · Invalid");
    expect(b.message).toBe("WhatsApp order #7's message failed: HTTP 400: 1006 · Invalid");
  });
});

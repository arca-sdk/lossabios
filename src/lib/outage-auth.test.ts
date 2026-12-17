import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchTokenThroughOutage,
  FIRST_RETRY_MS,
  isOutageError,
  MAX_RETRY_MS,
} from "./outage-auth.ts";

const offline = () =>
  Object.assign(new Error("offline"), { code: "clerk_offline" });

describe("isOutageError", () => {
  it("recognizes an unreachable server", () => {
    expect(isOutageError(offline())).toBe(true);
    expect(isOutageError({ code: "network_error" })).toBe(true);
    expect(isOutageError(new TypeError("Failed to fetch"))).toBe(true);
  });

  it("counts any failure while the browser reports no network", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(isOutageError(new Error("anything"))).toBe(true);
    expect(isOutageError({ code: "resource_not_found" })).toBe(true);
    vi.unstubAllGlobals();
  });

  it("leaves the server's own refusals alone", () => {
    expect(isOutageError(new Error("JWT template not found"))).toBe(false);
    expect(isOutageError({ code: "resource_not_found" })).toBe(false);
    expect(isOutageError(null)).toBe(false);
  });
});

describe("fetchTokenThroughOutage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", new EventTarget());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("backs off until the server answers, up to the cap", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    let attempts = 0;
    const result = fetchTokenThroughOutage(
      async () => {
        if (++attempts <= 6) throw offline();
        return "token";
      },
      { isSignedIn: () => true },
    );
    await vi.runAllTimersAsync();
    expect(await result).toBe("token");
    // Effect also yields to the event loop between attempts.
    expect(timers.mock.calls.map(([, ms]) => ms).filter(Boolean)).toEqual([
      FIRST_RETRY_MS,
      2000,
      4000,
      8000,
      MAX_RETRY_MS,
      MAX_RETRY_MS,
    ]);
  });

  it("tries again immediately on reconnect and clears the pending delay", async () => {
    const fetchToken = vi
      .fn()
      .mockRejectedValueOnce(offline())
      .mockResolvedValue("token");
    const result = fetchTokenThroughOutage(fetchToken, {
      isSignedIn: () => true,
    });
    await vi.advanceTimersByTimeAsync(1);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(await result).toBe("token");
    expect(fetchToken).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up once the user is signed out", async () => {
    let signedIn = true;
    const fetchToken = vi.fn().mockRejectedValue(offline());
    const result = fetchTokenThroughOutage(fetchToken, {
      isSignedIn: () => signedIn,
    });
    await vi.advanceTimersByTimeAsync(1);
    signedIn = false;
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
    expect(await result).toBeNull();
    expect(fetchToken).toHaveBeenCalledTimes(1);
  });

  it("does not repeat what the server refused or answered with null", async () => {
    let calls = 0;
    await expect(
      fetchTokenThroughOutage(
        async () => {
          calls += 1;
          throw new Error("JWT template not found");
        },
        { isSignedIn: () => true },
      ),
    ).rejects.toThrow("JWT template not found");
    expect(calls).toBe(1);
    expect(
      await fetchTokenThroughOutage(async () => null, {
        isSignedIn: () => true,
      }),
    ).toBeNull();
  });
});

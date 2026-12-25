import { getFunctionName } from "convex/server";
import { afterEach, expect, it, vi } from "vitest";
import { adminAccess } from "./admin-access";

const orgId = "org_1";
const access = { orgId, role: "member" };
const url = (path = "/admin") => new URL(path, "https://example.com");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each(["/admin", "/admin/", "/admin?dia=2026-02-30", "/admin?dia=2026-12-26&dia=2026-12-27"])(
  "starts both reads alongside the access check for %s using restaurant time",
  async (path) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T01:30:00Z"));
    const from = "2026-12-25";
    const data = { bookings: [], missingFrom: null };
    const closures = [{ date: from, reason: "private_event" }];
    const query = vi
      .fn()
      .mockResolvedValueOnce(access)
      .mockResolvedValueOnce(data)
      .mockResolvedValueOnce(closures);

    const result = adminAccess({ query }, orgId, url(path));
    // All three calls have started before any of their promises resolves.
    expect(query.mock.calls.map(([fn, args]) => [getFunctionName(fn), args])).toEqual([
      ["access:adminAccess", {}],
      ["reservations:listUpcoming", { from }],
      ["bookingClosures:list", { from }],
    ]);
    expect((await result)?.initialBookings).toEqual({ kind: "upcoming", from, data, closures });
  },
);

it("reads only the requested day and preserves a known absence of a closure", async () => {
  const date = "2026-10-24";
  const data = { bookings: [], truncated: false };
  const query = vi
    .fn()
    .mockResolvedValueOnce(access)
    .mockResolvedValueOnce(data)
    .mockResolvedValueOnce(null);
  const result = await adminAccess({ query }, orgId, url(`/admin?dia=${date}`));
  expect(query.mock.calls.slice(1).map(([fn, args]) => [getFunctionName(fn), args])).toEqual([
    ["reservations:listForDay", { date }],
    ["bookingClosures:forDay", { date }],
  ]);
  expect(result?.initialBookings).toEqual({ kind: "day", date, data, closure: null });
});

it.each(["/admin/cierres?dia=2026-12-25", "/admin/business", "/_serverFn/auth", undefined])(
  "doesn't load any booking data for %s",
  async (path) => {
    const query = vi.fn().mockResolvedValue(access);
    const result = await adminAccess({ query }, orgId, path ? url(path) : undefined);
    expect(query).toHaveBeenCalledTimes(1);
    expect(result?.initialBookings).toBeUndefined();
  },
);

it.each([null, { orgId: "org_2" }])(
  "withholds the list when the guard returns %j",
  async (guard) => {
    const query = vi.fn().mockResolvedValueOnce(guard).mockResolvedValue(["private"]);
    expect(await adminAccess({ query }, orgId, url())).toBeNull();
  },
);

it("falls back to live queries if a list read fails or hangs, without bypassing access", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const query = vi
    .fn()
    .mockResolvedValueOnce(access)
    .mockResolvedValueOnce({ bookings: [] })
    .mockRejectedValueOnce(new Error("no closures"));
  expect((await adminAccess({ query }, orgId, url()))?.initialBookings).toBeUndefined();

  query.mockResolvedValueOnce(access).mockReturnValue(new Promise(() => {}));
  const result = adminAccess({ query }, orgId, url());
  await vi.advanceTimersByTimeAsync(500);
  expect(await result).toEqual({ ...access, initialBookings: undefined });
});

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
    expect((await result)?.initialPage).toEqual({ kind: "upcoming", from, data, closures });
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
  expect(result?.initialPage).toEqual({ kind: "day", date, data, closure: null });
});

it.each(["/admin/members", "/admin/business", "/admin/unknown", "/_serverFn/auth", undefined])(
  "keeps page data out of %s",
  async (path) => {
    const query = vi.fn().mockResolvedValue(access);
    const result = await adminAccess({ query }, orgId, path ? url(path) : undefined);
    expect(query).toHaveBeenCalledTimes(1);
    expect(result?.initialPage).toBeUndefined();
  },
);

it.each([
  ["/admin/menu/", "menu:forStaff", "menu", {}],
  ["/admin/cierres?dia=2026-12-29", "bookingClosures:list", "closures", { from: "2026-12-25" }],
  ["/admin/avisos", "notices:list", "notices", { from: "2026-12-25" }],
  ["/admin/integrations", "integrations:settings", "integrations", {}],
  ["/admin/restaurant", "restaurants:forStaff", "site", {}],
] as const)("reads only the requested page on %s", async (path, name, kind, args) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-26T01:30:00Z"));
  const owner = { orgId, role: "admin", isPrimary: false };
  const query = vi.fn().mockResolvedValueOnce(owner).mockResolvedValueOnce(["sample"]);
  const result = await adminAccess({ query }, orgId, url(path));
  expect(query.mock.calls.map(([fn, args]) => [getFunctionName(fn), args])).toEqual([
    ["access:adminAccess", {}], [name, args],
  ]);
  expect(result?.initialPage).toEqual({ kind, ...args, data: ["sample"] });
});

it("keeps guest payment tokens out of the order snapshot", async () => {
  const query = vi.fn().mockResolvedValueOnce(access).mockResolvedValueOnce([
    { number: 1, paymentUrl: "https://example.com/navidad/pedido/private" },
  ]);
  const result = await adminAccess({ query }, orgId, url("/admin/navidad?vista=cocina"));
  expect(query.mock.calls.map(([fn]) => getFunctionName(fn))).toEqual([
    "access:adminAccess", "christmasOrders:list",
  ]);
  expect(result?.initialPage).toEqual({ kind: "orders", data: [{ number: 1 }] });
});

it.each([
  ["/admin/integrations", access],
  ["/admin/restaurant", access],
  ["/admin/restaurant", { orgId, role: "admin", isPrimary: true }],
  ["/admin/integrations", { orgId: "other", role: "admin" }],
] as const)("doesn't read restricted settings on %s for %j", async (path, guard) => {
  const query = vi.fn().mockResolvedValue(guard);
  const result = await adminAccess({ query }, orgId, url(path));
  expect(query).toHaveBeenCalledTimes(1);
  expect(result?.initialPage).toBeUndefined();
});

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
  expect((await adminAccess({ query }, orgId, url()))?.initialPage).toBeUndefined();

  query.mockResolvedValueOnce(access).mockReturnValue(new Promise(() => {}));
  const result = adminAccess({ query }, orgId, url());
  await vi.advanceTimersByTimeAsync(500);
  expect(await result).toEqual({ ...access, initialPage: undefined });
});

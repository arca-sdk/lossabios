import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { preloadReceipt } from "./receipt";

const token = "a".repeat(43);
const http = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  vi.stubGlobal("fetch", http);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  http.mockReset();
});

it.each([
  ["reservations:cancelLink", api.reservations.cancelLink],
  ["christmasOrders:byToken", api.christmasOrders.byToken],
] as const)("reads a guest link once per host with %s", async (path, query) => {
  http.mockResolvedValueOnce(Response.json({ status: "success", value: { name: "Ana" } }));
  http.mockResolvedValueOnce(Response.json({ status: "success", value: null }));
  await expect(preloadReceipt(query, { token })).resolves.toEqual({ name: "Ana" });
  const domain = "other.example";
  await expect(preloadReceipt(query, { token, domain })).resolves.toBeNull();
  expect(http).toHaveBeenCalledTimes(2);
  const [url, options] = http.mock.calls[1];
  expect(url).toBe("https://example.convex.cloud/api/query");
  expect(options?.cache).toBe("no-store");
  expect(JSON.parse(String(options?.body))).toMatchObject({ path, args: [{ token, domain }] });
});

it("rejects malformed links locally and keeps errors out of the document and logs", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const read = api.reservations.cancelLink;
  await expect(preloadReceipt(read, { token: "bad" })).resolves.toBeNull();
  expect(http).not.toHaveBeenCalled();
  http.mockRejectedValueOnce(new Error(token));
  await expect(preloadReceipt(read, { token })).resolves.toBeUndefined();
  expect(error).not.toHaveBeenCalled();
});

it("aborts a stalled read and falls back to the browser within the document budget", async () => {
  vi.useFakeTimers();
  http.mockImplementationOnce(() => new Promise(() => {}));
  const result = preloadReceipt(api.christmasOrders.byToken, { token });
  await vi.advanceTimersByTimeAsync(250);
  await expect(result).resolves.toBeUndefined();
  expect(http.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

// @vitest-environment jsdom
import { ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { ConvexReactClient } from "convex/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { liveQueryFn } from "@/lib/live-query";

function connect() {
  const client = new ConvexReactClient("https://example.convex.cloud");
  const listeners = new Set<() => void>();
  const result = vi.fn();
  vi.spyOn(client, "watchQuery").mockReturnValue({
    localQueryResult: result,
    onUpdate(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    journal: () => undefined,
  });
  const convex = new ConvexQueryClient(client);
  const cache = new QueryClient({
    defaultOptions: {
      queries: { queryKeyHashFn: convex.hashFn(), queryFn: liveQueryFn(convex), retry: false },
    },
  });
  convex.connect(cache);
  const options = adminTabQuery(api.bookingClosures.forDay, { date: "2026-12-24" });
  const observe = () => new QueryObserver(cache, options).subscribe(() => {});
  return { cache, key: options.queryKey, listeners, observe, result };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("drops even an unanswered private query when the last reader leaves", async () => {
  vi.useFakeTimers();
  const { cache, key, listeners, observe } = connect();
  const first = observe();
  const second = observe();
  first();
  expect(cache.getQueryState(key)?.fetchStatus).toBe("fetching");
  expect(listeners.size).toBeGreaterThan(0);
  second();
  await vi.advanceTimersByTimeAsync(1);
  expect(listeners.size).toBe(0);
  expect(cache.getQueryState(key)).toBeUndefined();
});

it("accepts a null first answer, keeps live updates and releases the final watch", async () => {
  vi.useFakeTimers();
  const { cache, key, listeners, observe, result } = connect();
  const stop = observe();
  result.mockReturnValue(null);
  for (const notify of listeners) notify();
  await vi.advanceTimersByTimeAsync(1);
  expect(cache.getQueryData(key)).toBeNull();
  expect(listeners.size).toBe(1);
  result.mockReturnValue({ note: "Fiesta" });
  for (const notify of listeners) notify();
  expect(cache.getQueryData(key)).toEqual({ note: "Fiesta" });
  stop();
  await vi.advanceTimersByTimeAsync(1);
  expect(listeners.size).toBe(0);
});

it("uses an existing answer immediately and reports a subsequent error", async () => {
  vi.useFakeTimers();
  const { cache, key, listeners, observe, result } = connect();
  result.mockReturnValue(null);
  const stop = observe();
  await vi.advanceTimersByTimeAsync(1);
  expect(cache.getQueryData(key)).toBeNull();
  expect(listeners.size).toBe(1);
  const error = new Error("No access");
  result.mockImplementation(() => { throw error; });
  for (const notify of listeners) notify();
  expect(cache.getQueryState(key)?.error).toBe(error);
  stop();
  await vi.advanceTimersByTimeAsync(1);
  expect(listeners.size).toBe(0);
});

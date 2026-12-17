import { afterEach, describe, expect, it, vi } from "vitest";
import { TimeoutError } from "./timeout-error";
import { withTimeout } from "./with-timeout";

afterEach(() => {
  vi.useRealTimers();
});

describe("withTimeout", () => {
  it("passes on an answer that comes in time", async () => {
    await expect(withTimeout(Promise.resolve(42), 1000)).resolves.toBe(42);
    await expect(withTimeout(Promise.reject(new Error("no")), 1000)).rejects.toThrow("no");
  });

  it("passes through the original rejection and clears the timer", async () => {
    vi.useFakeTimers();
    const refusal = new Error("refused");
    await expect(withTimeout(Promise.reject(refusal), 1000)).rejects.toBe(refusal);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves a late order confirmation available to the page", async () => {
    vi.useFakeTimers();
    let confirm!: (token: string) => void;
    const order = new Promise<string>((resolve) => {
      confirm = resolve;
    });
    const result = withTimeout(order, 1000);
    vi.advanceTimersByTime(1000);
    await expect(result).rejects.toBeInstanceOf(TimeoutError);
    confirm("order-token");
    await expect(order).resolves.toBe("order-token");
  });

  it("gives up on a call that never answers", async () => {
    vi.useFakeTimers();
    const never = new Promise<number>(() => {});
    const result = withTimeout(never, 20_000);
    vi.advanceTimersByTime(20_000);
    await expect(result).rejects.toBeInstanceOf(TimeoutError);
  });
});

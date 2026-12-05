import { describe, expect, it } from "vitest";

import { endOfDay, endOfToday, startOfDay } from "./restaurant-day";

describe("the restaurant's days", () => {
  it("start and end at the restaurant's midnight", () => {
    expect(startOfDay("2026-12-13").toISOString()).toBe(
      "2026-12-13T03:00:00.000Z",
    );
    expect(endOfDay("2026-12-31").toISOString()).toBe(
      "2027-01-01T02:59:59.999Z",
    );
  });

  it("end today as the restaurant counts it, not as UTC does", () => {
    // 23:30 on the 4th in Buenos Aires is already the 5th in UTC.
    expect(endOfToday(Date.parse("2026-12-04T23:30:00-03:00"))).toEqual(
      new Date(Date.parse("2026-12-05T00:00:00-03:00") - 1),
    );
    expect(endOfToday(Date.parse("2026-12-05T00:00:00-03:00"))).toEqual(
      new Date(Date.parse("2026-12-06T00:00:00-03:00") - 1),
    );
  });
});

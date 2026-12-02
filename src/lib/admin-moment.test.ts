import { describe, expect, it } from "vitest";
import { formatMoment } from "./admin-moment";

describe("formatMoment", () => {
  // Some ICU versions pad es-AR's day ("02/12"), others don't ("2/12").
  it("says the day and time in Buenos Aires", () => {
    // 14:40 UTC is 11:40 in Buenos Aires (UTC-3).
    expect(formatMoment(Date.UTC(2026, 11, 2, 14, 40))).toMatch(/^el 0?2\/12 a las 11:40$/);
    // Still the day before there.
    expect(formatMoment(Date.UTC(2026, 11, 3, 1, 5))).toMatch(/^el 0?2\/12 a las 22:05$/);
  });
});

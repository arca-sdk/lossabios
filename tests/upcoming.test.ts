import { describe, expect, it } from "vitest";
import { takeWholeDays } from "../convex/lib/upcoming";

const rows = (...dates: string[]) => dates.map((date, i) => ({ id: i, date }));

describe("takeWholeDays", () => {
  it("keeps everything under the limit", () => {
    const all = rows("2026-10-24", "2026-10-25");
    expect(takeWholeDays(all, 2)).toEqual({ rows: all, missingFrom: null });
  });

  it("leaves out the day the limit cuts through", () => {
    const all = rows("2026-10-24", "2026-10-25", "2026-10-25");
    expect(takeWholeDays(all, 2)).toEqual({ rows: [all[0]], missingFrom: "2026-10-25" });
  });

  it("keeps a day that ends right at the limit", () => {
    const all = rows("2026-10-24", "2026-10-24", "2026-10-25");
    expect(takeWholeDays(all, 2)).toEqual({
      rows: [all[0], all[1]],
      missingFrom: "2026-10-25",
    });
  });

  it("is empty when the first day alone passes the limit", () => {
    const all = rows("2026-10-24", "2026-10-24", "2026-10-24");
    expect(takeWholeDays(all, 2)).toEqual({ rows: [], missingFrom: "2026-10-24" });
  });
});

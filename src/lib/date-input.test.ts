import { expect, it } from "vitest";
import { formatShortDate } from "../../convex/lib/reservationRules";
import { parseDateInput } from "./date-input";

it("keeps the day first even when both numbers could be months", () => {
  const iso = "2026-05-04";
  expect(formatShortDate(iso)).toBe("04/05/2026");
  expect(parseDateInput(formatShortDate(iso))).toBe(iso);
  expect(parseDateInput("4/5/2026")).toBe(iso);
  expect(parseDateInput("04052026")).toBe(iso);
});

it("checks the calendar before accepting a typed date", () => {
  expect(parseDateInput("29/02/2028")).toBe("2028-02-29");
  for (const text of ["", "24/10", "10/24/2026", "29/02/2026", "31/04/2026"]) {
    expect(parseDateInput(text)).toBe("");
  }
});

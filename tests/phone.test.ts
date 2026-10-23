import { describe, expect, it } from "vitest";
import { formatWhatsappNumber, normalizeWhatsappNumber } from "../convex/lib/phone";

const ok = (raw: string) => {
  const result = normalizeWhatsappNumber(raw);
  if (!result.ok) throw new Error(`${raw}: ${result.error}`);
  return result.e164;
};
const error = (raw: string) => {
  const result = normalizeWhatsappNumber(raw);
  if (result.ok) throw new Error(`${raw} should be rejected, got ${result.e164}`);
  return result.error;
};

describe("normalizeWhatsappNumber", () => {
  it.each([
    ["11 2884-5383", "+5491128845383"],
    ["1128845383", "+5491128845383"],
    ["011 15 2884-5383", "+5491128845383"],
    ["11 15 2884 5383", "+5491128845383"],
    ["(011) 2884-5383", "+5491128845383"],
    ["+54 9 11 2884-5383", "+5491128845383"],
    ["+54 11 2884 5383", "+5491128845383"],
    ["+54 9 11 15 2884 5383", "+5491128845383"],
    ["+54 011 2884 5383", "+5491128845383"],
    ["5491128845383", "+5491128845383"],
    ["54 11 2884 5383", "+5491128845383"],
    ["0054 9 11 2884 5383", "+5491128845383"],
    ["9 11 2884 5383", "+5491128845383"],
  ])("Buenos Aires mobile %s", (raw, expected) => {
    expect(ok(raw)).toBe(expected);
  });

  it.each([
    ["0351 15 123-4567", "+5493511234567"], // Córdoba, 3-digit area code
    ["351 1234567", "+5493511234567"],
    ["0221 15 456-7890", "+5492214567890"], // La Plata
    ["02966 15 12-3456", "+5492966123456"], // Río Gallegos, 4-digit area code
    ["+54 9 2966 12-3456", "+5492966123456"],
  ])("other Argentine area codes %s", (raw, expected) => {
    expect(ok(raw)).toBe(expected);
  });

  it.each([
    ["+34 600 123 456", "+34600123456"],
    ["+1 (415) 555-0123", "+14155550123"],
    ["0034 600 123 456", "+34600123456"],
    ["+598 99 123 456", "+59899123456"],
  ])("foreign numbers %s", (raw, expected) => {
    expect(ok(raw)).toBe(expected);
  });

  it("asks for the area code when it is missing", () => {
    expect(error("2884-5383")).toMatch(/código de área/);
    expect(error("15 2884-5383")).toMatch(/código de área/);
  });

  it.each([
    "",
    "   ",
    "abc",
    "11 2884 538",
    "11 2884 53831",
    "+54 11 2884",
    "+0 123",
    "11+28845383",
    "+12",
  ])("rejects %j", (raw) => {
    expect(error(raw)).toBeTruthy();
  });
});

describe("formatWhatsappNumber", () => {
  it("groups Buenos Aires numbers", () => {
    expect(formatWhatsappNumber("+5491128845383")).toBe("+54 9 11 2884-5383");
  });
  it("keeps other Argentine numbers readable", () => {
    expect(formatWhatsappNumber("+5493511234567")).toBe("+54 9 3511234567");
  });
  it("leaves foreign numbers as E.164", () => {
    expect(formatWhatsappNumber("+34600123456")).toBe("+34600123456");
  });
});

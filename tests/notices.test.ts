import { describe, expect, it } from "vitest";
import {
  INDICATOR_LABEL_MAX_LENGTH,
  NOTICE_MESSAGE_MAX_LENGTH,
  NOTICE_SHORT_MAX_LENGTH,
  normalizeNotice,
  noticeShowsOn,
  validateNotice,
  type NoticeInput,
} from "../convex/lib/notices";

const clock = { date: "2026-12-04", minutes: 600 };

const notice = (input: Partial<NoticeInput> = {}): NoticeInput => ({
  message: "Este sábado abrimos a las 13 hs",
  startDate: "2026-12-04",
  endDate: "2026-12-05",
  ...input,
});

describe("saving a notice", () => {
  it("keeps a short, trimmed indicator within the notice's inclusive dates", () => {
    const indicator = {
      label: "  Horario especial  ",
      color: "orange" as const,
      startDate: "2026-12-04",
      endDate: "2026-12-05",
    };
    const normalized = normalizeNotice(notice({ indicator }));
    expect(normalized.indicator?.label).toBe("Horario especial");
    expect(validateNotice(normalized, clock)).toBeUndefined();
    const error = (patch: Partial<typeof indicator>) =>
      validateNotice(normalizeNotice(notice({ indicator: { ...indicator, ...patch } })), clock)?.field;
    expect(error({ label: "   " })).toBe("indicatorLabel");
    expect(error({ label: "x".repeat(INDICATOR_LABEL_MAX_LENGTH + 1) })).toBe("indicatorLabel");
    expect(error({ startDate: "2026-12-03" })).toBe("indicatorStart");
    expect(error({ startDate: "2026-12-05" })).toBeUndefined();
    expect(error({ startDate: "2026-12-05", endDate: "2026-12-04" })).toBe("indicatorEnd");
    expect(error({ endDate: "2026-12-06" })).toBe("indicatorEnd");
    expect(error({ endDate: "2026-12-04a" })).toBe("indicatorEnd");
  });

  it("takes one from today on", () => {
    expect(validateNotice(notice(), clock)).toBeUndefined();
    expect(validateNotice(notice({ startDate: "2026-12-01", endDate: "2026-12-04" }), clock)).toBeUndefined();
  });

  it("trims the texts and drops an empty short version", () => {
    expect(normalizeNotice(notice({ message: "  Hola  ", shortMessage: "   " }))).toEqual({
      ...notice(),
      message: "Hola",
      shortMessage: undefined,
    });
  });

  it("needs a message, short enough", () => {
    expect(validateNotice(notice({ message: "" }), clock)?.field).toBe("message");
    expect(
      validateNotice(notice({ message: "x".repeat(NOTICE_MESSAGE_MAX_LENGTH + 1) }), clock)?.field,
    ).toBe("message");
    expect(
      validateNotice(notice({ shortMessage: "x".repeat(NOTICE_SHORT_MAX_LENGTH + 1) }), clock)?.field,
    ).toBe("shortMessage");
  });

  it("needs real days, in order", () => {
    expect(validateNotice(notice({ startDate: "2026-02-30" }), clock)?.field).toBe("startDate");
    expect(validateNotice(notice({ endDate: "" }), clock)?.field).toBe("endDate");
    expect(validateNotice(notice({ startDate: "2026-12-06", endDate: "2026-12-05" }), clock)).toEqual({
      field: "endDate",
      message: "El último día tiene que ser el primero o uno después.",
    });
  });

  it("refuses one that already ended, or ends more than a year ahead", () => {
    expect(validateNotice(notice({ startDate: "2026-12-01", endDate: "2026-12-03" }), clock)).toEqual({
      field: "endDate",
      message: "Ese día ya pasó. Elegí hoy o uno después.",
    });
    expect(validateNotice(notice({ endDate: "2027-12-05" }), clock)?.field).toBe("endDate");
    expect(validateNotice(notice({ endDate: "2027-12-04" }), clock)).toBeUndefined();
  });
});

describe("a notice's days", () => {
  it("include the first and the last", () => {
    const days = { startDate: "2026-12-10", endDate: "2026-12-12" };
    expect(noticeShowsOn(days, "2026-12-09")).toBe(false);
    expect(noticeShowsOn(days, "2026-12-10")).toBe(true);
    expect(noticeShowsOn(days, "2026-12-12")).toBe(true);
    expect(noticeShowsOn(days, "2026-12-13")).toBe(false);
  });
});

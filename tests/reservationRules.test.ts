import { describe, expect, it } from "vitest";
import {
  ALL_SLOTS,
  BOOKING_NOTES_MAX_LENGTH,
  STAFF_BOOKING_NOTES_MAX_LENGTH,
  MAX_PARTY_SIZE,
  MIN_PARTY_SIZE,
  STAFF_BOOKING_WINDOW_DAYS,
  STAFF_MAX_PARTY_SIZE,
  addDays,
  formatLongDate,
  formatShortDate,
  isPastSlot,
  restaurantNow,
  validateDate,
  validateName,
  validateNotes,
  validatePeople,
  validateStaffDate,
  validateStaffPeople,
  validateStaffTime,
  validateTime,
  weekdayOf,
} from "../convex/lib/reservationRules";

// Thursday 2026-10-22, 14:00 in Buenos Aires (17:00 UTC).
const THURSDAY_2PM = Date.UTC(2026, 9, 22, 17, 0);
const clock = restaurantNow(THURSDAY_2PM);

describe("booking notes", () => {
  it.each([BOOKING_NOTES_MAX_LENGTH, STAFF_BOOKING_NOTES_MAX_LENGTH])(
    "accepts up to %i characters",
    (limit) => {
      expect(validateNotes("a".repeat(limit), limit)).toBeUndefined();
      expect(validateNotes("a".repeat(limit + 1), limit)).toContain(String(limit));
    },
  );
});

describe("restaurantNow", () => {
  it("uses Argentina time, not UTC", () => {
    expect(clock).toEqual({ date: "2026-10-22", minutes: 14 * 60 });
    // 01:30 UTC on the 23rd is still the 22nd at 22:30 in Buenos Aires.
    expect(restaurantNow(Date.UTC(2026, 9, 23, 1, 30))).toEqual({
      date: "2026-10-22",
      minutes: 22 * 60 + 30,
    });
  });
});

describe("dates", () => {
  it("adds days across months and years", () => {
    expect(addDays("2026-10-22", 90)).toBe("2027-01-20");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("computes weekdays without timezone drift", () => {
    expect(weekdayOf("2026-10-20")).toBe(2); // Tuesday
    expect(weekdayOf("2026-10-24")).toBe(6); // Saturday
    expect(weekdayOf("2026-02-30")).toBeNull();
    expect(weekdayOf("24/10/2026")).toBeNull();
  });

  it("formats dates in Spanish", () => {
    expect(formatShortDate("2026-10-24")).toBe("24/10/2026");
    expect(formatLongDate("2026-10-24")).toBe("sábado 24/10/2026");
    expect(formatLongDate("2026-10-21")).toBe("miércoles 21/10/2026");
  });
});

describe("validateDate", () => {
  it("accepts today and the end of the booking window", () => {
    expect(validateDate("2026-10-22", clock)).toBeUndefined();
    expect(validateDate(addDays("2026-10-22", 90), clock)).toBeUndefined();
  });

  it("rejects past dates, dates beyond 90 days and invalid dates", () => {
    expect(validateDate("2026-10-21", clock)).toBeTruthy();
    expect(validateDate(addDays("2026-10-22", 91), clock)).toBeTruthy();
    expect(validateDate("2026-13-01", clock)).toBeTruthy();
    expect(validateDate("", clock)).toBe("Elegí una fecha.");
  });

  it("rejects Tuesdays", () => {
    expect(validateDate("2026-10-27", clock)).toMatch(/martes/);
  });
});

describe("validateTime", () => {
  it("only accepts listed slots", () => {
    expect(validateTime("20:00", "2026-10-24", clock, undefined)).toBeUndefined();
    expect(validateTime("14:00", "2026-10-24", clock, undefined)).toBeUndefined();
    expect(validateTime("22:00", "2026-10-24", clock, undefined)).toBeUndefined();
    expect(validateTime("20:15", "2026-10-24", clock, undefined)).toBeTruthy();
    expect(validateTime("", "2026-10-24", clock, undefined)).toBe("Elegí un horario.");
  });

  it("rejects services closed in /admin", () => {
    const closure = {
      date: "2026-10-24",
      services: ["lunch"] as const,
      reason: "private_event" as const,
    };
    expect(validateTime("12:00", "2026-10-24", clock, closure)).toMatch(/evento privado/);
    expect(validateTime("20:00", "2026-10-24", clock, closure)).toBeUndefined();
  });

  it("rejects slots that already started today", () => {
    expect(isPastSlot("", "13:30", clock)).toBe(false);
    expect(isPastSlot("2026-10-21", "19:30", clock)).toBe(true);
    expect(isPastSlot("2026-10-22", "13:30", clock)).toBe(true);
    expect(isPastSlot("2026-10-22", "14:00", clock)).toBe(true);
    expect(validateTime("13:30", "2026-10-22", clock, undefined)).toMatch(/ya pasó/);
    expect(validateTime("19:30", "2026-10-22", clock, undefined)).toBeUndefined();
    expect(validateTime("12:00", "2026-10-23", clock, undefined)).toBeUndefined();
  });

  it("has lunch and dinner slots", () => {
    expect(ALL_SLOTS).toContain("11:30");
    expect(ALL_SLOTS).toContain("21:30");
  });
});

describe("validatePeople", () => {
  it("enforces the party-size range", () => {
    expect(validatePeople(MIN_PARTY_SIZE)).toBeUndefined();
    expect(validatePeople(MAX_PARTY_SIZE)).toBeUndefined();
    expect(validatePeople(MIN_PARTY_SIZE - 1)).toBeTruthy();
    expect(validatePeople(MAX_PARTY_SIZE + 1)).toMatch(/WhatsApp/);
    expect(validatePeople(4.5)).toBeTruthy();
    expect(validatePeople(Number.NaN)).toBeTruthy();
  });
});

describe("validateName", () => {
  it("requires a name of reasonable length", () => {
    expect(validateName("  ")).toBeTruthy();
    expect(validateName("María")).toBeUndefined();
    expect(validateName("x".repeat(61))).toBeTruthy();
  });
});

describe("validateStaffDate", () => {
  it("accepts today up to a year ahead, beyond the online window", () => {
    expect(validateStaffDate("2026-10-22", clock)).toBeUndefined();
    expect(validateStaffDate(addDays("2026-10-22", 91), clock)).toBeUndefined();
    // 2027-10-22 is a Friday.
    expect(validateStaffDate(addDays("2026-10-22", STAFF_BOOKING_WINDOW_DAYS), clock)).toBeUndefined();
  });

  it("rejects past dates, dates past the year and invalid dates", () => {
    expect(validateStaffDate("2026-10-21", clock)).toMatch(/hoy en adelante/);
    expect(validateStaffDate(addDays("2026-10-22", STAFF_BOOKING_WINDOW_DAYS + 1), clock)).toMatch(
      /próximo año/,
    );
    expect(validateStaffDate("2026-02-30", clock)).toBeTruthy();
    expect(validateStaffDate("", clock)).toBe("Elegí una fecha.");
  });

  it("rejects Tuesdays, when the restaurant is closed", () => {
    expect(validateStaffDate("2026-10-27", clock)).toMatch(/martes/);
  });
});

describe("validateStaffTime", () => {
  it.each(["00:00", "09:05", "12:15", "16:47", "23:59"])("accepts %s", (time) => {
    expect(validateStaffTime(time)).toBeUndefined();
  });

  it.each(["", "9:00", "24:00", "12:60", "12:00:00", "noon"])("rejects %s", (time) => {
    expect(validateStaffTime(time)).toBeTruthy();
  });
});

describe("validateStaffPeople", () => {
  it("accepts parties the online form refuses", () => {
    expect(validateStaffPeople(1)).toBeUndefined();
    expect(validateStaffPeople(MIN_PARTY_SIZE - 1)).toBeUndefined();
    expect(validateStaffPeople(MAX_PARTY_SIZE + 1)).toBeUndefined();
    expect(validateStaffPeople(STAFF_MAX_PARTY_SIZE)).toBeUndefined();
  });

  it("rejects empty, fractional and huge parties", () => {
    expect(validateStaffPeople(0)).toBeTruthy();
    expect(validateStaffPeople(2.5)).toBeTruthy();
    expect(validateStaffPeople(Number.NaN)).toBeTruthy();
    expect(validateStaffPeople(STAFF_MAX_PARTY_SIZE + 1)).toMatch(/hasta/);
  });
});

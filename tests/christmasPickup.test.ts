import { describe, expect, it } from "vitest";
import {
  NOTICE_MESSAGE,
  PICKUP_LAST_DATE,
  isClosedForPickup,
  lastPickupStartMs,
  ordersDeadline,
  pickupDates,
  pickupStartMs,
  validatePickupDate,
  validatePickupTime,
  validateStaffPickup,
} from "../convex/lib/christmasPickup";
import { restaurantNow } from "../convex/lib/reservationRules";

// Friday 2026-11-27, 19:00 in Buenos Aires (22:00 UTC).
const FRIDAY_7PM = Date.UTC(2026, 10, 27, 22, 0);

describe("pickupStartMs", () => {
  it("reads the slot in Argentina time", () => {
    expect(pickupStartMs("2026-12-24", "20:00")).toBe(Date.UTC(2026, 11, 24, 23, 0));
    expect(pickupStartMs("2026-12-24", "25:00")).toBeNull();
    expect(pickupStartMs("2026-02-30", "20:00")).toBeNull();
  });

  it("knows when orders close", () => {
    expect(lastPickupStartMs()).toBe(Date.UTC(2026, 11, 25, 1, 30)); // 24/12 22:30
    expect(ordersDeadline()).toEqual({ date: "2026-12-23", time: "22:30" });
  });
});

describe("validatePickupDate", () => {
  it("accepts open days up to Christmas Eve", () => {
    expect(validatePickupDate("2026-11-30", FRIDAY_7PM)).toBeUndefined(); // Monday
    expect(validatePickupDate(PICKUP_LAST_DATE, FRIDAY_7PM)).toBeUndefined();
  });

  it("needs a day", () => {
    expect(validatePickupDate("", FRIDAY_7PM)).toBe("Elegí el día de retiro.");
  });

  it("refuses past days, days after Christmas Eve and bad dates", () => {
    for (const date of ["2026-11-26", "2026-12-25", "2026-12-31", "2026-02-30"]) {
      expect(validatePickupDate(date, FRIDAY_7PM)).toMatch(/hasta el jueves 24\/12\/2026/);
    }
  });

  it("refuses Tuesdays", () => {
    expect(validatePickupDate("2026-12-01", FRIDAY_7PM)).toBe(
      "Los martes el restaurante está cerrado. Elegí otro día.",
    );
  });

  it("refuses a day with no slot 24 hours ahead", () => {
    // Today, and tomorrow only from 19:00 on, which the date allows.
    expect(validatePickupDate("2026-11-27", FRIDAY_7PM)).toBe(NOTICE_MESSAGE);
    expect(validatePickupDate("2026-11-28", FRIDAY_7PM)).toBeUndefined();
  });
});

describe("validatePickupTime", () => {
  it("needs 24 hours of notice", () => {
    expect(validatePickupTime("14:30", "2026-11-28", FRIDAY_7PM, undefined)).toBe(NOTICE_MESSAGE);
    expect(validatePickupTime("19:00", "2026-11-28", FRIDAY_7PM, undefined)).toBe(
      "Elegí un horario de la lista.",
    );
    expect(validatePickupTime("19:30", "2026-11-28", FRIDAY_7PM, undefined)).toBeUndefined();
  });

  it("offers half hours until closing", () => {
    expect(validatePickupTime("11:30", "2026-12-24", FRIDAY_7PM, undefined)).toBeUndefined();
    expect(validatePickupTime("14:30", "2026-12-24", FRIDAY_7PM, undefined)).toBeUndefined();
    expect(validatePickupTime("22:30", "2026-12-24", FRIDAY_7PM, undefined)).toBeUndefined();
    expect(validatePickupTime("15:00", "2026-12-24", FRIDAY_7PM, undefined)).toBe(
      "Elegí un horario de la lista.",
    );
    expect(validatePickupTime("", "2026-12-24", FRIDAY_7PM, undefined)).toBe(
      "Elegí el horario de retiro.",
    );
  });

  it("follows the closures of the restaurant, not a full dining room", () => {
    const closed = { date: "2026-12-23", services: ["dinner" as const], reason: "closed" as const };
    expect(validatePickupTime("20:00", "2026-12-23", FRIDAY_7PM, closed)).toMatch(/cerrado/);
    expect(validatePickupTime("12:00", "2026-12-23", FRIDAY_7PM, closed)).toBeUndefined();

    const event = { ...closed, services: ["lunch" as const], reason: "private_event" as const };
    expect(isClosedForPickup(event, "14:30")).toBe(true);
    expect(isClosedForPickup(event, "19:30")).toBe(false);

    const full = { ...closed, reason: "nearly_full" as const };
    expect(isClosedForPickup(full, "20:00")).toBe(false);
  });
});

describe("pickupDates", () => {
  it("lists the open days, without Tuesdays or Christmas", () => {
    const dates = pickupDates(FRIDAY_7PM, undefined);
    expect(dates[0]).toBe("2026-11-28");
    expect(dates[dates.length - 1]).toBe("2026-12-24");
    expect(dates).not.toContain("2026-12-01");
    expect(dates).not.toContain("2026-12-22");
  });

  it("leaves out a day the staff closed", () => {
    const closures = [
      { date: "2026-12-23", services: ["lunch" as const, "dinner" as const], reason: "closed" as const },
    ];
    expect(pickupDates(FRIDAY_7PM, closures)).not.toContain("2026-12-23");
  });

  it("is empty once orders are over", () => {
    const deadline = lastPickupStartMs() - 24 * 60 * 60 * 1000;
    expect(pickupDates(deadline, undefined)).toEqual(["2026-12-24"]);
    expect(pickupDates(deadline + 1, undefined)).toEqual([]);
  });
});

describe("validateStaffPickup", () => {
  const clock = restaurantNow(FRIDAY_7PM);

  it("lets the staff set any slot ahead, past Christmas Eve", () => {
    expect(validateStaffPickup("2026-11-27", "22:00", clock)).toBeUndefined();
    expect(validateStaffPickup("2026-12-26", "12:00", clock)).toBeUndefined();
  });

  it("refuses past slots, Tuesdays and slots off the list", () => {
    expect(validateStaffPickup("2026-11-27", "13:00", clock)?.field).toBe("time");
    expect(validateStaffPickup("2026-12-01", "13:00", clock)?.field).toBe("date");
    expect(validateStaffPickup("2026-12-02", "16:00", clock)).toEqual({
      field: "time",
      message: "Elegí un horario de la lista.",
    });
  });
});

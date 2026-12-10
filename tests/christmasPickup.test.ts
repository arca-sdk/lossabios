import { describe, expect, it } from "vitest";
import {
  COUPON_BEFORE_DATE,
  ORDERS_LAST_DATE,
  PICKUP_DATE,
  PICKUP_SLOTS,
  couponOffered,
  formatPickup,
  ordersOpen,
  pickupStartMs,
  validatePickupTime,
  validateStaffPickup,
} from "../convex/lib/christmasPickup";
import { restaurantNow, weekdayOf } from "../convex/lib/reservationRules";

// Friday 2026-11-27, 19:00 in Buenos Aires (22:00 UTC).
const FRIDAY_7PM = Date.UTC(2026, 10, 27, 22, 0);

describe("the dates", () => {
  it("are a Thursday to pick up and a Monday to order by", () => {
    expect(PICKUP_DATE).toBe("2026-12-24");
    expect(weekdayOf(PICKUP_DATE)).toBe(4);
    expect(ORDERS_LAST_DATE).toBe("2026-12-21");
    expect(weekdayOf(ORDERS_LAST_DATE)).toBe(1);
  });
});

describe("ordersOpen", () => {
  it("takes orders through the last day, in Argentina time", () => {
    expect(ordersOpen(FRIDAY_7PM)).toBe(true);
    // 21/12 at 23:59 in Buenos Aires, which is already the 22nd in UTC.
    expect(ordersOpen(Date.UTC(2026, 11, 22, 2, 59))).toBe(true);
    // 22/12 at 00:00.
    expect(ordersOpen(Date.UTC(2026, 11, 22, 3, 0))).toBe(false);
    expect(ordersOpen(Date.UTC(2026, 11, 24, 15, 0))).toBe(false);
  });
});

describe("couponOffered", () => {
  it("is for orders before the 13th, in Argentina time", () => {
    expect(COUPON_BEFORE_DATE).toBe("2026-12-13");
    expect(couponOffered(FRIDAY_7PM)).toBe(true);
    // 12/12 at 23:59 in Buenos Aires, which is already the 13th in UTC.
    expect(couponOffered(Date.UTC(2026, 11, 13, 2, 59))).toBe(true);
    // 13/12 at 00:00.
    expect(couponOffered(Date.UTC(2026, 11, 13, 3, 0))).toBe(false);
  });

  it("ends while orders are still taken", () => {
    expect(COUPON_BEFORE_DATE <= ORDERS_LAST_DATE).toBe(true);
  });
});

describe("pickupStartMs", () => {
  it("reads the slot in Argentina time", () => {
    expect(pickupStartMs("2026-12-24", "13:00")).toBe(Date.UTC(2026, 11, 24, 16, 0));
    expect(pickupStartMs("2026-12-24", "25:00")).toBeNull();
    expect(pickupStartMs("2026-02-30", "13:00")).toBeNull();
  });
});

describe("validatePickupTime", () => {
  it("offers every half hour from 15:00 to 17:00, both included", () => {
    expect(PICKUP_SLOTS).toEqual(["15:00", "15:30", "16:00", "16:30", "17:00"]);
    for (const slot of PICKUP_SLOTS) expect(validatePickupTime(slot)).toBeUndefined();
  });

  it("refuses times off the list, the morning's among them, and none", () => {
    for (const time of ["11:00", "11:30", "14:30", "15:15", "17:30", "20:00"]) {
      expect(validatePickupTime(time)).toBe("Elegí un horario de la lista.");
    }
    expect(validatePickupTime("")).toBe("Elegí el horario de retiro.");
  });
});

describe("validateStaffPickup", () => {
  const clock = restaurantNow(FRIDAY_7PM);

  it("lets the staff set any day and time ahead, Christmas Eve or not", () => {
    expect(validateStaffPickup(PICKUP_DATE, "16:30", clock)).toBeUndefined();
    expect(validateStaffPickup("2026-12-23", "12:00", clock)).toBeUndefined();
    expect(validateStaffPickup(PICKUP_DATE, "18:45", clock)).toBeUndefined();
    expect(validateStaffPickup("2026-12-26", "09:10", clock)).toBeUndefined();
    // A Tuesday: the restaurant is closed, but someone can hand it out.
    expect(validateStaffPickup("2026-12-29", "20:00", clock)).toBeUndefined();
    // Later today.
    expect(validateStaffPickup("2026-11-27", "19:30", clock)).toBeUndefined();
  });

  it("keeps the morning slots that orders placed before 6/12 have", () => {
    expect(validateStaffPickup(PICKUP_DATE, "11:30", clock)).toBeUndefined();
    expect(validateStaffPickup(PICKUP_DATE, "14:30", clock)).toBeUndefined();
  });

  it("refuses the past, a year ahead and times that can't be read", () => {
    expect(validateStaffPickup("2026-11-27", "13:00", clock)?.field).toBe("time");
    expect(validateStaffPickup("2026-11-27", "19:00", clock)?.field).toBe("time");
    expect(validateStaffPickup("2026-11-26", "20:00", clock)).toEqual({
      field: "date",
      message: "Elegí una fecha de hoy en adelante.",
    });
    expect(validateStaffPickup("2027-11-28", "13:00", clock)).toEqual({
      field: "date",
      message: "Elegí una fecha dentro del próximo año.",
    });
    expect(validateStaffPickup("2026-02-30", "13:00", clock)?.field).toBe("date");
    expect(validateStaffPickup("", "13:00", clock)?.field).toBe("date");
    expect(validateStaffPickup(PICKUP_DATE, "", clock)).toEqual({
      field: "time",
      message: "Elegí el horario de retiro.",
    });
    for (const time of ["24:00", "9:30", "13:60", "13"]) {
      expect(validateStaffPickup(PICKUP_DATE, time, clock)).toEqual({
        field: "time",
        message: "Escribí el horario como 17:30.",
      });
    }
  });
});

describe("formatPickup", () => {
  it("says the day and the time", () => {
    expect(formatPickup({ date: PICKUP_DATE, time: "13:00" })).toBe(
      "jueves 24/12/2026 a las 13:00 hs",
    );
  });
});

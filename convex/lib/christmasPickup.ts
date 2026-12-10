/**
 * When a Christmas order (/navidad) is picked up, and until when orders are
 * taken. Shared by the page and the Convex backend; free of React and of
 * Convex server imports.
 *
 * Customers pick up on Christmas Eve, at a time from 15:00 to 17:00 every
 * half hour, 17:00 included: the restaurant closes at 15:00 that day, and
 * someone stays to hand the orders out. Orders are taken up to `ORDERS_LAST_DATE`,
 * which gives the kitchen its notice.
 *
 * The staff, in /admin, can set any day and time they agree with the
 * customer (`validateStaffPickup`). Until 6/12/2026 the customers' slots
 * started at 11:30; the orders placed before then keep their time, and the
 * staff can still change them.
 *
 * The closures the staff set in /admin are about tables and don't apply: the
 * orders are handed out even if the dining room is closed that day.
 */
import {
  RESTAURANT_UTC_OFFSET_MINUTES,
  STAFF_BOOKING_WINDOW_DAYS,
  addDays,
  formatLongDate,
  isPastSlot,
  parseISODate,
  restaurantNow,
  type RestaurantClock,
} from "./reservationRules";

/** Christmas Eve 2026, a Thursday: the day orders are picked up. */
export const PICKUP_DATE = "2026-12-24";
/** The last day to order, a Monday, in the restaurant's calendar: the flyer's date. */
export const ORDERS_LAST_DATE = "2026-12-21";

/**
 * An order placed before this day, in the restaurant's calendar, gets a 2x1
 * coupon as a gift ("12月13日前預訂" on the flyer): the 12th is the last day.
 */
export const COUPON_BEFORE_DATE = "2026-12-13";

/** The times customers pick from, every half hour, the last one at 17:00. */
export const PICKUP_SLOTS: readonly string[] = ["15:00", "15:30", "16:00", "16:30", "17:00"];
/** The slots, as the pages say them. */
export const PICKUP_HOURS = "de 15:00 a 17:00";

export type Pickup = { date: string; time: string };

export const ORDERS_CLOSED_MESSAGE =
  "Ya no tomamos pedidos de Navidad online. Escribinos por WhatsApp y vemos si podemos ayudarte.";

/** Whether orders are still taken at `nowMs`: through `ORDERS_LAST_DATE`. */
export function ordersOpen(nowMs: number): boolean {
  return restaurantNow(nowMs).date <= ORDERS_LAST_DATE;
}

/** Whether an order placed at `nowMs` still gets the 2x1 coupon. */
export function couponOffered(nowMs: number): boolean {
  return restaurantNow(nowMs).date < COUPON_BEFORE_DATE;
}

/** A time of day, `HH:MM`. */
const TIME_OF_DAY = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** When the slot starts, in ms since the epoch; null for a malformed one. */
export function pickupStartMs(date: string, time: string): number | null {
  const day = parseISODate(date);
  const clock = TIME_OF_DAY.exec(time);
  if (!day || !clock) return null;
  return (
    Date.UTC(day.year, day.month - 1, day.day, Number(clock[1]), Number(clock[2])) -
    RESTAURANT_UTC_OFFSET_MINUTES * 60_000
  );
}

/**
 * Checks the time a customer picked, on `PICKUP_DATE`. Returns a Spanish
 * message for the customer, or undefined when it is fine.
 */
export function validatePickupTime(time: string): string | undefined {
  if (!time) return "Elegí el horario de retiro.";
  if (!PICKUP_SLOTS.includes(time)) return "Elegí un horario de la lista.";
  return undefined;
}

/**
 * A pickup the staff set in /admin, after agreeing it with the customer:
 * any day and time from now on, up to a year ahead (which keeps typos out).
 * Unlike a booking, a Tuesday is fine: someone can come in to hand it out.
 */
export function validateStaffPickup(
  date: string,
  time: string,
  clock: RestaurantClock,
): { field: "date" | "time"; message: string } | undefined {
  if (!date) return { field: "date", message: "Elegí una fecha." };
  if (!parseISODate(date) || date < clock.date) {
    return { field: "date", message: "Elegí una fecha de hoy en adelante." };
  }
  if (date > addDays(clock.date, STAFF_BOOKING_WINDOW_DAYS)) {
    return { field: "date", message: "Elegí una fecha dentro del próximo año." };
  }
  if (!time) return { field: "time", message: "Elegí el horario de retiro." };
  if (!TIME_OF_DAY.test(time)) {
    return { field: "time", message: "Escribí el horario como 17:30." };
  }
  if (isPastSlot(date, time, clock)) {
    return { field: "time", message: "Ese horario ya pasó. Elegí uno más tarde u otro día." };
  }
  return undefined;
}

/** "jueves 24/12/2026 a las 13:00 hs". */
export function formatPickup(pickup: Pickup): string {
  return `${formatLongDate(pickup.date)} a las ${pickup.time} hs`;
}

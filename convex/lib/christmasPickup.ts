/**
 * When a Christmas order (/navidad) can be picked up. Shared by the page and
 * the Convex backend; free of React and of Convex server imports.
 *
 * Pickups follow the restaurant's hours (Wednesday to Monday, 11:30–15:00
 * and 19:30–23:00), in half-hour slots, up to Christmas Eve. The kitchen
 * needs `PICKUP_NOTICE_HOURS` to prepare an order, so a slot can only be
 * picked that long in advance. The customer may also leave the day to be
 * agreed on WhatsApp.
 *
 * The closures the staff set in /admin for table bookings also stop pickups
 * when the restaurant is closed or booked for a private event; a nearly full
 * dining room still hands out orders.
 */
import { CLOSED_WEEKDAYS } from "../../src/lib/booking";
import {
  findClosure,
  type BookingClosure,
  type Service,
} from "../../src/lib/booking-closures";
import {
  RESTAURANT_UTC_OFFSET_MINUTES,
  addDays,
  formatLongDate,
  isPastSlot,
  parseISODate,
  restaurantNow,
  validateStaffDate,
  weekdayOf,
  type RestaurantClock,
} from "./reservationRules";

/** Christmas Eve 2026, a Thursday: the last day to pick an order up. */
export const PICKUP_LAST_DATE = "2026-12-24";
export const PICKUP_NOTICE_HOURS = 24;
const PICKUP_NOTICE_MS = PICKUP_NOTICE_HOURS * 60 * 60 * 1000;

/** Each slot is the start of a half hour; the last one ends at closing time. */
export const PICKUP_LUNCH_SLOTS = ["11:30", "12:00", "12:30", "13:00", "13:30", "14:00", "14:30"];
export const PICKUP_DINNER_SLOTS = ["19:30", "20:00", "20:30", "21:00", "21:30", "22:00", "22:30"];
export const PICKUP_SLOTS: readonly string[] = [...PICKUP_LUNCH_SLOTS, ...PICKUP_DINNER_SLOTS];

export type Pickup = { kind: "scheduled"; date: string; time: string } | { kind: "coordinate" };

export const NOTICE_MESSAGE = `Necesitamos ${PICKUP_NOTICE_HOURS} horas para preparar tu pedido. Elegí un horario más adelante.`;
export const ORDERS_CLOSED_MESSAGE =
  "Ya no tomamos pedidos de Navidad online. Escribinos por WhatsApp y vemos si podemos ayudarte.";

export function pickupService(time: string): Service {
  return PICKUP_LUNCH_SLOTS.includes(time) ? "lunch" : "dinner";
}

/** When the slot starts, in ms since the epoch; null for a malformed one. */
export function pickupStartMs(date: string, time: string): number | null {
  const day = parseISODate(date);
  const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!day || !clock) return null;
  return (
    Date.UTC(day.year, day.month - 1, day.day, Number(clock[1]), Number(clock[2])) -
    RESTAURANT_UTC_OFFSET_MINUTES * 60_000
  );
}

/** Start of the last slot anyone can pick: Christmas Eve's last one. */
export function lastPickupStartMs(): number {
  return pickupStartMs(PICKUP_LAST_DATE, PICKUP_SLOTS[PICKUP_SLOTS.length - 1]) as number;
}

/** The moment online orders close, at the restaurant: "2026-12-23" and "22:30". */
export function ordersDeadline(): { date: string; time: string } {
  const clock = restaurantNow(lastPickupStartMs() - PICKUP_NOTICE_MS);
  const hours = String(Math.floor(clock.minutes / 60)).padStart(2, "0");
  const minutes = String(clock.minutes % 60).padStart(2, "0");
  return { date: clock.date, time: `${hours}:${minutes}` };
}

/** Whether a staff closure stops pickups in the slot at `time`. */
export function isClosedForPickup(closure: BookingClosure | undefined, time: string): boolean {
  if (!closure || closure.reason === "nearly_full") return false;
  return closure.services.includes(pickupService(time));
}

function meetsNotice(date: string, time: string, nowMs: number): boolean {
  const start = pickupStartMs(date, time);
  return start !== null && start - nowMs >= PICKUP_NOTICE_MS;
}

/* --------------------------------------------------------------------------
 * Validation. Each validator returns a Spanish message for the customer, or
 * undefined when the value is fine.
 * ------------------------------------------------------------------------ */

export function validatePickupDate(date: string, nowMs: number): string | undefined {
  if (!date) return "Elegí el día de retiro.";
  const weekday = weekdayOf(date);
  if (weekday === null || date < restaurantNow(nowMs).date || date > PICKUP_LAST_DATE) {
    return `Elegí un día disponible. Los pedidos se retiran hasta el ${formatLongDate(PICKUP_LAST_DATE)}.`;
  }
  if (CLOSED_WEEKDAYS.has(weekday)) {
    return "Los martes el restaurante está cerrado. Elegí otro día.";
  }
  if (!PICKUP_SLOTS.some((time) => meetsNotice(date, time, nowMs))) return NOTICE_MESSAGE;
  return undefined;
}

/** `closure` is the date's closure from /admin, if it has one. */
export function validatePickupTime(
  time: string,
  date: string,
  nowMs: number,
  closure: BookingClosure | undefined,
): string | undefined {
  if (!time) return "Elegí el horario de retiro.";
  if (!PICKUP_SLOTS.includes(time)) return "Elegí un horario de la lista.";
  if (isClosedForPickup(closure, time)) {
    return "Ese día el restaurante está cerrado en ese horario. Elegí otro horario u otro día.";
  }
  if (date && !meetsNotice(date, time, nowMs)) return NOTICE_MESSAGE;
  return undefined;
}

/** True when a new order can be picked up at `time` on `date`. */
export function isPickupSlotOpen(
  date: string,
  time: string,
  nowMs: number,
  closure: BookingClosure | undefined,
): boolean {
  return (
    validatePickupDate(date, nowMs) === undefined &&
    validatePickupTime(time, date, nowMs, closure) === undefined
  );
}

/**
 * The days a new order can still be picked up, in order. Empty once online
 * orders are over (or every remaining day is closed).
 */
export function pickupDates(
  nowMs: number,
  closures: readonly BookingClosure[] | undefined,
): string[] {
  const dates: string[] = [];
  for (let date = restaurantNow(nowMs).date; date <= PICKUP_LAST_DATE; date = addDays(date, 1)) {
    const closure = findClosure(closures, date);
    if (PICKUP_SLOTS.some((time) => isPickupSlotOpen(date, time, nowMs, closure))) {
      dates.push(date);
    }
  }
  return dates;
}

/**
 * A pickup the staff set in /admin, after agreeing it with the customer:
 * any slot from now on, past Christmas Eve and without the notice. The
 * restaurant still has to be open.
 */
export function validateStaffPickup(
  date: string,
  time: string,
  clock: RestaurantClock,
): { field: "date" | "time"; message: string } | undefined {
  const dateError = validateStaffDate(date, clock);
  if (dateError) return { field: "date", message: dateError };
  if (!time) return { field: "time", message: "Elegí el horario de retiro." };
  if (!PICKUP_SLOTS.includes(time)) return { field: "time", message: "Elegí un horario de la lista." };
  if (isPastSlot(date, time, clock)) {
    return { field: "time", message: "Ese horario ya pasó. Elegí uno más tarde u otro día." };
  }
  return undefined;
}

/** "jueves 24/12/2026 a las 20:00 hs", or how it'll be agreed. */
export function formatPickup(pickup: Pickup): string {
  return pickup.kind === "scheduled"
    ? `${formatLongDate(pickup.date)} a las ${pickup.time} hs`
    : "a coordinar por WhatsApp";
}

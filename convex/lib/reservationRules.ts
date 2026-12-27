/**
 * Booking rules shared by the `/reserva` form and the Convex backend, so both
 * validate a reservation the same way. Keep this file free of React and of
 * Convex server imports: it is bundled into the browser and into Convex.
 *
 * The schedule comes from `src/lib/booking.ts` and the closures the staff set
 * in /admin from `src/lib/booking-closures.ts`, the same modules the admin
 * uses.
 */
import { CLOSED_WEEKDAYS, DINNER_SLOTS, LUNCH_SLOTS } from "../../src/lib/booking";
import {
  closedSlotMessage,
  isClosedSlot,
  type BookingClosure,
} from "../../src/lib/booking-closures";

export const RESTAURANT_NAME = "Los Sabios";

/**
 * Argentina is UTC-3 all year (no daylight saving time), so "today" and
 * "already past" are computed with a fixed offset. That keeps the result the
 * same in the customer's browser, wherever they are, and in Convex (UTC).
 */
export const RESTAURANT_UTC_OFFSET_MINUTES = -3 * 60;

export const ALL_SLOTS: readonly string[] = [...LUNCH_SLOTS, ...DINNER_SLOTS];

/** How far ahead bookings are accepted, in days (today counts as day 0). */
export const BOOKING_WINDOW_DAYS = 90;

export const MIN_PARTY_SIZE = 4;
/**
 * Upper bound for online bookings. Bigger groups need a conversation with the
 * restaurant, and it keeps nonsense values (e.g. 9999) out of the database.
 */
export const MAX_PARTY_SIZE = 40;
export const NAME_MAX_LENGTH = 60;
export const NOTES_MAX_LENGTH = 500;
/** Customer notes must fit alongside the booking details in a WhatsApp confirmation. */
export const BOOKING_NOTES_MAX_LENGTH = 600;
export const STAFF_BOOKING_NOTES_MAX_LENGTH = 10_000;

export const MIN_PARTY_SIZE_MESSAGE = `Solo tomamos reservas de ${MIN_PARTY_SIZE} o más personas.`;
export const MAX_PARTY_SIZE_MESSAGE = `Para grupos de más de ${MAX_PARTY_SIZE} personas, escribinos por WhatsApp.`;

/* --------------------------------------------------------------------------
 * Dates
 *
 * Dates travel as `YYYY-MM-DD` strings and times as `HH:MM`. Weekdays are
 * computed with UTC arithmetic so the result never depends on the timezone of
 * the machine running the code.
 * ------------------------------------------------------------------------ */

export type RestaurantClock = { date: string; minutes: number };

/** Today's date and minutes since midnight at the restaurant. */
export function restaurantNow(nowMs: number = Date.now()): RestaurantClock {
  const shifted = new Date(nowMs + RESTAURANT_UTC_OFFSET_MINUTES * 60_000);
  return {
    date: isoDateFromUTCParts(shifted),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** `date` plus `days`, as `YYYY-MM-DD`. */
export function addDays(date: string, days: number): string {
  const parsed = parseISODate(date);
  if (!parsed) throw new Error(`Invalid date ${date}`);
  return isoDateFromUTCParts(new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days)));
}

export function parseISODate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  // Rejects impossible dates such as 2026-02-30.
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/** 0 = Sunday … 6 = Saturday, or null for an invalid date. */
export function weekdayOf(date: string): number | null {
  const parsed = parseISODate(date);
  if (!parsed) return null;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
}

const WEEKDAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** `2026-10-24` → `24/10/2026`. */
export function formatShortDate(date: string): string {
  const parsed = parseISODate(date);
  if (!parsed) return date;
  const day = String(parsed.day).padStart(2, "0");
  const month = String(parsed.month).padStart(2, "0");
  return `${day}/${month}/${parsed.year}`;
}

/** `2026-10-24` → `sábado 24/10/2026`. */
export function formatLongDate(date: string): string {
  const weekday = weekdayOf(date);
  if (weekday === null) return date;
  return `${WEEKDAY_NAMES[weekday]} ${formatShortDate(date)}`;
}

export function formatPeople(people: number): string {
  return people === 1 ? "1 persona" : `${people} personas`;
}

function isoDateFromUTCParts(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function slotMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/* --------------------------------------------------------------------------
 * Validation
 *
 * Each validator returns a Spanish message for the customer, or undefined
 * when the value is fine.
 * ------------------------------------------------------------------------ */

export function validateName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return "Ingresá tu nombre.";
  if (name.length > NAME_MAX_LENGTH) {
    return `El nombre puede tener hasta ${NAME_MAX_LENGTH} caracteres.`;
  }
  return undefined;
}

export function validateDate(value: string, clock: RestaurantClock, legacySchedule = true): string | undefined {
  if (!value) return "Elegí una fecha.";
  const weekday = weekdayOf(value);
  if (weekday === null || value < clock.date || value > addDays(clock.date, BOOKING_WINDOW_DAYS)) {
    return "Elegí una fecha disponible.";
  }
  if (legacySchedule && CLOSED_WEEKDAYS.has(weekday)) {
    return "Los martes el restaurante está cerrado. Elegí otra fecha.";
  }
  return undefined;
}

/** True when `time` on `date` has already started at the restaurant. */
export function isPastSlot(date: string, time: string, clock: RestaurantClock): boolean {
  // The shared booking form lets guests choose a time before a date.
  if (!date) return false;
  return date < clock.date || (date === clock.date && slotMinutes(time) <= clock.minutes);
}

/** `closure` is the date's closure from /admin, if it has one. */
export function validateTime(
  value: string,
  date: string,
  clock: RestaurantClock,
  closure: BookingClosure | undefined,
): string | undefined {
  if (!value) return "Elegí un horario.";
  if (!ALL_SLOTS.includes(value)) return "Elegí un horario de la lista.";
  if (closure && isClosedSlot(closure, value)) return closedSlotMessage(closure);
  if (isPastSlot(date, value, clock)) {
    return "Ese horario ya pasó. Elegí uno más tarde u otro día.";
  }
  return undefined;
}

export function validatePeople(value: number): string | undefined {
  if (!Number.isInteger(value) || value < MIN_PARTY_SIZE) {
    return MIN_PARTY_SIZE_MESSAGE;
  }
  if (value > MAX_PARTY_SIZE) return MAX_PARTY_SIZE_MESSAGE;
  return undefined;
}

export function validateNotes(value: string, maxLength = NOTES_MAX_LENGTH): string | undefined {
  return value.trim().length > maxLength
    ? `Las notas pueden tener hasta ${maxLength} caracteres.`
    : undefined;
}

/* --------------------------------------------------------------------------
 * Bookings the staff add in /admin
 *
 * Taken over the phone or WhatsApp, after talking to the customer, so the
 * limits of the online form don't apply: the staff can book a service closed
 * online, a smaller or bigger party, and further ahead. Any time of day
 * is allowed, but past dates and closed weekdays are still refused.
 * ------------------------------------------------------------------------ */

/** How far ahead the staff can book, in days. */
export const STAFF_BOOKING_WINDOW_DAYS = 365;
/** Keeps typos (400 instead of 40) out of the totals. */
export const STAFF_MAX_PARTY_SIZE = 100;

export function validateStaffDate(value: string, clock: RestaurantClock, legacySchedule = true): string | undefined {
  if (!value) return "Elegí una fecha.";
  const weekday = weekdayOf(value);
  if (weekday === null || value < clock.date) return "Elegí una fecha de hoy en adelante.";
  if (value > addDays(clock.date, STAFF_BOOKING_WINDOW_DAYS)) {
    return "Elegí una fecha dentro del próximo año.";
  }
  if (legacySchedule && CLOSED_WEEKDAYS.has(weekday)) {
    return "Los martes el restaurante está cerrado. Elegí otra fecha.";
  }
  return undefined;
}

export function validateStaffTime(value: string): string | undefined {
  if (!value) return "Elegí un horario.";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return "Ingresá una hora válida.";
  return undefined;
}

export function validateStaffPeople(value: number): string | undefined {
  if (!Number.isInteger(value) || value < 1) return "Ingresá cuántas personas vienen.";
  if (value > STAFF_MAX_PARTY_SIZE) {
    return `Una reserva puede ser de hasta ${STAFF_MAX_PARTY_SIZE} personas.`;
  }
  return undefined;
}

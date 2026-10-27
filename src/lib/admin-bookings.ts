import { latestSubmission } from "../../convex/lib/repeats";
import { SERVICE_SLOTS, type Service } from "./booking-closures";

/* --------------------------------------------------------------------------
 * How /admin groups and counts bookings. Kept out of the route so it can be
 * tested without React.
 * ------------------------------------------------------------------------ */

/** What the counts need from a booking (see `reservations.listUpcoming`). */
type CountedBooking = {
  _creationTime: number;
  people: number;
  status: "confirmed" | "cancelled";
  repeats: Array<{ _creationTime: number; people: number }>;
};

export type ServiceTotals = { bookings: number; people: number };

export function serviceOf(time: string): Service {
  return SERVICE_SLOTS.lunch.includes(time) ? "lunch" : "dinner";
}

/**
 * Confirmed bookings of `service` and the people they bring, by the latest
 * submission of each (what the customer was told last). Cancelled bookings
 * don't count.
 */
export function serviceTotals(
  bookings: readonly (CountedBooking & { time: string })[],
  service: Service,
): ServiceTotals {
  const confirmed = bookings.filter(
    (b) => b.status === "confirmed" && serviceOf(b.time) === service,
  );
  return {
    bookings: confirmed.length,
    people: confirmed.reduce((sum, b) => sum + latestSubmission(b).people, 0),
  };
}

/**
 * `bookings` split by date, keeping their order: given them by date and
 * time, the days come out in calendar order and each day by time.
 */
export function groupByDate<T extends { date: string }>(
  bookings: readonly T[],
): Array<{ date: string; bookings: T[] }> {
  const days = new Map<string, T[]>();
  for (const booking of bookings) {
    const list = days.get(booking.date);
    if (list) list.push(booking);
    else days.set(booking.date, [booking]);
  }
  return [...days].map(([date, list]) => ({ date, bookings: list }));
}

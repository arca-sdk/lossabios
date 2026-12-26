import { latestSubmission } from "../../convex/lib/repeats";
import { MAX_BOOKINGS_PER_DAY_LIST, MAX_UPCOMING_CLOSURES } from "../../convex/lib/upcoming";
import { buildWhatsappUrl } from "./booking";
import type { ClosureReason, Service } from "./booking-closures";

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

export type ServiceTotals = {
  bookings: number;
  people: number;
  /** Listed apart, so the page can say why they aren't in the counts. */
  cancelled: number;
};

export function serviceHoursWarning(time: string): string | undefined {
  if (time < "11:30" || (time > "15:00" && time < "19:30")) {
    return "Llegan antes de abrir";
  }
  return undefined;
}

export function serviceOf(time: string): Service {
  // Split custom times in the gap between lunch and dinner.
  return time < "17:00" ? "lunch" : "dinner";
}

/**
 * Confirmed bookings of `service` and the people they bring, by the latest
 * submission of each (what the customer was told last). Cancelled bookings
 * don't count; `cancelled` says how many there are.
 */
export function serviceTotals(
  bookings: readonly (CountedBooking & { time: string })[],
  service: Service,
): ServiceTotals {
  const ofService = bookings.filter((b) => serviceOf(b.time) === service);
  const confirmed = ofService.filter((b) => b.status === "confirmed");
  return {
    bookings: confirmed.length,
    people: confirmed.reduce((sum, b) => sum + latestSubmission(b).people, 0),
    cancelled: ofService.length - confirmed.length,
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

/** What the bookings page needs from a closure (see `bookingClosures.list`). */
type ListedClosure = {
  date: string;
  services: readonly Service[];
  reason: ClosureReason;
};

/**
 * The closures /admin shows among the bookings, as a reminder: a private
 * event is the restaurant booked out, which the staff get ready for like a
 * booking. The other reasons only change what /reserva offers.
 */
export function isPrivateEvent(closure: ListedClosure): boolean {
  return closure.reason === "private_event";
}

export type UpcomingDay<B, C> = { date: string; bookings: B[]; event?: C };

/** Only answer Por día when the two live lists cover the entire day. */
export function dayFromUpcoming<
  B extends { date: string; repeats: readonly unknown[] },
  C extends { date: string },
>(
  date: string,
  from: string,
  upcoming: { bookings: B[]; missingFrom: string | null } | undefined,
  closures: C[] | undefined,
) {
  if (!upcoming || !closures || date < from) return;
  if (upcoming.missingFrom && date >= upcoming.missingFrom) return;
  // Closures are sorted and unique by date. A full page says nothing about later days.
  if (closures.length >= MAX_UPCOMING_CLOSURES && date > closures.at(-1)!.date) return;
  const bookings = upcoming.bookings.filter((booking) => booking.date === date);
  // listForDay applies its limit before grouping repeat submissions.
  const count = bookings.reduce((sum, booking) => sum + 1 + booking.repeats.length, 0);
  if (count > MAX_BOOKINGS_PER_DAY_LIST) return;
  return {
    data: { bookings, truncated: false },
    closure: closures.find((closure) => closure.date === date) ?? null,
  };
}

/**
 * The days of the upcoming list, by date: those with bookings and those with
 * a private event. Events from `missingFrom` on are left out like the
 * bookings of those days, so no day shows without its bookings.
 */
export function upcomingDays<
  B extends { date: string },
  C extends ListedClosure,
>(
  bookings: readonly B[],
  closures: readonly C[],
  missingFrom?: string,
): UpcomingDay<B, C>[] {
  // A date has one closure at most (`bookingClosures.save`).
  const events = new Map(
    closures
      .filter(
        (c) =>
          isPrivateEvent(c) &&
          (missingFrom === undefined || c.date < missingFrom),
      )
      .map((c) => [c.date, c]),
  );
  const days: UpcomingDay<B, C>[] = groupByDate(bookings).map((day) => {
    const event = events.get(day.date);
    events.delete(day.date);
    return event ? { ...day, event } : day;
  });
  for (const [date, event] of events) {
    days.push({ date, bookings: [], event });
  }
  // ISO dates sort as text.
  return days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Opens the chat with the customer, with `message` typed if given. */
export function customerChatUrl(phone: string, message?: string): string {
  const number = phone.replace(/^\+/, "");
  // Skip the wa.me redirect for drafts because it can corrupt emoji.
  return message ? buildWhatsappUrl(message, number) : `https://wa.me/${number}`;
}

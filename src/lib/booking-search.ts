import { parseISODate } from "../../convex/lib/reservationRules";

/** Explicitly clear an invalid day: the router merges this over the raw search. */
export function bookingSearch(search: Record<string, unknown>): { dia?: string } {
  const { dia } = search;
  return { dia: typeof dia === "string" && parseISODate(dia) ? dia : undefined };
}

import { useEffect, useState } from "react";
import {
  RESTAURANT_UTC_OFFSET_MINUTES,
  addDays,
  restaurantNow,
} from "../../convex/lib/reservationRules";

/** Keep "Hoy" and the admin's live lists current on a tablet left open overnight. */
export function useRestaurantToday(): string {
  const [today, setToday] = useState(() => restaurantNow().date);
  useEffect(() => {
    const id = setInterval(() => setToday(restaurantNow().date), 60_000);
    return () => clearInterval(id);
  }, []);
  return today;
}

/* --------------------------------------------------------------------------
 * The restaurant's days (Argentina time) as moments: when a promo of the
 * banner starts and ends, and until when closing one hides it.
 * ------------------------------------------------------------------------ */

/** Midnight that starts `date` in the restaurant. */
export function startOfDay(date: string): Date {
  return new Date(
    Date.parse(`${date}T00:00:00Z`) - RESTAURANT_UTC_OFFSET_MINUTES * 60_000,
  );
}

/** The last millisecond of `date` in the restaurant. */
export function endOfDay(date: string): Date {
  return new Date(startOfDay(addDays(date, 1)).getTime() - 1);
}

/** The last millisecond of the restaurant's day at `nowMs`. */
export function endOfToday(nowMs: number): Date {
  return endOfDay(restaurantNow(nowMs).date);
}

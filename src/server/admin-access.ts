import { defaultParseSearch } from "@tanstack/react-router";
import type { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import { restaurantNow } from "../../convex/lib/reservationRules";
import { bookingSearch } from "../lib/booking-search";
import { withTimeout } from "../lib/with-timeout";

type Client = Pick<ConvexHttpClient, "query">;

// If the list is slow, let the browser start connecting instead of holding
// the entire document. The access check must still succeed.
const PRELOAD_TIMEOUT_MS = 500;

/**
 * Run the staff-only reads alongside the guard with the same session token.
 * Never return any of them if Convex disagrees about the active restaurant.
 */
export async function adminAccess(convex: Client, orgId: string, url?: URL) {
  const [access, initialBookings] = await Promise.all([
    convex.query(api.access.adminAccess, {}),
    url && preloadBookings(convex, url),
  ]);
  return access?.orgId === orgId ? { ...access, initialBookings } : null;
}

/**
 * Only the initial /admin document needs these reads. On client navigation
 * the request is for the auth server function and the live queries already
 * have a connection. Keep the result out of other pages and server responses.
 */
async function preloadBookings(convex: Client, url: URL) {
  if (url.pathname !== "/admin" && url.pathname !== "/admin/") return;

  try {
    const { dia } = bookingSearch(defaultParseSearch(url.search));
    return await withTimeout(readBookings(convex, dia), PRELOAD_TIMEOUT_MS);
  } catch (error) {
    // A failed list read mustn't deny access or show a partial summary.
    // The browser will still subscribe to both queries as usual.
    console.error("Could not preload reservations:", error);
  }
}

async function readBookings(convex: Client, date?: string) {
  if (date) {
    const [data, closure] = await Promise.all([
      convex.query(api.reservations.listForDay, { date }),
      convex.query(api.bookingClosures.forDay, { date }),
    ]);
    return { kind: "day" as const, date, data, closure };
  }

  const from = restaurantNow().date;
  const [data, closures] = await Promise.all([
    convex.query(api.reservations.listUpcoming, { from }),
    convex.query(api.bookingClosures.list, { from }),
  ]);
  return { kind: "upcoming" as const, from, data, closures };
}

import { defaultParseSearch } from "@tanstack/react-router";
import type { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { restaurantNow } from "../../convex/lib/reservationRules";
import { bookingSearch } from "../lib/booking-search";
import { withTimeout } from "../lib/with-timeout";

type Client = Pick<ConvexHttpClient, "query">;
type Access = FunctionReturnType<typeof api.access.adminAccess>;

// If the list is slow, let the browser start connecting instead of holding
// the entire document. The access check must still succeed.
const PRELOAD_TIMEOUT_MS = 500;

/**
 * Run the staff-only reads alongside the guard with the same session token.
 * Never return any of them if Convex disagrees about the active restaurant.
 */
export async function adminAccess(convex: Client, orgId: string, url?: URL) {
  const guard = convex.query(api.access.adminAccess, {}).then((access) =>
    access?.orgId === orgId ? access : null,
  );
  const page = url && preloadPage(convex, url, guard);
  const access = await guard;
  return access ? { ...access, initialPage: await page } : null;
}

/**
 * Only the initial document needs its own data. A client navigation asks
 * for the auth server function, which never matches a page path here.
 */
async function preloadPage(convex: Client, url: URL, guard: Promise<Access>) {
  if (!url.pathname.startsWith("/admin")) return;
  try {
    return await withTimeout(readPage(convex, url, guard), PRELOAD_TIMEOUT_MS);
  } catch (error) {
    // The browser can still subscribe as usual. Never return a partial summary.
    console.error("Could not preload the admin page:", error);
  }
}

async function readPage(convex: Client, url: URL, guard: Promise<Access>) {
  const from = restaurantNow().date;
  switch (url.pathname.replace(/\/$/, "")) {
    case "/admin":
      return readBookings(convex, from, bookingSearch(defaultParseSearch(url.search)).dia);
    case "/admin/cierres":
      return { kind: "closures" as const, from, data: await convex.query(api.bookingClosures.list, { from }) };
    case "/admin/avisos":
      return { kind: "notices" as const, from, data: await convex.query(api.notices.list, { from }) };
    case "/admin/menu":
      return { kind: "menu" as const, data: await convex.query(api.menu.forStaff, {}) };
    case "/admin/navidad": {
      // Payment links contain guest tokens. Only live order actions need them.
      const orders = await convex.query(api.christmasOrders.list, {});
      return {
        kind: "orders" as const,
        data: orders.map((order) => ({ ...order, paymentUrl: undefined })),
      };
    }
    // Wait for the owner's role and organization before reading either settings page.
    case "/admin/integrations":
      if ((await guard)?.role !== "admin") return;
      return { kind: "integrations" as const, data: await convex.query(api.integrations.settings, {}) };
    case "/admin/restaurant": {
      const access = await guard;
      if (access?.role !== "admin" || access.isPrimary) return;
      return { kind: "site" as const, data: await convex.query(api.restaurants.forStaff, {}) };
    }
  }
}

async function readBookings(convex: Client, from: string, date?: string) {
  if (date) {
    const [data, closure] = await Promise.all([
      convex.query(api.reservations.listForDay, { date }),
      convex.query(api.bookingClosures.forDay, { date }),
    ]);
    return { kind: "day" as const, date, data, closure };
  }

  const [data, closures] = await Promise.all([
    convex.query(api.reservations.listUpcoming, { from }),
    convex.query(api.bookingClosures.list, { from }),
  ]);
  return { kind: "upcoming" as const, from, data, closures };
}

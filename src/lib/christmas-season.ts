import { ORDERS_LAST_DATE, PICKUP_DATE } from "../../convex/lib/christmasPickup";
import { addDays } from "../../convex/lib/reservationRules";
import { endOfDay, startOfDay } from "./restaurant-day";

// From the start of the pickup month through Christmas Day. Kitchen work
// continues after the online ordering deadline, including manual pickups.
const firstDay = PICKUP_DATE.slice(0, 8) + "01";
const lastDay = addDays(PICKUP_DATE, 1);

export function inChristmasSeason(date: string) {
  return date >= firstDay && date <= lastDay;
}

/**
 * Whether Christmas orders are still taken, for what the public pages show
 * only until then: what is marked `data-only="navidad"`, like the link to
 * /navidad on /menu (`NavidadLink`).
 *
 * Those pages are rendered once for everyone (prerendered, or kept by
 * Vercel: `lib/isr.ts`), so a render can't tell. Like the language
 * (`lib/lang.ts`), this script in the page's head decides it before anything
 * is painted, as `data-navidad="pedidos"` on `<html>`, and CSS hides the rest
 * once orders close (`styles.css`). A page left open past the end keeps
 * what it showed.
 *
 * It runs from the page's head, before React and outside the bundle, so it
 * is plain old JavaScript in a string.
 */
export const NAVIDAD_INIT_SCRIPT = `(function () {
  var now = Date.now();
  if (now <= ${endOfDay(ORDERS_LAST_DATE).getTime()}) {
    document.documentElement.setAttribute("data-navidad", "pedidos");
  }
  if (now >= ${startOfDay(firstDay).getTime()} && now <= ${endOfDay(lastDay).getTime()}) {
    document.documentElement.setAttribute("data-christmas", "");
  }
})();`;

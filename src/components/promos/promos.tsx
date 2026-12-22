import type { ReactNode } from "react";

import {
  COUPON_LAST_DATE,
  ORDERS_LAST_DATE,
  PICKUP_DATE,
} from "../../../convex/lib/christmasPickup";
import { addDays } from "../../../convex/lib/reservationRules";
import type { Doc } from "../../../convex/_generated/dataModel";
import { endOfDay, endOfToday, startOfDay } from "../../lib/restaurant-day";
import { FeedbackPromo } from "./feedback-promo";
import { NavidadPromo } from "./navidad-promo";
import { NoticePromo } from "./notice-promo";

/** A scheduled banner row with its own dismissal cookie. */
export type Promo = {
  /** Stable identifier. Used to derive the dismissal cookie name. */
  id: string;
  /**
   * Until when closing it hides it, given when it was closed (the dismissal
   * cookie expires then).
   */
  dismissUntil: (nowMs: number) => Date;
  /** Optional inclusive activation date. */
  startsAt?: Date;
  /** Optional inclusive expiration date. */
  endsAt?: Date;
  /** Pages (by pathname) that don't show it, e.g. the one it links to. */
  hiddenOn?: (pathname: string) => boolean;
  /** Renders the banner content. Must call `onDismiss` to dismiss. */
  render: (onDismiss: () => void) => ReactNode;
};

/**
 * /navidad and the order pages under it: whoever is there has already found
 * the Christmas menu, and /navidad says the same about the coupon itself.
 */
function onChristmasPages(pathname: string): boolean {
  return pathname === "/navidad" || pathname.startsWith("/navidad/");
}

/**
 * Shown in order, followed by the notices from /admin/avisos. Keep the
 * most important or time-sensitive promo first.
 */
export const PROMOS: Promo[] = [
  // The Christmas take-away menu, in two stretches with a cookie each: while
  // the 2x1 coupon is on offer, and from then until orders close. Closing
  // the first one doesn't silence the second, which says something new.
  //
  // Closing either one hides it for the rest of the day, in the restaurant's
  // calendar: it is back on the next day's visit, a reminder while the
  // season lasts. Meanwhile /menu keeps a link to /navidad (`NavidadLink`).
  // Closing used to last 30 days: the coupon's stretch changed its id
  // (`_v2`) so the cookies set then don't keep hiding it.
  {
    id: "navidad_2026_cupon_v2",
    dismissUntil: endOfToday,
    endsAt: endOfDay(COUPON_LAST_DATE),
    hiddenOn: onChristmasPages,
    render: (onDismiss) => <NavidadPromo coupon onDismiss={onDismiss} />,
  },
  {
    id: "navidad_2026_ultimos_dias",
    dismissUntil: endOfToday,
    startsAt: startOfDay(addDays(COUPON_LAST_DATE, 1)),
    endsAt: endOfDay(ORDERS_LAST_DATE),
    hiddenOn: onChristmasPages,
    render: (onDismiss) => (
      <NavidadPromo coupon={false} onDismiss={onDismiss} />
    ),
  },
  {
    id: "opinion_pedidos_2026",
    startsAt: startOfDay(PICKUP_DATE),
    endsAt: endOfDay("2027-01-31"),
    dismissUntil: () => endOfDay("2027-01-31"),
    hiddenOn: (path) => path !== "/menu",
    render: (onDismiss) => <FeedbackPromo onDismiss={onDismiss} />,
  },
];

/** What the public pages get of a notice (`notices.current`). */
export type Notice = Pick<
  Doc<"notices">,
  "_id" | "message" | "shortMessage" | "startDate" | "endDate"
>;

/**
 * A staff notice appears on every public page through its last day.
 * Dismissing it hides it for that entire period.
 */
export function noticePromo(notice: Notice): Promo {
  const endsAt = endOfDay(notice.endDate);
  return {
    id: `aviso_${notice._id}`,
    dismissUntil: () => endsAt,
    startsAt: startOfDay(notice.startDate),
    endsAt,
    render: (onDismiss) => (
      <NoticePromo
        message={notice.message}
        shortMessage={notice.shortMessage}
        onDismiss={onDismiss}
      />
    ),
  };
}

import type { ReactNode } from "react";

import {
  COUPON_BEFORE_DATE,
  ORDERS_LAST_DATE,
} from "../../../convex/lib/christmasPickup";
import { addDays } from "../../../convex/lib/reservationRules";
import { EventoPrivadoPromo } from "./evento-privado-promo";
import { NavidadPromo } from "./navidad-promo";

/**
 * A promo entry shown in the top promo banner queue.
 *
 * The orchestrator (`PromoBanner`) picks the first promo in `PROMOS` that:
 *   - hasn't been dismissed (cookie absent),
 *   - is within its optional [startsAt, endsAt] window,
 *   - isn't hidden on the page being shown.
 */
type Promo = {
  /** Stable identifier. Used to derive the dismissal cookie name. */
  id: string;
  /** How long the dismissal cookie should persist. */
  dismissDays: number;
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
 * Ordered queue of promos.
 *
 * The first eligible promo (not dismissed, within its active window) is the
 * one shown. To add a new promo, append an entry — no orchestrator changes
 * needed. To retire a promo, remove its entry or set `endsAt`.
 *
 * Priority order: most important / time-bound promo first.
 */
/** Midnight that starts `date` in the restaurant (Argentina time, UTC-3). */
function startOfDay(date: string): Date {
  return new Date(`${date}T00:00:00-03:00`);
}

/** The last millisecond of `date` in the restaurant. */
function endOfDay(date: string): Date {
  return new Date(startOfDay(addDays(date, 1)).getTime() - 1);
}

/**
 * /navidad and the order pages under it: whoever is there has already found
 * the Christmas menu, and /navidad says the same about the coupon itself.
 */
function onChristmasPages(pathname: string): boolean {
  return pathname === "/navidad" || pathname.startsWith("/navidad/");
}

export const PROMOS: Promo[] = [
  // The Christmas take-away menu, in two stretches with a cookie each: while
  // the 2x1 coupon is on offer, and from then until orders close. Closing
  // the first one doesn't silence the second, which says something new.
  {
    id: "navidad_2026_cupon",
    dismissDays: 30,
    endsAt: new Date(startOfDay(COUPON_BEFORE_DATE).getTime() - 1),
    hiddenOn: onChristmasPages,
    render: (onDismiss) => <NavidadPromo coupon onDismiss={onDismiss} />,
  },
  {
    id: "navidad_2026_ultimos_dias",
    dismissDays: 30,
    startsAt: startOfDay(COUPON_BEFORE_DATE),
    endsAt: endOfDay(ORDERS_LAST_DATE),
    hiddenOn: onChristmasPages,
    render: (onDismiss) => (
      <NavidadPromo coupon={false} onDismiss={onDismiss} />
    ),
  },
  {
    id: "evento_privado_2026_10_10",
    // Long enough that a dismissal holds until the event is over.
    dismissDays: 4,
    // Shown until lunch service ends on the day (Argentina time, UTC-3).
    endsAt: new Date("2026-10-10T15:00:00-03:00"),
    render: (onDismiss) => (
      <EventoPrivadoPromo
        message="Este sábado 10 de octubre al mediodía estamos cerrados por un evento privado"
        onDismiss={onDismiss}
      />
    ),
  },
];

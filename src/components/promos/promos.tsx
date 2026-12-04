import type { ReactNode } from "react";

import {
  COUPON_BEFORE_DATE,
  ORDERS_LAST_DATE,
} from "../../../convex/lib/christmasPickup";
import type { Doc } from "../../../convex/_generated/dataModel";
import { addDays } from "../../../convex/lib/reservationRules";
import { NavidadPromo } from "./navidad-promo";
import { NoticePromo } from "./notice-promo";

/**
 * A promo entry shown in the top promo banner queue.
 *
 * The orchestrator (`PromoBanner`) picks the first promo of its queue (the
 * staff's notices, then `PROMOS`) that:
 *   - hasn't been dismissed (cookie absent),
 *   - is within its optional [startsAt, endsAt] window,
 *   - isn't hidden on the page being shown.
 */
export type Promo = {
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

/**
 * Ordered queue of the promos written in code, after the staff's notices
 * (`noticePromo`).
 *
 * The first eligible promo (not dismissed, within its active window) is the
 * one shown. To add a new promo, append an entry — no orchestrator changes
 * needed. To retire a promo, remove its entry or set `endsAt`. A plain line
 * of text for some days needs no code: the staff add it in /admin/avisos.
 *
 * Priority order: most important / time-bound promo first.
 */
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
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** What the public pages get of a notice (`notices.current`). */
export type Notice = Pick<
  Doc<"notices">,
  "_id" | "message" | "shortMessage" | "startDate" | "endDate"
>;

/**
 * A notice the staff saved in /admin/avisos, as an entry of the queue: shown
 * through its last day, everywhere. Closing it holds until then.
 */
export function noticePromo(notice: Notice, nowMs: number): Promo {
  const endsAt = endOfDay(notice.endDate);
  return {
    id: `aviso_${notice._id}`,
    dismissDays: Math.max(1, Math.ceil((endsAt.getTime() - nowMs) / DAY_MS)),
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

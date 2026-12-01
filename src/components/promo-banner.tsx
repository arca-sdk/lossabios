import { useEffect, useState } from "react";
import { useLocation } from "@tanstack/react-router";

import { isDismissed, markDismissed } from "./promos/cookies";
import { PROMOS } from "./promos/promos";

const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * Picks the first eligible promo from `PROMOS` (in registry order).
 *
 * A promo is eligible when:
 *   1. Its dismissal cookie is not set, AND
 *   2. The current time is within its optional `startsAt` / `endsAt` window, AND
 *   3. It isn't hidden on the page at `pathname` (`hiddenOn`).
 *
 * Returns `null` if no promo is eligible right now.
 */
function pickNextPromoId(pathname: string): string | null {
  const now = Date.now();
  const next = PROMOS.find((p) => {
    if (p.hiddenOn?.(pathname)) return false;
    if (isDismissed(p.id)) return false;
    if (p.startsAt && p.startsAt.getTime() > now) return false;
    if (p.endsAt && p.endsAt.getTime() < now) return false;
    return true;
  });
  return next?.id ?? null;
}

/**
 * Top-of-page promo orchestrator.
 *
 * Renders at most ONE promo at a time, picked from `PROMOS` in order.
 *
 * On dismiss we set the cookie and immediately re-run the picker, so the next
 * eligible promo (if any) appears in the same session without requiring a page
 * reload. The just-dismissed promo is filtered out naturally because its
 * cookie is now set.
 *
 * To add/remove/schedule promos, edit `promos/promos.tsx` only. This file is
 * promo-agnostic.
 */
export function PromoBanner() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const pathname = useLocation({ select: (location) => location.pathname });

  // Picked again on each page: a promo can be hidden on some of them.
  useEffect(() => {
    setActiveId(pickNextPromoId(pathname));
  }, [pathname]);

  // Re-pick once the active promo expires, so tabs left open don't keep
  // showing it past its `endsAt`.
  useEffect(() => {
    const endsAt = PROMOS.find((p) => p.id === activeId)?.endsAt;
    if (!endsAt) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleExpiry = () => {
      // +1ms because `endsAt` is inclusive.
      const remaining = endsAt.getTime() - Date.now() + 1;
      if (remaining <= 0) {
        setActiveId(pickNextPromoId(pathname));
        return;
      }
      // `setTimeout` can't wait longer than ~24.8 days, so chain timers for
      // promos that end further out.
      timer = setTimeout(scheduleExpiry, Math.min(remaining, MAX_TIMEOUT_MS));
    };
    scheduleExpiry();
    return () => clearTimeout(timer);
  }, [activeId, pathname]);

  if (activeId === null) return null;
  const promo = PROMOS.find((p) => p.id === activeId);
  if (!promo) return null;

  return promo.render(() => {
    markDismissed(promo.id, promo.dismissDays);
    setActiveId(pickNextPromoId(pathname));
  });
}

import { useEffect, useState } from "react";

import { isDismissed, markDismissed } from "./promos/cookies";
import { PROMOS } from "./promos/promos";

/**
 * Picks the first eligible promo from `PROMOS` (in registry order).
 *
 * A promo is eligible when:
 *   1. Its dismissal cookie is not set, AND
 *   2. The current time is within its optional `startsAt` / `endsAt` window.
 *
 * Returns `null` if no promo is eligible right now.
 */
function pickNextPromoId(): string | null {
  const now = Date.now();
  const next = PROMOS.find((p) => {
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

  useEffect(() => {
    setActiveId(pickNextPromoId());
  }, []);

  if (activeId === null) return null;
  const promo = PROMOS.find((p) => p.id === activeId);
  if (!promo) return null;

  return promo.render(() => {
    markDismissed(promo.id, promo.dismissDays);
    setActiveId(pickNextPromoId());
  });
}

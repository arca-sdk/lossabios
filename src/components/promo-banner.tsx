import { useEffect, useMemo, useState } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";

import { api } from "../../convex/_generated/api";
import { restaurantNow } from "../../convex/lib/reservationRules";
import { isDismissed, markDismissed } from "./promos/cookies";
import { PROMOS, noticePromo, type Promo } from "./promos/promos";

const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * How long the banner waits for the notices before showing a promo without
 * them (a slow or offline connection). Picked before they arrive, a promo
 * would be replaced by a notice right after it showed.
 */
const NOTICES_WAIT_MS = 3_000;

/**
 * Picks the first eligible promo of `promos` (in queue order).
 *
 * A promo is eligible when:
 *   1. Its dismissal cookie is not set, AND
 *   2. The current time is within its optional `startsAt` / `endsAt` window, AND
 *   3. It isn't hidden on the page at `pathname` (`hiddenOn`).
 *
 * Returns `null` if no promo is eligible right now.
 */
function pickNextPromoId(
  promos: readonly Promo[],
  pathname: string,
): string | null {
  const now = Date.now();
  const next = promos.find((p) => {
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
 * Renders at most ONE promo at a time: the staff's notices from
 * /admin/avisos (`convex/notices.ts`), in the order they end, then `PROMOS`.
 * Notices are read once the page is in the browser, like the rest of the
 * banner, and followed live: one saved while a page is open shows up there.
 *
 * On dismiss we set the cookie, until the promo's `dismissUntil`, and
 * immediately re-run the picker, so the next eligible promo (if any) appears
 * in the same session without requiring a page reload. The just-dismissed
 * promo is filtered out naturally because its cookie is now set.
 *
 * To add/remove/schedule promos, edit `promos/promos.tsx` only. This file is
 * promo-agnostic.
 */
export function PromoBanner() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const pathname = useLocation({ select: (location) => location.pathname });

  // The visitor's today when the page loaded: notices that ended before it
  // aren't asked for. One that ends while the page is open goes by its
  // `endsAt`, like any promo.
  const [from] = useState(() => restaurantNow().date);
  const { data: notices, isError } = useQuery(
    convexQuery(api.notices.current, { from }),
  );
  const [gaveUpOnNotices, setGaveUpOnNotices] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGaveUpOnNotices(true), NOTICES_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const ready = notices !== undefined || isError || gaveUpOnNotices;
  const promos = useMemo(
    () => [...(notices ?? []).map(noticePromo), ...PROMOS],
    [notices],
  );

  // Picked again on each page (a promo can be hidden on some of them), and
  // when the notices change.
  useEffect(() => {
    if (ready) setActiveId(pickNextPromoId(promos, pathname));
  }, [ready, promos, pathname]);

  // Re-pick once the active promo expires, so tabs left open don't keep
  // showing it past its `endsAt`.
  useEffect(() => {
    const endsAt = promos.find((p) => p.id === activeId)?.endsAt;
    if (!endsAt) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleExpiry = () => {
      // +1ms because `endsAt` is inclusive.
      const remaining = endsAt.getTime() - Date.now() + 1;
      if (remaining <= 0) {
        setActiveId(pickNextPromoId(promos, pathname));
        return;
      }
      // `setTimeout` can't wait longer than ~24.8 days, so chain timers for
      // promos that end further out.
      timer = setTimeout(scheduleExpiry, Math.min(remaining, MAX_TIMEOUT_MS));
    };
    scheduleExpiry();
    return () => clearTimeout(timer);
  }, [activeId, promos, pathname]);

  if (activeId === null) return null;
  const promo = promos.find((p) => p.id === activeId);
  if (!promo) return null;

  return promo.render(() => {
    markDismissed(promo.id, promo.dismissUntil(Date.now()));
    setActiveId(pickNextPromoId(promos, pathname));
  });
}

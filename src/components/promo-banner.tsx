import { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";

import { api } from "../../convex/_generated/api";
import { useLang } from "@/lib/lang";
import { useRestaurantToday } from "@/lib/restaurant-day";
import { Button } from "./ui/button";
import { isDismissed, markDismissed } from "./promos/cookies";
import { NoticeIndicatorButton } from "./promos/notice-indicator";
import { NoticePopup } from "./promos/notice-popup";
import { PROMOS, noticePromo, type BannerPromo, type Promo } from "./promos/promos";

const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const VISIBLE_ROWS = 2;

// Public page headers share the banner's live subscription and dismissal state.
const IndicatorContext = createContext<ReactNode>(null);

export function NoticeIndicators() {
  return useContext(IndicatorContext);
}

/**
 * Show scheduled promos immediately, then staff notices as they arrive,
 * soonest ending first. Dismissing a row frees its place for the next one.
 */
export function PromoBanner({ slug, children }: { slug?: string; children?: ReactNode } = {}) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const from = useRestaurantToday();
  const { data: notices } = useQuery(
    convexQuery(api.notices.current, slug ? { from, slug } : { from }),
  );
  const [rows, setRows] = useState<{ promo: Promo; dismissed: boolean }[]>([]);

  // Check cookies only in the browser. A live update or a change of page
  // can change which rows belong here, even while the list is expanded.
  useEffect(() => {
    const promos = [...(slug ? [] : PROMOS), ...(notices ?? []).map(noticePromo)];
    let timer: ReturnType<typeof setTimeout> | undefined;
    function refresh() {
      const now = Date.now();
      let nextChange = Infinity;
      function inWindow({ startsAt, endsAt }: Pick<Promo, "startsAt" | "endsAt">) {
        const start = startsAt?.getTime() ?? -Infinity;
        // endsAt is inclusive.
        const end = (endsAt?.getTime() ?? Infinity) + 1;
        if (end <= now) return false;
        nextChange = Math.min(nextChange, start > now ? start : end);
        return start <= now;
      }
      const eligible = [];
      for (const promo of promos) {
        if (promo.hiddenOn?.(pathname) || !inWindow(promo)) continue;
        // A dismissed banner can still gain an indicator on a later day.
        const showIndicator = promo.indicator && inWindow(promo.indicator);
        eligible.push({
          promo: showIndicator ? promo : { ...promo, indicator: undefined },
          dismissed: isDismissed(promo.id),
        });
      }
      setRows(eligible);
      // Any row can expire, including one under "Ver más".
      if (Number.isFinite(nextChange)) {
        timer = setTimeout(refresh, Math.min(nextChange - now, MAX_TIMEOUT_MS));
      }
    }
    refresh();
    return () => clearTimeout(timer);
  }, [from, notices, pathname, slug]);

  function dismiss(promos: Promo[]) {
    const now = Date.now();
    const ids = new Set(promos.map((promo) => promo.id));
    for (const promo of promos) markDismissed(promo.id, promo.dismissUntil(now));
    setRows((rows) => rows.map((row) =>
      ids.has(row.promo.id) ? { ...row, dismissed: true } : row,
    ));
  }

  function renderRow(promo: BannerPromo) {
    return (
      <Fragment key={promo.id}>
        {promo.render(() => dismiss([promo]))}
      </Fragment>
    );
  }

  const active = rows.filter((row) => !row.dismissed).map((row) => row.promo);
  const banners = active.filter((promo) => promo.display !== "popup");
  const popups = active.filter((promo) => promo.display === "popup");
  const indicators = rows.flatMap(({ promo, dismissed }) =>
    dismissed && promo.indicator
      ? [<NoticeIndicatorButton key={promo.id} {...promo.indicator} />]
      : [],
  );
  return (
    <IndicatorContext.Provider
      value={popups.length === 0 && indicators.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">{indicators}</div>
      )}
    >
      {banners.length > 0 && (
        <div className="relative z-60 divide-y divide-white/20 shadow-md">
          {banners.slice(0, VISIBLE_ROWS).map(renderRow)}
          {banners.length > VISIBLE_ROWS && (
            <MoreAnnouncements
              promos={banners.slice(VISIBLE_ROWS)}
              renderRow={renderRow}
            />
          )}
        </div>
      )}
      {popups.length > 0 && (
        <NoticePopup
          messages={popups.map((popup) => popup.message)}
          onDismiss={() => dismiss(popups)}
        />
      )}
      {children}
    </IndicatorContext.Provider>
  );
}

function MoreAnnouncements({
  promos,
  renderRow,
}: {
  promos: BannerPromo[];
  renderRow: (promo: BannerPromo) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const zh = useLang() === "zh";
  const more = zh
    ? `另有 ${promos.length} 則公告`
    : `Ver ${promos.length} ${promos.length === 1 ? "aviso" : "avisos"} más`;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="group w-full rounded-none bg-[#6b5338] text-[#fff7e6] hover:bg-[#5a4830] hover:text-white aria-expanded:bg-[#6b5338] aria-expanded:text-[#fff7e6]"
      >
        {expanded ? (zh ? "收合公告" : "Ver menos") : more}
        <ChevronDown aria-hidden="true" className="group-aria-expanded:rotate-180" />
      </Button>
      {expanded && promos.map(renderRow)}
    </>
  );
}

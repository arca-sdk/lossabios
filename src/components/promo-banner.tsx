import { Fragment, useEffect, useState, type ReactNode } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";

import { api } from "../../convex/_generated/api";
import { restaurantNow } from "../../convex/lib/reservationRules";
import { useLang } from "@/lib/lang";
import { Button } from "./ui/button";
import { isDismissed, markDismissed } from "./promos/cookies";
import { PROMOS, noticePromo, type Promo } from "./promos/promos";

const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const VISIBLE_ROWS = 2;

/**
 * Show scheduled promos immediately, then staff notices as they arrive,
 * soonest ending first. Dismissing a row frees its place for the next one.
 */
export function PromoBanner({ slug }: { slug?: string } = {}) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const [from] = useState(() => restaurantNow().date);
  const { data: notices } = useQuery(convexQuery(api.notices.current, slug ? { from, slug } : { from }));
  const [active, setActive] = useState<Promo[]>([]);

  // Check cookies only in the browser. A live update or a change of page
  // can change which rows belong here, even while the list is expanded.
  useEffect(() => {
    const promos = [...(slug ? [] : PROMOS), ...(notices ?? []).map(noticePromo)];
    let timer: ReturnType<typeof setTimeout> | undefined;
    function refresh() {
      const now = Date.now();
      let nextChange = Infinity;
      const eligible = promos.filter((promo) => {
        if (promo.hiddenOn?.(pathname) || isDismissed(promo.id)) return false;
        const start = promo.startsAt?.getTime() ?? -Infinity;
        // endsAt is inclusive.
        const end = (promo.endsAt?.getTime() ?? Infinity) + 1;
        if (end <= now) return false;
        nextChange = Math.min(nextChange, start > now ? start : end);
        return start <= now;
      });
      setActive(eligible);
      // Any row can expire, including one under "Ver más".
      if (Number.isFinite(nextChange)) {
        timer = setTimeout(refresh, Math.min(nextChange - now, MAX_TIMEOUT_MS));
      }
    }
    refresh();
    return () => clearTimeout(timer);
  }, [notices, pathname, slug]);

  function renderRow(promo: Promo) {
    return (
      <Fragment key={promo.id}>
        {promo.render(() => {
          markDismissed(promo.id, promo.dismissUntil(Date.now()));
          setActive((rows) => rows.filter((row) => row.id !== promo.id));
        })}
      </Fragment>
    );
  }

  if (!active.length) return null;
  return (
    <div className="relative z-60 divide-y divide-white/20 shadow-md">
      {active.slice(0, VISIBLE_ROWS).map(renderRow)}
      {active.length > VISIBLE_ROWS && (
        <MoreAnnouncements
          promos={active.slice(VISIBLE_ROWS)}
          renderRow={renderRow}
        />
      )}
    </div>
  );
}

function MoreAnnouncements({
  promos,
  renderRow,
}: {
  promos: Promo[];
  renderRow: (promo: Promo) => ReactNode;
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

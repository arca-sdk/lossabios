import { Link } from "@tanstack/react-router";
import { ArrowRight, Gift } from "lucide-react";

import {
  COUPON_LAST_DATE,
  ORDERS_LAST_DATE,
} from "../../../convex/lib/christmasPickup";
import { formatLongDate } from "../../../convex/lib/reservationRules";
import { AlertDescription } from "@/components/ui/alert";
import { Es, Zh } from "@/components/lang";
import {
  formatDateZh,
  formatDayMonth,
  formatLongDateZh,
} from "@/lib/christmas-zh";
import { useLang } from "@/lib/lang";
import { cn } from "@/lib/utils";
import { PromoBadge, PromoRow } from "./promo-row";

type Props = {
  /** Whether the 2x1 coupon for early orders is still on offer. */
  coupon: boolean;
  onDismiss: () => void;
};

/**
 * The Christmas take-away menu (/navidad), in the flyer's green and gold.
 * The whole notice is the link to the page. While the coupon is on offer it
 * leads with it; after that, with the last day to order. In Spanish or in
 * Chinese, as the visitor reads (`lib/lang.ts`).
 */
export function NavidadPromo({ coupon, onDismiss }: Props) {
  const couponDay = formatDayMonth(COUPON_LAST_DATE);
  const zh = useLang() === "zh";
  return (
    <PromoRow
      label={zh ? "聖誕外帶套餐" : "Menú navideño para llevar"}
      dismissLabel={zh ? "關閉聖誕外帶套餐公告" : "Cerrar anuncio de Navidad"}
      onDismiss={onDismiss}
      className="from-[#1c3a29] via-[#2a5239] to-[#1c3a29]"
    >
      <AlertDescription className="min-w-0 flex-1 text-[#fff7e6]">
        <Link
          to="/navidad"
          className={cn(
            // `AlertDescription` underlines its links and darkens them on hover.
            "group flex items-center gap-2 rounded-md text-left text-[#fff7e6]! no-underline! outline-none sm:gap-3",
            "focus-visible:ring-2 focus-visible:ring-[#f5d98a]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#1c3a29]",
          )}
        >
          <PromoBadge>
            <Es>Navidad</Es>
            <Zh>聖誕</Zh>
          </PromoBadge>
          <span className="min-w-0 flex-1 text-[11px] leading-snug font-medium sm:text-sm">
            <Es>
              Menú navideño para llevar
              {coupon ? (
                <>
                  <span className="hidden sm:inline">
                    {" · "}Pedí hasta el {couponDay} inclusive y llevate un{" "}
                  </span>
                  <span className="sm:hidden"> · </span>
                  <strong className="font-bold text-[#f5d98a]">
                    voucher 2x1
                  </strong>
                  <span className="sm:hidden">
                    {" "}
                    pidiendo hasta el {couponDay} inclusive
                  </span>
                </>
              ) : (
                <>
                  {" · "}
                  <strong className="font-bold text-[#f5d98a]">
                    pedidos hasta el {formatLongDate(ORDERS_LAST_DATE)}
                  </strong>
                </>
              )}
            </Es>
            <Zh>
              聖誕外帶套餐 ·{" "}
              <strong className="font-bold text-[#f5d98a]">
                {coupon
                  ? `${formatDateZh(COUPON_LAST_DATE)}（含）前預訂，贈送 2x1 優惠券`
                  : `預訂至 ${formatLongDateZh(ORDERS_LAST_DATE)}`}
              </strong>
            </Zh>
          </span>
          <span className="hidden shrink-0 items-center gap-1 rounded-full bg-[#f5d98a] px-3 py-1 text-xs font-bold text-[#5a4830] transition-colors group-hover:bg-white sm:inline-flex">
            <Es>Ver el menú navideño</Es>
            <Zh>查看聖誕套餐</Zh>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </span>
          <ArrowRight
            className="size-4 shrink-0 text-[#f5d98a] sm:hidden"
            aria-hidden="true"
          />
        </Link>
      </AlertDescription>
    </PromoRow>
  );
}

/**
 * A lasting way to /navidad, on /menu: closing the banner hides it for the
 * rest of the day, and this stays. The outlined sibling of the page's
 * "Reservar una mesa", in the visitor's language like the banner. Shown
 * while orders are taken (`lib/christmas-season.ts`).
 */
export function NavidadLink({ className }: { className?: string }) {
  return (
    <div data-only="navidad" className={className}>
      <Link
        to="/navidad"
        className="inline-flex items-center justify-center gap-2 rounded-full border border-[#7c6344]/45 bg-[#f7f1e2]/80 px-5 py-2.5 text-sm font-bold text-[#5a4830] transition-colors hover:bg-[#f0eada] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344] sm:px-6 sm:text-base"
      >
        <Gift className="size-4.5 text-[#7c6344]" aria-hidden="true" />
        <Es>Menú navideño para llevar</Es>
        <Zh>聖誕外帶套餐</Zh>
      </Link>
    </div>
  );
}

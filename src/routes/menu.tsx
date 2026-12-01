import { Link, createFileRoute } from "@tanstack/react-router";
import {
  CalendarCheck,
  Clock,
  CupSoda,
  Flame,
  MapPin,
  MessageCircle,
  Moon,
  Soup,
  Sun,
  UtensilsCrossed,
} from "lucide-react";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChristmasEffect } from "@/components/christmas-effects";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { Image } from "@unpic/react";

export const Route = createFileRoute("/menu")({
  head: () => ({
    meta: [
      { title: "Menu - Los Sabios" },
      { name: "description", content: "Menú del restaurante Los Sabios" },
      { property: "og:title", content: "Menu - Los Sabios" },
      {
        property: "og:description",
        content: "Menú del restaurante Los Sabios",
      },
      { property: "og:image", content: "/LOGOS6.svg" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: Menu,
});

type Slot =
  | { kind: "closed" }
  | { kind: "flat"; amount: string; takeoutAmount?: string }
  | { kind: "weight"; amount: string };

type Price = { lunch: Slot; dinner: Slot };

const closed: Slot = { kind: "closed" };
const flat = (amount: string, takeoutAmount?: string): Slot =>
  takeoutAmount
    ? { kind: "flat", amount, takeoutAmount }
    : { kind: "flat", amount };
const perKg = (amount: string): Slot => ({ kind: "weight", amount });

const DAYS: Array<{ key: string; short: string; long: string }> = [
  { key: "mon", short: "Lun", long: "Lunes" },
  { key: "tue", short: "Mar", long: "Martes" },
  { key: "wed", short: "Mié", long: "Miércoles" },
  { key: "thu", short: "Jue", long: "Jueves" },
  { key: "fri", short: "Vie", long: "Viernes" },
  { key: "sat", short: "Sáb", long: "Sábado" },
  { key: "sun", short: "Dom", long: "Domingo" },
];

// Pricing rules:
//   - Weekday lunch (Mon, Wed, Thu, Fri): pricing by weight (per kilogram).
//     Friday lunch is intentionally weekday-priced because it's still a
//     working day.
//   - Weekday dinner (Mon, Wed, Thu, Fri): flat AYCE price.
//   - Weekend lunch & dinner (Sat, Sun): flat AYCE price.
//   - Tuesday: closed all day.
type RamenItem = {
  name: string;
  small: string;
  big: string;
  outOfStock?: boolean;
};

const RAMEN: Array<RamenItem> = [
  { name: "Salsa de soja", small: "23.000", big: "28.000" },
  { name: "Miso", small: "23.000", big: "28.000" },
  { name: "Verdura", small: "25.000", big: "30.000" },
  { name: "Tomate", small: "25.000", big: "30.000" },
];

type PriceOnlyItem = { name: string; price: string; outOfStock?: boolean };

const PLANCHAS: Array<PriceOnlyItem> = [
  { name: "Melena de León a la plancha", price: "28.000" },
  { name: "Fideo a la plancha", price: "25.000" },
  { name: "Hongo enoki a la plancha", price: "28.000" },
  { name: "Hongo shitake a la plancha", price: "28.000" },
  { name: "Tofu a la plancha", price: "25.000" },
];

/**
 * `image` is an optional path under /public. When any flavor of a beverage has
 * one, the whole flavor list renders as image tiles instead of text badges
 * (see `BeverageCard`). Keep the files small and square — 320x320 WebP is
 * plenty for a thumbnail — they live in /public/drinks.
 */
type Flavor = {
  name: string;
  /** Chinese name (brand + product, as printed on the label when available). */
  zh?: string;
  image?: string;
  outOfStock?: boolean;
};

type BeverageItem = {
  name: string;
  /** Chinese name shown next to the group title. */
  zh?: string;
  price: string;
  flavors?: Array<string | Flavor>;
  outOfStock?: boolean;
};

/**
 * Allow flavor lists to be authored as plain strings or as `{ name, outOfStock }`
 * objects, so individual flavors can be marked unavailable without forcing a
 * full schema migration on every existing entry.
 */
function normalizeFlavor(flavor: string | Flavor): Flavor {
  return typeof flavor === "string" ? { name: flavor } : flavor;
}

const BEVERAGES: Array<BeverageItem> = [
  {
    // Sodas and water share one price and all have product photos, so they
    // render as an image-tile group (full width) at the top of the list.
    name: "Gaseosas y agua",
    zh: "汽水與礦泉水",
    price: "5.000",
    flavors: [
      {
        name: "Coca-Cola Sabor Original",
        zh: "可口可樂",
        image: "/drinks/coca-cola-original.webp",
      },
      {
        name: "Coca-Cola Zero",
        zh: "無糖可口可樂",
        image: "/drinks/coca-cola-zero.webp",
      },
      {
        name: "Sprite Lima-Limón",
        zh: "雪碧",
        image: "/drinks/sprite-lima-limon.webp",
      },
      { name: "Sprite Zero", zh: "無糖雪碧", image: "/drinks/sprite-zero.webp" },
      {
        name: "Aquarius Manzana",
        zh: "Aquarius 蘋果",
        image: "/drinks/aquarius-manzana.webp",
      },
      {
        name: "Aquarius Pera",
        zh: "Aquarius 梨",
        image: "/drinks/aquarius-pera.webp",
      },
      {
        name: "Aquarius Pomelo Cero",
        zh: "Aquarius 葡萄柚 無糖",
        image: "/drinks/aquarius-pomelo-cero.webp",
      },
      {
        name: "Agua Villavicencio sin gas",
        zh: "礦泉水",
        image: "/drinks/agua-villavicencio-sin-gas.webp",
      },
      {
        name: "Agua Villavicencio con gas",
        zh: "氣泡礦泉水",
        image: "/drinks/agua-villavicencio-con-gas.webp",
      },
    ],
  },
  {
    name: "Limonada Jarra de 900mL",
    price: "12.000",
    flavors: [
      "Solo Limonada",
      "Con Jengibre",
      "Con Menta",
      "Con Menta y Jengibre",
    ],
  },
  {
    name: "Te caliente",
    price: "12.000",
  },
];

/**
 * Imported Asian drinks — every one of these is $7.000 and has a product
 * photo, so they render as image tiles grouped by kind rather than as a
 * flat list. The `zh` fields carry the brand + product name as printed on
 * the label, always in traditional Chinese.
 */
const ASIAN_BEVERAGE_PRICE = "7.000";

const ASIAN_BEVERAGES: Array<BeverageItem> = [
  {
    name: "Tés",
    zh: "茶飲",
    price: ASIAN_BEVERAGE_PRICE,
    flavors: [
      {
        name: "Te verde",
        zh: "康師傅 綠茶",
        image: "/drinks/te-verde-kang-shifu.webp",
      },
      {
        name: "Te verde con ciruela",
        zh: "古道 梅子綠茶",
        image: "/drinks/te-verde-ciruela-kudao.webp",
      },
      {
        name: "Te verde con ciruela verde",
        zh: "康師傅 青梅綠茶",
        image: "/drinks/te-verde-ciruela-kang-shifu.webp",
      },
      {
        name: "Te negro con limón",
        zh: "紅牌 檸檬紅茶",
        image: "/drinks/te-negro-limon-rico.webp",
      },
      {
        name: "Te negro tropical",
        zh: "康師傅 冰紅茶 熱帶風味",
        image: "/drinks/te-negro-tropical-kang-shifu.webp",
      },
      {
        name: "Tong Kua (melón de invierno)",
        zh: "巧口 冬瓜茶",
        image: "/drinks/tong-kua-chiao-kuo.webp",
      },
      {
        name: "Tong Kua (melón de invierno)",
        zh: "紅牌 冬瓜露",
        image: "/drinks/tong-kua-rico.webp",
      },
    ],
  },
  {
    name: "Jugos",
    zh: "果汁",
    price: ASIAN_BEVERAGE_PRICE,
    flavors: [
      {
        name: "Mango",
        zh: "巧口 芒果",
        image: "/drinks/mango-chiao-kuo.webp",
      },
      {
        name: "Guayaba roja de Taiwan",
        zh: "黑松 紅芭樂",
        image: "/drinks/guayaba-hey-song.webp",
      },
      {
        name: "Durazno",
        zh: "名屋 水蜜桃汁",
        image: "/drinks/durazno-famous-house.webp",
      },
      {
        name: "Uva",
        zh: "名屋 葡萄果汁",
        image: "/drinks/uva-famous-house.webp",
      },
      {
        name: "Lichi",
        zh: "巧口 荔枝",
        image: "/drinks/lichi-chiao-kuo.webp",
      },
      {
        name: "Lichi",
        zh: "名屋 荔枝汁",
        image: "/drinks/lichi-famous-house.webp",
      },
      {
        name: "Pera con azúcar cande",
        zh: "康師傅 冰糖雪梨",
        image: "/drinks/pera-kang-shifu.webp",
      },
    ],
  },
  {
    name: "Aloe Vera",
    zh: "蘆薈飲料",
    price: ASIAN_BEVERAGE_PRICE,
    flavors: [
      {
        name: "Original",
        zh: "蘆薈 原味",
        image: "/drinks/aloe-original-tropical.webp",
      },
      {
        name: "Frutilla",
        zh: "蘆薈 草莓",
        image: "/drinks/aloe-frutilla-nawon.webp",
      },
      {
        name: "Mango",
        zh: "蘆薈 芒果",
        image: "/drinks/aloe-mango-nawon.webp",
      },
      {
        name: "Maracuyá",
        zh: "蘆薈 百香果",
        image: "/drinks/aloe-maracuya-nawon.webp",
      },
    ],
  },
  {
    name: "OKF Sparkling",
    zh: "OKF 氣泡飲料",
    price: ASIAN_BEVERAGE_PRICE,
    flavors: [
      { name: "Frutilla", zh: "草莓", image: "/drinks/okf-frutilla.webp" },
      { name: "Manzana", zh: "蘋果", image: "/drinks/okf-manzana.webp" },
      { name: "Melón", zh: "哈密瓜", image: "/drinks/okf-melon.webp" },
      { name: "Coco", zh: "椰子", image: "/drinks/okf-coco.webp" },
      { name: "Durazno", zh: "水蜜桃", image: "/drinks/okf-durazno.webp" },
      { name: "Arándano", zh: "藍莓", image: "/drinks/okf-arandano.webp" },
      { name: "Uva", zh: "葡萄", image: "/drinks/okf-uva.webp" },
    ],
  },
  {
    name: "Paolisu",
    zh: "寶力素",
    price: ASIAN_BEVERAGE_PRICE,
    flavors: [
      {
        name: "Maracuyá",
        zh: "百香果",
        image: "/drinks/paolisu-maracuya.webp",
      },
      { name: "Uva", zh: "葡萄", image: "/drinks/paolisu-uva.webp" },
      { name: "Lichi", zh: "荔枝", image: "/drinks/paolisu-lichi.webp" },
    ],
  },
];

const PRICING: Record<string, Price> = {
  mon: { lunch: perKg("25.000"), dinner: flat("28.000", "25.000") },
  tue: { lunch: closed, dinner: closed },
  wed: { lunch: perKg("25.000"), dinner: flat("28.000", "25.000") },
  thu: { lunch: perKg("25.000"), dinner: flat("28.000", "25.000") },
  fri: { lunch: perKg( "25.000"), dinner: flat("32.000", "25.000") },
  sat: { lunch: flat("32.000", "25.000"), dinner: flat("32.000", "25.000") },
  sun: { lunch: flat("32.000", "25.000"), dinner: flat("32.000", "25.000") },
};

/* --------------------------------------------------------------------------
 * Brand palette helpers
 *
 * The Los Sabios logo uses warm browns (#7c6344) on a soft cream (#f0eada).
 * We lean into those tones so the FONDO.svg texture and the logo watermark
 * feel cohesive with the page.
 * ------------------------------------------------------------------------ */
const brandText = "text-[#5a4830]";
const brandAccent = "text-[#7c6344]";

/* --------------------------------------------------------------------------
 * Section navigation
 *
 * Each entry corresponds to a Card on the page; the `id` is used both as the
 * anchor target (on the Card) and as the link `href`. Using `scroll-mt-*` on
 * the targets ensures the sticky nav doesn't cover the section heading when
 * a user jumps to it.
 * ------------------------------------------------------------------------ */
const SECTIONS: Array<{
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "buffet", label: "Buffet", icon: UtensilsCrossed },
  { id: "ramen", label: "Ramen", icon: Soup },
  { id: "planchas", label: "Planchas", icon: Flame },
  { id: "bebidas", label: "Bebidas", icon: CupSoda },
];

function SectionNav() {
  return (
    <nav
      aria-label="Secciones de la página"
      className={cn(
        "sticky top-0 z-50 -mx-4 mb-10 px-4 pt-2 pb-3 sm:-mx-6 sm:px-6 sm:pt-4",
        "backdrop-blur-lg",
      )}
    >
      <ul
        className={cn(
          "mx-auto flex max-w-3xl items-center justify-around gap-1 rounded-full border border-[#7c6344]/20 bg-white p-1.5 shadow-md backdrop-blur-md sm:gap-2 sm:p-2",
        )}
      >
        {SECTIONS.map((section) => {
          const Icon = section.icon;
          return (
            <li key={section.id} className="flex-1">
              <a
                href={`#${section.id}`}
                className={cn(
                  "group flex items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-semibold transition-colors sm:text-sm",
                  "hover:bg-[#f0eada] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344]",
                  brandText,
                )}
              >
                <Icon
                  className={cn(
                    "hidden size-4 shrink-0 transition-transform group-hover:scale-110 sm:inline sm:size-4.5",
                    brandAccent,
                  )}
                />
                <span>{section.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function PriceTag({
  slot,
  size = "md",
  showLabel = true,
}: {
  slot: Slot;
  size?: "sm" | "md" | "lg";
  showLabel?: boolean;
}) {
  if (slot.kind === "closed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#e9dec5]/70 px-2.5 py-0.5 text-xs font-medium italic text-[#7c6344]/70">
        Cerrado
      </span>
    );
  }

  const isWeight = slot.kind === "weight";
  const priceSize =
    size === "lg"
      ? "text-2xl sm:text-3xl"
      : size === "sm"
        ? "text-base"
        : "text-xl sm:text-2xl";

  const label = showLabel ? (isWeight ? "por kilo" : "tenedor libre") : null;
  const takeoutAmount = slot.kind === "flat" ? slot.takeoutAmount : undefined;

  return (
    <span className="inline-flex flex-col items-start gap-2 leading-none">
      <span className="inline-flex flex-col items-start">
        <span className="inline-flex items-baseline gap-1">
          <span className="text-[0.65em] font-medium text-[#7c6344]/70">$</span>
          <span
            className={cn("font-semibold tabular-nums", brandText, priceSize)}
          >
            {slot.amount}
          </span>
        </span>
        {label && (
          <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-[#7c6344]/70">
            {label}
          </span>
        )}
      </span>
      {takeoutAmount && (
        <span className="inline-flex flex-col items-start">
          <span className="inline-flex items-baseline gap-1">
            <span className="text-[0.65em] font-medium text-[#7c6344]/70">
              $
            </span>
            <span
              className={cn("font-semibold tabular-nums", brandText, priceSize)}
            >
              {takeoutAmount}
              <span className="text-[0.55em] font-medium text-[#7c6344]/70">
                /kg
              </span>
            </span>
          </span>
          {showLabel && (
            <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-[#7c6344]/70">
              Para llevar
            </span>
          )}
        </span>
      )}
    </span>
  );
}

function CompactSlot({
  icon: Icon,
  label,
  slot,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  slot: Slot;
}) {
  const isClosed = slot.kind === "closed";
  const isWeight = slot.kind === "weight";
  const takeoutAmount = slot.kind === "flat" ? slot.takeoutAmount : undefined;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 flex-col gap-0.5 rounded-md border border-[#7c6344]/15 px-2 py-1.5",
        isClosed ? "bg-[#e9dec5]/50" : "bg-white/70",
      )}
    >
      <div className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wider text-[#7c6344]/75">
        <Icon className="size-3" />
        <span>{label}</span>
      </div>
      {isClosed ? (
        <span className="text-xs font-medium italic text-[#7c6344]/70">
          Cerrado
        </span>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-0.5">
            <span className="text-[10px] font-medium leading-none text-[#7c6344]/70">
              $
            </span>
            <span
              className={cn(
                "text-base font-semibold tabular-nums leading-none",
                brandText,
              )}
            >
              {slot.amount}
            </span>
            <span className="ml-1 text-[8px] font-medium uppercase leading-[1.1] tracking-wider text-[#7c6344]/60">
              {isWeight ? "por kilo" : "tenedor libre"}
            </span>
          </div>
          {takeoutAmount && (
            <div className="flex items-center gap-0.5">
              <span className="text-[10px] font-medium leading-none text-[#7c6344]/70">
                $
              </span>
              <span
                className={cn(
                  "text-base font-semibold tabular-nums leading-none",
                  brandText,
                )}
              >
                {takeoutAmount}
                <span className="text-[8px] font-medium text-[#7c6344]/70">
                  /kg
                </span>
              </span>
              <span className="ml-1 text-[8px] font-medium uppercase leading-[1.1] tracking-wider text-[#7c6344]/60">
                Para llevar
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PriceCell({ slot }: { slot: Slot }) {
  const isClosed = slot.kind === "closed";
  return (
    <TableCell
      className={cn(
        "border border-[#7c6344]/15 px-2 py-4 text-center align-middle transition-colors",
        isClosed
          ? "bg-[#e9dec5]/40 text-[#7c6344]/60"
          : "bg-white/55 hover:bg-white/75",
      )}
    >
      <div className="flex flex-col items-center gap-1.5">
        <PriceTag slot={slot} />
      </div>
    </TableCell>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
}) {
  return (
    <CardHeader className="text-center">
      <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-[#f0eada] ring-1 ring-[#7c6344]/20">
        <Icon className={cn("size-6", brandAccent)} />
      </div>
      <CardTitle className={cn("text-3xl font-bold tracking-tight", brandText)}>
        {title}
      </CardTitle>
      {description && (
        <CardDescription className="text-[#7c6344]/80">
          {description}
        </CardDescription>
      )}
    </CardHeader>
  );
}

/* --------------------------------------------------------------------------
 * Out-of-stock helpers
 *
 * `OutOfStockBadge` is a small pill we attach next to item/flavor names when
 * something can't be served right now. We also rely on Tailwind utility combos
 * (line-through + opacity) at the call site so the whole row visually recedes
 * without disappearing — customers should still see the dish exists, just so
 * they don't ask the waiter for it today.
 * ------------------------------------------------------------------------ */
function OutOfStockBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="secondary"
      title="Hoy no disponible"
      className={cn(
        "border-red-300/40 bg-red-50 px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wider text-red-700",
        className,
      )}
    >
      Agotado
    </Badge>
  );
}

function RamenRow({ item }: { item: RamenItem }) {
  const isOut = item.outOfStock === true;
  return (
    <li
      aria-disabled={isOut || undefined}
      className={cn(
        "flex items-center gap-3 px-3 py-2.5 sm:px-4 sm:py-4",
        isOut && "opacity-60",
      )}
    >
      <h3
        className={cn(
          "text-base font-semibold sm:text-lg",
          brandText,
          isOut && "line-through decoration-[#7c6344]/50",
        )}
      >
        {item.name}
      </h3>
      {isOut && <OutOfStockBadge />}
      <div className="ml-auto flex items-center gap-1.5 sm:gap-4">
        <div className="flex items-center gap-1.5 rounded-md bg-[#f0eada]/60 px-2 py-1 sm:gap-2 sm:px-3 sm:py-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7c6344]/80">
            Indiv.
          </span>
          <PriceTag slot={flat(item.small)} size="sm" showLabel={false} />
        </div>
        <div className="flex items-center gap-1.5 rounded-md bg-[#f0eada]/60 px-2 py-1 sm:gap-2 sm:px-3 sm:py-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7c6344]/80">
            Combo
          </span>
          <PriceTag slot={flat(item.big)} size="sm" showLabel={false} />
        </div>
      </div>
    </li>
  );
}

/**
 * Image tile for a single flavor. Rendered by `BeverageCard` whenever the
 * beverage has at least one flavor with an `image`; flavors without one still
 * get a tile (with a placeholder icon) so the grid stays aligned.
 *
 * We use unpic's <Image> with `unstyled` so Tailwind controls the sizing; the
 * component still emits width/height (no layout shift), lazy loading and
 * async decoding. Sources are local WebP thumbnails, so there's no CDN
 * transform — the files are already thumbnail-sized.
 */
function FlavorTile({
  beverageName,
  flavor,
}: {
  beverageName: string;
  flavor: Flavor;
}) {
  const isOut = flavor.outOfStock === true;
  return (
    <li
      aria-disabled={isOut || undefined}
      title={isOut ? "Hoy no disponible" : undefined}
      className={cn(
        "flex flex-col items-center gap-1.5 rounded-lg border border-[#7c6344]/15 bg-white p-2 text-center",
        isOut ? "opacity-60" : "transition-shadow hover:shadow-md",
      )}
    >
      <div className="relative w-full overflow-hidden rounded-md bg-white">
        {flavor.image ? (
          <Image
            src={flavor.image}
            alt={`${beverageName}: ${flavor.name}`}
            width={160}
            height={160}
            loading="lazy"
            decoding="async"
            unstyled
            className={cn(
              "aspect-square w-full object-contain",
              isOut && "grayscale",
            )}
          />
        ) : (
          <div className="flex aspect-square w-full items-center justify-center bg-[#f0eada]/70">
            <CupSoda className={cn("size-8", brandAccent)} aria-hidden="true" />
          </div>
        )}
        {isOut && (
          <OutOfStockBadge className="absolute top-1 left-1/2 -translate-x-1/2" />
        )}
      </div>
      <span
        className={cn(
          "text-xs leading-tight font-medium",
          brandText,
          isOut && "line-through decoration-[#7c6344]/50",
        )}
      >
        {flavor.name}
      </span>
      {flavor.zh && (
        <span
          lang="zh"
          className={cn(
            "text-[11px] leading-tight text-[#7c6344]/80",
            isOut && "line-through decoration-[#7c6344]/50",
          )}
        >
          {flavor.zh}
        </span>
      )}
    </li>
  );
}

function BeverageCard({ item }: { item: BeverageItem }) {
  const isOut = item.outOfStock === true;
  const flavors = item.flavors?.map(normalizeFlavor);
  const hasImages = flavors?.some((flavor) => flavor.image) === true;
  return (
    <div
      aria-disabled={isOut || undefined}
      className={cn(
        "rounded-lg border border-[#7c6344]/15 bg-white/55 p-4",
        isOut ? "opacity-60" : "transition-colors hover:bg-white/75",
        // Image grids need the full row; everything else stays two-up.
        hasImages && "sm:col-span-2",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3
            className={cn(
              "text-base font-semibold",
              brandText,
              isOut && "line-through decoration-[#7c6344]/50",
            )}
          >
            {item.name}
          </h3>
          {item.zh && (
            <span lang="zh" className="text-sm text-[#7c6344]/80">
              {item.zh}
            </span>
          )}
          {isOut && <OutOfStockBadge />}
        </div>
        <PriceTag slot={flat(item.price)} size="sm" showLabel={false} />
      </div>
      {flavors && flavors.length > 0 && hasImages && (
        <>
          <Separator className="my-3 bg-[#7c6344]/10" />
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {flavors.map((flavor) => (
              // Same Spanish name can appear twice (two brands of lychee /
              // winter melon), so the key needs the Chinese name too.
              <FlavorTile
                key={`${flavor.name}|${flavor.zh ?? ""}`}
                beverageName={item.name}
                flavor={flavor}
              />
            ))}
          </ul>
        </>
      )}
      {flavors && flavors.length > 0 && !hasImages && (
        <>
          <Separator className="my-2.5 bg-[#7c6344]/10" />
          <ul className="flex flex-wrap gap-1.5">
            {flavors.map((flavor) => {
              const flavorOut = flavor.outOfStock === true;
              return (
                <li key={flavor.name}>
                  <Badge
                    variant="secondary"
                    title={flavorOut ? "Hoy no disponible" : undefined}
                    className={cn(
                      "border-[#7c6344]/15 bg-[#f0eada]/70 font-normal text-[#7c6344]",
                      flavorOut &&
                        "line-through opacity-60 decoration-[#7c6344]/50",
                    )}
                  >
                    {flavor.name}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function PriceOnlyRow({ item }: { item: PriceOnlyItem }) {
  const isOut = item.outOfStock === true;
  return (
    <li
      aria-disabled={isOut || undefined}
      className={cn(
        "flex items-center justify-between gap-2 rounded-md border border-[#7c6344]/15 bg-white/55 px-4 py-3",
        isOut ? "opacity-60" : "transition-colors hover:bg-white/75",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            "text-sm font-medium",
            brandText,
            isOut && "line-through decoration-[#7c6344]/50",
          )}
        >
          {item.name}
        </span>
        {isOut && <OutOfStockBadge />}
      </div>
      <PriceTag slot={flat(item.price)} size="sm" showLabel={false} />
    </li>
  );
}

function Menu() {
  return (
    <div
      className="relative min-h-screen w-full scroll-smooth bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/FONDO.webp')" }}
    >
      {/* Decorative logo watermark — layered above FONDO.webp but behind content. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-center bg-no-repeat opacity-15 mix-blend-multiply"
        style={{
          backgroundImage: "url('/LOGOS6.svg')",
          backgroundSize: "min(70vmin, 720px)",
        }}
      />

      {/* Soft cream wash to lift content readability on top of FONDO.webp. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-linear-to-b from-[#f7f1e2]/30 via-transparent to-[#f7f1e2]/40"
      />

      <ChristmasEffect />

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
        {/* ----- Hero ----- */}
        <header className="mb-12 text-center">
          <div className="mx-auto mb-6 flex size-20 items-center justify-center rounded-full bg-[#f0eada] shadow-md ring-1 ring-[#7c6344]/20 sm:size-24">
            <img
              src="/LOGOS6.svg"
              alt="Los Sabios"
              className="size-16 sm:size-20"
            />
          </div>
          <h1
            className={cn(
              "text-4xl font-bold tracking-tight sm:text-5xl",
              brandText,
            )}
          >
            Menu
          </h1>
          <Link
            to="/reserva"
            className="mx-auto mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-[#7c6344] px-6 py-3 text-base font-bold text-[#f7f1e2] shadow-lg shadow-[#7c6344]/20 ring-1 ring-white/40 transition-all hover:-translate-y-0.5 hover:bg-[#5a4830] hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344] sm:px-7 sm:py-3.5 sm:text-lg"
          >
            <CalendarCheck className="size-5" aria-hidden="true" />
            Reservar una mesa
          </Link>
        </header>

        {/* ----- Section navigation ----- */}
        <SectionNav />

        {/* ----- Weekly schedule ----- */}
        <Card
          id="buffet"
          className="mb-10 scroll-mt-24 border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md"
        >
          <SectionHeader
            icon={UtensilsCrossed}
            title="Tenedor libre y comida por peso"
          />
          <CardContent>
            {/* Desktop / tablet table */}
            <div className="hidden overflow-hidden rounded-lg border border-[#7c6344]/15 bg-white/40 md:block">
              <Table className="table-fixed border-collapse">
                <colgroup>
                  <col className="w-[14%]" />
                  {DAYS.map((day) => (
                    <col key={day.key} className="w-[12.2857%]" />
                  ))}
                </colgroup>
                <TableHeader>
                  <TableRow className="bg-[#f0eada]/70 hover:bg-[#f0eada]/70">
                    <TableHead
                      scope="col"
                      className={cn(
                        "border border-[#7c6344]/15 px-2 py-3 text-left text-xs font-semibold uppercase tracking-wider",
                        brandAccent,
                      )}
                    >
                      Servicio
                    </TableHead>
                    {DAYS.map((day) => {
                      const isClosed =
                        PRICING[day.key].lunch.kind === "closed" &&
                        PRICING[day.key].dinner.kind === "closed";
                      return (
                        <TableHead
                          key={day.key}
                          scope="col"
                          className={cn(
                            "border border-[#7c6344]/15 px-2 py-3 text-center text-sm font-semibold",
                            isClosed ? "text-[#7c6344]/50" : brandText,
                          )}
                        >
                          <span className="block uppercase tracking-wide">
                            {day.short}
                          </span>
                        </TableHead>
                      );
                    })}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableHead
                      scope="row"
                      className={cn(
                        "border border-[#7c6344]/15 bg-[#f0eada]/50 px-3 py-4 text-left text-sm font-semibold",
                        brandText,
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Sun className={cn("size-4", brandAccent)} />
                        Almuerzo
                      </span>
                    </TableHead>
                    {DAYS.map((day) => (
                      <PriceCell key={day.key} slot={PRICING[day.key].lunch} />
                    ))}
                  </TableRow>
                  <TableRow>
                    <TableHead
                      scope="row"
                      className={cn(
                        "border border-[#7c6344]/15 bg-[#f0eada]/50 px-3 py-4 text-left text-sm font-semibold",
                        brandText,
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Moon className={cn("size-4", brandAccent)} />
                        Cena
                      </span>
                    </TableHead>
                    {DAYS.map((day) => (
                      <PriceCell key={day.key} slot={PRICING[day.key].dinner} />
                    ))}
                  </TableRow>
                </TableBody>
              </Table>
            </div>

            {/* Mobile compact list */}
            <ul className="divide-y divide-[#7c6344]/10 overflow-hidden rounded-lg border border-[#7c6344]/15 bg-white/40 md:hidden">
              {DAYS.map((day) => {
                const { lunch, dinner } = PRICING[day.key];
                const isClosed =
                  lunch.kind === "closed" && dinner.kind === "closed";
                return (
                  <li
                    key={day.key}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5",
                      isClosed ? "bg-[#e9dec5]/40" : "bg-white/60",
                    )}
                  >
                    <span
                      className={cn(
                        "w-14 shrink-0 text-sm font-semibold",
                        isClosed ? "text-[#7c6344]/60" : brandText,
                      )}
                    >
                      {day.long}
                    </span>
                    {isClosed ? (
                      <span className="ml-auto text-xs font-medium italic text-[#7c6344]/70">
                        Cerrado
                      </span>
                    ) : (
                      <div className="ml-auto flex flex-1 items-center justify-end gap-2">
                        <CompactSlot icon={Sun} label="Almuerzo" slot={lunch} />
                        <CompactSlot icon={Moon} label="Cena" slot={dinner} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>

        {/* ----- Ramen ----- */}
        <Card
          id="ramen"
          className="mb-10 scroll-mt-24 border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md"
        >
          <SectionHeader
            icon={Soup}
            title="Ramen"
            description="Disponible en individual y en combo"
          />
          <CardContent>
            <ul className="divide-y divide-[#7c6344]/10 overflow-hidden rounded-lg border border-[#7c6344]/15 bg-white/40">
              {RAMEN.map((item) => (
                <RamenRow key={item.name} item={item} />
              ))}
            </ul>
          </CardContent>
        </Card>

        {/* ----- Planchas ----- */}
        <Card
          id="planchas"
          className="mb-10 scroll-mt-24 border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md"
        >
          <SectionHeader
            icon={Flame}
            title="Planchas"
            description="Especialidades preparadas a la plancha"
          />
          <CardContent>
            <ul className="grid gap-3 sm:grid-cols-2">
              {PLANCHAS.map((item) => (
                <PriceOnlyRow key={item.name} item={item} />
              ))}
            </ul>
          </CardContent>
        </Card>

        {/* ----- Beverages ----- */}
        <Card
          id="bebidas"
          className="mb-10 scroll-mt-24 border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md"
        >
          <SectionHeader
            icon={CupSoda}
            title="Bebidas"
            description="Refrescos, jugos y más."
          />
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2">
              {BEVERAGES.map((item) => (
                <BeverageCard key={item.name} item={item} />
              ))}
            </div>

            {/* Imported Asian drinks: one flat price, rendered as image tiles. */}
            <div className="mt-8">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-1">
                <h3
                  className={cn(
                    "text-xl font-bold tracking-tight",
                    brandText,
                  )}
                >
                  Bebidas asiáticas{" "}
                  <span lang="zh" className="font-normal text-[#7c6344]/80">
                    亞洲飲品
                  </span>
                </h3>
                <span className="text-xs font-medium uppercase tracking-wider text-[#7c6344]/70">
                  Todas a ${ASIAN_BEVERAGE_PRICE}
                </span>
              </div>
              <div className="grid gap-3">
                {ASIAN_BEVERAGES.map((item) => (
                  <BeverageCard key={item.name} item={item} />
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ----- Contact / location ----- */}
        <ContactFooter />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Contact footer
 *
 * Always rendered at the very bottom of the menu page. Both the address and
 * the WhatsApp number are actionable: tapping the address opens Google Maps
 * and tapping the WhatsApp number opens a chat via wa.me.
 * ------------------------------------------------------------------------ */
function ContactFooter() {
  return (
    <footer className="mt-12 mb-4">
      <Card className="border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md">
        <CardContent className="grid grid-cols-1 gap-6 p-6 md:grid-cols-3 md:items-start md:gap-8">
          <a
            href="https://maps.app.goo.gl/WrFzpjL4uaYg4vf47"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "group flex items-start gap-3 rounded-lg p-2 -m-2 transition-colors hover:bg-[#f0eada] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344]",
              brandText,
            )}
            aria-label="Abrir ubicación en Google Maps"
          >
            <MapPin
              className={cn(
                "size-5 shrink-0 transition-transform group-hover:scale-110",
                brandAccent,
              )}
              aria-hidden="true"
            />
            <div className="text-sm">
              <div className="font-semibold uppercase tracking-wide text-xs mb-0.5">
                Ubicación
              </div>
              <div className="leading-snug">
                Av. Corrientes 3733, C1194 Cdad. Autónoma de Buenos Aires
              </div>
              <div className={cn("mt-1 text-xs underline", brandAccent)}>
                Ver en Google Maps
              </div>
            </div>
          </a>

          <div
            className={cn(
              "flex items-start gap-3 rounded-lg p-2 -m-2",
              brandText,
            )}
          >
            <Clock
              className={cn("size-5 shrink-0", brandAccent)}
              aria-hidden="true"
            />
            <div className="text-sm">
              <div className="font-semibold uppercase tracking-wide text-xs mb-0.5">
                Horario
              </div>
              <div className="leading-snug">Martes &mdash; Cerrado</div>
              <div className="leading-snug">
                Miércoles a Lunes: de 11:30 a 15:00 y de 19:30 a 23:00
              </div>
            </div>
          </div>

          <div className={cn("flex flex-col gap-3", brandText)}>
            <a
              href="https://wa.me/5491128845383"
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-start gap-3 rounded-lg p-2 -m-2 transition-colors hover:bg-[#f0eada] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344]"
              aria-label="Enviar mensaje por WhatsApp"
            >
              <MessageCircle
                className={cn(
                  "size-5 shrink-0 transition-transform group-hover:scale-110",
                  brandAccent,
                )}
                aria-hidden="true"
              />
              <div className="text-sm">
                <div className="font-semibold uppercase tracking-wide text-xs mb-0.5">
                  WhatsApp
                </div>
                <div className="leading-snug">+54 9 11 2884-5383</div>
                <div className={cn("mt-1 text-xs underline", brandAccent)}>
                  Enviar mensaje
                </div>
              </div>
            </a>

            <Link
              to="/reserva"
              className="group flex items-start gap-3 rounded-lg border border-[#7c6344]/15 bg-[#f0eada]/60 p-2 transition-colors hover:bg-[#f0eada] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344]"
              aria-label="Ir al formulario de reservas"
            >
              <CalendarCheck
                className={cn(
                  "size-5 shrink-0 transition-transform group-hover:scale-110",
                  brandAccent,
                )}
                aria-hidden="true"
              />
              <div className="text-sm">
                <div className="font-semibold uppercase tracking-wide text-xs mb-0.5">
                  Reservas
                </div>
                <div className="leading-snug">Completá el formulario</div>
                <div className={cn("mt-1 text-xs underline", brandAccent)}>
                  Ir al formulario de reservas
                </div>
              </div>
            </Link>
          </div>
        </CardContent>
      </Card>
    </footer>
  );
}

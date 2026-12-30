import { convexQuery } from "@convex-dev/react-query";
import { useSuspenseQuery } from "@tanstack/react-query";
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

import { api } from "../../convex/_generated/api";
import {
  WEEKDAY_KEYS,
  formatAmount,
  sharedPrice,
  type Beverage,
  type BuffetSlot,
  type Dish,
  type Flavor,
  type RamenItem,
  type WeekdayKey,
} from "../../convex/lib/menu";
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
import { ChristmasDecoration } from "@/components/christmas-decoration";
import { NoticeIndicators } from "@/components/promo-banner";
import { NavidadLink } from "@/components/promos/navidad-promo";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { Image } from "@unpic/react";

/**
 * The menu, as the staff save it in /admin/menu (`convex/menu.ts`). On
 * Vercel this is an ISR page (src/lib/isr.ts): the server renders it, with
 * the menu the loader reads, Vercel keeps that HTML for every visitor, and
 * each save has it rendered again. Once the page loads, the query follows
 * the menu live as well, so a page open during a save changes too.
 */
const menuQuery = convexQuery(api.menu.get, {});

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
  // Returns nothing: the menu reaches the page through the query cache, and
  // returned it would go into the HTML a second time, as loader data.
  loader: async ({ context }) => {
    if (import.meta.env.SSR) {
      // This ISR document has one public read. A shared snapshot timestamp
      // would add a round trip without a second query to share it with.
      const { ConvexHttpClient } = await import("convex/browser");
      const http = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
      context.queryClient.setQueryData(menuQuery.queryKey, await http.query(api.menu.get, {}));
      return;
    }
    await context.queryClient.ensureQueryData(menuQuery);
  },
  component: Menu,
});

/** A single price, shown like a buffet's. */
const flat = (amount: number): BuffetSlot => ({ kind: "flat", amount });

const DAYS: Record<WeekdayKey, { short: string; long: string }> = {
  mon: { short: "Lun", long: "Lunes" },
  tue: { short: "Mar", long: "Martes" },
  wed: { short: "Mié", long: "Miércoles" },
  thu: { short: "Jue", long: "Jueves" },
  fri: { short: "Vie", long: "Viernes" },
  sat: { short: "Sáb", long: "Sábado" },
  sun: { short: "Dom", long: "Domingo" },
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
 * a user jumps to it. A section the staff left empty in /admin/menu is
 * left out, card and link.
 * ------------------------------------------------------------------------ */
type SectionId = "buffet" | "ramen" | "planchas" | "bebidas";

const SECTIONS: Array<{
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "buffet", label: "Buffet", icon: UtensilsCrossed },
  { id: "ramen", label: "Ramen", icon: Soup },
  { id: "planchas", label: "Planchas", icon: Flame },
  { id: "bebidas", label: "Bebidas", icon: CupSoda },
];

function SectionNav({ shown }: { shown: ReadonlySet<SectionId> }) {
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
        {SECTIONS.filter((section) => shown.has(section.id)).map((section) => {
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
  slot: BuffetSlot;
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
            {formatAmount(slot.amount)}
          </span>
        </span>
        {label && (
          <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-[#7c6344]/70">
            {label}
          </span>
        )}
      </span>
      {takeoutAmount !== undefined && (
        <span className="inline-flex flex-col items-start">
          <span className="inline-flex items-baseline gap-1">
            <span className="text-[0.65em] font-medium text-[#7c6344]/70">
              $
            </span>
            <span
              className={cn("font-semibold tabular-nums", brandText, priceSize)}
            >
              {formatAmount(takeoutAmount)}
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
  slot: BuffetSlot;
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
              {formatAmount(slot.amount)}
            </span>
            <span className="ml-1 text-[8px] font-medium uppercase leading-[1.1] tracking-wider text-[#7c6344]/60">
              {isWeight ? "por kilo" : "tenedor libre"}
            </span>
          </div>
          {takeoutAmount !== undefined && (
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
                {formatAmount(takeoutAmount)}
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

function PriceCell({ slot }: { slot: BuffetSlot }) {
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
  const isOut = item.outOfStock;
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
          <PriceTag slot={flat(item.individual)} size="sm" showLabel={false} />
        </div>
        <div className="flex items-center gap-1.5 rounded-md bg-[#f0eada]/60 px-2 py-1 sm:gap-2 sm:px-3 sm:py-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7c6344]/80">
            Combo
          </span>
          <PriceTag slot={flat(item.combo)} size="sm" showLabel={false} />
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
 * async decoding. Sources are local WebP thumbnails, or photos the staff
 * uploaded to Vercel Blob, shrunk before the upload, so there's no CDN
 * transform — the files are already small. Uploaded photos needn't be square:
 * `object-contain` fits them in the tile.
 */
function FlavorTile({
  beverageName,
  flavor,
}: {
  beverageName: string;
  flavor: Flavor;
}) {
  const isOut = flavor.outOfStock;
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

function BeverageCard({ item }: { item: Beverage }) {
  const isOut = item.outOfStock;
  const flavors = item.flavors;
  const hasImages = flavors.some((flavor) => flavor.image);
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
      {flavors.length > 0 && hasImages && (
        <>
          <Separator className="my-3 bg-[#7c6344]/10" />
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {flavors.map((flavor, index) => (
              // By position: the same name can appear twice (two brands of
              // lychee / winter melon), and the staff can repeat any.
              <FlavorTile
                key={index}
                beverageName={item.name}
                flavor={flavor}
              />
            ))}
          </ul>
        </>
      )}
      {flavors.length > 0 && !hasImages && (
        <>
          <Separator className="my-2.5 bg-[#7c6344]/10" />
          <ul className="flex flex-wrap gap-1.5">
            {flavors.map((flavor, index) => {
              const flavorOut = flavor.outOfStock;
              return (
                <li key={index}>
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

function PriceOnlyRow({ item }: { item: Dish }) {
  const isOut = item.outOfStock;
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
  const { data: menu } = useSuspenseQuery(menuQuery);
  const { buffet, ramen, planchas, beverages, asianBeverages } = menu;
  const asianPrice = sharedPrice(asianBeverages);
  const shown = new Set<SectionId>(["buffet"]);
  if (ramen.length > 0) shown.add("ramen");
  if (planchas.length > 0) shown.add("planchas");
  if (beverages.length > 0 || asianBeverages.length > 0) shown.add("bebidas");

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

      <ChristmasDecoration />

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
          <NoticeIndicators />
          <Link
            to="/reserva"
            className="mx-auto mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-[#7c6344] px-6 py-3 text-base font-bold text-[#f7f1e2] shadow-lg shadow-[#7c6344]/20 ring-1 ring-white/40 transition-all hover:-translate-y-0.5 hover:bg-[#5a4830] hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344] sm:px-7 sm:py-3.5 sm:text-lg"
          >
            <CalendarCheck className="size-5" aria-hidden="true" />
            Reservar una mesa
          </Link>
          <NavidadLink className="mt-4" />
        </header>

        {/* ----- Section navigation ----- */}
        <SectionNav shown={shown} />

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
                  {WEEKDAY_KEYS.map((day) => (
                    <col key={day} className="w-[12.2857%]" />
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
                    {WEEKDAY_KEYS.map((day) => {
                      const isClosed =
                        buffet[day].lunch.kind === "closed" &&
                        buffet[day].dinner.kind === "closed";
                      return (
                        <TableHead
                          key={day}
                          scope="col"
                          className={cn(
                            "border border-[#7c6344]/15 px-2 py-3 text-center text-sm font-semibold",
                            isClosed ? "text-[#7c6344]/50" : brandText,
                          )}
                        >
                          <span className="block uppercase tracking-wide">
                            {DAYS[day].short}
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
                    {WEEKDAY_KEYS.map((day) => (
                      <PriceCell key={day} slot={buffet[day].lunch} />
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
                    {WEEKDAY_KEYS.map((day) => (
                      <PriceCell key={day} slot={buffet[day].dinner} />
                    ))}
                  </TableRow>
                </TableBody>
              </Table>
            </div>

            {/* Mobile compact list */}
            <ul className="divide-y divide-[#7c6344]/10 overflow-hidden rounded-lg border border-[#7c6344]/15 bg-white/40 md:hidden">
              {WEEKDAY_KEYS.map((day) => {
                const { lunch, dinner } = buffet[day];
                const isClosed =
                  lunch.kind === "closed" && dinner.kind === "closed";
                return (
                  <li
                    key={day}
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
                      {DAYS[day].long}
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
        {shown.has("ramen") && (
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
                {ramen.map((item, index) => (
                  <RamenRow key={index} item={item} />
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {/* ----- Planchas ----- */}
        {shown.has("planchas") && (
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
                {planchas.map((item, index) => (
                  <PriceOnlyRow key={index} item={item} />
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {/* ----- Beverages ----- */}
        {shown.has("bebidas") && (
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
              {beverages.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {beverages.map((item, index) => (
                    <BeverageCard key={index} item={item} />
                  ))}
                </div>
              )}

              {/* Imported Asian drinks: one flat price, rendered as image tiles. */}
              {asianBeverages.length > 0 && (
                <div className={cn(beverages.length > 0 && "mt-8")}>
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
                    {asianPrice !== undefined && (
                      <span className="text-xs font-medium uppercase tracking-wider text-[#7c6344]/70">
                        Todas a ${formatAmount(asianPrice)}
                      </span>
                    )}
                  </div>
                  <div className="grid gap-3">
                    {asianBeverages.map((item, index) => (
                      <BeverageCard key={index} item={item} />
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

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

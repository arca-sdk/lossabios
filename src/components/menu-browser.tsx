import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Tabs } from "@base-ui/react/tabs";
import {
  BottleWine,
  ChevronDown,
  ChevronRight,
  Citrus,
  Coffee,
  CupSoda,
  ExternalLink,
  Flame,
  Pencil,
  Plus,
  Search,
  Soup,
  UtensilsCrossed,
  X,
} from "lucide-react";
import {
  MENU_MAX_ITEMS,
  SERVICES,
  WEEKDAY_KEYS,
  formatAmount,
  parseAmount,
  type WeekdayKey,
} from "../../convex/lib/menu";
import type { DraftBeverage, MenuDraft } from "@/lib/menu-draft";
import {
  DAYS,
  SECTIONS,
  SERVICE_LABELS,
  SLOT_KINDS,
  entries,
  isDrink,
  itemLabel,
  newEntry,
  patchEntry,
  searchMenu,
  updateEntry,
  type Entry,
  type Section,
  type Selection,
} from "@/lib/menu-items";
import { cn } from "@/lib/utils";
import { Availability, PhotoThumb } from "./menu-controls";
import { OrderableList } from "./menu-order";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const icons = {
  buffet: UtensilsCrossed,
  ramen: Soup,
  planchas: Flame,
  beverages: CupSoda,
  asianBeverages: BottleWine,
};
const sections = Object.keys(SECTIONS) as Section[];
const accent = "text-[#765634] dark:text-[#e5c597]";
const action = "h-11 gap-1 px-1.5 text-xs min-[370px]:px-2 min-[370px]:text-[13px] " + accent;

type BrowserProps = {
  draft: MenuDraft;
  primary: boolean;
  publicUrl: string | null;
  disabled: boolean;
  expanded: string | null;
  onExpand: (key: string | null) => void;
  onEdit: (target: Selection) => void;
  onChange: (draft: MenuDraft) => void;
};

type Actions = Pick<BrowserProps, "onEdit" | "disabled"> & {
  toggle: (entry: Entry) => void;
  move: (entry: Entry, index: number) => void;
};

export function MenuBrowser({
  draft,
  primary,
  publicUrl,
  disabled,
  expanded,
  onExpand,
  onEdit,
  onChange,
}: BrowserProps) {
  const [section, setSection] = useState<Section>("buffet");
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const start = useRef<HTMLDivElement>(null);
  const results = query.trim() ? searchMenu(draft, query) : null;
  const actions: Actions = {
    onEdit,
    disabled,
    move: (entry, index) => onChange(updateEntry(draft, entry, index)),
    toggle: (entry) =>
      onChange(
        updateEntry(
          draft,
          patchEntry(entry, {
            outOfStock: !entry.item.outOfStock,
          }),
        ),
      ),
  };

  // When the search and tabs have stuck to the top of a long list, show
  // the first result, without scrolling down past the header on a short one.
  useLayoutEffect(() => {
    const anchor = start.current;
    if (anchor && anchor.getBoundingClientRect().top < 0) anchor.scrollIntoView();
  }, [section, query]);

  function clear() {
    setQuery("");
    input.current?.focus();
  }

  return (
    <fieldset disabled={disabled} className="min-w-0">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {primary && <img className="size-11 max-[350px]:hidden" alt="" src="/LOGOS6.svg" />}
          <div>
            <h1 className="text-2xl leading-tight font-semibold tracking-tight">Menú</h1>
            {publicUrl && (
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline"
              >
                Ver el menú <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
        {!results && section !== "buffet" && (
          <Button
            className="h-10 bg-[#735332] text-white hover:bg-[#5a4026]"
            disabled={draft[section].length >= MENU_MAX_ITEMS}
            onClick={() => onEdit(newEntry(section))}
          >
            <Plus aria-hidden="true" /> Agregar {itemLabel(section)}
          </Button>
        )}
      </div>

      <Tabs.Root value={section} onValueChange={setSection}>
        <div ref={start} />
        <div className="sticky top-0 z-10 mb-3 bg-background py-1">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-3 left-3 size-5 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              ref={input}
              type="search"
              aria-label="Buscar en todo el menú"
              placeholder="Buscar en todo el menú"
              autoComplete="off"
              enterKeyHint="search"
              className="h-11 rounded-xl bg-card px-10 shadow-xs [&::-webkit-search-cancel-button]:hidden"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") clear();
              }}
            />
            {query && (
              <Button
                variant="ghost"
                size="icon"
                className="absolute top-0 right-0 size-11"
                aria-label="Borrar búsqueda"
                onClick={clear}
              >
                <X />
              </Button>
            )}
          </div>
          {!results && (
            <Tabs.List
              activateOnFocus
              aria-label="Categorías del menú"
              className="mt-2 grid grid-cols-5 border-b"
            >
              {sections.map((key) => {
                const Icon = icons[key];
                return (
                  <Tabs.Tab
                    key={key}
                    value={key}
                    aria-label={SECTIONS[key]}
                    className="flex min-w-0 flex-col items-center gap-1 border-b-[3px] border-transparent py-2 text-[clamp(10px,3vw,13px)] font-medium text-muted-foreground transition-colors hover:bg-muted data-active:border-[#795b39] data-active:font-semibold data-active:text-[#765634] sm:flex-row sm:justify-center sm:gap-2 sm:py-3 sm:text-sm dark:data-active:border-[#e5c597] dark:data-active:text-[#e5c597]"
                  >
                    <Icon className="size-[18px]" aria-hidden="true" />
                    {key === "asianBeverages" ? "Asiáticas" : SECTIONS[key]}
                  </Tabs.Tab>
                );
              })}
            </Tabs.List>
          )}
        </div>
        {results ? (
          <div>
            <div className="mb-2 flex items-center justify-between gap-1 text-sm font-medium">
              <p role="status">
                {results.length === 1 ? "1 resultado" : results.length + " resultados"} en todo el
                menú
              </p>
              {results.some((r) => r.section !== "buffet") && (
                <span className="mr-2 text-xs text-muted-foreground">Disponible</span>
              )}
            </div>
            {results.length ? (
              <ul className="divide-y rounded-xl border bg-card">
                {results.map((result) =>
                  result.section === "buffet" ? (
                    <li key={result.day}>
                      <DayRow day={result.day} draft={draft} onEdit={onEdit} />
                    </li>
                  ) : (
                    <li className="px-3" key={result.item.key}>
                      <QuickEdit entry={result} actions={actions} search />
                    </li>
                  ),
                )}
              </ul>
            ) : (
              <div className="py-6 text-center">
                <p className="mb-3 text-sm text-muted-foreground">Probá con otro nombre o sabor.</p>
                <Button variant="outline" onClick={clear}>
                  Volver al menú
                </Button>
              </div>
            )}
          </div>
        ) : (
          <Tabs.Panel key={section} value={section}>
            {section === "buffet" ? (
              <>
                <h2 className="text-sm font-semibold">Tenedor libre y comida por peso</h2>
                <div className={cn(dayGrid, "text-xs text-muted-foreground")}>
                  Día <span className="text-right">Almuerzo</span>
                  <span className="text-right">Cena</span>
                </div>
                <ul className="grid gap-2">
                  {WEEKDAY_KEYS.map((day) => (
                    <li className="rounded-xl border bg-card" key={day}>
                      <DayRow day={day} draft={draft} onEdit={onEdit} />
                    </li>
                  ))}
                </ul>
              </>
            ) : draft[section].length ? (
              <OrderableList
                items={entries(draft, section)}
                disabled={disabled}
                onMove={actions.move}
              >
                {(entry, handle, dragging) => (
                  <ItemRow
                    entry={entry}
                    handle={handle}
                    actions={actions}
                    open={!dragging && expanded === entry.item.key}
                    onExpand={onExpand}
                  />
                )}
              </OrderableList>
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Esta categoría está vacía. Agregá{" "}
                {section === "ramen" ? "un ramen" : "una " + itemLabel(section)} para mostrarla en
                el menú.
              </p>
            )}
          </Tabs.Panel>
        )}
      </Tabs.Root>
    </fieldset>
  );
}

function price(text: string) {
  const value = parseAmount(text);
  return value === undefined ? text : "$" + formatAmount(value);
}

const dayGrid =
  "grid w-full grid-cols-[repeat(3,minmax(0,1fr))_1rem] items-center gap-1 px-2 py-2 sm:gap-4 sm:px-4";

function DayRow({
  day,
  draft,
  onEdit,
}: {
  day: WeekdayKey;
  draft: MenuDraft;
  onEdit: Actions["onEdit"];
}) {
  return (
    <button
      className={cn(
        dayGrid,
        "min-h-16 rounded-xl text-left text-[13px] font-semibold hover:bg-muted sm:text-sm",
      )}
      onClick={() => onEdit({ section: "buffet", day })}
    >
      {DAYS[day]}
      {SERVICES.map((service) => {
        const slot = draft.buffet[day][service];
        return (
          <span className="text-right tabular-nums" key={service}>
            <span className="sr-only">{SERVICE_LABELS[service]} </span>
            {slot.kind === "closed" ? (
              "Cerrado"
            ) : (
              <>
                {price(slot.amount)}
                <span className="block text-[11px] font-normal text-muted-foreground sm:text-xs">
                  {SLOT_KINDS[slot.kind]}
                </span>
              </>
            )}
          </span>
        );
      })}
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

function ItemRow({
  entry,
  handle,
  open,
  onExpand,
  actions,
}: {
  entry: Entry;
  handle: ReactNode;
  open: boolean;
  onExpand: BrowserProps["onExpand"];
  actions: Actions;
}) {
  const { item, section } = entry;
  const drink = isDrink(entry) ? entry.item : null;
  const flavors = drink?.flavors.length ?? 0;
  const unavailable = drink?.flavors.filter((f) => f.outOfStock).length ?? 0;
  return (
    <div className={cn("rounded-xl border bg-card", open && "border-[#7c6344]/50")}>
      <div className={cn("flex rounded-xl", open && "rounded-b-none bg-[#7c6344]/[0.08]")}>
        {handle}
        <button
          className={cn(
            "flex min-h-[68px] min-w-0 flex-1 items-center gap-2 rounded-xl p-3 text-left hover:bg-muted sm:gap-3",
            handle && "pl-0",
            open && "rounded-b-none",
          )}
          aria-expanded={open}
          onClick={() => onExpand(open ? null : item.key)}
        >
          <span className={handle ? "max-[370px]:hidden" : undefined}>
            <SymbolIcon section={section} drink={drink} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold tracking-tight wrap-anywhere sm:text-base">
              {item.name}
            </span>
            {flavors > 0 && (
              <span className="block text-xs text-muted-foreground">
                {flavors === 1 ? "1 sabor" : flavors + " sabores"}
                {!open &&
                  !item.outOfStock &&
                  unavailable > 0 &&
                  (unavailable === 1 ? " · 1 agotado" : " · " + unavailable + " agotados")}
              </span>
            )}
            {item.outOfStock && <SoldOut />}
          </span>
          <Price entry={entry} />
          <ChevronDown
            className={cn("size-4 shrink-0 text-muted-foreground", open && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      </div>
      {open && (
        <>
          {isDrink(entry) ? (
            <div className="px-3">
              <OrderableList
                items={entry.item.flavors.map((item) => ({
                  section: entry.section,
                  parent: entry.item,
                  item,
                }))}
                disabled={actions.disabled}
                onMove={actions.move}
              >
                {(flavor, grip) => <QuickEdit entry={flavor} handle={grip} actions={actions} />}
              </OrderableList>
              <div className="flex flex-wrap items-center justify-between border-t py-1">
                <Button variant="ghost" className={action} onClick={() => actions.onEdit(entry)}>
                  <Pencil /> Editar bebida
                </Button>
                <Button
                  variant="ghost"
                  className={action}
                  disabled={flavors >= MENU_MAX_ITEMS}
                  onClick={() => actions.onEdit(newEntry(entry.section, entry.item))}
                >
                  <Plus /> Agregar sabor
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between px-3 py-1">
              <div className="flex items-center text-xs">
                Disponible
                <Availability
                  name={item.name}
                  outOfStock={item.outOfStock}
                  onChange={() => actions.toggle(entry)}
                />
              </div>
              <Button variant="ghost" className={action} onClick={() => actions.onEdit(entry)}>
                <Pencil /> Editar {itemLabel(section)}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SymbolIcon({ section, drink }: { section: Section; drink: DraftBeverage | null }) {
  const photo = drink?.flavors[0]?.image;
  if (section === "asianBeverages" && photo) {
    return (
      <img
        alt=""
        src={photo}
        loading="lazy"
        className="size-10 shrink-0 rounded-lg bg-white object-contain"
      />
    );
  }
  let Icon = icons[section];
  let color = "bg-[#7c6344]/10 " + accent;
  if (drink && section === "beverages") {
    if (/limonada/i.test(drink.name)) {
      Icon = Citrus;
      color = "bg-amber-500/10 text-amber-700 dark:text-amber-400";
    } else if (/^t[eé](?:\s|$)/iu.test(drink.name)) {
      Icon = Coffee;
      color = "bg-green-500/10 text-green-700 dark:text-green-400";
    } else {
      color = "bg-sky-500/10 text-sky-700 dark:text-sky-400";
    }
  }
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl sm:size-10", color)}>
      <Icon className="size-5" aria-hidden="true" />
    </span>
  );
}

function Price({ entry: { item } }: { entry: Entry }) {
  return (
    <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
      {"price" in item && price(item.price)}
      {"individual" in item && (
        <>
          <span className="sr-only">Individual </span>
          {price(item.individual)}
          <span className="block text-xs font-normal text-muted-foreground">
            Combo {price(item.combo)}
          </span>
        </>
      )}
    </span>
  );
}

function SoldOut() {
  return (
    <span className="inline-block rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
      Agotado
    </span>
  );
}

/** The same controls edit a flavor under its drink or directly in search. */
function QuickEdit({
  entry,
  actions,
  handle,
  search = false,
}: {
  entry: Entry;
  actions: Actions;
  handle?: ReactNode;
  search?: boolean;
}) {
  const { item, parent, section } = entry;
  const Icon = search ? ChevronRight : Pencil;
  const label = [item.name, "zh" in item && item.zh, parent?.name].filter(Boolean).join(" · ");
  return (
    <div className="flex min-h-12 items-center gap-2 py-0.5">
      {handle}
      {"image" in item && item.image && (
        <PhotoThumb
          value={item.image}
          name={item.name}
          uploading={false}
          className={handle ? "max-[370px]:size-14" : undefined}
        />
      )}
      <button
        aria-label={`Editar ${label}`}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1 text-left hover:underline"
        onClick={() => actions.onEdit(entry)}
      >
        <span className="min-w-0 flex-1 text-[15px] font-medium wrap-anywhere">
          {item.name}
          {"zh" in item && item.zh && (
            <span lang="zh-Hant" className="block text-xs font-normal text-muted-foreground">
              {item.zh}
            </span>
          )}
          {search && (
            <span className="block text-xs font-normal text-muted-foreground">
              {SECTIONS[section]}
              {parent && " · " + parent.name}
            </span>
          )}
          {item.outOfStock && (
            <span className="block">
              <SoldOut />
            </span>
          )}
        </span>
        {!parent && <Price entry={entry} />}
        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      <Availability
        name={search ? label : item.name}
        outOfStock={item.outOfStock}
        onChange={() => actions.toggle(entry)}
      />
    </div>
  );
}

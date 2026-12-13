import {
  WEEKDAY_KEYS,
  formatAmount,
  parseAmount,
  type Beverage,
  type BuffetSlot,
  type BuffetSlotKind,
  type MenuContent,
  type MenuService,
  type WeekdayKey,
} from "../../convex/lib/menu";

/* --------------------------------------------------------------------------
 * The menu as /admin/menu edits it: prices as the staff type them, and a key
 * on every row, so React keeps each input with its row when rows move or go.
 * The menu itself (`convex/lib/menu.ts`) keeps neither.
 * ------------------------------------------------------------------------ */

/**
 * A buffet service. Switching it to `closed` and back keeps the prices typed,
 * which only count while the kind shows them.
 */
export type DraftSlot = {
  kind: BuffetSlotKind;
  amount: string;
  /** Take-away by the kilo, for `flat` only; empty when not offered. */
  takeoutAmount: string;
};
export type DraftBuffet = Record<WeekdayKey, Record<MenuService, DraftSlot>>;

export type DraftRamen = {
  key: string;
  name: string;
  individual: string;
  combo: string;
  outOfStock: boolean;
};
export type DraftDish = { key: string; name: string; price: string; outOfStock: boolean };
export type DraftFlavor = {
  key: string;
  name: string;
  zh: string;
  /**
   * The URL of a photo the staff uploaded, a path from `DRINK_PHOTOS` (a
   * photo from before they could), or empty for none.
   */
  image: string;
  outOfStock: boolean;
};
export type DraftBeverage = {
  key: string;
  name: string;
  zh: string;
  price: string;
  outOfStock: boolean;
  flavors: DraftFlavor[];
};

export type MenuDraft = {
  buffet: DraftBuffet;
  ramen: DraftRamen[];
  planchas: DraftDish[];
  beverages: DraftBeverage[];
  asianBeverages: DraftBeverage[];
};

let lastKey = 0;
/** A key no other row of this page has. */
export function newKey(): string {
  lastKey += 1;
  return `row-${lastKey}`;
}

export function toDraft(menu: MenuContent): MenuDraft {
  const slot = (s: BuffetSlot): DraftSlot => ({
    kind: s.kind,
    amount: s.kind === "closed" ? "" : formatAmount(s.amount),
    takeoutAmount:
      s.kind === "flat" && s.takeoutAmount !== undefined ? formatAmount(s.takeoutAmount) : "",
  });
  const beverage = (b: Beverage): DraftBeverage => ({
    key: newKey(),
    name: b.name,
    zh: b.zh ?? "",
    price: formatAmount(b.price),
    outOfStock: b.outOfStock,
    flavors: b.flavors.map((f) => ({
      key: newKey(),
      name: f.name,
      zh: f.zh ?? "",
      image: f.image ?? "",
      outOfStock: f.outOfStock,
    })),
  });
  return {
    buffet: mapWeekdays((day) => ({
      lunch: slot(menu.buffet[day].lunch),
      dinner: slot(menu.buffet[day].dinner),
    })),
    ramen: menu.ramen.map((r) => ({
      key: newKey(),
      name: r.name,
      individual: formatAmount(r.individual),
      combo: formatAmount(r.combo),
      outOfStock: r.outOfStock,
    })),
    planchas: menu.planchas.map((p) => ({
      key: newKey(),
      name: p.name,
      price: formatAmount(p.price),
      outOfStock: p.outOfStock,
    })),
    beverages: menu.beverages.map(beverage),
    asianBeverages: menu.asianBeverages.map(beverage),
  };
}

/** Thrown by `fromDraft` for a price that isn't whole pesos. */
class BadAmount extends Error {}

function amount(text: string): number {
  const pesos = parseAmount(text);
  if (pesos === undefined) throw new BadAmount();
  return pesos;
}

/**
 * The menu to save, or undefined when a price shown isn't whole pesos (the
 * inputs' `pattern` stops that before it gets here). Names go as typed:
 * `menu.save` trims them and checks the rest (`validateMenu`).
 */
export function fromDraft(draft: MenuDraft): MenuContent | undefined {
  const slot = (s: DraftSlot): BuffetSlot => {
    switch (s.kind) {
      case "closed":
        return { kind: "closed" };
      case "weight":
        return { kind: "weight", amount: amount(s.amount) };
      case "flat":
        return s.takeoutAmount.trim()
          ? { kind: "flat", amount: amount(s.amount), takeoutAmount: amount(s.takeoutAmount) }
          : { kind: "flat", amount: amount(s.amount) };
    }
  };
  const beverage = (b: DraftBeverage): Beverage => ({
    name: b.name,
    zh: b.zh || undefined,
    price: amount(b.price),
    outOfStock: b.outOfStock,
    flavors: b.flavors.map((f) => ({
      name: f.name,
      zh: f.zh || undefined,
      image: f.image || undefined,
      outOfStock: f.outOfStock,
    })),
  });
  try {
    return {
      buffet: mapWeekdays((day) => ({
        lunch: slot(draft.buffet[day].lunch),
        dinner: slot(draft.buffet[day].dinner),
      })),
      ramen: draft.ramen.map((r) => ({
        name: r.name,
        individual: amount(r.individual),
        combo: amount(r.combo),
        outOfStock: r.outOfStock,
      })),
      planchas: draft.planchas.map((p) => ({
        name: p.name,
        price: amount(p.price),
        outOfStock: p.outOfStock,
      })),
      beverages: draft.beverages.map(beverage),
      asianBeverages: draft.asianBeverages.map(beverage),
    };
  } catch (error) {
    if (error instanceof BadAmount) return undefined;
    throw error;
  }
}

function mapWeekdays<T>(make: (day: WeekdayKey) => T): Record<WeekdayKey, T> {
  return Object.fromEntries(WEEKDAY_KEYS.map((day) => [day, make(day)])) as Record<WeekdayKey, T>;
}

/* --------------------------------------------------------------------------
 * New rows, and lists
 * ------------------------------------------------------------------------ */

export const newRamen = (): DraftRamen => ({
  key: newKey(),
  name: "",
  individual: "",
  combo: "",
  outOfStock: false,
});

export const newDish = (): DraftDish => ({ key: newKey(), name: "", price: "", outOfStock: false });

export const newBeverage = (): DraftBeverage => ({
  key: newKey(),
  name: "",
  zh: "",
  price: "",
  outOfStock: false,
  flavors: [],
});

export const newFlavor = (): DraftFlavor => ({
  key: newKey(),
  name: "",
  zh: "",
  image: "",
  outOfStock: false,
});

/**
 * `draft` with the photo of the flavor whose key is `key` set to `image`, in
 * whichever list of drinks it is now. An upload ends after the staff may have
 * moved its flavor, or removed it: then nothing changes.
 */
export function withFlavorImage(draft: MenuDraft, key: string, image: string): MenuDraft {
  const inList = (beverages: DraftBeverage[]) =>
    beverages.map((beverage) =>
      beverage.flavors.some((flavor) => flavor.key === key)
        ? {
            ...beverage,
            flavors: beverage.flavors.map((flavor) =>
              flavor.key === key ? { ...flavor, image } : flavor,
            ),
          }
        : beverage,
    );
  return {
    ...draft,
    beverages: inList(draft.beverages),
    asianBeverages: inList(draft.asianBeverages),
  };
}

/** `list` with its `index`th item replaced by `item`. */
export function replaceAt<T>(list: readonly T[], index: number, item: T): T[] {
  return list.map((current, i) => (i === index ? item : current));
}

export function removeAt<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

/** `list` with its `index`th item moved one place up (-1) or down (1). */
export function moveAt<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

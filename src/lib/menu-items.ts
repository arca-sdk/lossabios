import {
  SERVICES,
  WEEKDAY_KEYS,
  type BuffetSlotKind,
  type MenuService,
  type WeekdayKey,
} from "../../convex/lib/menu";
import {
  moveAt,
  newBeverage,
  newDish,
  newFlavor,
  newRamen,
  removeAt,
  replaceAt,
  type DraftBeverage,
  type DraftDish,
  type DraftFlavor,
  type DraftRamen,
  type MenuDraft,
} from "./menu-draft";

export const SECTIONS = {
  buffet: "Buffet",
  ramen: "Ramen",
  planchas: "Planchas",
  beverages: "Bebidas",
  asianBeverages: "Bebidas asiáticas",
} as const;
export type Section = keyof typeof SECTIONS;
type Drinks = "beverages" | "asianBeverages";
export type ListSection = Exclude<Section, "buffet">;

export const DAYS: Record<WeekdayKey, string> = {
  mon: "Lunes",
  tue: "Martes",
  wed: "Miércoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "Sábado",
  sun: "Domingo",
};
export const SERVICE_LABELS: Record<MenuService, string> = { lunch: "Almuerzo", dinner: "Cena" };
export const SLOT_KINDS: Record<BuffetSlotKind, string> = {
  weight: "Por kilo",
  flat: "Tenedor libre",
  closed: "Cerrado",
};

type MenuItem = DraftRamen | DraftDish | DraftBeverage | DraftFlavor;
type DrinkEntry = { section: Drinks; item: DraftBeverage; parent?: undefined };
export type Entry =
  | { section: "ramen"; item: DraftRamen; parent?: undefined }
  | { section: "planchas"; item: DraftDish; parent?: undefined }
  | DrinkEntry
  | { section: Drinks; item: DraftFlavor; parent: DraftBeverage };
export type Selection = Entry | { section: "buffet"; day: WeekdayKey };

export function isDrink(entry: Entry): entry is DrinkEntry {
  return "flavors" in entry.item;
}

export function entries(draft: MenuDraft, section: ListSection): Entry[] {
  switch (section) {
    case "ramen":
      return draft.ramen.map((item) => ({ section, item }));
    case "planchas":
      return draft.planchas.map((item) => ({ section, item }));
    default:
      return draft[section].map((item) => ({ section, item }));
  }
}

export function newEntry(section: ListSection, parent?: DraftBeverage): Entry {
  switch (section) {
    case "ramen":
      return { section, item: newRamen() };
    case "planchas":
      return { section, item: newDish() };
    default:
      return parent ? { section, item: newFlavor(), parent } : { section, item: newBeverage() };
  }
}

export function itemLabel(section: ListSection, parent?: DraftBeverage) {
  if (parent) return "sabor";
  if (section === "ramen") return "ramen";
  return section === "planchas" ? "plancha" : "bebida";
}

export function position(draft: MenuDraft, entry: Entry) {
  const list = entry.parent ? entry.parent.flavors : draft[entry.section];
  const index = list.findIndex((item) => item.key === entry.item.key);
  return { index, count: list.length };
}

export function patchEntry<T extends Entry>(entry: T, fields: Partial<T["item"]>): T {
  return { ...entry, item: { ...entry.item, ...fields } };
}

type ItemAction = "apply" | "remove" | number;

/** The key belongs to the original list, even when only one search result is visible. */
export function updateEntry(
  draft: MenuDraft,
  entry: Entry,
  action: ItemAction = "apply",
): MenuDraft {
  function update<T extends MenuItem>(list: T[], item: T): T[] {
    const index = list.findIndex((row) => row.key === item.key);
    if (index < 0) return [...list, item];
    if (action === "remove") return removeAt(list, index);
    const next = replaceAt(list, index, item);
    return typeof action === "number" && action !== index
      ? moveAt(next, index, action - index)
      : next;
  }
  switch (entry.section) {
    case "ramen":
      return { ...draft, ramen: update(draft.ramen, entry.item) };
    case "planchas":
      return { ...draft, planchas: update(draft.planchas, entry.item) };
    default: {
      const drinks = draft[entry.section];
      const next = entry.parent
        ? drinks.map((drink) =>
            drink.key === entry.parent.key
              ? { ...drink, flavors: update(drink.flavors, entry.item) }
              : drink,
          )
        : update(drinks, entry.item);
      return { ...draft, [entry.section]: next };
    }
  }
}

function fold(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Search the current draft. Words can span a category, drink and flavor.
 * A match on a drink alone shouldn't also return every one of its flavors.
 */
export function searchMenu(draft: MenuDraft, query: string): Selection[] {
  const words = fold(query.trim()).split(/\s+/);
  if (!words[0]) return [];
  const matches = (text: string) => {
    const haystack = fold(text);
    return words.every((word) => haystack.includes(word));
  };
  const results: Selection[] = [];
  for (const day of WEEKDAY_KEYS) {
    const matched = SERVICES.some((service) =>
      matches(
        [
          SECTIONS.buffet,
          DAYS[day],
          SERVICE_LABELS[service],
          SLOT_KINDS[draft.buffet[day][service].kind],
        ].join(" "),
      ),
    );
    if (matched) {
      results.push({ section: "buffet", day });
    }
  }
  for (const section of ["ramen", "planchas", "beverages", "asianBeverages"] as const) {
    for (const entry of entries(draft, section)) {
      const { item } = entry;
      const description = [SECTIONS[section], item.name, "zh" in item ? item.zh : ""].join(" ");
      const matched = matches(description);
      if (matched) results.push(entry);
      if (isDrink(entry)) {
        for (const flavor of entry.item.flavors) {
          const name = flavor.name + " " + flavor.zh;
          if (matches(name) || (!matched && matches(description + " " + name))) {
            results.push({ section: entry.section, parent: entry.item, item: flavor });
          }
        }
      }
    }
  }
  return results;
}

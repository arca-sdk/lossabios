/**
 * The restaurant's menu (/menu): what it holds, how its prices are written,
 * and what the staff may save from /admin/menu. Shared by the page, the admin
 * and the Convex backend; keep it free of React and of Convex server imports
 * (`convex/values` is fine: the browser bundles it anyway).
 *
 * The menu itself lives in Convex (`menus`, `convex/menu.ts`). `DEFAULT_MENU`
 * is the menu as it was written in code until December 2026: a deployment
 * shows it until the staff first save the menu in /admin/menu (a new local
 * deployment, a preview, production before that first save).
 */
import { v, type Infer } from "convex/values";

/* --------------------------------------------------------------------------
 * Shape
 *
 * Prices are whole pesos. The validators are the database's schema
 * (`convex/schema.ts`) and the arguments of `menu.save`.
 * ------------------------------------------------------------------------ */

export const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export const SERVICES = ["lunch", "dinner"] as const;
export type MenuService = (typeof SERVICES)[number];

/**
 * One service of the buffet on one weekday:
 *
 * - `closed`: not served.
 * - `flat`: all you can eat ("tenedor libre"), and, if `takeoutAmount` is
 *   set, take-away by the kilo at that price.
 * - `weight`: by the kilo.
 */
export const buffetSlotValidator = v.union(
  v.object({ kind: v.literal("closed") }),
  v.object({
    kind: v.literal("flat"),
    amount: v.number(),
    takeoutAmount: v.optional(v.number()),
  }),
  v.object({ kind: v.literal("weight"), amount: v.number() }),
);
export type BuffetSlot = Infer<typeof buffetSlotValidator>;
export type BuffetSlotKind = BuffetSlot["kind"];

const buffetDayValidator = v.object({ lunch: buffetSlotValidator, dinner: buffetSlotValidator });
export type BuffetDay = Infer<typeof buffetDayValidator>;

/** "Agotado" on /menu: still listed, so customers know it exists, but not served today. */
const outOfStock = v.boolean();

/** A ramen, sold on its own ("Indiv.") and as a combo. */
const ramenValidator = v.object({
  name: v.string(),
  individual: v.number(),
  combo: v.number(),
  outOfStock,
});
export type RamenItem = Infer<typeof ramenValidator>;

/** A dish with one price: the planchas. */
const dishValidator = v.object({ name: v.string(), price: v.number(), outOfStock });
export type Dish = Infer<typeof dishValidator>;

const flavorValidator = v.object({
  name: v.string(),
  /** Chinese name: brand and product, as printed on the label when it has one. */
  zh: v.optional(v.string()),
  /**
   * A photo from `DRINK_PHOTOS` (a path), or one the staff uploaded in
   * /admin/menu (a URL, see `isUploadedPhoto`).
   */
  image: v.optional(v.string()),
  outOfStock,
});
export type Flavor = Infer<typeof flavorValidator>;

/**
 * A drink and its flavors, all at one price. When any flavor has a photo,
 * /menu shows them all as photo tiles (a full row); otherwise as names.
 */
const beverageValidator = v.object({
  name: v.string(),
  /** Chinese name, next to the drink's. */
  zh: v.optional(v.string()),
  price: v.number(),
  outOfStock,
  flavors: v.array(flavorValidator),
});
export type Beverage = Infer<typeof beverageValidator>;

export const menuContentValidator = v.object({
  buffet: v.object({
    mon: buffetDayValidator,
    tue: buffetDayValidator,
    wed: buffetDayValidator,
    thu: buffetDayValidator,
    fri: buffetDayValidator,
    sat: buffetDayValidator,
    sun: buffetDayValidator,
  }),
  ramen: v.array(ramenValidator),
  planchas: v.array(dishValidator),
  beverages: v.array(beverageValidator),
  /** Imported Asian drinks, listed under their own heading. */
  asianBeverages: v.array(beverageValidator),
});
export type MenuContent = Infer<typeof menuContentValidator>;

/* --------------------------------------------------------------------------
 * Prices
 * ------------------------------------------------------------------------ */

/** `25000` → `25.000`, the way the menu writes prices (the `$` goes apart). */
export function formatAmount(pesos: number): string {
  return String(Math.round(pesos)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * What the staff type as a price: `25000` or `25.000`, optionally after a
 * `$`. Undefined for anything else (cents, letters, an empty field).
 */
export function parseAmount(text: string): number | undefined {
  const trimmed = text.trim().replace(/^\$\s*/, "");
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(trimmed)) return undefined;
  return Number(trimmed.replaceAll(".", ""));
}

/** The price every one of `beverages` shares, if they share one. */
export function sharedPrice(beverages: readonly Beverage[]): number | undefined {
  const [first, ...rest] = beverages;
  if (!first) return undefined;
  return rest.every((b) => b.price === first.price) ? first.price : undefined;
}

/* --------------------------------------------------------------------------
 * Drink photos
 * ------------------------------------------------------------------------ */

/**
 * The photos in /public/drinks, which /admin/menu offers for a flavor. Square
 * 320x320 WebP thumbnails, kept small. A new one goes in that folder and in
 * this list, which is also what `menu.save` accepts, along with the photos
 * the staff upload (`isUploadedPhoto`).
 */
export const DRINK_PHOTOS: ReadonlyArray<{ path: string; label: string }> = [
  { path: "/drinks/coca-cola-original.webp", label: "Coca-Cola Sabor Original" },
  { path: "/drinks/coca-cola-zero.webp", label: "Coca-Cola Zero" },
  { path: "/drinks/sprite-lima-limon.webp", label: "Sprite Lima-Limón" },
  { path: "/drinks/sprite-zero.webp", label: "Sprite Zero" },
  { path: "/drinks/aquarius-manzana.webp", label: "Aquarius Manzana" },
  { path: "/drinks/aquarius-pera.webp", label: "Aquarius Pera" },
  { path: "/drinks/aquarius-pomelo-cero.webp", label: "Aquarius Pomelo Cero" },
  { path: "/drinks/agua-villavicencio-sin-gas.webp", label: "Agua Villavicencio sin gas" },
  { path: "/drinks/agua-villavicencio-con-gas.webp", label: "Agua Villavicencio con gas" },
  { path: "/drinks/te-verde-kang-shifu.webp", label: "Té verde (康師傅)" },
  { path: "/drinks/te-verde-ciruela-kudao.webp", label: "Té verde con ciruela (古道)" },
  {
    path: "/drinks/te-verde-ciruela-kang-shifu.webp",
    label: "Té verde con ciruela verde (康師傅)",
  },
  { path: "/drinks/te-negro-limon-rico.webp", label: "Té negro con limón (紅牌)" },
  { path: "/drinks/te-negro-tropical-kang-shifu.webp", label: "Té negro tropical (康師傅)" },
  { path: "/drinks/tong-kua-chiao-kuo.webp", label: "Tong Kua (巧口)" },
  { path: "/drinks/tong-kua-rico.webp", label: "Tong Kua (紅牌)" },
  { path: "/drinks/mango-chiao-kuo.webp", label: "Jugo de mango (巧口)" },
  { path: "/drinks/guayaba-hey-song.webp", label: "Jugo de guayaba roja (黑松)" },
  { path: "/drinks/durazno-famous-house.webp", label: "Jugo de durazno (名屋)" },
  { path: "/drinks/uva-famous-house.webp", label: "Jugo de uva (名屋)" },
  { path: "/drinks/lichi-chiao-kuo.webp", label: "Jugo de lichi (巧口)" },
  { path: "/drinks/lichi-famous-house.webp", label: "Jugo de lichi (名屋)" },
  { path: "/drinks/pera-kang-shifu.webp", label: "Pera con azúcar cande (康師傅)" },
  { path: "/drinks/aloe-original-tropical.webp", label: "Aloe vera original" },
  { path: "/drinks/aloe-frutilla-nawon.webp", label: "Aloe vera frutilla" },
  { path: "/drinks/aloe-mango-nawon.webp", label: "Aloe vera mango" },
  { path: "/drinks/aloe-maracuya-nawon.webp", label: "Aloe vera maracuyá" },
  { path: "/drinks/okf-frutilla.webp", label: "OKF frutilla" },
  { path: "/drinks/okf-manzana.webp", label: "OKF manzana" },
  { path: "/drinks/okf-melon.webp", label: "OKF melón" },
  { path: "/drinks/okf-coco.webp", label: "OKF coco" },
  { path: "/drinks/okf-durazno.webp", label: "OKF durazno" },
  { path: "/drinks/okf-arandano.webp", label: "OKF arándano" },
  { path: "/drinks/okf-uva.webp", label: "OKF uva" },
  { path: "/drinks/paolisu-maracuya.webp", label: "Paolisu maracuyá" },
  { path: "/drinks/paolisu-uva.webp", label: "Paolisu uva" },
  { path: "/drinks/paolisu-lichi.webp", label: "Paolisu lichi" },
];

const DRINK_PHOTO_PATHS = new Set(DRINK_PHOTOS.map((photo) => photo.path));

/**
 * Where the photos the staff upload in /admin/menu live in Vercel Blob
 * (`src/server/menu-photos.ts`): the app server only lets the browser upload
 * under it, and only deletes from it.
 */
export const MENU_PHOTO_PREFIX = "menu/";

/** Longest URL a save accepts for an uploaded photo; theirs are about 100. */
const MENU_PHOTO_URL_MAX_LENGTH = 300;

const BLOB_HOST_PATTERN = /^[a-z0-9]+\.public\.blob\.vercel-storage\.com$/;

/**
 * Whether `image` is a photo the staff uploaded: a public Vercel Blob file
 * under `MENU_PHOTO_PREFIX`, written the way Blob returns it. Anything else
 * (another site's image, a tracking pixel) can't be saved on the menu.
 */
export function isUploadedPhoto(image: string): boolean {
  if (image.length > MENU_PHOTO_URL_MAX_LENGTH) return false;
  let url: URL;
  try {
    url = new URL(image);
  } catch {
    return false;
  }
  return (
    // Also refuses what the URL parser would rewrite: `..`, escapes, a port.
    url.href === image &&
    url.protocol === "https:" &&
    BLOB_HOST_PATTERN.test(url.hostname) &&
    url.port === "" &&
    url.username === "" &&
    url.search === "" &&
    url.hash === "" &&
    url.pathname.startsWith(`/${MENU_PHOTO_PREFIX}`)
  );
}

/** The uploaded photos a menu shows, each once. */
export function uploadedPhotos(menu: MenuContent): string[] {
  const photos = new Set<string>();
  for (const beverage of [...menu.beverages, ...menu.asianBeverages]) {
    for (const flavor of beverage.flavors) {
      if (flavor.image && isUploadedPhoto(flavor.image)) photos.add(flavor.image);
    }
  }
  return [...photos];
}

/* --------------------------------------------------------------------------
 * What the staff may save
 * ------------------------------------------------------------------------ */

/** Names and Chinese names, at most. */
export const MENU_NAME_MAX_LENGTH = 80;
/** Per list (ramen, planchas, drinks) and per drink's flavors. */
export const MENU_MAX_ITEMS = 60;
/** Keeps typos (an extra zero or three) off the menu. */
export const MENU_MAX_PRICE = 10_000_000;

const DAY_NAMES: Record<WeekdayKey, string> = {
  mon: "Lunes",
  tue: "Martes",
  wed: "Miércoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "Sábado",
  sun: "Domingo",
};
const SERVICE_NAMES: Record<MenuService, string> = { lunch: "almuerzo", dinner: "cena" };

/**
 * Trims every name, and drops a Chinese name or a photo left empty, the way
 * the menu is saved.
 */
export function normalizeMenu(menu: MenuContent): MenuContent {
  const optional = (text: string | undefined) => text?.trim() || undefined;
  const beverage = (b: Beverage): Beverage => ({
    ...b,
    name: b.name.trim(),
    zh: optional(b.zh),
    flavors: b.flavors.map((f) => ({
      ...f,
      name: f.name.trim(),
      zh: optional(f.zh),
      image: optional(f.image),
    })),
  });
  return {
    buffet: menu.buffet,
    ramen: menu.ramen.map((r) => ({ ...r, name: r.name.trim() })),
    planchas: menu.planchas.map((p) => ({ ...p, name: p.name.trim() })),
    beverages: menu.beverages.map(beverage),
    asianBeverages: menu.asianBeverages.map(beverage),
  };
}

/**
 * Checks a menu the staff want to save (after `normalizeMenu`). Returns a
 * Spanish message saying what to fix, or undefined when it can be saved.
 */
export function validateMenu(menu: MenuContent): string | undefined {
  for (const day of WEEKDAY_KEYS) {
    for (const service of SERVICES) {
      const slot = menu.buffet[day][service];
      if (slot.kind === "closed") continue;
      const where = `${DAY_NAMES[day]}, ${SERVICE_NAMES[service]}`;
      if (!isPrice(slot.amount)) return `${where}: revisá el precio.`;
      if (slot.kind === "flat" && slot.takeoutAmount !== undefined && !isPrice(slot.takeoutAmount)) {
        return `${where}: revisá el precio para llevar.`;
      }
    }
  }

  return (
    checkList("Ramen", menu.ramen, (item) =>
      !isPrice(item.individual) || !isPrice(item.combo) ? "revisá los precios" : undefined,
    ) ??
    checkList("Planchas", menu.planchas, (item) => (isPrice(item.price) ? undefined : "revisá el precio")) ??
    checkBeverages("Bebidas", menu.beverages) ??
    checkBeverages("Bebidas asiáticas", menu.asianBeverages)
  );
}

function checkBeverages(section: string, beverages: readonly Beverage[]): string | undefined {
  return checkList(section, beverages, (beverage) => {
    if (!isPrice(beverage.price)) return "revisá el precio";
    if (!isName(beverage.zh, { optional: true })) return "el nombre en chino es muy largo";
    if (beverage.flavors.length > MENU_MAX_ITEMS) return `puede tener hasta ${MENU_MAX_ITEMS} sabores`;
    for (const flavor of beverage.flavors) {
      if (!isName(flavor.name)) return "a un sabor le falta el nombre, o es muy largo";
      if (!isName(flavor.zh, { optional: true })) {
        return `el nombre en chino de "${flavor.name}" es muy largo`;
      }
      if (
        flavor.image !== undefined &&
        !DRINK_PHOTO_PATHS.has(flavor.image) &&
        !isUploadedPhoto(flavor.image)
      ) {
        return `la foto de "${flavor.name}" no sirve: elegila de la lista o subila de nuevo`;
      }
    }
    return undefined;
  });
}

/** Checks the names and the size of a list, then `check` on each item. */
function checkList<T extends { name: string }>(
  section: string,
  items: readonly T[],
  check: (item: T) => string | undefined,
): string | undefined {
  if (items.length > MENU_MAX_ITEMS) return `${section}: puede tener hasta ${MENU_MAX_ITEMS}.`;
  for (const item of items) {
    if (!isName(item.name)) {
      return `${section}: a uno le falta el nombre, o es de más de ${MENU_NAME_MAX_LENGTH} letras.`;
    }
    const problem = check(item);
    if (problem) return `${section}, "${item.name}": ${problem}.`;
  }
  return undefined;
}

function isPrice(amount: number): boolean {
  return Number.isInteger(amount) && amount > 0 && amount <= MENU_MAX_PRICE;
}

function isName(name: string | undefined, { optional = false } = {}): boolean {
  if (name === undefined) return optional;
  return name.length > 0 && name.length <= MENU_NAME_MAX_LENGTH;
}

/* --------------------------------------------------------------------------
 * The menu as it was in code
 * ------------------------------------------------------------------------ */

const closed: BuffetSlot = { kind: "closed" };
/** Weekday lunch: by the kilo. */
const weekdayLunch: BuffetSlot = { kind: "weight", amount: 25_000 };
/** All you can eat, with take-away by the kilo. */
const allYouCanEat = (amount: number): BuffetSlot => ({
  kind: "flat",
  amount,
  takeoutAmount: 25_000,
});
const photo = (name: string, zh: string, image: string): Flavor => ({
  name,
  zh,
  image,
  outOfStock: false,
});
const named = (name: string): Flavor => ({ name, outOfStock: false });
/** Every imported Asian drink's price. */
const ASIAN_DRINK_PRICE = 7_000;

/**
 * The menu as it was in `src/routes/menu.tsx` until December 2026, shown
 * until the staff save one (see the top of this file). Friday lunch is by the
 * kilo like the other weekdays; Tuesday the restaurant is closed.
 */
export const DEFAULT_MENU: MenuContent = {
  buffet: {
    mon: { lunch: weekdayLunch, dinner: allYouCanEat(28_000) },
    tue: { lunch: closed, dinner: closed },
    wed: { lunch: weekdayLunch, dinner: allYouCanEat(28_000) },
    thu: { lunch: weekdayLunch, dinner: allYouCanEat(28_000) },
    fri: { lunch: weekdayLunch, dinner: allYouCanEat(32_000) },
    sat: { lunch: allYouCanEat(32_000), dinner: allYouCanEat(32_000) },
    sun: { lunch: allYouCanEat(32_000), dinner: allYouCanEat(32_000) },
  },
  ramen: [
    { name: "Salsa de soja", individual: 23_000, combo: 28_000, outOfStock: false },
    { name: "Miso", individual: 23_000, combo: 28_000, outOfStock: false },
    { name: "Verdura", individual: 25_000, combo: 30_000, outOfStock: false },
    { name: "Tomate", individual: 25_000, combo: 30_000, outOfStock: false },
  ],
  planchas: [
    { name: "Melena de León a la plancha", price: 28_000, outOfStock: false },
    { name: "Fideo a la plancha", price: 25_000, outOfStock: false },
    { name: "Hongo enoki a la plancha", price: 28_000, outOfStock: false },
    { name: "Hongo shitake a la plancha", price: 28_000, outOfStock: false },
    { name: "Tofu a la plancha", price: 25_000, outOfStock: false },
  ],
  beverages: [
    {
      name: "Gaseosas y agua",
      zh: "汽水與礦泉水",
      price: 5_000,
      outOfStock: false,
      flavors: [
        photo("Coca-Cola Sabor Original", "可口可樂", "/drinks/coca-cola-original.webp"),
        photo("Coca-Cola Zero", "無糖可口可樂", "/drinks/coca-cola-zero.webp"),
        photo("Sprite Lima-Limón", "雪碧", "/drinks/sprite-lima-limon.webp"),
        photo("Sprite Zero", "無糖雪碧", "/drinks/sprite-zero.webp"),
        photo("Aquarius Manzana", "Aquarius 蘋果", "/drinks/aquarius-manzana.webp"),
        photo("Aquarius Pera", "Aquarius 梨", "/drinks/aquarius-pera.webp"),
        photo("Aquarius Pomelo Cero", "Aquarius 葡萄柚 無糖", "/drinks/aquarius-pomelo-cero.webp"),
        photo("Agua Villavicencio sin gas", "礦泉水", "/drinks/agua-villavicencio-sin-gas.webp"),
        photo("Agua Villavicencio con gas", "氣泡礦泉水", "/drinks/agua-villavicencio-con-gas.webp"),
      ],
    },
    {
      name: "Limonada Jarra de 900mL",
      price: 12_000,
      outOfStock: false,
      flavors: [
        named("Solo Limonada"),
        named("Con Jengibre"),
        named("Con Menta"),
        named("Con Menta y Jengibre"),
      ],
    },
    { name: "Te caliente", price: 12_000, outOfStock: false, flavors: [] },
  ],
  asianBeverages: [
    {
      name: "Tés",
      zh: "茶飲",
      price: ASIAN_DRINK_PRICE,
      outOfStock: false,
      flavors: [
        photo("Te verde", "康師傅 綠茶", "/drinks/te-verde-kang-shifu.webp"),
        photo("Te verde con ciruela", "古道 梅子綠茶", "/drinks/te-verde-ciruela-kudao.webp"),
        photo(
          "Te verde con ciruela verde",
          "康師傅 青梅綠茶",
          "/drinks/te-verde-ciruela-kang-shifu.webp",
        ),
        photo("Te negro con limón", "紅牌 檸檬紅茶", "/drinks/te-negro-limon-rico.webp"),
        photo(
          "Te negro tropical",
          "康師傅 冰紅茶 熱帶風味",
          "/drinks/te-negro-tropical-kang-shifu.webp",
        ),
        photo("Tong Kua (melón de invierno)", "巧口 冬瓜茶", "/drinks/tong-kua-chiao-kuo.webp"),
        photo("Tong Kua (melón de invierno)", "紅牌 冬瓜露", "/drinks/tong-kua-rico.webp"),
      ],
    },
    {
      name: "Jugos",
      zh: "果汁",
      price: ASIAN_DRINK_PRICE,
      outOfStock: false,
      flavors: [
        photo("Mango", "巧口 芒果", "/drinks/mango-chiao-kuo.webp"),
        photo("Guayaba roja de Taiwan", "黑松 紅芭樂", "/drinks/guayaba-hey-song.webp"),
        photo("Durazno", "名屋 水蜜桃汁", "/drinks/durazno-famous-house.webp"),
        photo("Uva", "名屋 葡萄果汁", "/drinks/uva-famous-house.webp"),
        photo("Lichi", "巧口 荔枝", "/drinks/lichi-chiao-kuo.webp"),
        photo("Lichi", "名屋 荔枝汁", "/drinks/lichi-famous-house.webp"),
        photo("Pera con azúcar cande", "康師傅 冰糖雪梨", "/drinks/pera-kang-shifu.webp"),
      ],
    },
    {
      name: "Aloe Vera",
      zh: "蘆薈飲料",
      price: ASIAN_DRINK_PRICE,
      outOfStock: false,
      flavors: [
        photo("Original", "蘆薈 原味", "/drinks/aloe-original-tropical.webp"),
        photo("Frutilla", "蘆薈 草莓", "/drinks/aloe-frutilla-nawon.webp"),
        photo("Mango", "蘆薈 芒果", "/drinks/aloe-mango-nawon.webp"),
        photo("Maracuyá", "蘆薈 百香果", "/drinks/aloe-maracuya-nawon.webp"),
      ],
    },
    {
      name: "OKF Sparkling",
      zh: "OKF 氣泡飲料",
      price: ASIAN_DRINK_PRICE,
      outOfStock: false,
      flavors: [
        photo("Frutilla", "草莓", "/drinks/okf-frutilla.webp"),
        photo("Manzana", "蘋果", "/drinks/okf-manzana.webp"),
        photo("Melón", "哈密瓜", "/drinks/okf-melon.webp"),
        photo("Coco", "椰子", "/drinks/okf-coco.webp"),
        photo("Durazno", "水蜜桃", "/drinks/okf-durazno.webp"),
        photo("Arándano", "藍莓", "/drinks/okf-arandano.webp"),
        photo("Uva", "葡萄", "/drinks/okf-uva.webp"),
      ],
    },
    {
      name: "Paolisu",
      zh: "寶力素",
      price: ASIAN_DRINK_PRICE,
      outOfStock: false,
      flavors: [
        photo("Maracuyá", "百香果", "/drinks/paolisu-maracuya.webp"),
        photo("Uva", "葡萄", "/drinks/paolisu-uva.webp"),
        photo("Lichi", "荔枝", "/drinks/paolisu-lichi.webp"),
      ],
    },
  ],
};

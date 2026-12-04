import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MENU,
  DRINK_PHOTOS,
  MENU_MAX_ITEMS,
  MENU_MAX_PRICE,
  formatAmount,
  normalizeMenu,
  parseAmount,
  sharedPrice,
  validateMenu,
  type MenuContent,
} from "../convex/lib/menu";

/** `DEFAULT_MENU`, changed by `edit`. */
function menuWith(edit: (menu: MenuContent) => void): MenuContent {
  const menu = structuredClone(DEFAULT_MENU);
  edit(menu);
  return menu;
}

describe("prices", () => {
  it("are written with dots between thousands", () => {
    expect(formatAmount(7_000)).toBe("7.000");
    expect(formatAmount(25_000)).toBe("25.000");
    expect(formatAmount(1_250_000)).toBe("1.250.000");
    expect(formatAmount(900)).toBe("900");
  });

  it("are read with or without the dots, or a $", () => {
    expect(parseAmount("25000")).toBe(25_000);
    expect(parseAmount("25.000")).toBe(25_000);
    expect(parseAmount(" $ 1.250.000 ")).toBe(1_250_000);
  });

  it("refuse cents, misplaced dots and anything else", () => {
    for (const text of ["", "25,50", "25.00", "2.5000", "25.000.", "-500", "abc", "1e5"]) {
      expect(parseAmount(text), text).toBeUndefined();
    }
  });

  it("say when every drink of a list costs the same", () => {
    expect(sharedPrice(DEFAULT_MENU.asianBeverages)).toBe(7_000);
    expect(sharedPrice(DEFAULT_MENU.beverages)).toBeUndefined();
    expect(sharedPrice([])).toBeUndefined();
  });
});

describe("the menu as it was in code", () => {
  it("can be saved as it is", () => {
    expect(validateMenu(normalizeMenu(DEFAULT_MENU))).toBeUndefined();
    expect(normalizeMenu(DEFAULT_MENU)).toEqual(DEFAULT_MENU);
  });

  it("closes on Tuesdays, and weighs weekday lunches", () => {
    expect(DEFAULT_MENU.buffet.tue).toEqual({ lunch: { kind: "closed" }, dinner: { kind: "closed" } });
    for (const day of ["mon", "wed", "thu", "fri"] as const) {
      expect(DEFAULT_MENU.buffet[day].lunch).toEqual({ kind: "weight", amount: 25_000 });
    }
    expect(DEFAULT_MENU.buffet.sat.dinner).toEqual({
      kind: "flat",
      amount: 32_000,
      takeoutAmount: 25_000,
    });
  });
});

describe("drink photos", () => {
  it("are the files in /public/drinks, each once", () => {
    const files = readdirSync(new URL("../public/drinks", import.meta.url)).map((f) => `/drinks/${f}`);
    const paths = DRINK_PHOTOS.map((p) => p.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect([...paths].sort()).toEqual([...files].sort());
  });

  it("cover every photo of the menu as it was", () => {
    const paths = new Set(DRINK_PHOTOS.map((p) => p.path));
    for (const beverage of [...DEFAULT_MENU.beverages, ...DEFAULT_MENU.asianBeverages]) {
      for (const flavor of beverage.flavors) {
        if (flavor.image) expect(paths.has(flavor.image), flavor.image).toBe(true);
      }
    }
  });
});

describe("saving the menu", () => {
  it("trims names and drops empty Chinese names and photos", () => {
    const menu = normalizeMenu(
      menuWith((m) => {
        m.ramen[0].name = "  Miso  ";
        m.beverages[0].zh = "  ";
        m.beverages[0].flavors[0] = { name: " Coca ", zh: "", image: "", outOfStock: true };
      }),
    );
    expect(menu.ramen[0].name).toBe("Miso");
    expect(menu.beverages[0].zh).toBeUndefined();
    expect(menu.beverages[0].flavors[0]).toEqual({
      name: "Coca",
      zh: undefined,
      image: undefined,
      outOfStock: true,
    });
  });

  it("refuses a buffet price that isn't whole pesos, or is huge", () => {
    expect(
      validateMenu(menuWith((m) => void (m.buffet.fri.dinner = { kind: "flat", amount: 0 }))),
    ).toBe("Viernes, cena: revisá el precio.");
    expect(
      validateMenu(menuWith((m) => void (m.buffet.mon.lunch = { kind: "weight", amount: 2.5 }))),
    ).toBe("Lunes, almuerzo: revisá el precio.");
    expect(
      validateMenu(
        menuWith(
          (m) =>
            void (m.buffet.sun.lunch = { kind: "flat", amount: 30_000, takeoutAmount: MENU_MAX_PRICE + 1 }),
        ),
      ),
    ).toBe("Domingo, almuerzo: revisá el precio para llevar.");
  });

  it("refuses an item without a name", () => {
    expect(validateMenu(menuWith((m) => void (m.planchas[2].name = "")))).toBe(
      "Planchas: a uno le falta el nombre, o es de más de 80 letras.",
    );
  });

  it("names the item with a bad price", () => {
    expect(validateMenu(menuWith((m) => void (m.ramen[1].combo = -1)))).toBe(
      'Ramen, "Miso": revisá los precios.',
    );
    expect(validateMenu(menuWith((m) => void (m.asianBeverages[0].price = 0)))).toBe(
      'Bebidas asiáticas, "Tés": revisá el precio.',
    );
  });

  it("refuses a flavor without a name, or with a photo not in the list", () => {
    expect(validateMenu(menuWith((m) => void (m.beverages[1].flavors[0].name = "")))).toBe(
      'Bebidas, "Limonada Jarra de 900mL": a un sabor le falta el nombre, o es muy largo.',
    );
    expect(
      validateMenu(menuWith((m) => void (m.beverages[0].flavors[0].image = "https://example.com/x.png"))),
    ).toBe('Bebidas, "Gaseosas y agua": elegí la foto de "Coca-Cola Sabor Original" de la lista.');
  });

  it("caps the lists", () => {
    const many = Array.from({ length: MENU_MAX_ITEMS + 1 }, (_, i) => ({
      name: `Plancha ${i}`,
      price: 1_000,
      outOfStock: false,
    }));
    expect(validateMenu(menuWith((m) => void (m.planchas = many)))).toBe(
      `Planchas: puede tener hasta ${MENU_MAX_ITEMS}.`,
    );
  });

  it("takes empty sections", () => {
    expect(
      validateMenu(
        menuWith((m) => {
          m.ramen = [];
          m.planchas = [];
          m.beverages = [];
          m.asianBeverages = [];
        }),
      ),
    ).toBeUndefined();
  });
});

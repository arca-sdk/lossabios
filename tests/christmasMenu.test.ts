import { describe, expect, it } from "vitest";
import {
  COMBOS,
  MAX_QUANTITY_MESSAGE,
  MAX_QUANTITY_PER_LINE,
  formatLine,
  formatPrice,
  lineName,
  lineNameZh,
  orderTotal,
  STAFF_MAX_QUANTITY_PER_LINE,
  validateLines,
  validateStaffLines,
} from "../convex/lib/christmasMenu";

describe("the menu", () => {
  it("has the three combos and their prices", () => {
    expect(COMBOS.map((c) => [c.id, c.price])).toEqual([
      ["sushi", 75_000],
      ["chino", 250_000],
      ["bombay", 75_000],
    ]);
  });

  it("gives the Taiwanese menu its bubble teas", () => {
    const chino = COMBOS.find((c) => c.id === "chino");
    expect(chino?.summary).toBe("6 platos y 6 bubble teas de regalo.");
    expect(chino?.extras).toEqual(["Incluye 6 bubble teas de regalo."]);
  });

  it("says everything in Chinese too", () => {
    const chinese = /[\u4e00-\u9fff]/;
    for (const combo of COMBOS) {
      expect(combo.zh.name, combo.id).toMatch(chinese);
      expect(combo.zh.serves, combo.id).toMatch(chinese);
      // A line for each of the Spanish ones.
      expect(Boolean(combo.zh.summary), combo.id).toBe(Boolean(combo.summary));
      expect(combo.zh.extras, combo.id).toHaveLength(combo.extras.length);
      for (const section of combo.sections) {
        expect(section.zh.title, section.title).toMatch(chinese);
        expect(section.zh.items.length, section.title).toBeGreaterThan(0);
      }
    }
  });
});

describe("prices", () => {
  it("writes pesos like the flyer", () => {
    expect(formatPrice(75_000)).toBe("$75.000");
    expect(formatPrice(1_250_000)).toBe("$1.250.000");
    expect(formatPrice(500)).toBe("$500");
  });

  it("adds up every row, vegan at the same price", () => {
    expect(
      orderTotal([
        { combo: "sushi", vegan: false, quantity: 2 },
        { combo: "sushi", vegan: true, quantity: 1 },
        { combo: "chino", vegan: true, quantity: 1 },
      ]),
    ).toBe(3 * 75_000 + 250_000);
  });
});

describe("names", () => {
  it("says the version", () => {
    expect(lineName({ combo: "bombay", vegan: false })).toBe("Sabia picada navideña");
    expect(lineName({ combo: "bombay", vegan: true })).toBe(
      "Sabia picada navideña (versión vegana)",
    );
    expect(formatLine({ combo: "chino", vegan: true, quantity: 2 })).toBe(
      "2 × Menú navideño taiwanés (versión vegana)",
    );
  });

  it("says the version in Chinese", () => {
    expect(lineNameZh({ combo: "bombay", vegan: false })).toBe("聖誕歡樂趴拼盤");
    expect(lineNameZh({ combo: "sushi", vegan: true })).toBe("聖誕限定壽司套餐（純素版）");
    expect(lineNameZh({ combo: "pizza" as never, vegan: false })).toBeUndefined();
  });
});

describe("validateLines", () => {
  it("accepts an order", () => {
    expect(
      validateLines([
        { combo: "bombay", vegan: false, quantity: 1 },
        { combo: "chino", vegan: false, quantity: 1 },
      ]),
    ).toBeUndefined();
  });

  it("needs at least one combo", () => {
    expect(validateLines([])).toBe("Elegí al menos un combo.");
  });

  it("refuses bad quantities", () => {
    expect(validateLines([{ combo: "sushi", vegan: false, quantity: 0 }])).toBe(
      "Revisá las cantidades.",
    );
    expect(validateLines([{ combo: "sushi", vegan: false, quantity: 1.5 }])).toBe(
      "Revisá las cantidades.",
    );
    expect(
      validateLines([{ combo: "sushi", vegan: false, quantity: MAX_QUANTITY_PER_LINE + 1 }]),
    ).toBe(MAX_QUANTITY_MESSAGE);
  });

  it("refuses the same row twice and unknown combos", () => {
    expect(
      validateLines([
        { combo: "sushi", vegan: true, quantity: 1 },
        { combo: "sushi", vegan: true, quantity: 2 },
      ]),
    ).toBe("Cada combo y versión puede aparecer una sola vez.");
    expect(validateLines([{ combo: "pizza" as never, vegan: false, quantity: 1 }])).toBe(
      "Elegí los combos de la lista.",
    );
    // No longer on the menu.
    expect(validateLines([{ combo: "cartagena" as never, vegan: false, quantity: 1 }])).toBe(
      "Elegí los combos de la lista.",
    );
  });
});

describe("validateStaffLines", () => {
  it("takes bigger orders than the page, up to its own cap", () => {
    const line = (quantity: number) => [{ combo: "chino" as const, vegan: false, quantity }];
    expect(validateStaffLines(line(MAX_QUANTITY_PER_LINE + 1))).toBeUndefined();
    expect(validateStaffLines(line(STAFF_MAX_QUANTITY_PER_LINE))).toBeUndefined();
    expect(validateStaffLines(line(STAFF_MAX_QUANTITY_PER_LINE + 1))).toBe(
      "Hasta 100 de cada combo y versión.",
    );
  });

  it("checks the rest like the page", () => {
    expect(validateStaffLines([])).toBe("Elegí al menos un combo.");
    expect(validateStaffLines([{ combo: "sushi", vegan: false, quantity: 0 }])).toBe(
      "Revisá las cantidades.",
    );
  });
});

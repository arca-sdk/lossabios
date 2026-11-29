import { describe, expect, it } from "vitest";
import {
  COMBOS,
  MAX_QUANTITY_MESSAGE,
  MAX_QUANTITY_PER_LINE,
  formatLine,
  formatPrice,
  lineName,
  orderTotal,
  validateLines,
} from "../convex/lib/christmasMenu";

describe("the menu", () => {
  it("has the flyer's four combos and prices", () => {
    expect(COMBOS.map((c) => [c.id, c.price])).toEqual([
      ["sushi", 75_000],
      ["chino", 250_000],
      ["bombay", 75_000],
      ["cartagena", 75_000],
    ]);
    expect(COMBOS.filter((c) => c.dessertChoice).map((c) => c.id)).toEqual(["chino"]);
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
        { combo: "chino", vegan: true, quantity: 1, dessert: "frutas" },
      ]),
    ).toBe(3 * 75_000 + 250_000);
  });
});

describe("names", () => {
  it("says the version and the dessert", () => {
    expect(lineName({ combo: "bombay", vegan: false })).toBe("Picada Bombay navideña");
    expect(lineName({ combo: "bombay", vegan: true })).toBe(
      "Picada Bombay navideña (versión vegana)",
    );
    expect(formatLine({ combo: "chino", vegan: true, quantity: 2, dessert: "gelatina" })).toBe(
      "2 × Menú navideño chino (versión vegana, postre: gelatina de hierbas orientales)",
    );
  });
});

describe("validateLines", () => {
  it("accepts an order", () => {
    expect(
      validateLines([
        { combo: "cartagena", vegan: false, quantity: 1 },
        { combo: "chino", vegan: false, quantity: 1, dessert: "gelatina" },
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
  });

  it("needs the Chinese menu's dessert, and only there", () => {
    expect(validateLines([{ combo: "chino", vegan: false, quantity: 1 }])).toBe(
      "Elegí el postre del menú chino.",
    );
    expect(
      validateLines([{ combo: "chino", vegan: false, quantity: 1, dessert: "helado" as never }]),
    ).toBe("Elegí el postre del menú chino.");
    expect(
      validateLines([{ combo: "sushi", vegan: false, quantity: 1, dessert: "frutas" }]),
    ).toBe("Solo el menú chino tiene postre a elección.");
  });
});

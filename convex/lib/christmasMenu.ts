/**
 * The Christmas take-away menu (/navidad): the three combos of 2026,
 * their prices, and the rules for what an order may contain. Shared by the
 * page and the Convex backend, so both price and validate an order the same
 * way. Keep this file free of React and of Convex server imports: it is
 * bundled into the browser and into Convex.
 */

export type ComboId = "sushi" | "chino" | "bombay";

export type Combo = {
  id: ComboId;
  name: string;
  /** Who it feeds, as the flyer says it. */
  serves: string;
  /** Pesos, final price. Every combo has a vegan version at the same price. */
  price: number;
  /** One line under the name: "10 variedades, 50 piezas de sushi." */
  summary?: string;
  sections: Array<{ title: string; items: string[] }>;
  /** Closing lines: what comes with it. */
  extras: string[];
};

export const COMBOS: readonly Combo[] = [
  {
    id: "sushi",
    name: "Menú navideño de sushi",
    serves: "Ideal para 5 personas · para compartir entre 8",
    price: 75_000,
    summary: "10 variedades, 50 piezas de sushi (5 de cada una).",
    sections: [
      { title: "Sushi", items: ["De tofu frito", "Sushi frito", "Maki sushi"] },
      { title: "Nigiri", items: ["De palta", "De tomate marinado"] },
      { title: "Gunkan", items: ["De champiñones", "De choclo"] },
      { title: "Uramaki", items: ["De mango", "De sésamo", "De pepino"] },
    ],
    extras: ["Incluye jengibre encurtido, nabo amarillo encurtido, wasabi y salsa teriyaki."],
  },
  {
    id: "chino",
    name: "Menú navideño chino",
    serves: "Para compartir entre 6 personas",
    price: 250_000,
    summary: "6 platos y 6 bubble teas.",
    sections: [
      {
        title: "Entradas frías",
        items: [
          "Ensalada de algas coral",
          "Dogan glaseado",
          "Hongos shiitake y gírgolas",
          "Queso en hebras",
          "Konnyaku",
        ],
      },
      {
        title: "Sopa espesa de vegetales",
        items: ["Carne de soja", "Verduras y cilantro"],
      },
      { title: "BBQ vegetariano", items: ["Bife vegetariano", "Brochettes"] },
      {
        title: "Mix de 5 hongos a los 3 aromas",
        items: ["Hongos enoki", "Seta de cardo", "Gírgolas", "Hongos shiitake", "Champiñones"],
      },
      {
        title: "Sopa Bak Kut Teh",
        items: [
          "Cordero vegetal",
          "Albóndigas vegetarianas",
          "Hongos shiitake",
          "Seta de cardo",
          "Nabo",
        ],
      },
      { title: "Pasteles salados orientales", items: ["Pastel de alga", "Pastel de taro"] },
    ],
    extras: ["Incluye 6 bubble teas."],
  },
  {
    id: "bombay",
    // The id is from its first name, "Picada Bombay navideña": orders are
    // saved with it.
    name: "Sabia picada navideña",
    serves: "Ideal para 3 personas · para compartir entre 6",
    price: 75_000,
    sections: [
      {
        title: "Selección de quesos",
        items: [
          "Quesito a´Manger de pimentón negro y perejil",
          "Queso burrata",
          "Trufas a´Manger de Gruyere y pistacho",
        ],
      },
      {
        title: "Entradas gourmet",
        items: [
          "Ajíes con Roquefort",
          "Peras con Roquefort y nueces",
          "Champiñones rellenos",
        ],
      },
      {
        title: "Delicias vegetales",
        items: ["Tomates secos en oliva", "Olivas negras maceradas", "Papines al horno"],
      },
      { title: "Mix de frutos secos", items: ["Mix de almendras y castañas de cajú"] },
    ],
    extras: ["De regalo, una porción de pan focaccia."],
  },
];

/** One row of an order: how many of a combo, in which version. */
export type OrderLine = {
  combo: ComboId;
  vegan: boolean;
  quantity: number;
};

/**
 * Per row. Bigger orders need a conversation with the kitchen, and it keeps
 * nonsense values out of the database.
 */
export const MAX_QUANTITY_PER_LINE = 10;
export const MAX_QUANTITY_MESSAGE = `Para pedir más de ${MAX_QUANTITY_PER_LINE} iguales, escribinos por WhatsApp.`;

export function findCombo(id: string): Combo | undefined {
  return COMBOS.find((combo) => combo.id === id);
}

/** "Sabia picada navideña" or "Sabia picada navideña (versión vegana)", for lists. */
export function lineName(line: Pick<OrderLine, "combo" | "vegan">): string {
  const name = findCombo(line.combo)?.name ?? line.combo;
  return line.vegan ? `${name} (versión vegana)` : name;
}

/** "2 × Sabia picada navideña (versión vegana)". */
export function formatLine(line: OrderLine): string {
  return `${line.quantity} × ${lineName(line)}`;
}

export function orderTotal(lines: readonly OrderLine[]): number {
  return lines.reduce((sum, line) => sum + (findCombo(line.combo)?.price ?? 0) * line.quantity, 0);
}

/** `75000` → `$75.000`, the way the flyer writes prices. */
export function formatPrice(pesos: number): string {
  const digits = String(Math.round(pesos)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `$${digits}`;
}

/**
 * Checks what the customer picked. Returns a Spanish message for the
 * customer, or undefined when the order can be taken as is.
 */
export function validateLines(lines: readonly OrderLine[]): string | undefined {
  if (lines.length === 0) return "Elegí al menos un combo.";
  const seen = new Set<string>();
  for (const line of lines) {
    if (!findCombo(line.combo)) return "Elegí los combos de la lista.";
    const key = `${line.combo}:${line.vegan}`;
    if (seen.has(key)) return "Cada combo y versión puede aparecer una sola vez.";
    seen.add(key);
    if (!Number.isInteger(line.quantity) || line.quantity < 1) {
      return "Revisá las cantidades.";
    }
    if (line.quantity > MAX_QUANTITY_PER_LINE) return MAX_QUANTITY_MESSAGE;
  }
  return undefined;
}

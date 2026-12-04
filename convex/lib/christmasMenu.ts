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
  sections: Array<{
    title: string;
    items: string[];
    /** The same section on the Chinese flyer. Its list is its own: not item by item. */
    zh: { title: string; items: string[] };
  }>;
  /** Closing lines: what comes with it. */
  extras: string[];
  /**
   * The Chinese flyer's wording (Traditional Chinese), which /navidad shows
   * to Chinese readers in place of the Spanish.
   */
  zh: { name: string; serves: string; summary?: string; extras: string[] };
};

export const COMBOS: readonly Combo[] = [
  {
    id: "sushi",
    name: "Menú navideño de sushi",
    serves: "Ideal para 5 personas · para compartir entre 8",
    price: 75_000,
    summary: "10 variedades, 50 piezas de sushi (5 de cada una).",
    sections: [
      {
        title: "Sushi",
        items: ["De tofu frito", "Sushi frito", "Maki sushi"],
        zh: { title: "壽司", items: ["豆皮壽司", "炸壽司", "海苔卷壽司"] },
      },
      {
        title: "Nigiri",
        items: ["De palta", "De tomate marinado"],
        zh: { title: "握壽司", items: ["酪梨握壽司", "醃番茄握壽司"] },
      },
      {
        title: "Gunkan",
        items: ["De champiñones", "De choclo"],
        zh: { title: "軍艦", items: ["蘑菇軍艦", "玉米軍艦"] },
      },
      {
        title: "Uramaki",
        items: ["De mango", "De sésamo", "De pepino"],
        zh: { title: "花捲", items: ["芒果花捲", "芝麻花捲", "小黃瓜花捲"] },
      },
    ],
    extras: ["Incluye jengibre encurtido, nabo amarillo encurtido, wasabi y salsa teriyaki."],
    zh: {
      name: "聖誕限定壽司套餐",
      serves: "5 人享用／8 人分享",
      summary: "10 種口味，共 50 顆壽司（每種五顆）",
      extras: ["附贈：醋薑、黃蘿蔔、山葵醬及照燒醬"],
    },
  },
  {
    id: "chino",
    // The id is from its first name, "Menú navideño chino": orders are saved
    // with it.
    name: "Menú navideño taiwanés",
    serves: "Para compartir entre 6 personas",
    price: 250_000,
    summary: "6 platos y 6 bubble teas de regalo.",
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
        zh: {
          title: "冷盤（5 種）",
          items: ["珊瑚草", "蜜豆乾", "香菇／鮑魚菇", "起司絲", "素魷魚"],
        },
      },
      {
        title: "Sopa espesa de vegetales",
        items: ["Carne de soja", "Verduras y cilantro"],
        zh: { title: "素肉羹", items: ["素肉羹", "附贈香菜"] },
      },
      {
        title: "BBQ vegetariano",
        items: ["Bife vegetariano", "Brochettes"],
        zh: { title: "素烤雙拼", items: ["素牛排", "燕麥串"] },
      },
      {
        title: "Mix de 5 hongos a los 3 aromas",
        items: ["Hongos enoki", "Seta de cardo", "Gírgolas", "Hongos shiitake", "Champiñones"],
        zh: { title: "三杯五菇", items: ["金針菇", "杏鮑菇", "鮑魚菇", "香菇", "白菇"] },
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
        zh: { title: "素肉骨茶湯", items: ["素羊肉", "貢丸", "香菇", "素鰻魚", "白蘿蔔"] },
      },
      {
        title: "Pasteles salados orientales",
        items: ["Pastel de alga", "Pastel de taro"],
        zh: { title: "糕類", items: ["紫菜糕", "芋頭糕"] },
      },
    ],
    extras: ["Incluye 6 bubble teas de regalo."],
    zh: {
      name: "聖誕限定台式套餐",
      serves: "6 人享用",
      summary: "六道菜＋六罐珍珠奶茶",
      extras: ["含六罐珍珠奶茶"],
    },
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
        zh: {
          title: "乳酪精選",
          items: ["香料奶油乳酪", "布拉塔芝士（Burrata）", "格魯耶爾起司開心果球"],
        },
      },
      {
        title: "Entradas gourmet",
        items: [
          "Ajíes con Roquefort",
          "Peras con Roquefort y nueces",
          "Champiñones rellenos",
        ],
        zh: {
          title: "精緻開胃小點",
          // The Chinese flyer lists a fourth one, the Caprese skewers.
          items: ["藍紋起司鑲甜椒", "西洋梨佐藍紋起司＆核桃", "蘑菇鑲餡", "Caprese 沙拉串"],
        },
      },
      {
        title: "Delicias vegetales",
        items: ["Tomates secos en oliva", "Olivas negras maceradas", "Papines al horno"],
        zh: { title: "風味蔬食", items: ["香料醃漬番茄乾", "醃製黑橄欖", "香烤小土豆"] },
      },
      {
        title: "Mix de frutos secos",
        items: ["Mix de almendras y castañas de cajú"],
        zh: { title: "堅果雙拼", items: ["杏仁與腰果雙拼"] },
      },
    ],
    extras: ["De regalo, una porción de pan focaccia."],
    zh: {
      name: "聖誕歡樂趴拼盤",
      serves: "3 人正餐／6 人分享",
      extras: ["附贈：一份佛卡夏麵包"],
    },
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

/**
 * Per row of an order the staff add in /admin: the big ones come over
 * WhatsApp, after talking to the kitchen. Still a cap, against typos.
 */
export const STAFF_MAX_QUANTITY_PER_LINE = 100;

export function findCombo(id: string): Combo | undefined {
  return COMBOS.find((combo) => combo.id === id);
}

/** "Sabia picada navideña" or "Sabia picada navideña (versión vegana)", for lists. */
export function lineName(line: Pick<OrderLine, "combo" | "vegan">): string {
  const name = findCombo(line.combo)?.name ?? line.combo;
  return line.vegan ? `${name} (versión vegana)` : name;
}

/** The same in Chinese: "聖誕歡樂趴拼盤" or "聖誕歡樂趴拼盤（純素版）". */
export function lineNameZh(line: Pick<OrderLine, "combo" | "vegan">): string | undefined {
  const name = findCombo(line.combo)?.zh.name;
  if (!name) return undefined;
  return line.vegan ? `${name}（純素版）` : name;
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
  return checkLines(lines, MAX_QUANTITY_PER_LINE, MAX_QUANTITY_MESSAGE);
}

/** The same for an order the staff add (`christmasOrders.add`). */
export function validateStaffLines(lines: readonly OrderLine[]): string | undefined {
  return checkLines(
    lines,
    STAFF_MAX_QUANTITY_PER_LINE,
    `Hasta ${STAFF_MAX_QUANTITY_PER_LINE} de cada combo y versión.`,
  );
}

function checkLines(
  lines: readonly OrderLine[],
  maxPerLine: number,
  tooMany: string,
): string | undefined {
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
    if (line.quantity > maxPerLine) return tooMany;
  }
  return undefined;
}

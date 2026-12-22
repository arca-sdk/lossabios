import { v, type Infer } from "convex/values";

// Stable values across both languages. Sources identify invitations, never an order or a person.
export const sources = {
  direct: "Enlace directo",
  menu: "Menú",
  navidad: "Menú navideño",
  pedido: "Pedido navideño",
  mesa: "QR del salón",
  instagram: "Instagram",
};
export const services = {
  pickup: ["Retiro en el local", "到店自取"],
  delivery: ["Envío a domicilio", "外送到府"],
  both: ["Usaría las dos opciones", "兩種都會用"],
  neither: ["Ninguna por ahora", "目前都不需要"],
};
export const frequencies = {
  weekly: ["Una vez por semana o más", "每週至少一次"],
  monthly: ["Dos o tres veces al mes", "每月兩到三次"],
  once: ["Una vez al mes", "每月一次"],
  special: ["Solo en ocasiones especiales", "只在特殊場合"],
  unsure: ["Todavía no sé", "還不確定"],
};
export const categories = {
  variety: ["Más variedad", "更多菜色"],
  desserts: ["Más postres", "更多甜點"],
  vegan: ["Más opciones veganas", "更多純素選擇"],
  dishes: ["Nuevos platos", "新菜推薦"],
  ordering: ["Pedidos y envíos", "訂餐與外送"],
  hours: ["Horarios", "營業時間"],
  other: ["Otra idea", "其他建議"],
};
export const statuses = { new: "Nueva", reviewed: "Revisada", implemented: "Implementada" };
export const COMMENT_LIMIT = 700;
export const AREA_LIMIT = 60;
export const DISH_LIMIT = 120;

export function keys<T extends object>(values: T) {
  return Object.keys(values) as (keyof T & string)[];
}
function choices<T extends object>(values: T) {
  return v.union(...keys(values).map((key) => v.literal(key)));
}

export const statusValidator = choices(statuses);
export const feedbackFields = {
  source: choices(sources),
  service: v.optional(choices(services)),
  frequency: v.optional(choices(frequencies)),
  area: v.optional(v.string()),
  dishes: v.optional(v.string()),
  budget: v.optional(v.number()),
  categories: v.array(choices(categories)),
  comment: v.optional(v.string()),
};
const answer = v.object(feedbackFields);
export type Answer = Infer<typeof answer>;

export function parseSource(value: unknown): Answer["source"] {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(sources, value)
    ? (value as Answer["source"])
    : "direct";
}

export function normalizeAnswer(input: Answer): Answer | null {
  const { service, frequency, budget, categories: selected } = input;
  const comment = input.comment?.trim() || undefined;
  const area = input.area?.trim().replace(/\s+/g, " ") || undefined;
  const dishes = input.dishes?.trim() || undefined;
  if (
    (comment && comment.length > COMMENT_LIMIT) ||
    (area && area.length > AREA_LIMIT) ||
    (dishes && dishes.length > DISH_LIMIT) ||
    (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 1 || budget > 9999999)) ||
    selected.length > keys(categories).length ||
    new Set(selected).size !== selected.length ||
    (!service && !comment && !selected.length) ||
    (service && selected.length) ||
    ((!service || service === "neither") && (frequency || dishes || budget)) ||
    (area && service !== "delivery" && service !== "both")
  )
    return null;

  return { ...input, comment, area, dishes };
}

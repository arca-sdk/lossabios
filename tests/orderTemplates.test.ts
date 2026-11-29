import { describe, expect, it } from "vitest";
import { COMBOS, MAX_QUANTITY_PER_LINE, type OrderLine } from "../convex/lib/christmasMenu";
import { isCancelToken } from "../convex/lib/cancelLink";
import {
  MAX_BODY_LENGTH,
  ORDER_BUTTON_EXAMPLE,
  ORDER_BUTTON_URL,
  ORDER_LINK_BASE,
  ORDER_TEMPLATES,
  fillTemplate,
  orderMessage,
  orderTemplate,
  orderTemplateComponents,
} from "../convex/lib/orderTemplates";
import { NAME_MAX_LENGTH, NOTES_MAX_LENGTH } from "../convex/lib/reservationRules";

/** The biggest order there can be: every row, as many as allowed. */
const BIGGEST: OrderLine[] = COMBOS.flatMap((combo) =>
  [false, true].map((vegan) => ({
    combo: combo.id,
    vegan,
    quantity: MAX_QUANTITY_PER_LINE,
    ...(combo.dessertChoice ? { dessert: "gelatina" as const } : {}),
  })),
);

const order = {
  name: "  María \n González ",
  lines: [
    { combo: "sushi", vegan: false, quantity: 1 },
    { combo: "chino", vegan: true, quantity: 2, dessert: "frutas" },
  ] as OrderLine[],
  total: 575_000,
  pickup: { kind: "coordinate" } as const,
};

describe("order templates", () => {
  it("are four: received and confirmed, without and with notes", () => {
    expect(ORDER_TEMPLATES.map((t) => t.name)).toEqual([
      "pedido_navidad_recibido",
      "pedido_navidad_recibido_notas",
      "pedido_navidad_confirmado",
      "pedido_navidad_confirmado_notas",
    ]);
  });

  it("have their variables in order and matching samples", () => {
    for (const t of ORDER_TEMPLATES) {
      const variables = t.withNotes
        ? ["{{1}}", "{{2}}", "{{3}}", "{{4}}", "{{5}}"]
        : ["{{1}}", "{{2}}", "{{3}}", "{{4}}"];
      expect(t.body.match(/\{\{\d+\}\}/g)).toEqual(variables);
      expect(t.example).toHaveLength(variables.length);
      // Meta rejects templates that start or end with a variable.
      expect(t.body.trim()).not.toMatch(/^\{\{|\}\}$/);
    }
  });

  it("repeat the notes under the order's details", () => {
    for (const kind of ["received", "confirmed"] as const) {
      expect(orderTemplate(kind, true).body).toBe(
        orderTemplate(kind, false).body.replace("Retiro: {{4}}", "Retiro: {{4}}\nNotas: {{5}}"),
      );
    }
  });

  it("never show the order's number or anything like a code", () => {
    for (const t of ORDER_TEMPLATES) expect(t.body).not.toMatch(/#|c[oó]digo|🔑/i);
  });

  it("submit a static header, the body with samples and the order's button", () => {
    for (const t of ORDER_TEMPLATES) {
      expect(orderTemplateComponents(t)).toEqual([
        { type: "HEADER", format: "TEXT", text: t.header },
        { type: "BODY", text: t.body, example: { body_text: [t.example] } },
        {
          type: "BUTTONS",
          buttons: [
            {
              type: "URL",
              text: "Ver pedido",
              url: "https://lossabios.com.ar/navidad/pedido/{{1}}",
              example: [ORDER_BUTTON_EXAMPLE],
            },
          ],
        },
      ]);
    }
  });

  it("link the button to the order's page, with the token at the end", () => {
    // Meta only allows the button's variable at the end of the URL.
    expect(ORDER_BUTTON_URL).toBe(`${ORDER_LINK_BASE}{{1}}`);
    expect(isCancelToken(ORDER_BUTTON_EXAMPLE.slice(ORDER_LINK_BASE.length))).toBe(true);
  });
});

describe("orderMessage", () => {
  it("fills in the order on one line, without notes", () => {
    const { template, parameters } = orderMessage("received", order);
    expect(template.name).toBe("pedido_navidad_recibido");
    expect(parameters).toEqual([
      "María González",
      "1 × Menú navideño de sushi, 2 × Menú navideño chino (versión vegana, postre: ensalada de frutas)",
      "$575.000",
      "a coordinar por WhatsApp",
    ]);
  });

  it("repeats the notes, flattened, in the notes template", () => {
    const { template, parameters } = orderMessage("confirmed", {
      ...order,
      notes: "Sin cilantro\n\nUno con ensalada de frutas",
    });
    expect(template.name).toBe("pedido_navidad_confirmado_notas");
    expect(parameters[4]).toBe("Sin cilantro · Uno con ensalada de frutas");
    for (const parameter of parameters) expect(parameter).not.toMatch(/[\n\t]| {5,}/);
  });

  it("ignores notes that are only spaces", () => {
    expect(orderMessage("received", { ...order, notes: "  \n " }).template.withNotes).toBe(false);
  });

  it("fits WhatsApp's limit with the biggest order and the longest notes", () => {
    for (const kind of ["received", "confirmed"] as const) {
      const { template, parameters } = orderMessage(kind, {
        name: "N".repeat(NAME_MAX_LENGTH),
        lines: BIGGEST,
        total: 9_999_999,
        pickup: { kind: "scheduled", date: "2026-12-23", time: "22:30" },
        notes: "x".repeat(NOTES_MAX_LENGTH),
      });
      expect(fillTemplate(template.body, parameters).length).toBeLessThanOrEqual(MAX_BODY_LENGTH);
      // Cut short, but still there.
      if (template.withNotes) expect(parameters[4]).toMatch(/^x+…$/);
    }
  });

  it("keeps short notes whole", () => {
    const { parameters } = orderMessage("confirmed", { ...order, notes: "x".repeat(NOTES_MAX_LENGTH) });
    expect(parameters[4]).toBe("x".repeat(NOTES_MAX_LENGTH));
  });
});

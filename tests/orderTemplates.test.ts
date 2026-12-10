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
  })),
);

const order = {
  name: "  María \n González ",
  lines: [
    { combo: "sushi", vegan: false, quantity: 1 },
    { combo: "chino", vegan: true, quantity: 2 },
  ] as OrderLine[],
  total: 575_000,
  pickup: { date: "2026-12-24", time: "13:00" },
};

describe("order templates", () => {
  it("are two: the confirmation, without and with notes", () => {
    expect(ORDER_TEMPLATES.map((t) => t.name)).toEqual([
      "pedido_navidad_confirmado",
      "pedido_navidad_confirmado_notas",
    ]);
  });

  it("keep the text Meta was sent, which can't change under the same name", () => {
    expect(orderTemplate(false).header).toBe("Pedido confirmado");
    expect(orderTemplate(false).body).toBe(
      [
        "Hola {{1}}, tu pedido navideño en Los Sabios está confirmado. ¡Gracias!",
        "",
        "Pedido: {{2}}",
        "Total: {{3}}",
        "Retiro: {{4}}",
        "",
        "Lo retirás en Av. Corrientes 3733, CABA. Para coordinar el retiro o cambiar algo, respondé a este mensaje.",
      ].join("\n"),
    );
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
    expect(orderTemplate(true).body).toBe(
      orderTemplate(false).body.replace("Retiro: {{4}}", "Retiro: {{4}}\nNotas: {{5}}"),
    );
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
    const { template, parameters } = orderMessage(order);
    expect(template.name).toBe("pedido_navidad_confirmado");
    expect(parameters).toEqual([
      "María González",
      "1 × Menú navideño de sushi, 2 × Menú navideño taiwanés (versión vegana)",
      "$575.000",
      "jueves 24/12/2026 a las 13:00 hs",
    ]);
  });

  it("repeats the notes, flattened, in the notes template", () => {
    const { template, parameters } = orderMessage({
      ...order,
      notes: "Sin cilantro\n\nLo retira Juan",
    });
    expect(template.name).toBe("pedido_navidad_confirmado_notas");
    expect(parameters[4]).toBe("Sin cilantro · Lo retira Juan");
    for (const parameter of parameters) expect(parameter).not.toMatch(/[\n\t]| {5,}/);
  });

  it("ignores notes that are only spaces", () => {
    expect(orderMessage({ ...order, notes: "  \n " }).template.withNotes).toBe(false);
  });

  it("fits WhatsApp's limit with the biggest order and the longest notes", () => {
    const { template, parameters } = orderMessage({
      name: "N".repeat(NAME_MAX_LENGTH),
      lines: BIGGEST,
      total: 9_999_999,
      pickup: { date: "2026-12-24", time: "16:30" },
      notes: "x".repeat(NOTES_MAX_LENGTH),
    });
    expect(fillTemplate(template.body, parameters).length).toBeLessThanOrEqual(MAX_BODY_LENGTH);
    expect(template.withNotes).toBe(true);
  });

  it("keeps short notes whole", () => {
    const { parameters } = orderMessage({ ...order, notes: "x".repeat(NOTES_MAX_LENGTH) });
    expect(parameters[4]).toBe("x".repeat(NOTES_MAX_LENGTH));
  });
});

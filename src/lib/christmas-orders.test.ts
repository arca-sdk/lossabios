import { describe, expect, it } from "vitest";
import {
  groupByPickup,
  kitchenTotals,
  orderChatMessage,
  orderStage,
  paymentLabel,
  transferConfirmedMessage,
  typedOrderMessage,
} from "./christmas-orders";

const order = {
  name: "María",
  lines: [
    { combo: "sushi" as const, vegan: false, quantity: 1 },
    { combo: "bombay" as const, vegan: true, quantity: 1 },
  ],
  total: 150_000,
  pickup: { kind: "scheduled" as const, date: "2026-12-24", time: "20:00" },
  paymentMethod: "transfer" as const,
  paymentStatus: "unpaid" as const,
};

describe("orderChatMessage", () => {
  it("asks for the transfer, saying the order", () => {
    expect(orderChatMessage(order)).toBe(
      "¡Hola! Hice un pedido navideño a nombre de María: 1 × Menú navideño de sushi, 1 × Picada Bombay navideña (versión vegana). Total: $150.000. Quiero coordinar la transferencia. Lo retiro el jueves 24/12/2026 a las 20:00 hs.",
    );
  });

  it("asks for the day when it's still to agree", () => {
    const coordinate = { ...order, pickup: { kind: "coordinate" as const } };
    expect(orderChatMessage(coordinate)).toMatch(
      /Quiero coordinar la transferencia y el día de retiro\.$/,
    );
    expect(
      orderChatMessage({ ...coordinate, paymentMethod: "mercadopago", paymentStatus: "paid" }),
    ).toMatch(/Quiero coordinar el día de retiro\.$/);
  });

  it("only has a question once it's paid and scheduled", () => {
    expect(orderChatMessage({ ...order, paymentStatus: "paid" })).toMatch(/Tengo una consulta\.$/);
  });
});

describe("typedOrderMessage", () => {
  it("repeats what was typed", () => {
    expect(typedOrderMessage(order.lines, { kind: "coordinate" }, "La página falló.")).toBe(
      "¡Hola! Quería hacer un pedido navideño: 1 × Menú navideño de sushi, 1 × Picada Bombay navideña (versión vegana). Retiro: a coordinar por WhatsApp. La página falló.",
    );
    expect(typedOrderMessage([], null, "La página falló.")).toBe(
      "¡Hola! Quería hacer un pedido navideño. La página falló.",
    );
  });
});

describe("paymentLabel", () => {
  it("names the way it was paid", () => {
    expect(paymentLabel("transfer", "paid")).toBe("Transferencia recibida");
    expect(paymentLabel("mercadopago", "paid")).toBe("Pagado con Mercado Pago");
    expect(paymentLabel("transfer", "unpaid")).toBe("Falta la transferencia");
  });
});

describe("orderStage", () => {
  it("leaves unfinished checkouts out of what to prepare", () => {
    expect(orderStage({ status: "active", paymentMethod: "transfer", paymentStatus: "unpaid" })).toBe(
      "active",
    );
    expect(
      orderStage({ status: "active", paymentMethod: "mercadopago", paymentStatus: "unpaid" }),
    ).toBe("checkout");
    expect(
      orderStage({ status: "active", paymentMethod: "mercadopago", paymentStatus: "rejected" }),
    ).toBe("checkout");
    expect(
      orderStage({ status: "active", paymentMethod: "mercadopago", paymentStatus: "in_process" }),
    ).toBe("active");
    expect(
      orderStage({ status: "cancelled", paymentMethod: "mercadopago", paymentStatus: "paid" }),
    ).toBe("cancelled");
  });
});

describe("groupByPickup", () => {
  it("puts the days to agree first, then each day by time", () => {
    const at = (number: number, date: string | null, time = "") => ({
      number,
      pickup: date
        ? { kind: "scheduled" as const, date, time }
        : { kind: "coordinate" as const },
    });
    const groups = groupByPickup([
      at(1, "2026-12-24", "20:00"),
      at(2, null),
      at(3, "2026-12-23", "12:00"),
      at(4, "2026-12-24", "11:30"),
    ]);
    expect(groups.map((g) => [g.date, g.orders.map((o) => o.number)])).toEqual([
      [null, [2]],
      ["2026-12-23", [3]],
      ["2026-12-24", [4, 1]],
    ]);
  });
});

describe("kitchenTotals", () => {
  it("adds up each combo, version and dessert in menu order", () => {
    expect(
      kitchenTotals([
        {
          lines: [
            { combo: "bombay", vegan: false, quantity: 1 },
            { combo: "chino", vegan: false, quantity: 1, dessert: "gelatina" },
          ],
        },
        {
          lines: [
            { combo: "chino", vegan: false, quantity: 2, dessert: "gelatina" },
            { combo: "sushi", vegan: true, quantity: 1 },
            { combo: "bombay", vegan: false, quantity: 2 },
          ],
        },
      ]),
    ).toEqual([
      { name: "Menú navideño de sushi (versión vegana)", quantity: 1 },
      { name: "Menú navideño chino (postre: gelatina de hierbas orientales)", quantity: 3 },
      { name: "Picada Bombay navideña", quantity: 3 },
    ]);
  });
});

describe("transferConfirmedMessage", () => {
  it("confirms the order and the pickup, by first name", () => {
    expect(
      transferConfirmedMessage({
        name: " María  González ",
        pickup: { kind: "scheduled", date: "2026-12-24", time: "20:00" },
      }),
    ).toBe(
      "¡Hola María! Recibimos tu transferencia: tu pedido navideño está confirmado. Te esperamos el jueves 24/12/2026 a las 20:00 hs en Av. Corrientes 3733. ¡Gracias!",
    );
  });

  it("asks for the day when it's still to agree", () => {
    expect(transferConfirmedMessage({ name: "Juan", pickup: { kind: "coordinate" } })).toMatch(
      /^¡Hola Juan! Recibimos tu transferencia: tu pedido navideño está confirmado\. ¿Qué día querés retirarlo\?/,
    );
  });
});

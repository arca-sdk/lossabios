import { describe, expect, it } from "vitest";
import {
  groupByPickup,
  kitchenTotals,
  orderChatMessage,
  orderStage,
  paymentLabel,
  paymentLinkMessage,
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
  pickup: { date: "2026-12-24", time: "13:00" },
  paymentMethod: "transfer" as const,
  paymentStatus: "unpaid" as const,
};

describe("orderChatMessage", () => {
  it("asks for the transfer, saying the order", () => {
    expect(orderChatMessage(order)).toBe(
      "¡Hola! Hice un pedido navideño a nombre de María: 1 × Menú navideño de sushi, 1 × Sabia picada navideña (versión vegana). Total: $150.000. Quiero coordinar la transferencia. Lo retiro el jueves 24/12/2026 a las 13:00 hs.",
    );
  });

  it("only has a question when no transfer is due", () => {
    expect(orderChatMessage({ ...order, paymentStatus: "paid" })).toMatch(/Tengo una consulta\.$/);
    expect(orderChatMessage({ ...order, paymentMethod: "mercadopago" })).toMatch(
      /Tengo una consulta\.$/,
    );
  });
});

describe("typedOrderMessage", () => {
  it("repeats what was typed", () => {
    expect(typedOrderMessage(order.lines, order.pickup, "La página falló.")).toBe(
      "¡Hola! Quería hacer un pedido navideño: 1 × Menú navideño de sushi, 1 × Sabia picada navideña (versión vegana). Retiro: jueves 24/12/2026 a las 13:00 hs. La página falló.",
    );
    expect(typedOrderMessage(order.lines, null, "La página falló.")).toBe(
      "¡Hola! Quería hacer un pedido navideño: 1 × Menú navideño de sushi, 1 × Sabia picada navideña (versión vegana). La página falló.",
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
  it("puts the days in order, and each day by time and then number", () => {
    const at = (number: number, date: string, time: string) => ({
      number,
      pickup: { date, time },
    });
    const groups = groupByPickup([
      at(1, "2026-12-24", "16:00"),
      at(2, "2026-12-24", "11:30"),
      at(3, "2026-12-23", "12:00"),
      at(4, "2026-12-24", "11:30"),
    ]);
    expect(groups.map((g) => [g.date, g.orders.map((o) => o.number)])).toEqual([
      ["2026-12-23", [3]],
      ["2026-12-24", [2, 4, 1]],
    ]);
  });
});

describe("kitchenTotals", () => {
  it("adds up each combo and version in menu order", () => {
    expect(
      kitchenTotals([
        {
          lines: [
            { combo: "bombay", vegan: false, quantity: 1 },
            { combo: "chino", vegan: false, quantity: 1 },
          ],
        },
        {
          lines: [
            { combo: "chino", vegan: false, quantity: 2 },
            { combo: "sushi", vegan: true, quantity: 1 },
            { combo: "bombay", vegan: false, quantity: 2 },
          ],
        },
      ]),
    ).toEqual([
      { name: "Menú navideño de sushi (versión vegana)", quantity: 1 },
      { name: "Menú navideño chino", quantity: 3 },
      { name: "Sabia picada navideña", quantity: 3 },
    ]);
  });
});

describe("transferConfirmedMessage", () => {
  it("confirms the order and the pickup, by first name", () => {
    expect(
      transferConfirmedMessage({
        name: " María  González ",
        pickup: { date: "2026-12-24", time: "13:00" },
      }),
    ).toBe(
      "¡Hola María! Recibimos tu transferencia: tu pedido navideño está confirmado. Te esperamos el jueves 24/12/2026 a las 13:00 hs en Av. Corrientes 3733. ¡Gracias!",
    );
  });
});

describe("paymentLinkMessage", () => {
  it("reminds them, by first name, with the link to pay", () => {
    expect(
      paymentLinkMessage(
        { name: "Karina Yang", pickup: { date: "2026-12-24", time: "16:30" } },
        "https://lossabios.com.ar/navidad/pedido/abc",
      ),
    ).toBe(
      "¡Hola Karina! Tu pedido navideño para retirar el jueves 24/12/2026 a las 16:30 hs todavía no está pagado. Para confirmarlo, pagalo con Mercado Pago desde acá: https://lossabios.com.ar/navidad/pedido/abc",
    );
  });
});

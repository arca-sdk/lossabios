import { describe, expect, it } from "vitest";
import {
  adminPickupDays,
  cancelConsequence,
  furthestStep,
  groupByPickup,
  kitchenTotals,
  orderChatMessage,
  orderStage,
  paymentLabel,
  addedOrderMessage,
  paymentLinkMessage,
  paymentReceivedMessage,
  parseOrderStep,
  stepToShow,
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
  it("asks to arrange the payment, saying the order", () => {
    expect(orderChatMessage(order)).toBe(
      "¡Hola! Hice un pedido navideño a nombre de María: 1 × Menú navideño de sushi, 1 × Sabia picada navideña (versión vegana). Total: $150.000. Quiero coordinar el pago. Lo retiro el jueves 24/12/2026 a las 13:00 hs.",
    );
  });

  it("only has a question when no payment is due outside Mercado Pago", () => {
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
    expect(paymentLabel("transfer", "paid")).toBe("Pago manual recibido");
    expect(paymentLabel("mercadopago", "paid")).toBe("Pagado con Mercado Pago");
    expect(paymentLabel("transfer", "unpaid")).toBe("Falta el pago");
  });
});

describe("cancelConsequence", () => {
  const order = { total: 75_000, refundable: false };

  it("offers to return a Mercado Pago payment that can be returned", () => {
    expect(
      cancelConsequence({ ...order, refundable: true, paymentMethod: "mercadopago", paymentStatus: "paid" }),
    ).toBe(
      "Ya pagó $75.000 con Mercado Pago. Podés devolvérselo ahora, o cancelar sin devolverlo y devolverlo después. Una devolución no se puede deshacer.",
    );
    // Paid twice, once outside Mercado Pago: only that payment can go back from here.
    expect(
      cancelConsequence({ ...order, refundable: true, paymentMethod: "transfer", paymentStatus: "paid" }),
    ).toContain("Tiene un pago hecho con Mercado Pago.");
  });

  it("says a payment is not returned by cancelling, and who returns it", () => {
    expect(
      cancelConsequence({ ...order, paymentMethod: "mercadopago", paymentStatus: "paid" }),
    ).toBe(
      "Ya pagó $75.000 con Mercado Pago. Cancelarlo no devuelve el pago: devolvelo vos desde Mercado Pago.",
    );
    expect(
      cancelConsequence({ ...order, paymentMethod: "transfer", paymentStatus: "paid" }),
    ).toContain("arreglá la devolución con el cliente");
  });

  it("says nothing was paid, and that the payment link stops working", () => {
    expect(
      cancelConsequence({ ...order, paymentMethod: "mercadopago", paymentStatus: "rejected" }),
    ).toBe(
      "Todavía no pagó nada, y su link de pago deja de funcionar. Lo podés restaurar después desde «Cancelados».",
    );
    expect(
      cancelConsequence({ ...order, paymentMethod: "transfer", paymentStatus: "unpaid" }),
    ).toBe("Todavía no pagó nada. Lo podés restaurar después desde «Cancelados».");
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
  const at = (number: number, date: string, time: string) => ({
    number,
    pickup: { date, time },
  });
  const groups = groupByPickup([
    at(1, "2026-12-24", "16:00"),
    at(2, "2026-12-24", "11:30"),
    at(3, "2026-12-23", "12:00"),
    at(4, "2026-12-24", "11:30"),
    at(5, "2026-12-24", "12:00"),
  ]);

  it("puts the days in order, and each day by time and then number", () => {
    expect(groups.map((g) => [g.date, g.orders.map((o) => o.number)])).toEqual([
      ["2026-12-23", [3]],
      ["2026-12-24", [2, 4, 5, 1]],
    ]);
  });

  it("splits each day into its slots, earliest first", () => {
    expect(
      groups.map((g) => g.slots.map((s) => [s.time, s.orders.map((o) => o.number)])),
    ).toEqual([
      [["12:00", [3]]],
      [
        ["11:30", [2, 4]],
        ["12:00", [5]],
        ["16:00", [1]],
      ],
    ]);
  });
});

describe("adminPickupDays", () => {
  const at = (number: number, date: string, time: string) => ({
    number,
    pickup: { date, time },
  });
  const days = adminPickupDays(
    [at(1, "2026-12-24", "16:00"), at(2, "2026-12-24", "11:30")],
    [
      at(3, "2026-12-24", "12:00"),
      at(4, "2026-12-23", "12:00"),
      at(5, "2026-12-24", "11:30"),
    ],
  );

  it("lists a day's unpaid orders apart from those to prepare, by time", () => {
    const eve = days.find((day) => day.date === "2026-12-24");
    expect(eve?.orders.map((o) => o.number)).toEqual([2, 1]);
    expect(eve?.slots.map((s) => s.time)).toEqual(["11:30", "16:00"]);
    expect(eve?.unpaid.map((o) => o.number)).toEqual([5, 3]);
  });

  it("keeps a day whose orders are all unpaid, in calendar order", () => {
    expect(days.map((day) => day.date)).toEqual(["2026-12-23", "2026-12-24"]);
    expect(days[0]).toEqual({
      date: "2026-12-23",
      orders: [],
      slots: [],
      unpaid: [at(4, "2026-12-23", "12:00")],
    });
  });

  it("leaves a day without unpaid orders with none", () => {
    expect(adminPickupDays([at(1, "2026-12-24", "16:00")], [])[0].unpaid).toEqual([]);
  });
});

describe("kitchenTotals", () => {
  it("adds up each combo and version in menu order, excluding picked-up orders", () => {
    const totals = kitchenTotals([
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
      { pickedUpAt: 0, lines: order.lines },
    ]);

    expect(totals).toEqual([
      { name: "Menú navideño de sushi (versión vegana)", quantity: 1 },
      { name: "Menú navideño taiwanés", quantity: 3 },
      { name: "Sabia picada navideña", quantity: 3 },
    ]);
  });
});

describe("paymentReceivedMessage", () => {
  it("confirms the order and the pickup, by first name", () => {
    expect(
      paymentReceivedMessage({
        name: " María  González ",
        pickup: { date: "2026-12-24", time: "13:00" },
      }),
    ).toBe(
      "¡Hola María! Recibimos tu pago: tu pedido navideño está confirmado. Te esperamos el jueves 24/12/2026 a las 13:00 hs en Av. Corrientes 3733. ¡Gracias!",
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

describe("addedOrderMessage", () => {
  const added = {
    name: "Rosa Fernández",
    lines: [{ combo: "chino" as const, vegan: false, quantity: 12 }],
    total: 3_000_000,
    pickup: { date: "2026-12-24", time: "13:00" },
  };

  it("says what was written down, and that the payment is due", () => {
    expect(addedOrderMessage({ ...added, paid: false })).toBe(
      "¡Hola Rosa! Anotamos tu pedido navideño: 12 × Menú navideño taiwanés. Total: $3.000.000. Queda confirmado cuando recibamos el pago. Lo retirás el jueves 24/12/2026 a las 13:00 hs en Av. Corrientes 3733. ¡Gracias!",
    );
  });

  it("confirms it when it's paid", () => {
    expect(addedOrderMessage({ ...added, paid: true })).toBe(
      "¡Hola Rosa! Anotamos tu pedido navideño: 12 × Menú navideño taiwanés. Total: $3.000.000. Recibimos tu pago: está confirmado. Te esperamos el jueves 24/12/2026 a las 13:00 hs en Av. Corrientes 3733. ¡Gracias!",
    );
  });
});

describe("the steps of /navidad", () => {
  const typed = {
    lines: [{ combo: "sushi" as const, vegan: false, quantity: 1 }],
    time: "15:00",
    name: "María",
    phone: "11 2884-5383",
  };

  it("reads the step from the address, the first one by default", () => {
    expect(parseOrderStep("datos")).toBe("datos");
    expect(parseOrderStep("pago")).toBe("pago");
    expect(parseOrderStep(undefined)).toBe("pedido");
    expect(parseOrderStep("envio")).toBe("pedido");
    expect(parseOrderStep(2)).toBe("pedido");
  });

  it("stays on the combos until there is one", () => {
    expect(furthestStep({ ...typed, lines: [] })).toBe("pedido");
  });

  it("stays on the details until the pickup, the name and the phone are right", () => {
    expect(furthestStep({ ...typed, time: "" })).toBe("datos");
    expect(furthestStep({ ...typed, time: "03:00" })).toBe("datos");
    expect(furthestStep({ ...typed, name: " " })).toBe("datos");
    expect(furthestStep({ ...typed, phone: "1234" })).toBe("datos");
  });

  it("reaches the payment with everything filled in", () => {
    expect(furthestStep(typed)).toBe("pago");
  });

  it("shows the step asked for, or the furthest one when the form is short of it", () => {
    expect(stepToShow("pago", "pedido")).toBe("pedido");
    expect(stepToShow("pago", "datos")).toBe("datos");
    expect(stepToShow("datos", "pago")).toBe("datos");
    expect(stepToShow("pedido", "pago")).toBe("pedido");
    expect(stepToShow("pago", "pago")).toBe("pago");
  });
});

it("omits the Los Sabios pickup address for other restaurants", () => {
  expect(addedOrderMessage({ ...order, paid: false }, null)).not.toContain("Corrientes");
  expect(paymentReceivedMessage(order, null)).not.toContain("Corrientes");
});

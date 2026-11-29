import { describe, expect, it } from "vitest";
import {
  canChangePaymentMethod,
  mercadoPagoStatus,
  paymentStatusOf,
  timesPaid,
  withPayment,
  type MercadoPagoPayment,
} from "../convex/lib/christmasPayments";

const TOTAL = 150_000;

function payment(id: string, status: string, extra: Partial<MercadoPagoPayment> = {}) {
  return { id, status, amount: TOTAL, currency: "ARS", lastUpdated: 1, ...extra };
}

describe("mercadoPagoStatus", () => {
  it("is unpaid without payments", () => {
    expect(mercadoPagoStatus([], TOTAL)).toBe("unpaid");
  });

  it("is paid once a payment for the total is approved, whatever failed before", () => {
    expect(
      mercadoPagoStatus([payment("1", "rejected"), payment("2", "approved")], TOTAL),
    ).toBe("paid");
  });

  it("asks for a look at an approved payment for another amount, or a dispute", () => {
    expect(mercadoPagoStatus([payment("1", "approved", { amount: 1 })], TOTAL)).toBe("review");
    expect(mercadoPagoStatus([payment("1", "approved", { currency: "USD" })], TOTAL)).toBe(
      "review",
    );
    expect(mercadoPagoStatus([payment("1", "charged_back")], TOTAL)).toBe("review");
    expect(mercadoPagoStatus([payment("1", "in_mediation")], TOTAL)).toBe("review");
  });

  it("asks for a look at a partly refunded payment, which Mercado Pago keeps approved", () => {
    expect(
      mercadoPagoStatus([payment("1", "approved", { statusDetail: "partially_refunded" })], TOTAL),
    ).toBe("review");
    expect(
      mercadoPagoStatus([payment("1", "approved", { statusDetail: "accredited" })], TOTAL),
    ).toBe("paid");
  });

  it("waits for payments in process", () => {
    expect(mercadoPagoStatus([payment("1", "rejected"), payment("2", "in_process")], TOTAL)).toBe(
      "in_process",
    );
    expect(mercadoPagoStatus([payment("1", "pending")], TOTAL)).toBe("in_process");
  });

  it("tells refunded from rejected", () => {
    expect(mercadoPagoStatus([payment("1", "refunded")], TOTAL)).toBe("refunded");
    expect(mercadoPagoStatus([payment("1", "rejected"), payment("2", "cancelled")], TOTAL)).toBe(
      "rejected",
    );
  });
});

describe("paymentStatusOf", () => {
  it("counts a received transfer as paid", () => {
    expect(
      paymentStatusOf({ paymentMethod: "transfer", transferPaidAt: 5, payments: [], total: TOTAL }),
    ).toBe("paid");
  });

  it("leaves failed card attempts out of a transfer order", () => {
    expect(
      paymentStatusOf({
        paymentMethod: "transfer",
        payments: [payment("1", "rejected")],
        total: TOTAL,
      }),
    ).toBe("unpaid");
    expect(
      paymentStatusOf({
        paymentMethod: "mercadopago",
        payments: [payment("1", "rejected")],
        total: TOTAL,
      }),
    ).toBe("rejected");
  });

  it("lets customers switch only before a payment is under way", () => {
    expect(canChangePaymentMethod("unpaid")).toBe(true);
    expect(canChangePaymentMethod("rejected")).toBe(true);
    expect(canChangePaymentMethod("in_process")).toBe(false);
    expect(canChangePaymentMethod("paid")).toBe(false);
  });
});

describe("withPayment", () => {
  it("replaces the payment with the same id", () => {
    const next = withPayment([payment("1", "pending")], payment("1", "approved", { lastUpdated: 2 }));
    expect(next).toEqual([payment("1", "approved", { lastUpdated: 2 })]);
  });

  it("ignores an update older than the one stored", () => {
    expect(
      withPayment([payment("1", "approved", { lastUpdated: 5 })], payment("1", "pending", { lastUpdated: 4 })),
    ).toBeNull();
  });

  it("keeps the other payments", () => {
    expect(withPayment([payment("1", "rejected")], payment("2", "approved"))?.map((p) => p.id)).toEqual([
      "1",
      "2",
    ]);
  });

  it("drops the oldest failed attempts first, never a payment that moved money", () => {
    let payments = withPayment([], payment("paid", "approved"))!;
    for (let i = 0; i < 30; i++) {
      payments = withPayment(payments, payment(`r${i}`, "rejected"))!;
    }
    expect(payments).toHaveLength(20);
    expect(payments[0].id).toBe("paid");
    expect(payments.at(-1)?.id).toBe("r29");
    expect(mercadoPagoStatus(payments, TOTAL)).toBe("paid");
  });
});

describe("timesPaid", () => {
  it("counts approved payments and a received transfer", () => {
    expect(timesPaid({ payments: [payment("1", "rejected")] })).toBe(0);
    expect(timesPaid({ payments: [payment("1", "approved")], transferPaidAt: 3 })).toBe(2);
  });
});

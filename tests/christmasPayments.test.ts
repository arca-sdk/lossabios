import { describe, expect, it } from "vitest";
import {
  canChangePaymentMethod,
  hasEnded,
  holdsNoMoney,
  isCheckoutId,
  mayStartRefundRun,
  mercadoPagoStatus,
  paymentStatusOf,
  REFUND_RUN_MS,
  refundRunOutOfTime,
  refundRunning,
  refundableCheckouts,
  timesPaid,
  withCheckout,
  type MercadoPagoCheckout,
} from "../convex/lib/christmasPayments";

const TOTAL = 150_000;

function checkout(id: string, status: string, extra: Partial<MercadoPagoCheckout> = {}) {
  return { id, status, amount: TOTAL, currency: "ARS", lastUpdated: 1, ...extra };
}

describe("mercadoPagoStatus", () => {
  it("is unpaid without checkouts, or with ones nobody paid", () => {
    expect(mercadoPagoStatus([], TOTAL)).toBe("unpaid");
    expect(
      mercadoPagoStatus(
        [checkout("1", "created"), checkout("2", "canceled"), checkout("3", "expired")],
        TOTAL,
      ),
    ).toBe("unpaid");
  });

  it("is paid once a checkout for the total is processed, whatever failed before", () => {
    expect(
      mercadoPagoStatus(
        [checkout("1", "failed"), checkout("2", "processed", { statusDetail: "accredited" })],
        TOTAL,
      ),
    ).toBe("paid");
  });

  it("asks for a look at a payment for another amount, or a chargeback", () => {
    expect(mercadoPagoStatus([checkout("1", "processed", { amount: 1 })], TOTAL)).toBe("review");
    expect(mercadoPagoStatus([checkout("1", "processed", { currency: "USD" })], TOTAL)).toBe(
      "review",
    );
    expect(mercadoPagoStatus([checkout("1", "charged_back")], TOTAL)).toBe("review");
  });

  it("asks for a look at a partly refunded payment, which Mercado Pago keeps processed", () => {
    expect(
      mercadoPagoStatus(
        [checkout("1", "processed", { statusDetail: "partially_refunded" })],
        TOTAL,
      ),
    ).toBe("review");
  });

  it("asks for a look at a status it doesn't know, rather than call it unpaid", () => {
    expect(mercadoPagoStatus([checkout("1", "something_new")], TOTAL)).toBe("review");
  });

  it("waits for payments in process", () => {
    expect(mercadoPagoStatus([checkout("1", "failed"), checkout("2", "processing")], TOTAL)).toBe(
      "in_process",
    );
    expect(mercadoPagoStatus([checkout("1", "action_required")], TOTAL)).toBe("in_process");
  });

  it("tells refunded from rejected", () => {
    expect(mercadoPagoStatus([checkout("1", "refunded")], TOTAL)).toBe("refunded");
    expect(mercadoPagoStatus([checkout("1", "failed"), checkout("2", "canceled")], TOTAL)).toBe(
      "rejected",
    );
    // The checkout opened to try again doesn't hide the rejection.
    expect(mercadoPagoStatus([checkout("1", "failed"), checkout("2", "created")], TOTAL)).toBe(
      "rejected",
    );
  });
});

describe("paymentStatusOf", () => {
  it("counts a received transfer as paid", () => {
    expect(
      paymentStatusOf({ paymentMethod: "transfer", transferPaidAt: 5, checkouts: [], total: TOTAL }),
    ).toBe("paid");
  });

  it("leaves failed card attempts out of a transfer order", () => {
    expect(
      paymentStatusOf({
        paymentMethod: "transfer",
        checkouts: [checkout("1", "failed")],
        total: TOTAL,
      }),
    ).toBe("unpaid");
    expect(
      paymentStatusOf({
        paymentMethod: "mercadopago",
        checkouts: [checkout("1", "failed")],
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

  it("holds no money with nothing paid, or once it was returned", () => {
    expect(holdsNoMoney("unpaid")).toBe(true);
    expect(holdsNoMoney("rejected")).toBe(true);
    expect(holdsNoMoney("refunded")).toBe(true);
    expect(holdsNoMoney("paid")).toBe(false);
    expect(holdsNoMoney("in_process")).toBe(false);
    expect(holdsNoMoney("review")).toBe(false);
  });
});

describe("withCheckout", () => {
  it("replaces the checkout with the same id", () => {
    const next = withCheckout(
      [checkout("1", "processing")],
      checkout("1", "processed", { lastUpdated: 2 }),
    );
    expect(next).toEqual([checkout("1", "processed", { lastUpdated: 2 })]);
  });

  it("ignores an update older than the one stored", () => {
    expect(
      withCheckout(
        [checkout("1", "processed", { lastUpdated: 5 })],
        checkout("1", "processing", { lastUpdated: 4 }),
      ),
    ).toBeNull();
  });

  it("keeps the other checkouts", () => {
    expect(
      withCheckout([checkout("1", "failed")], checkout("2", "processed"))?.map((c) => c.id),
    ).toEqual(["1", "2"]);
  });

  it("drops the oldest that moved no money first, never one that did", () => {
    let checkouts = withCheckout([], checkout("paid", "processed"))!;
    for (let i = 0; i < 30; i++) {
      checkouts = withCheckout(checkouts, checkout(`f${i}`, "failed"))!;
    }
    expect(checkouts).toHaveLength(20);
    expect(checkouts[0].id).toBe("paid");
    expect(checkouts.at(-1)?.id).toBe("f29");
    expect(mercadoPagoStatus(checkouts, TOTAL)).toBe("paid");
  });
});

describe("timesPaid", () => {
  it("counts paid checkouts and a received transfer", () => {
    expect(timesPaid({ checkouts: [checkout("1", "failed")] })).toBe(0);
    expect(timesPaid({ checkouts: [checkout("1", "processed")], transferPaidAt: 3 })).toBe(2);
    expect(
      timesPaid({ checkouts: [checkout("1", "processed"), checkout("2", "processed")] }),
    ).toBe(2);
  });
});

describe("refundableCheckouts", () => {
  it("takes the paid checkouts, but not one partly returned already", () => {
    const paid = checkout("2", "processed");
    expect(
      refundableCheckouts([
        checkout("1", "failed"),
        paid,
        checkout("3", "processed", { statusDetail: "partially_refunded" }),
        checkout("4", "refunded"),
        checkout("5", "processing"),
      ]),
    ).toEqual([paid]);
  });
});

describe("refund runs", () => {
  const NOW = 1_000_000;
  const requested = { status: "requested" as const, requestedAt: 5 };
  const cancelled = { status: "cancelled" as const, refund: requested };

  it("starts for the request that stands, on an order still cancelled", () => {
    expect(mayStartRefundRun(cancelled, 5, NOW)).toBe(true);
    // Restored meanwhile: money never goes back for an order that is on.
    expect(mayStartRefundRun({ ...cancelled, status: "active" }, 5, NOW)).toBe(false);
    // A later request replaced this run's, or it ended.
    expect(mayStartRefundRun(cancelled, 4, NOW)).toBe(false);
    expect(mayStartRefundRun({ ...cancelled, refund: { ...requested, status: "failed" } }, 5, NOW)).toBe(false);
    expect(mayStartRefundRun({ status: "cancelled" }, 5, NOW)).toBe(false);
  });

  it("never starts next to another run of the same request", () => {
    const held = { ...cancelled, refund: { ...requested, runningSince: NOW - 1000 } };
    expect(refundRunning(held.refund, NOW)).toBe(true);
    expect(mayStartRefundRun(held, 5, NOW)).toBe(false);
  });

  it("lets go of a request whose run died without ending it", () => {
    const dead = { ...requested, runningSince: NOW - REFUND_RUN_MS };
    expect(refundRunning(dead, NOW)).toBe(false);
    expect(mayStartRefundRun({ ...cancelled, refund: dead }, 5, NOW)).toBe(true);
    // Held up to the last millisecond.
    expect(refundRunning({ ...requested, runningSince: NOW - REFUND_RUN_MS + 1 }, NOW)).toBe(true);
  });

  it("stops a run from sending well before its hold ends", () => {
    expect(refundRunOutOfTime(NOW, NOW)).toBe(false);
    expect(refundRunOutOfTime(NOW, NOW + REFUND_RUN_MS - 60_001)).toBe(false);
    // A request to Mercado Pago gives up after 15 s: one begun before this
    // is over while the request is still held.
    const lastStart = NOW + REFUND_RUN_MS - 60_001;
    expect(refundRunning({ ...requested, runningSince: NOW }, lastStart + 15_000)).toBe(true);
    expect(refundRunOutOfTime(NOW, NOW + REFUND_RUN_MS - 60_000)).toBe(true);
    expect(refundRunOutOfTime(NOW, NOW + REFUND_RUN_MS)).toBe(true);
  });

  it("holds nothing before a run starts or once the request ended", () => {
    expect(refundRunning(undefined, NOW)).toBe(false);
    expect(refundRunning(requested, NOW)).toBe(false);
    expect(refundRunning({ ...requested, status: "accepted", runningSince: NOW }, NOW)).toBe(false);
  });
});

describe("helpers", () => {
  it("only takes Mercado Pago's checkout ids", () => {
    expect(isCheckoutId("ORD01J49MMW3SSBK5PSV3DFR32959")).toBe(true);
    expect(isCheckoutId("ORDTST01M8QN70AW0FHCMN89C739SJGS")).toBe(true);
    expect(isCheckoutId("")).toBe(false);
    expect(isCheckoutId("1316423321")).toBe(false);
    expect(isCheckoutId("ORD01/../users")).toBe(false);
    expect(isCheckoutId("ord01j49mmw3ssbk5psv3dfr32959")).toBe(false);
  });

  it("knows which checkouts can't be paid any more", () => {
    expect(hasEnded(checkout("1", "failed"))).toBe(true);
    expect(hasEnded(checkout("1", "canceled"))).toBe(true);
    expect(hasEnded(checkout("1", "expired"))).toBe(true);
    expect(hasEnded(checkout("1", "created"))).toBe(false);
    expect(hasEnded(checkout("1", "processed"))).toBe(false);
  });
});

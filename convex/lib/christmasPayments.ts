/**
 * Where a Christmas order's payment stands. Shared by the backend, which
 * stores the result on the order, and by the pages that word it; free of
 * React and of Convex server imports.
 *
 * Customers pay with Mercado Pago Checkout Pro, or by bank transfer agreed on
 * WhatsApp, which the staff mark as received in /admin. A Mercado Pago
 * checkout can produce several payments (a rejected card, then another one),
 * so every payment Mercado Pago reports is kept and the status is derived
 * from all of them.
 */

export type PaymentMethod = "mercadopago" | "transfer";

/**
 * - unpaid: nothing paid yet (checkout not finished, transfer not received).
 * - in_process: Mercado Pago is still deciding.
 * - paid: approved for the order's total, or the transfer was received.
 * - rejected: every Mercado Pago attempt failed; the customer can retry.
 * - refunded: the payment was returned.
 * - review: someone has to look at it in Mercado Pago (an approved payment
 *   for another amount or partly refunded, a dispute or a chargeback).
 */
export type PaymentStatus = "unpaid" | "in_process" | "paid" | "rejected" | "refunded" | "review";

/** What is kept of each payment, from `GET /v1/payments/{id}`. */
export type MercadoPagoPayment = {
  id: string;
  /** Mercado Pago's own status: approved, pending, rejected, refunded… */
  status: string;
  statusDetail?: string;
  amount: number;
  currency: string;
  /** Mercado Pago's `date_last_updated`, in ms; orders the updates. */
  lastUpdated: number;
};

/** Plenty for the retries of one checkout. */
const MAX_PAYMENTS_KEPT = 20;

/** Mercado Pago statuses of attempts that moved no money. */
const FAILED_STATUSES = ["rejected", "cancelled"];

export function mercadoPagoStatus(
  payments: readonly MercadoPagoPayment[],
  total: number,
): PaymentStatus {
  const any = (...statuses: string[]) => payments.some((p) => statuses.includes(p.status));
  // A partial refund keeps the payment "approved", with that detail: no
  // longer the whole order, so it goes to review.
  const paidInFull = (p: MercadoPagoPayment) =>
    p.status === "approved" &&
    p.statusDetail !== "partially_refunded" &&
    p.currency === "ARS" &&
    p.amount === total;
  if (payments.some(paidInFull)) return "paid";
  if (any("approved", "in_mediation", "charged_back")) return "review";
  if (any("pending", "in_process", "authorized")) return "in_process";
  if (any("refunded")) return "refunded";
  return payments.length > 0 ? "rejected" : "unpaid";
}

export function paymentStatusOf(order: {
  paymentMethod: PaymentMethod;
  transferPaidAt?: number;
  payments: readonly MercadoPagoPayment[];
  total: number;
}): PaymentStatus {
  if (order.transferPaidAt !== undefined) return "paid";
  const status = mercadoPagoStatus(order.payments, order.total);
  // Failed card attempts don't concern a customer who switched to a transfer.
  if (order.paymentMethod === "transfer" && (status === "unpaid" || status === "rejected")) {
    return "unpaid";
  }
  return status;
}

/** Customers can switch how they pay until a payment is under way. */
export function canChangePaymentMethod(status: PaymentStatus): boolean {
  return status === "unpaid" || status === "rejected";
}

/**
 * `payments` with `next` in place of the payment with its id. Returns null
 * when `next` is older than what is stored: Mercado Pago's notifications can
 * be answered out of order, and an older "pending" must not undo an
 * "approved".
 *
 * Past `MAX_PAYMENTS_KEPT`, the oldest failed attempts go first: a payment
 * that moved money, or still may, is always kept.
 */
export function withPayment(
  payments: readonly MercadoPagoPayment[],
  next: MercadoPagoPayment,
): MercadoPagoPayment[] | null {
  const current = payments.find((p) => p.id === next.id);
  if (current && current.lastUpdated > next.lastUpdated) return null;
  const kept = [...payments.filter((p) => p.id !== next.id), next];
  while (kept.length > MAX_PAYMENTS_KEPT) {
    const oldestFailed = kept.findIndex((p) => FAILED_STATUSES.includes(p.status));
    if (oldestFailed === -1) break;
    kept.splice(oldestFailed, 1);
  }
  return kept;
}

/**
 * How many times the order was paid: approved Mercado Pago payments plus a
 * received transfer. More than one means a payment has to be returned.
 */
export function timesPaid(order: {
  transferPaidAt?: number;
  payments: readonly MercadoPagoPayment[];
}): number {
  const approved = order.payments.filter((p) => p.status === "approved").length;
  return approved + (order.transferPaidAt !== undefined ? 1 : 0);
}

/**
 * Where a Christmas order's payment stands. Shared by the backend, which
 * stores the result on the order, and by the pages that word it; free of
 * React and of Convex server imports.
 *
 * Customers pay with Mercado Pago Checkout Pro, and the staff can return
 * that payment from /admin (`christmasOrders.refundPayment`). One who pays
 * by transfer or in cash instead, as agreed on WhatsApp, has it marked as
 * received in /admin (`christmasOrders.setTransferPaid`), like the orders
 * the staff add. An order can go through several Mercado Pago checkouts
 * (one ends with a rejected card or expires, and paying again opens
 * another), so every checkout Mercado Pago reports is kept and the status
 * is derived from all of them.
 */

export type PaymentMethod = "mercadopago" | "transfer";

/**
 * - unpaid: nothing paid yet (checkout not finished, transfer not received).
 * - in_process: Mercado Pago is still deciding.
 * - paid: approved for the order's total, or the transfer was received.
 * - rejected: a Mercado Pago payment failed; the customer can retry.
 * - refunded: the payment was returned.
 * - review: someone has to look at it in Mercado Pago (a payment for another
 *   amount or partly refunded, a chargeback, or a status this doesn't know).
 */
export type PaymentStatus = "unpaid" | "in_process" | "paid" | "rejected" | "refunded" | "review";

/**
 * What is kept of each checkout, from `GET /v1/orders/{id}`. Mercado Pago
 * calls it an order (`lib/mercadoPago.ts`).
 */
export type MercadoPagoCheckout = {
  /** `ORD01EXAMPLE00000000000000001`. */
  id: string;
  /**
   * Mercado Pago's own status: created, processing, processed, failed,
   * refunded, canceled, expired, charged_back, action_required.
   */
  status: string;
  /** accredited, partially_refunded, rejected_by_issuer… */
  statusDetail?: string;
  /** What the checkout charges, `total_amount`. */
  amount: number;
  currency: string;
  /** Mercado Pago's `last_updated_date`, in ms; orders the updates. */
  lastUpdated: number;
};

/** Checkout ids are `ORD` and capitals or digits; anything else never reaches the API. */
export function isCheckoutId(value: string): boolean {
  return /^ORD[0-9A-Z]{8,60}$/.test(value);
}

/** Plenty for the retries of one order. */
const MAX_CHECKOUTS_KEPT = 20;

/** Statuses of checkouts that ended without moving money: nothing to pay there any more. */
const ENDED_STATUSES = ["failed", "canceled", "expired"];

/** A checkout nobody can pay any more, and nobody paid. */
export function hasEnded(checkout: Pick<MercadoPagoCheckout, "status">): boolean {
  return ENDED_STATUSES.includes(checkout.status);
}

/** Open or ended: no money moved. */
function movedNoMoney(checkout: MercadoPagoCheckout): boolean {
  return checkout.status === "created" || hasEnded(checkout);
}

export function mercadoPagoStatus(
  checkouts: readonly MercadoPagoCheckout[],
  total: number,
): PaymentStatus {
  const any = (...statuses: string[]) => checkouts.some((c) => statuses.includes(c.status));
  // A partial refund keeps the checkout "processed", with that detail: no
  // longer the whole order, so it goes to review.
  const paidInFull = (c: MercadoPagoCheckout) =>
    c.status === "processed" &&
    c.statusDetail !== "partially_refunded" &&
    c.currency === "ARS" &&
    c.amount === total;
  if (checkouts.some(paidInFull)) return "paid";
  // `action_required` is a payment authorized and waiting; the checkouts
  // made here capture by themselves, so it only passes through.
  const known = ["processing", "action_required", "refunded"];
  if (checkouts.some((c) => !movedNoMoney(c) && !known.includes(c.status))) return "review";
  if (any("processing", "action_required")) return "in_process";
  if (any("refunded")) return "refunded";
  return any("failed") ? "rejected" : "unpaid";
}

export function paymentStatusOf(order: {
  paymentMethod: PaymentMethod;
  transferPaidAt?: number;
  checkouts: readonly MercadoPagoCheckout[];
  total: number;
}): PaymentStatus {
  if (order.transferPaidAt !== undefined) return "paid";
  const status = mercadoPagoStatus(order.checkouts, order.total);
  // Failed card attempts don't concern a customer who pays outside Mercado Pago.
  if (order.paymentMethod === "transfer" && (status === "unpaid" || status === "rejected")) {
    return "unpaid";
  }
  return status;
}

/** How an order is paid can change until a payment is under way. */
export function canChangePaymentMethod(status: PaymentStatus): boolean {
  return status === "unpaid" || status === "rejected";
}

/**
 * The restaurant holds none of the customer's money: nothing was paid or is
 * under way, or it was returned. A cancelled order like that can be taken
 * off /admin; one with money still has it to return.
 */
export function holdsNoMoney(status: PaymentStatus): boolean {
  return canChangePaymentMethod(status) || status === "refunded";
}

/**
 * The checkouts whose payment Mercado Pago can return whole: paid, and not
 * partly returned already (that one the staff sort out in Mercado Pago, like
 * anything else under "review").
 */
export function refundableCheckouts(
  checkouts: readonly MercadoPagoCheckout[],
): MercadoPagoCheckout[] {
  return checkouts.filter(
    (c) => c.status === "processed" && c.statusDetail !== "partially_refunded",
  );
}

/**
 * The return of an order's Mercado Pago payment that the staff asked for
 * (`christmasOrders.refundPayment`), as the order keeps it.
 */
export type RefundRequest = {
  status: "requested" | "accepted" | "failed";
  /** Names the request: a later one takes over. */
  requestedAt: number;
  /** Set while a run of `christmasOrders.sendRefund` talks to Mercado Pago. */
  runningSince?: number;
};

/**
 * How long a run holds a request at most, so one that died without letting
 * go doesn't hold it for good. A run keeps to it by itself
 * (`refundRunOutOfTime`), whatever time the platform gives an action.
 */
export const REFUND_RUN_MS = 5 * 60_000;

/**
 * Kept free at the end of the hold: more than a request to Mercado Pago
 * can take (`lib/mercadoPago.ts` gives up after 15 s), so one begun in time
 * is over before the hold is.
 */
const REFUND_LAST_SEND_MS = 60_000;

/**
 * The run that got the request at `startedAt` must not ask Mercado Pago for
 * anything more: its hold is about to end, and with it what keeps the order
 * from being restored. What is left is for another run.
 */
export function refundRunOutOfTime(startedAt: number, nowMs: number): boolean {
  return nowMs - startedAt >= REFUND_RUN_MS - REFUND_LAST_SEND_MS;
}

/**
 * A run may be asking Mercado Pago for the money right now. Until it ends,
 * the order can't be restored and the refund can't be asked for again:
 * what that run sends can no longer be called back.
 */
export function refundRunning(refund: RefundRequest | undefined, nowMs: number): boolean {
  return (
    refund?.status === "requested" &&
    refund.runningSince !== undefined &&
    nowMs - refund.runningSince < REFUND_RUN_MS
  );
}

/**
 * Whether the run sent for the request of `requestedAt` may ask Mercado
 * Pago for the money. Only for an order that is still cancelled, for the
 * request that still stands (not one a later request replaced, or that
 * ended), and never next to another run.
 */
export function mayStartRefundRun(
  order: { status: "active" | "cancelled"; refund?: RefundRequest },
  requestedAt: number,
  nowMs: number,
): boolean {
  return (
    order.status === "cancelled" &&
    order.refund?.status === "requested" &&
    order.refund.requestedAt === requestedAt &&
    !refundRunning(order.refund, nowMs)
  );
}

/**
 * `checkouts` with `next` in place of the checkout with its id. Returns null
 * when `next` is older than what is stored: Mercado Pago's notifications can
 * be answered out of order, and an older "processing" must not undo a
 * "processed".
 *
 * Past `MAX_CHECKOUTS_KEPT`, the oldest that moved no money go first: one
 * that did, or still may, is always kept.
 */
export function withCheckout(
  checkouts: readonly MercadoPagoCheckout[],
  next: MercadoPagoCheckout,
): MercadoPagoCheckout[] | null {
  const current = checkouts.find((c) => c.id === next.id);
  if (current && current.lastUpdated > next.lastUpdated) return null;
  const kept = [...checkouts.filter((c) => c.id !== next.id), next];
  while (kept.length > MAX_CHECKOUTS_KEPT) {
    const oldestIdle = kept.findIndex((c) => c.id !== next.id && movedNoMoney(c));
    if (oldestIdle === -1) break;
    kept.splice(oldestIdle, 1);
  }
  return kept;
}

/**
 * How many times the order was paid: Mercado Pago checkouts that were paid
 * (each takes one payment) plus a received transfer. More than one means a
 * payment has to be returned.
 */
export function timesPaid(order: {
  transferPaidAt?: number;
  checkouts: readonly MercadoPagoCheckout[];
}): number {
  const paid = order.checkouts.filter((c) => c.status === "processed").length;
  return paid + (order.transferPaidAt !== undefined ? 1 : 0);
}

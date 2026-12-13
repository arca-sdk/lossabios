import {
  COMBOS,
  formatLine,
  formatPrice,
  lineName,
  validateLines,
  type ComboId,
  type OrderLine,
} from "../../convex/lib/christmasMenu";
import {
  formatPickup,
  validatePickupTime,
  type Pickup,
} from "../../convex/lib/christmasPickup";
import { normalizeWhatsappNumber } from "../../convex/lib/phone";
import { validateName } from "../../convex/lib/reservationRules";
import type {
  PaymentMethod,
  PaymentStatus,
} from "../../convex/lib/christmasPayments";

/* --------------------------------------------------------------------------
 * Words and groupings of the Christmas orders, shared by /navidad, the
 * order's page and /admin/navidad. Kept out of the routes so they can be
 * tested without React.
 * ------------------------------------------------------------------------ */

/** `sushi:clasica`, `sushi:vegana`… one per combo and version, as the forms count them. */
export type LineKey = `${ComboId}:${"clasica" | "vegana"}`;

export function lineKey(combo: ComboId, vegan: boolean): LineKey {
  return `${combo}:${vegan ? "vegana" : "clasica"}`;
}

/** The order's rows, in menu order, from the quantities in a form. */
export function linesOf(quantities: Partial<Record<LineKey, number>>): OrderLine[] {
  return COMBOS.flatMap((combo) =>
    [false, true].flatMap((vegan): OrderLine[] => {
      const quantity = quantities[lineKey(combo.id, vegan)] ?? 0;
      return quantity > 0 ? [{ combo: combo.id, vegan, quantity }] : [];
    }),
  );
}

/* --------------------------------------------------------------------------
 * /navidad's steps
 * ------------------------------------------------------------------------ */

/**
 * The steps of /navidad, one screen each, as the address names them
 * (`?paso=datos`): the combos, then the pickup and the customer's details,
 * then the order to look over and pay.
 */
export const ORDER_STEPS = ["pedido", "datos", "pago"] as const;
export type OrderStep = (typeof ORDER_STEPS)[number];

/** The step an address asks for: the first one when it names none that exists. */
export function parseOrderStep(value: unknown): OrderStep {
  return ORDER_STEPS.find((step) => step === value) ?? "pedido";
}

/**
 * How far the form can go with what is typed in it: the first step with
 * something missing or wrong, or the last one when nothing is. The checks
 * are the fields' own, which are the backend's (`christmasOrders.place`).
 */
export function furthestStep(typed: {
  lines: readonly OrderLine[];
  time: string;
  name: string;
  phone: string;
}): OrderStep {
  if (validateLines(typed.lines)) return "pedido";
  if (
    validatePickupTime(typed.time) ||
    validateName(typed.name) ||
    !normalizeWhatsappNumber(typed.phone).ok
  ) {
    return "datos";
  }
  return "pago";
}

/** The step to show when the address asks for `asked`: never past `furthest`. */
export function stepToShow(asked: OrderStep, furthest: OrderStep): OrderStep {
  return ORDER_STEPS.indexOf(asked) <= ORDER_STEPS.indexOf(furthest) ? asked : furthest;
}

/**
 * What the WhatsApp messages need from an order. Not its number, which the
 * customer never sees (see `christmasOrders.byToken`): the staff find the
 * order by the name and the chat's phone number.
 */
type ChatOrder = {
  name: string;
  lines: readonly OrderLine[];
  total: number;
  pickup: Pickup;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
};

/**
 * The message the order's page types into the chat with the restaurant: the
 * order, so the staff find it, and what the customer needs from them.
 */
export function orderChatMessage(order: ChatOrder): string {
  const summary = order.lines.map(formatLine).join(", ");
  const head = `¡Hola! Hice un pedido navideño a nombre de ${order.name}: ${summary}. Total: ${formatPrice(order.total)}.`;
  const paymentDue =
    order.paymentMethod === "transfer" && order.paymentStatus !== "paid";
  const ask = paymentDue
    ? `Quiero coordinar el pago. Lo retiro el ${formatPickup(order.pickup)}.`
    : "Tengo una consulta.";
  return `${head} ${ask}`;
}

/**
 * The order as typed, when placing it failed; `pickup` is null while no
 * time is picked. Without combos there is nothing to order, so the message
 * only says what happened.
 */
export function typedOrderMessage(
  lines: readonly OrderLine[],
  pickup: Pickup | null,
  problem: string,
): string {
  if (lines.length === 0) {
    return `¡Hola! Quería hacer un pedido navideño. ${problem}`;
  }
  const summary = lines.map(formatLine).join(", ");
  const when = pickup ? ` Retiro: ${formatPickup(pickup)}.` : "";
  return `¡Hola! Quería hacer un pedido navideño: ${summary}.${when} ${problem}`;
}

const RESTAURANT_ADDRESS = "Av. Corrientes 3733";

/**
 * What the staff send in the customer's chat when a payment outside Mercado
 * Pago arrives: the confirmation, typed for them by /admin/navidad. These
 * orders get no confirmation template, since the payment was agreed in that
 * chat (`convex/lib/orderTemplates.ts`).
 */
export function paymentReceivedMessage(order: {
  name: string;
  pickup: Pickup;
}): string {
  return `¡Hola ${firstName(order.name)}! Recibimos tu pago: tu pedido navideño está confirmado. Te esperamos el ${formatPickup(order.pickup)} en ${RESTAURANT_ADDRESS}. ¡Gracias!`;
}

/**
 * What the staff send in the customer's chat after adding their order in
 * /admin/navidad: what was written down, so they can check it, and whether
 * the payment is still due.
 */
export function addedOrderMessage(order: {
  name: string;
  lines: readonly OrderLine[];
  total: number;
  pickup: Pickup;
  paid: boolean;
}): string {
  const summary = order.lines.map(formatLine).join(", ");
  const head = `¡Hola ${firstName(order.name)}! Anotamos tu pedido navideño: ${summary}. Total: ${formatPrice(order.total)}.`;
  const pickup = `${formatPickup(order.pickup)} en ${RESTAURANT_ADDRESS}`;
  return order.paid
    ? `${head} Recibimos tu pago: está confirmado. Te esperamos el ${pickup}. ¡Gracias!`
    : `${head} Queda confirmado cuando recibamos el pago. Lo retirás el ${pickup}. ¡Gracias!`;
}

/**
 * What the staff send in the customer's chat when an order is still to pay:
 * the link to pay it (`christmasOrders.list`'s `paymentUrl`), typed for them
 * by /admin/navidad.
 */
export function paymentLinkMessage(
  order: { name: string; pickup: Pickup },
  paymentUrl: string,
): string {
  return `¡Hola ${firstName(order.name)}! Tu pedido navideño para retirar el ${formatPickup(order.pickup)} todavía no está pagado. Para confirmarlo, pagalo con Mercado Pago desde acá: ${paymentUrl}`;
}

function firstName(name: string): string {
  return name.replace(/\s+/g, " ").trim().split(" ")[0];
}

/** Short status of the payment, for badges. */
export function paymentLabel(
  method: PaymentMethod,
  status: PaymentStatus,
): string {
  switch (status) {
    case "paid":
      return method === "transfer" ? "Pago recibido" : "Pagado con Mercado Pago";
    case "unpaid":
      return method === "transfer" ? "Falta el pago" : "Sin pagar";
    case "in_process":
      return "Pago en proceso";
    case "rejected":
      return "Pago rechazado";
    case "refunded":
      return "Pago devuelto";
    case "review":
      return "Revisar en Mercado Pago";
  }
}

/* --------------------------------------------------------------------------
 * /admin/navidad
 * ------------------------------------------------------------------------ */

/**
 * What cancelling an order does about its payment, for the question /admin
 * asks first. Cancelling alone returns nothing (`christmasOrders.setStatus`).
 * A Mercado Pago payment that can be returned from /admin (`refundable`,
 * `christmasOrders.refundPayment`) is the staff's choice, made with the
 * question; any other payment they return themselves.
 */
export function cancelConsequence(order: {
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  refundable: boolean;
}): string {
  const restore = "Lo podés restaurar después desde «Cancelados».";
  if (order.refundable) {
    const paid =
      order.paymentStatus === "paid" && order.paymentMethod === "mercadopago"
        ? `Ya pagó ${formatPrice(order.total)} con Mercado Pago.`
        : "Tiene un pago hecho con Mercado Pago.";
    return `${paid} Podés devolvérselo ahora, o cancelar sin devolverlo y devolverlo después. Una devolución no se puede deshacer.`;
  }
  switch (order.paymentStatus) {
    case "paid":
      return order.paymentMethod === "transfer"
        ? `Ya pagó ${formatPrice(order.total)} por fuera de Mercado Pago. Cancelarlo no devuelve el pago: arreglá la devolución con el cliente.`
        : `Ya pagó ${formatPrice(order.total)} con Mercado Pago. Cancelarlo no devuelve el pago: devolvelo vos desde Mercado Pago.`;
    case "in_process":
      return "Tiene un pago en proceso en Mercado Pago. Cancelarlo no lo frena: si se aprueba, devolvelo vos desde Mercado Pago.";
    case "review":
      return "Tiene un pago para revisar en Mercado Pago. Cancelarlo no lo devuelve: revisalo ahí.";
    case "refunded":
      return `El pago ya se devolvió. ${restore}`;
    case "unpaid":
    case "rejected":
      return order.paymentMethod === "transfer"
        ? `Todavía no pagó nada. ${restore}`
        : `Todavía no pagó nada, y su link de pago deja de funcionar. ${restore}`;
  }
}

type StagedOrder = {
  status: "active" | "cancelled";
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
};

/**
 * - active: to prepare. Paid, or to be paid outside Mercado Pago as agreed
 *   with the staff, or a Mercado Pago payment that needs a look.
 * - checkout: started paying with Mercado Pago and didn't finish. Nothing to
 *   prepare until they do.
 * - cancelled.
 */
export type OrderStage = "active" | "checkout" | "cancelled";

export function orderStage(order: StagedOrder): OrderStage {
  if (order.status === "cancelled") return "cancelled";
  if (
    order.paymentMethod === "mercadopago" &&
    (order.paymentStatus === "unpaid" || order.paymentStatus === "rejected")
  ) {
    return "checkout";
  }
  return "active";
}

export type PickupDay<T> = {
  date: string;
  /** All of the day's orders, slot after slot. */
  orders: T[];
  /** The day's pickup times that have orders, earliest first. */
  slots: Array<{ time: string; orders: T[] }>;
};

/**
 * Orders by pickup day, in calendar order, and each day by its pickup
 * time (a half-hour slot, or any time the staff agreed), each time by order
 * number. Christmas Eve is the one day customers get; the staff can agree
 * another.
 */
export function groupByPickup<T extends { pickup: Pickup; number: number }>(
  orders: readonly T[],
): Array<PickupDay<T>> {
  const key = (order: T) => `${order.pickup.date} ${order.pickup.time}`;
  const sorted = [...orders].sort(
    (a, b) => key(a).localeCompare(key(b)) || a.number - b.number,
  );
  const days: Array<PickupDay<T>> = [];
  for (const order of sorted) {
    const { date, time } = order.pickup;
    let day = days[days.length - 1];
    if (!day || day.date !== date) {
      day = { date, orders: [], slots: [] };
      days.push(day);
    }
    day.orders.push(order);
    const slot = day.slots[day.slots.length - 1];
    if (slot && slot.time === time) slot.orders.push(order);
    else day.slots.push({ time, orders: [order] });
  }
  return days;
}

/**
 * A pickup day of /admin/navidad: its orders to prepare, slot after slot,
 * and apart those not paid yet, which aren't prepared until they are.
 */
export type AdminPickupDay<T> = PickupDay<T> & {
  /** By pickup time, then order number. */
  unpaid: T[];
};

/**
 * The pickup days of /admin/navidad, in calendar order. A day whose orders
 * are all unpaid is a day too, with nothing to prepare.
 */
export function adminPickupDays<T extends { pickup: Pickup; number: number }>(
  toPrepare: readonly T[],
  unpaid: readonly T[],
): Array<AdminPickupDay<T>> {
  const days = new Map<string, AdminPickupDay<T>>();
  for (const day of groupByPickup(toPrepare)) {
    days.set(day.date, { ...day, unpaid: [] });
  }
  for (const { date, orders } of groupByPickup(unpaid)) {
    const day = days.get(date);
    if (day) day.unpaid = orders;
    else days.set(date, { date, orders: [], slots: [], unpaid: orders });
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** "11:30 a 12:00 hs": the half hour a pickup slot starts. */
export function formatSlot(time: string): string {
  const clock = /^(\d{2}):(\d{2})$/.exec(time);
  if (!clock) return `${time} hs`;
  const end = Number(clock[1]) * 60 + Number(clock[2]) + 30;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${time} a ${pad(Math.floor(end / 60) % 24)}:${pad(end % 60)} hs`;
}

/**
 * How many of each combo and version `orders` add up to: what the kitchen
 * prepares. In menu order, the classic version before the vegan one.
 */
export function kitchenTotals(
  orders: readonly { lines: readonly OrderLine[] }[],
): Array<{ name: string; quantity: number }> {
  const totals = new Map<string, { line: OrderLine; quantity: number }>();
  for (const order of orders) {
    for (const line of order.lines) {
      const name = lineName(line);
      const current = totals.get(name);
      if (current) current.quantity += line.quantity;
      else totals.set(name, { line, quantity: line.quantity });
    }
  }
  const rank = ({ line }: { line: OrderLine }) =>
    `${COMBOS.findIndex((c) => c.id === line.combo)} ${line.vegan ? 1 : 0}`;
  return [...totals.values()]
    .sort((a, b) => rank(a).localeCompare(rank(b)))
    .map(({ line, quantity }) => ({ name: lineName(line), quantity }));
}

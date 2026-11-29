/**
 * The WhatsApp templates of the Christmas orders (/navidad), sent from the
 * restaurant's number like the booking confirmations
 * (`confirmationTemplate.ts`). One paid message per order:
 *
 * - "received": a transfer order was placed. The customer replies to it to
 *   get the transfer details, which is how the transfer is agreed. When the
 *   transfer arrives, the staff confirm it in that same chat, for free
 *   (/admin opens it with the message typed), so there is no template for it.
 * - "confirmed": Mercado Pago approved the payment.
 *
 * An unfinished Mercado Pago checkout gets nothing. Like the bookings, each
 * has a second template that repeats the customer's notes, so they see the
 * notes were saved; WhatsApp rejects empty parameters, so orders without
 * notes can't use it. Neither names the order's number, which the customer
 * never sees (it would tell them how many orders the restaurant gets); the
 * staff know the order by the chat's phone number, as with bookings.
 *
 * All end with a "Ver pedido" button whose link carries the order's token,
 * the key to its page (`/navidad/pedido/<token>`). Like the bookings' cancel
 * links, the token only lives in the link, never in the text.
 *
 * Meta has to approve each template before it can be sent: `npx convex run
 * ycloudSetup:run` submits them as written here. To change an approved text,
 * submit it under a new name.
 */
import { formatLine, formatPrice, type OrderLine } from "./christmasMenu";
import { formatPickup, type Pickup } from "./christmasPickup";
import { flattenNotes } from "./confirmationTemplate";
import { RESTAURANT_NAME } from "./reservationRules";

export type OrderMessageKind = "received" | "confirmed";

export type OrderTemplate = {
  name: string;
  kind: OrderMessageKind;
  /** Repeats the customer's notes as {{5}}. */
  withNotes: boolean;
  /** Static header: no variables, so sends don't pass a header parameter. */
  header: string;
  body: string;
  /** Sample values Meta reviewers see next to the template. */
  example: string[];
};

/** WhatsApp's limit for a template's body, with its values filled in. */
export const MAX_BODY_LENGTH = 1024;

const OPENINGS: Record<OrderMessageKind, string> = {
  received: `Hola {{1}}, recibimos tu pedido navideño en ${RESTAURANT_NAME}.`,
  confirmed: `Hola {{1}}, tu pedido navideño en ${RESTAURANT_NAME} está confirmado. ¡Gracias!`,
};
const CLOSINGS: Record<OrderMessageKind, string> = {
  received:
    "Para confirmarlo, respondé a este mensaje y te pasamos los datos para la transferencia.",
  confirmed:
    "Lo retirás en Av. Corrientes 3733, CABA. Para coordinar el retiro o cambiar algo, respondé a este mensaje.",
};
const HEADERS: Record<OrderMessageKind, string> = {
  received: "Pedido recibido",
  confirmed: "Pedido confirmado",
};
const NAMES: Record<OrderMessageKind, string> = {
  received: "pedido_navidad_recibido",
  confirmed: "pedido_navidad_confirmado",
};
const DETAILS = ["Pedido: {{2}}", "Total: {{3}}", "Retiro: {{4}}"];

const EXAMPLE = [
  "María",
  "1 × Menú navideño de sushi, 1 × Menú navideño chino (postre: gelatina de hierbas orientales)",
  "$325.000",
  "jueves 24/12/2026 a las 20:00 hs",
];
const NOTES_EXAMPLE = "Si se puede, uno de los postres con ensalada de frutas";

function template(kind: OrderMessageKind, withNotes: boolean): OrderTemplate {
  return {
    name: withNotes ? `${NAMES[kind]}_notas` : NAMES[kind],
    kind,
    withNotes,
    header: HEADERS[kind],
    body: [
      OPENINGS[kind],
      "",
      ...DETAILS,
      ...(withNotes ? ["Notas: {{5}}"] : []),
      "",
      CLOSINGS[kind],
    ].join("\n"),
    example: withNotes ? [...EXAMPLE, NOTES_EXAMPLE] : EXAMPLE,
  };
}

/** Every order template, as `ycloudSetup:run` submits them. */
export const ORDER_TEMPLATES: readonly OrderTemplate[] = (["received", "confirmed"] as const).flatMap(
  (kind) => [template(kind, false), template(kind, true)],
);

export function orderTemplate(kind: OrderMessageKind, withNotes: boolean): OrderTemplate {
  return ORDER_TEMPLATES.find((t) => t.kind === kind && t.withNotes === withNotes)!;
}

/** Where the "Ver pedido" button leads; the order's page. */
export const ORDER_LINK_BASE = "https://lossabios.com.ar/navidad/pedido/";
export const ORDER_BUTTON_TEXT = "Ver pedido";
export const ORDER_BUTTON_URL = `${ORDER_LINK_BASE}{{1}}`;
/** Sample link Meta reviewers see; real tokens are 43 characters. */
export const ORDER_BUTTON_EXAMPLE = `${ORDER_LINK_BASE}x7Qk3J9vTq2LwP0mZr5sYb8NcHd4UeFg6AiKoBtVnMa`;

/** Components as YCloud's template API expects them. */
export function orderTemplateComponents(t: OrderTemplate) {
  return [
    { type: "HEADER", format: "TEXT", text: t.header },
    { type: "BODY", text: t.body, example: { body_text: [t.example] } },
    {
      type: "BUTTONS",
      buttons: [
        {
          type: "URL",
          text: ORDER_BUTTON_TEXT,
          url: ORDER_BUTTON_URL,
          example: [ORDER_BUTTON_EXAMPLE],
        },
      ],
    },
  ];
}

/** The body as the customer reads it. */
export function fillTemplate(body: string, parameters: readonly string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_, n) => parameters[Number(n) - 1] ?? "");
}

/**
 * Which template an order's `kind` message uses, and its values for {{1}}…,
 * in order. WhatsApp rejects parameters with newlines, tabs or long runs of
 * spaces, so everything is on one line. Notes that would push the message
 * past WhatsApp's limit (a long note on a big order) are cut short with "…".
 */
export function orderMessage(
  kind: OrderMessageKind,
  order: {
    name: string;
    lines: readonly OrderLine[];
    total: number;
    pickup: Pickup;
    notes?: string;
  },
): { template: OrderTemplate; parameters: string[] } {
  const parameters = [
    order.name.replace(/\s+/g, " ").trim(),
    order.lines.map(formatLine).join(", "),
    formatPrice(order.total),
    formatPickup(order.pickup),
  ];
  const notes = flattenNotes(order.notes ?? "");
  if (!notes) return { template: orderTemplate(kind, false), parameters };

  const withNotes = orderTemplate(kind, true);
  const room = MAX_BODY_LENGTH - fillTemplate(withNotes.body, [...parameters, ""]).length;
  // No room left at all: the order goes without its notes rather than fail.
  if (room < 2) return { template: orderTemplate(kind, false), parameters };
  const fitted = notes.length <= room ? notes : `${notes.slice(0, room - 1).trimEnd()}…`;
  return { template: withNotes, parameters: [...parameters, fitted] };
}

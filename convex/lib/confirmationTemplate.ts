/**
 * The WhatsApp template used for booking confirmations. Meta has to approve
 * it before it can be sent. `npx convex run ycloudSetup:run` submits it
 * exactly as written here, and resubmits it if Meta rejected an older text.
 *
 * Meta's review is wary of anything that looks like a one-time password, so
 * the message carries no code: customers who need to change or cancel just
 * reply in the chat, and the restaurant sees who they are by their number.
 *
 * To change an approved text later, submit it under a new name and point
 * YCLOUD_TEMPLATE_NAME at it once Meta approves it, so live sends never use a
 * template that is still under review.
 */
import { RESTAURANT_NAME, formatLongDate, formatPeople } from "./reservationRules";

/**
 * `reserva_confirmada` was the first submission. Meta approved it with an
 * older text that has a fifth variable (reservation number), so it can't be
 * used with these four parameters.
 */
export const CONFIRMATION_TEMPLATE_NAME = "confirmacion_reserva";
/** Spanish (Argentina). */
export const CONFIRMATION_TEMPLATE_LANGUAGE = "es_AR";

/** Static header: no variables, so sends don't pass a header parameter. */
export const CONFIRMATION_TEMPLATE_HEADER = "Reserva confirmada";

export const CONFIRMATION_TEMPLATE_BODY = [
  `Hola {{1}}, gracias por reservar en ${RESTAURANT_NAME}. Tu reserva está confirmada.`,
  "",
  "Fecha: {{2}}",
  "Hora: {{3}} hs",
  "Personas: {{4}}",
  "",
  "Te guardamos la mesa hasta 15 minutos después del horario reservado. Si necesitás cambiar o cancelar la reserva, respondé a este mensaje.",
].join("\n");

/** Sample values Meta reviewers see next to the template. */
export const CONFIRMATION_TEMPLATE_EXAMPLE = ["María", "sábado 24/10/2026", "21:00", "4 personas"];

/** Components as YCloud's template API expects them. */
export const CONFIRMATION_TEMPLATE_COMPONENTS = [
  { type: "HEADER", format: "TEXT", text: CONFIRMATION_TEMPLATE_HEADER },
  {
    type: "BODY",
    text: CONFIRMATION_TEMPLATE_BODY,
    example: { body_text: [CONFIRMATION_TEMPLATE_EXAMPLE] },
  },
];

/**
 * Values for {{1}}…{{4}}, in order. WhatsApp rejects parameters that contain
 * newlines, tabs or long runs of spaces, so the name is flattened.
 */
export function confirmationParameters(reservation: {
  name: string;
  date: string;
  time: string;
  people: number;
}): string[] {
  return [
    reservation.name.replace(/\s+/g, " ").trim(),
    formatLongDate(reservation.date),
    reservation.time,
    formatPeople(reservation.people),
  ];
}

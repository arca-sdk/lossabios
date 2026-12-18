/**
 * The WhatsApp templates used for booking confirmations: one for bookings
 * without notes and one that repeats the customer's notes, so they see the
 * notes were saved too. WhatsApp rejects empty parameters, which is why
 * bookings without notes can't use the second one. Meta has to approve each
 * template before it can be sent. `npx convex run ycloudSetup:run` submits
 * them exactly as written here, and resubmits one if Meta rejected an older
 * text.
 *
 * Both end with a "Cancelar reserva" button whose link carries the booking's
 * token (`cancelLink.ts`), filled in when sending. Meta's review is wary of
 * anything that looks like a one-time password, so the token only lives in
 * the link, never in the text. To change something else, customers reply in
 * the chat, and the restaurant sees who they are by their number.
 *
 * To change an approved text later, submit it under a new name and point
 * YCLOUD_TEMPLATE_NAME (or YCLOUD_NOTES_TEMPLATE_NAME) at it once Meta
 * approves it, so live sends never use a template that is still under review.
 */
import { CANCEL_LINK_BASE } from "./cancelLink";
import {
  BOOKING_NOTES_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  RESTAURANT_NAME,
  formatLongDate,
  formatPeople,
} from "./reservationRules";

/**
 * Earlier versions, no longer sent: `reserva_confirmada` (an older text with
 * a reservation number), and `confirmacion_reserva` and
 * `confirmacion_reserva_notas` (this text, without the cancel button).
 */
export const CONFIRMATION_TEMPLATE_NAME = "confirmacion_reserva_v2";
/** Sent instead when the customer left notes. */
export const CONFIRMATION_WITH_NOTES_TEMPLATE_NAME = "confirmacion_reserva_notas_v2";
/** Spanish (Argentina), for both templates. */
export const CONFIRMATION_TEMPLATE_LANGUAGE = "es_AR";

/** Static header: no variables, so sends don't pass a header parameter. */
export const CONFIRMATION_TEMPLATE_HEADER = "Reserva confirmada";

const GREETING = `Hola {{1}}, gracias por reservar en ${RESTAURANT_NAME}. Tu reserva está confirmada.`;
const DETAILS = ["Fecha: {{2}}", "Hora: {{3}} hs", "Personas: {{4}}"];
const CLOSING =
  "Te guardamos la mesa hasta 15 minutos después del horario reservado. Si no podés venir, cancelá la reserva con el botón de abajo. Para cambiar algo, respondé a este mensaje.";

/** The URL button under the text; its link ends in the booking's token. */
export const CANCEL_BUTTON_TEXT = "Cancelar reserva";
export const CANCEL_BUTTON_URL = `${CANCEL_LINK_BASE}{{1}}`;
/** For Meta's template previews only. Customer links use newCancelToken(). */
export const EXAMPLE_LINK_TOKEN = "example_".padEnd(43, "0");
export const CANCEL_BUTTON_EXAMPLE = `${CANCEL_LINK_BASE}${EXAMPLE_LINK_TOKEN}`;

export const CONFIRMATION_TEMPLATE_BODY = [GREETING, "", ...DETAILS, "", CLOSING].join("\n");
export const CONFIRMATION_WITH_NOTES_TEMPLATE_BODY = [
  GREETING,
  "",
  ...DETAILS,
  "Notas: {{5}}",
  "",
  CLOSING,
].join("\n");

/** Sample values Meta reviewers see next to the template. */
export const CONFIRMATION_TEMPLATE_EXAMPLE = ["María", "sábado 24/10/2026", "21:00", "4 personas"];
export const CONFIRMATION_WITH_NOTES_TEMPLATE_EXAMPLE = [
  ...CONFIRMATION_TEMPLATE_EXAMPLE,
  "Es un cumpleaños, si se puede una mesa cerca de la ventana",
];

/** Components as YCloud's template API expects them. */
export const CONFIRMATION_TEMPLATE_COMPONENTS = templateComponents(
  CONFIRMATION_TEMPLATE_BODY,
  CONFIRMATION_TEMPLATE_EXAMPLE,
);
export const CONFIRMATION_WITH_NOTES_TEMPLATE_COMPONENTS = templateComponents(
  CONFIRMATION_WITH_NOTES_TEMPLATE_BODY,
  CONFIRMATION_WITH_NOTES_TEMPLATE_EXAMPLE,
);

function templateComponents(body: string, example: string[]) {
  return [
    { type: "HEADER", format: "TEXT", text: CONFIRMATION_TEMPLATE_HEADER },
    { type: "BODY", text: body, example: { body_text: [example] } },
    {
      type: "BUTTONS",
      buttons: [
        {
          type: "URL",
          text: CANCEL_BUTTON_TEXT,
          url: CANCEL_BUTTON_URL,
          example: [CANCEL_BUTTON_EXAMPLE],
        },
      ],
    },
  ];
}

/**
 * Which template a booking gets, and its values for {{1}}…, in order.
 * WhatsApp rejects parameters that contain newlines, tabs or long runs of
 * spaces, so the name and notes are flattened onto one line. Notes the staff
 * typed in /admin (`addedBy`) are for them, so those bookings never get the
 * notes template.
 */
export function confirmationMessage(reservation: {
  name: string;
  date: string;
  time: string;
  people: number;
  notes?: string;
  addedBy?: string;
  notesEditedByStaff?: boolean;
}): { withNotes: boolean; parameters: string[] } {
  const parameters = [
    reservation.name.replace(/\s+/g, " ").trim(),
    formatLongDate(reservation.date),
    reservation.time,
    formatPeople(reservation.people),
  ];
  const notes = reservation.addedBy || reservation.notesEditedByStaff
    ? ""
    : flattenNotes(reservation.notes ?? "", BOOKING_NOTES_MAX_LENGTH);
  return notes
    ? { withNotes: true, parameters: [...parameters, notes] }
    : { withNotes: false, parameters };
}

/**
 * Joins the note's lines with " · ". If the separators would push it past
 * the limit (many short lines), they become plain spaces, which never
 * make it longer than what the customer typed. That keeps the whole message
 * within WhatsApp's 1024-character body.
 */
export function flattenNotes(notes: string, maxLength = NOTES_MAX_LENGTH): string {
  const lines = notes
    .split(/[\r\n]+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const joined = lines.join(" · ");
  return joined.length <= maxLength ? joined : lines.join(" ");
}

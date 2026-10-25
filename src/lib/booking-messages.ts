import {
  formatLongDate,
  formatPeople,
} from "../../convex/lib/reservationRules";

/* --------------------------------------------------------------------------
 * Messages /reserva types into a WhatsApp chat with the restaurant when the
 * automatic path fails, so the staff can confirm or book it from the chat.
 * Kept out of the route so they can be tested without React.
 * ------------------------------------------------------------------------ */

/** What the customer typed in the form. */
export type TypedBooking = {
  name: string;
  date: string;
  time: string;
  people: string;
  notes: string;
};

/**
 * The booking as typed, when saving it failed or took too long. `problem`
 * ends the message (e.g. "La página no respondía."). Without a name, date
 * and time there is nothing to book, so the message only says what happened.
 */
export function typedBookingMessage(
  booking: TypedBooking,
  problem: string,
): string {
  const name = booking.name.replace(/\s+/g, " ").trim();
  if (!name || !booking.date || !booking.time) {
    return `¡Hola! Quería hacer una reserva. ${problem}`;
  }
  const people = Number(booking.people);
  const notes = booking.notes.replace(/\s+/g, " ").trim();
  return [
    `¡Hola! Quería reservar a nombre de ${name} para el ${formatLongDate(booking.date)} a las ${booking.time} hs`,
    people > 0 ? `, ${formatPeople(people)}.` : ".",
    notes ? ` Notas: ${notes}.` : "",
    ` ${problem}`,
  ].join("");
}

/**
 * A saved booking whose WhatsApp confirmation didn't arrive. The name is
 * spaced the way `reservations.create` saved it, so staff find the booking.
 */
export function missingConfirmationMessage(
  name: string,
  summary: string,
): string {
  const savedName = name.replace(/\s+/g, " ").trim();
  return `¡Hola! Hice una reserva a nombre de ${savedName} para el ${summary}. No me llegó la confirmación por WhatsApp.`;
}

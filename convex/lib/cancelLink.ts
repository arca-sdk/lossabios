/**
 * The link under each WhatsApp confirmation's "Cancelar reserva" button. It
 * ends in a random token stored on the booking: the WhatsApp message is the
 * only place it appears, so whoever has the link received the confirmation.
 * Opening it never cancels anything (apps and scanners open links on their
 * own); the customer taps "Cancelar reserva" on the page.
 */

/**
 * Fixed in the approved templates: changing it means submitting new ones.
 * The page is `src/routes/reserva_.cancelar.$token.tsx`.
 */
export const CANCEL_LINK_BASE = "https://lossabios.com.ar/reserva/cancelar/";

const TOKEN_BYTES = 32;
/** base64url of 32 bytes, without padding. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * 256 random bits, URL-safe. Call it from an action: queries and mutations
 * run with seeded randomness, so the token is made where it's truly random.
 */
export function newCancelToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** Rejects anything that can't be a token before it reaches the database. */
export function isCancelToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export type CancelLinkState = "confirmed" | "cancelled" | "past";

/**
 * What the page offers. Customers can cancel up to the end of the booking's
 * day (`YYYY-MM-DD`, compared with the restaurant's today); after that the
 * meal is over and there is nothing to cancel.
 */
export function cancelLinkState(
  booking: { status: "confirmed" | "cancelled"; date: string },
  today: string,
): CancelLinkState {
  if (booking.status === "cancelled") return "cancelled";
  return booking.date < today ? "past" : "confirmed";
}

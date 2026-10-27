/**
 * Turns whatever a customer types into the E.164 number WhatsApp expects.
 *
 * Argentine mobiles are the tricky part. People write them the local way
 * ("011 15 2884-5383", "11 2884 5383") or the international way with or
 * without the mobile 9 ("+54 11 2884 5383"). WhatsApp needs
 * "+54 9 <area code> <number>" with the local "15" removed, so
 * all of those become "+5491128845383".
 *
 * Numbers that start with "+" (or "00") and another country code are kept as
 * typed, so tourists can book with their own number.
 */

export type PhoneResult = { ok: true; e164: string } | { ok: false; error: string };

const MISSING_AREA_CODE = "Incluí el código de área, por ejemplo 11 2884-5383 para Buenos Aires.";
const INVALID_NUMBER =
  "Revisá el número. Ejemplo: 11 2884-5383, o +34 600 123 456 si es de otro país.";

export function normalizeWhatsappNumber(raw: string): PhoneResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Ingresá tu número de WhatsApp." };
  if (/[^\d\s().+\-/]/.test(trimmed) || trimmed.lastIndexOf("+") > 0) {
    return { ok: false, error: INVALID_NUMBER };
  }

  let digits = trimmed.replace(/\D/g, "");
  let international = trimmed.startsWith("+");
  if (!international && digits.startsWith("00")) {
    international = true;
    digits = digits.slice(2);
  }

  if (international) {
    if (digits.startsWith("54")) return argentineMobile(digits.slice(2));
    // Other countries: trust the customer, just check E.164 shape.
    if (/^[1-9]\d{7,14}$/.test(digits)) return { ok: true, e164: `+${digits}` };
    return { ok: false, error: INVALID_NUMBER };
  }

  // Written without "+": assume Argentina. A leading 0 is the trunk prefix.
  digits = digits.replace(/^0+/, "");
  // "54 9 11 …" typed without the plus. No Argentine area code starts with 5.
  if (digits.startsWith("54") && digits.length >= 12) {
    return argentineMobile(digits.slice(2));
  }
  return argentineMobile(digits);
}

/** `national` is everything after the +54 country code. */
function argentineMobile(national: string): PhoneResult {
  let n = national;
  // Mobile marker of the international format, and a stray trunk 0 ("+54 011…").
  if (n.startsWith("9")) n = n.slice(1);
  n = n.replace(/^0+/, "");

  if (n.length === 12) n = withoutLocalMobilePrefix(n) ?? n;

  if (n.length === 10 && /^[123]/.test(n) && !n.startsWith("15")) {
    return { ok: true, e164: `+549${n}` };
  }
  if (n.length === 8 || (n.length === 10 && n.startsWith("15"))) {
    return { ok: false, error: MISSING_AREA_CODE };
  }
  return { ok: false, error: INVALID_NUMBER };
}

/**
 * Removes the "15" that follows the area code in the local mobile format.
 * Area codes are 2 (only 11), 3 or 4 digits, and the full number without the
 * 15 is always 10 digits, so the 15 is right after position 2, 3 or 4.
 */
function withoutLocalMobilePrefix(n: string): string | null {
  const areaLengths = n.startsWith("11") ? [2] : [3, 4];
  for (const len of areaLengths) {
    if (n.slice(len, len + 2) === "15") return n.slice(0, len) + n.slice(len + 2);
  }
  return null;
}

/** "+5491128845383" → "+54 9 11 2884-5383" for display. */
export function formatWhatsappNumber(e164: string): string {
  const ba = /^\+54911(\d{4})(\d{4})$/.exec(e164);
  if (ba) return `+54 9 11 ${ba[1]}-${ba[2]}`;
  const ar = /^\+549(\d{10})$/.exec(e164);
  if (ar) return `+54 9 ${ar[1]}`;
  return e164;
}

import { parseISODate } from "../../convex/lib/reservationRules";

/** Accept day-first keyboard entry, including digits from a phone keypad. */
export function parseDateInput(text: string): string {
  const match =
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text) ??
    /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (!match) return "";
  const [, day, month, year] = match;
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return parseISODate(iso) ? iso : "";
}

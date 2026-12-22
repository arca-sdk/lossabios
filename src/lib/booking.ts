/* --------------------------------------------------------------------------
 * Booking schedule, shared by the booking page and the admin.
 *
 * The WhatsApp number and schedule mirror what /menu shows: its footer
 * (`ContactFooter` in `menu.tsx`) and its buffet, which the staff edit in
 * /admin/menu. If those change, update them here too — there's currently no
 * shared source of truth.
 * ------------------------------------------------------------------------ */
export const RESTAURANT_WHATSAPP = "5491128845383";

// 0 = Sunday, 1 = Monday, ..., 6 = Saturday. Tuesday is closed all day, as
// /menu's buffet says.
export const CLOSED_WEEKDAYS = new Set<number>([2]);

// Service windows (Wed–Mon): 11:30–15:00 lunch, 19:30–23:00 dinner. We offer
// 30-minute reservation slots up to a last-seating that gives the kitchen
// time to plate before service ends.
export const LUNCH_SLOTS = ["11:30", "12:00", "12:30", "13:00", "13:30", "14:00"];
export const DINNER_SLOTS = ["19:30", "20:00", "20:30", "21:00", "21:30", "22:00"];

export function buildWhatsappUrl(message: string, number = RESTAURANT_WHATSAPP): string {
  return `https://api.whatsapp.com/send/?phone=${number}&text=${encodeURIComponent(message)}&type=phone_number&app_absent=0`;
}

/* --------------------------------------------------------------------------
 * Date helpers
 *
 * Dates travel as `YYYY-MM-DD` strings. We parse them explicitly in **local**
 * time to avoid the well-known pitfall where `new Date("2026-05-23")` is
 * interpreted as UTC and shifts a day in negative-offset timezones.
 * ------------------------------------------------------------------------ */
export function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayISO(): string {
  return toLocalISODate(new Date());
}

export function parseLocalDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [, y, m, d] = match;
  return new Date(Number(y), Number(m) - 1, Number(d));
}

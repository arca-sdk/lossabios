/**
 * The Chinese (Traditional) of /navidad that is put together in code: dates
 * and the messages of the form's checks. The combos' own Chinese is with the
 * menu (`convex/lib/christmasMenu.ts`), and the page's text is in the page.
 */
import type { Lang } from "./lang";
import {
  NAME_MAX_LENGTH,
  parseISODate,
  weekdayOf,
} from "../../convex/lib/reservationRules";

const WEEKDAYS_ZH = ["日", "一", "二", "三", "四", "五", "六"];

/** `2026-12-13` → `12月13日`. */
export function formatDateZh(date: string): string {
  const parsed = parseISODate(date);
  return parsed ? `${parsed.month}月${parsed.day}日` : date;
}

/** `2026-12-24` → `12月24日（星期四）`, the way the flyer writes it. */
export function formatLongDateZh(date: string): string {
  const weekday = weekdayOf(date);
  if (weekday === null) return date;
  return `${formatDateZh(date)}（星期${WEEKDAYS_ZH[weekday]}）`;
}

/** `2026-12-13` → `13/12`, for the Spanish beside it. */
export function formatDayMonth(date: string): string {
  const parsed = parseISODate(date);
  return parsed ? `${parsed.day}/${parsed.month}` : date;
}

/**
 * The form's checks answer in Spanish (they are shared with the backend and
 * with /reserva); this is what each one says in Chinese. The test next to
 * this file runs the checks against the list, so a reworded message doesn't
 * quietly lose its Chinese.
 */
const MESSAGES_ZH: Record<string, string> = {
  "Elegí al menos un combo.": "請至少選擇一份套餐。",
  "Elegí el horario de retiro.": "請選擇取餐時間。",
  "Elegí un horario de la lista.": "請從清單中選擇時間。",
  "Ingresá tu nombre.": "請輸入姓名。",
  [`El nombre puede tener hasta ${NAME_MAX_LENGTH} caracteres.`]: `姓名最多 ${NAME_MAX_LENGTH} 個字元。`,
  "Ingresá tu número de WhatsApp.": "請輸入 WhatsApp 號碼。",
  "Incluí el código de área, por ejemplo 11 2884-5383 para Buenos Aires.":
    "請加上區碼，例如布宜諾斯艾利斯：11 2884-5383。",
  "Revisá el número. Ejemplo: 11 2884-5383, o +34 600 123 456 si es de otro país.":
    "請檢查號碼。例如：11 2884-5383；外國號碼請加國碼，如 +34 600 123 456。",
};

/** The Chinese for one of the form's messages, when there is one. */
export function messageZh(message: string): string | undefined {
  return MESSAGES_ZH[message];
}

/** A message in the visitor's language; as it came when it has no Chinese. */
export function localizeMessage(message: string, lang: Lang): string {
  return (lang === "zh" && messageZh(message)) || message;
}

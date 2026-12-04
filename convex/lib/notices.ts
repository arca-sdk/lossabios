/**
 * Notices ("Avisos"): a line of text the staff put at the top of the public
 * pages for some days, such as a late opening or a service closed for an
 * event. Saved in /admin/avisos (`convex/notices.ts`) and shown by the promo
 * banner (`src/components/promos/`), one at a time, before the promos of the
 * code. Shared by the admin and the backend; free of React and of Convex
 * server imports.
 */
import { addDays, parseISODate, type RestaurantClock } from "./reservationRules";

/** What the banner shows from `sm` up. */
export const NOTICE_MESSAGE_MAX_LENGTH = 160;
/** What it shows on phones instead, if set. */
export const NOTICE_SHORT_MAX_LENGTH = 80;
/** How far ahead a notice can end, in days. */
export const NOTICE_MAX_DAYS_AHEAD = 365;

export type NoticeInput = {
  message: string;
  shortMessage?: string;
  /** First and last day it shows (`YYYY-MM-DD`, the restaurant's calendar). */
  startDate: string;
  endDate: string;
};

export type NoticeField = "message" | "shortMessage" | "startDate" | "endDate";

/** Trims the texts and drops a short message left empty, the way a notice is saved. */
export function normalizeNotice(notice: NoticeInput): NoticeInput {
  return {
    message: notice.message.trim(),
    shortMessage: notice.shortMessage?.trim() || undefined,
    startDate: notice.startDate,
    endDate: notice.endDate,
  };
}

/**
 * Checks a notice the staff want to save (after `normalizeNotice`). Returns
 * what to fix and where, or undefined when it can be saved.
 */
export function validateNotice(
  notice: NoticeInput,
  clock: RestaurantClock,
): { field: NoticeField; message: string } | undefined {
  if (!notice.message) return { field: "message", message: "Escribí el aviso." };
  if (notice.message.length > NOTICE_MESSAGE_MAX_LENGTH) {
    return {
      field: "message",
      message: `El aviso puede tener hasta ${NOTICE_MESSAGE_MAX_LENGTH} caracteres.`,
    };
  }
  if (notice.shortMessage && notice.shortMessage.length > NOTICE_SHORT_MAX_LENGTH) {
    return {
      field: "shortMessage",
      message: `La versión corta puede tener hasta ${NOTICE_SHORT_MAX_LENGTH} caracteres.`,
    };
  }
  if (!parseISODate(notice.startDate)) {
    return { field: "startDate", message: "Elegí desde qué día se muestra." };
  }
  if (!parseISODate(notice.endDate)) {
    return { field: "endDate", message: "Elegí hasta qué día se muestra." };
  }
  if (notice.endDate < notice.startDate) {
    return { field: "endDate", message: "El último día tiene que ser el primero o uno después." };
  }
  if (notice.endDate < clock.date) {
    return { field: "endDate", message: "Ese día ya pasó. Elegí hoy o uno después." };
  }
  if (notice.endDate > addDays(clock.date, NOTICE_MAX_DAYS_AHEAD)) {
    return { field: "endDate", message: "Elegí un día dentro del próximo año." };
  }
  return undefined;
}

/** Whether a notice shows on `date` (`YYYY-MM-DD`). */
export function noticeShowsOn(notice: Pick<NoticeInput, "startDate" | "endDate">, date: string) {
  return notice.startDate <= date && date <= notice.endDate;
}

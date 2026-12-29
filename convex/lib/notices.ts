/**
 * Notices ("Avisos"): scheduled messages such as a late opening or a
 * service closed for an event. Shared by the admin and the backend,
 * free of React and Convex server imports.
 */
import { v, type Infer } from "convex/values";
import { addDays, parseISODate, type RestaurantClock } from "./reservationRules";

/** The full message for popups and wide banners. */
export const NOTICE_MESSAGE_MAX_LENGTH = 160;
/** What the banner shows on phones instead, if set. */
export const NOTICE_SHORT_MAX_LENGTH = 80;
export const INDICATOR_LABEL_MAX_LENGTH = 48;
/** How far ahead a notice can end, in days. */
export const NOTICE_MAX_DAYS_AHEAD = 365;

/** Optional way to reopen a dismissed notice during part or all of its run. */
export const noticeIndicatorValidator = v.object({
  label: v.string(),
  color: v.union(v.literal("red"), v.literal("orange"), v.literal("green"), v.literal("blue")),
  startDate: v.string(),
  endDate: v.string(),
});
export type NoticeIndicator = Infer<typeof noticeIndicatorValidator>;

/** Values captured when staff open an existing notice, before any live updates. */
export type NoticeEditVersion = {
  version?: number;
  closureRevision?: number;
  reviewedChange?: number;
};

/** The editor and the save mutation must agree on when a draft needs reloading. */
export function noticeConflict(
  saved: { version?: number; closureRevision?: number; closureChangedAt?: number },
  edit: NoticeEditVersion,
) {
  if (saved.version !== edit.version) return "El aviso cambió mientras lo editabas.";
  // Linked closures can change without a notice edit. The revision survives
  // review, while the timestamp records whether a review is still pending.
  if (saved.closureRevision !== edit.closureRevision || saved.closureChangedAt !== edit.reviewedChange) {
    return "El cierre cambió mientras editabas el aviso.";
  }
}

export type NoticeInput = {
  message: string;
  shortMessage?: string;
  indicator?: NoticeIndicator;
  /** First and last day it shows (`YYYY-MM-DD`, the restaurant's calendar). */
  startDate: string;
  endDate: string;
};

export type NoticeField =
  | "message"
  | "shortMessage"
  | "startDate"
  | "endDate"
  | "indicatorLabel"
  | "indicatorStart"
  | "indicatorEnd";

/** Trims the texts and drops a short message left empty, the way a notice is saved. */
export function normalizeNotice(notice: NoticeInput): NoticeInput {
  return {
    message: notice.message.trim(),
    shortMessage: notice.shortMessage?.trim() || undefined,
    indicator: notice.indicator && { ...notice.indicator, label: notice.indicator.label.trim() },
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
  const { indicator } = notice;
  if (indicator) {
    if (!indicator.label || indicator.label.length > INDICATOR_LABEL_MAX_LENGTH) {
      return {
        field: "indicatorLabel",
        message: `Escribí un texto de hasta ${INDICATOR_LABEL_MAX_LENGTH} caracteres.`,
      };
    }
    if (!parseISODate(indicator.startDate) || !noticeShowsOn(notice, indicator.startDate)) {
      return { field: "indicatorStart", message: "Elegí un día dentro de las fechas del aviso." };
    }
    if (
      !parseISODate(indicator.endDate) ||
      indicator.endDate < indicator.startDate ||
      indicator.endDate > notice.endDate
    ) {
      return {
        field: "indicatorEnd",
        message: "Elegí un día entre el inicio del indicador y el fin del aviso.",
      };
    }
  }
  return undefined;
}

/** Whether a notice shows on `date` (`YYYY-MM-DD`). */
export function noticeShowsOn(notice: Pick<NoticeInput, "startDate" | "endDate">, date: string) {
  return notice.startDate <= date && date <= notice.endDate;
}

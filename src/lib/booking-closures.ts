import {
  CLOSED_WEEKDAYS,
  DINNER_SLOTS,
  LUNCH_SLOTS,
  parseLocalDate,
} from "./booking";

/* --------------------------------------------------------------------------
 * Booking closures: services of a specific day that can't be booked online.
 * Staff manage them in /admin (stored in Convex, `convex/bookingClosures.ts`);
 * this module turns one into what the booking page shows. The wording is
 * derived from the date, services and reason, so the staff never write
 * customer-facing text.
 * ------------------------------------------------------------------------ */

export type Service = "lunch" | "dinner";
export type ClosureReason =
  | "nearly_full"
  | "private_event"
  | "vacation"
  | "closed";

export interface BookingClosure {
  date: string;
  services: readonly Service[];
  reason: ClosureReason;
  /** Inclusive dates for the message. Slot checks and inquiries still use `date`. */
  range?: { from: string; to: string };
}

/** A closure as the staff see it, with its internal note. */
export interface StaffClosure extends BookingClosure {
  note?: string;
  noticeId?: string;
}

/** The most days one save closes or reopens: a long vacation fits. */
export const MAX_CLOSURE_DAYS = 90;

/** A piece of a notice: plain text, or a link to WhatsApp with `message` typed. */
export type NoticeSegment = string | { label: string; whatsappMessage: string };

export const SERVICE_SLOTS: Record<Service, readonly string[]> = {
  lunch: LUNCH_SLOTS,
  dinner: DINNER_SLOTS,
};

export const SERVICE_LABELS: Record<Service, string> = {
  lunch: "Almuerzo",
  dinner: "Cena",
};

export const REASON_LABELS: Record<ClosureReason, string> = {
  nearly_full: "Salón casi completo",
  private_event: "Evento privado",
  vacation: "Vacaciones",
  closed: "Cerrado",
};

const WEEKDAYS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];

/** `2026-10-18` → `domingo 18/10`. */
export function formatClosureDay(iso: string): string {
  const d = parseLocalDate(iso);
  if (!d) return iso;
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${WEEKDAYS[d.getDay()]} ${day}/${month}`;
}

/** `jueves 24/12`, or `jueves 24/12 al domingo 03/01` for several days. */
export function formatClosureDays(from: string, to: string): string {
  return from === to
    ? formatClosureDay(from)
    : `${formatClosureDay(from)} al ${formatClosureDay(to)}`;
}

/** "Almuerzo", "Cena" or "Todo el día". */
export function formatServices(services: readonly Service[]): string {
  const open = openService(services);
  if (open === undefined) return "Todo el día";
  return SERVICE_LABELS[open === "lunch" ? "dinner" : "lunch"];
}

export function findClosure(
  closures: readonly BookingClosure[] | undefined,
  date: string,
): BookingClosure | undefined {
  return closures?.find((c) => c.date === date);
}

/* --------------------------------------------------------------------------
 * Several days at once (a vacation): the staff pick a range and every day in
 * it gets its own closure, so the booking page keeps reading one per date.
 * Dates are counted in UTC: the same calendar in the browser and in Convex.
 * ------------------------------------------------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;

function utcOf(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function dayAfter(date: string): string {
  return new Date(utcOf(date) + DAY_MS).toISOString().slice(0, 10);
}

function dayBefore(date: string): string {
  return new Date(utcOf(date) - DAY_MS).toISOString().slice(0, 10);
}

/** Whether `date` takes bookings at all: Tuesdays don't. */
export function isOpenWeekday(date: string): boolean {
  return !CLOSED_WEEKDAYS.has(new Date(utcOf(date)).getUTCDay());
}

/** The first regular service date on or after `date` at Los Sabios. */
export function firstServiceDay(date: string): string {
  let next = date;
  while (!isOpenWeekday(next)) next = dayAfter(next);
  return next;
}

/** How many days `from` to `to` (`YYYY-MM-DD`) spans, both included. */
export function daysInSpan(from: string, to: string): number {
  return Math.round((utcOf(to) - utcOf(from)) / DAY_MS) + 1;
}

/**
 * Always save the dates staff picked, including a Tuesday at either end.
 * Inside the range, keep any explicit Tuesday but leave regular days off
 * without a row, as in closures saved before Tuesdays were selectable.
 */
export function closableDays(
  from: string,
  to: string,
  legacySchedule = true,
  saved?: ReadonlyMap<string, BookingClosure>,
): string[] {
  const days: string[] = [];
  // ISO dates compare as text.
  for (let date = from; date <= to; date = dayAfter(date)) {
    if (date === from || date === to || !legacySchedule || isOpenWeekday(date) || saved?.has(date)) {
      days.push(date);
    }
  }
  return days;
}

/** Whether `a` and `b` close the same services, for the same reason and note. */
export function sameClosure(a: StaffClosure, b: StaffClosure): boolean {
  return (
    a.noticeId === b.noticeId &&
    a.reason === b.reason &&
    (a.note ?? "") === (b.note ?? "") &&
    a.services.length === b.services.length &&
    a.services.every((service) => b.services.includes(service))
  );
}

/**
 * A backdated range can fill a gap between the first saved day and the
 * rest of a vacation. Only unlinked past days can take on the current
 * closure's link. Never infer a link from an announcement's dates or text.
 */
export function backdatedExtension<C extends StaffClosure>(
  from: string, to: string, rows: readonly C[], today: string, legacySchedule: boolean,
): C | undefined {
  if (from >= today || to < today) return;
  const selected = rows.filter((day) => day.date >= from && day.date <= to);
  if (!selected.length) return;
  // When the pick ends on a Tuesday, Wednesday can confirm the link
  // across the day off without becoming part of the edit.
  const current = selected.find((day) => day.date === today)
    ?? (legacySchedule ? closureAcrossDayOff(today, rows) : undefined);
  const source = current ?? selected[0];
  if (source.date > today) return;
  const matches = selected.every((day) => {
    const canLink = current?.noticeId && day.date < today && !day.noticeId;
    return sameClosure(source, canLink ? { ...day, noticeId: current.noticeId } : day);
  });
  return matches ? source : undefined;
}

/**
 * Linking a notice requires the same saved closure across the range.
 * A saved Tuesday inside the range must match, even though it can be absent.
 */
export function sharedClosure<C extends StaffClosure>(
  from: string,
  to: string,
  closures: readonly C[],
  legacySchedule = true,
): C | undefined {
  if (to < from || daysInSpan(from, to) > MAX_CLOSURE_DAYS) return undefined;
  const byDate = new Map(closures.map((c) => [c.date, c]));
  const first = byDate.get(from);
  if (!first) return undefined;
  const days = closableDays(from, to, legacySchedule, byDate);
  return days.every((day) => {
    const closure = byDate.get(day);
    return closure !== undefined && sameClosure(closure, first);
  })
    ? first
    : undefined;
}

/** An unsaved Tuesday belongs to a closure only when both neighbours agree. */
export function closureAcrossDayOff<C extends StaffClosure>(date: string, rows: readonly C[]) {
  if (isOpenWeekday(date)) return undefined;
  const before = dayBefore(date);
  const after = dayAfter(date);
  const previous = rows.find((row) => row.date === before);
  const next = rows.find((row) => row.date === after);
  return previous && next && sameClosure(previous, next) ? previous : undefined;
}

/**
 * Include neighbours for editing. A Tuesday without a row can be inside the
 * saved period, or extend it by one day. Only the latter needs a date change.
 * Publishing a notice still requires both endpoints to have been saved.
 */
export function closureForEdit<C extends StaffClosure>(
  from: string, to: string, rows: readonly C[], legacySchedule = true,
) {
  if (to < from || daysInSpan(from, to) > MAX_CLOSURE_DAYS) return undefined;
  const missing = (date: string) =>
    legacySchedule && !isOpenWeekday(date) && !rows.some((row) => row.date === date);
  const startMissing = missing(from);
  const endMissing = missing(to);
  if (from === to && startMissing) {
    const closure = closureAcrossDayOff(from, rows);
    return closure && { closure, extendsRange: false };
  }
  const closure = sharedClosure(
    startMissing ? dayAfter(from) : from,
    endMissing ? dayBefore(to) : to,
    rows, legacySchedule,
  );
  if (!closure) return undefined;
  const extendsRange = (startMissing && !closureAcrossDayOff(from, rows)) ||
    (endMissing && !closureAcrossDayOff(to, rows));
  return { closure, extendsRange };
}

/** Whether two rows are consecutive parts of the same closure, before splitting long runs. */
export function continuesClosure(previous: StaffClosure, next: StaffClosure, legacySchedule: boolean): boolean {
  const tomorrow = dayAfter(previous.date);
  return (next.date === tomorrow || (legacySchedule && next.date === firstServiceDay(tomorrow))) &&
    sameClosure(previous, next);
}

/**
 * `closures`, sorted by date, in runs of the same closure on consecutive
 * days (a Tuesday in between doesn't break one): a vacation saved at once
 * comes back as one run. A run spans `MAX_CLOSURE_DAYS` at most, so picking
 * it can always edit or remove it.
 */
export function groupClosures<C extends StaffClosure>(
  closures: readonly C[],
  legacySchedule = true,
): C[][] {
  const runs: C[][] = [];
  for (const closure of closures) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (
      last &&
      continuesClosure(last, closure, legacySchedule) &&
      daysInSpan(run[0].date, closure.date) <= MAX_CLOSURE_DAYS
    ) {
      run.push(closure);
    } else {
      runs.push([closure]);
    }
  }
  return runs;
}

export function isClosedSlot(
  closure: BookingClosure | undefined,
  time: string,
): boolean {
  return (
    closure?.services.some((service) =>
      SERVICE_SLOTS[service].includes(time),
    ) ?? false
  );
}

/** The service that can still be booked that day, if exactly one is closed. */
function openService(services: readonly Service[]): Service | undefined {
  if (services.includes("lunch") && services.includes("dinner")) {
    return undefined;
  }
  return services.includes("lunch") ? "dinner" : "lunch";
}

const MEAL = { lunch: "el almuerzo", dinner: "la cena" } as const;
const VERB = { lunch: "almorzar", dinner: "cenar" } as const;
const TIME_OF_DAY = { lunch: "al mediodía", dinner: "a la noche" } as const;

/** Why the restaurant is closed, after "está cerrado". */
const CLOSED_BECAUSE: Record<Exclude<ClosureReason, "nearly_full">, string> = {
  private_event: " por un evento privado",
  vacation: " por vacaciones",
  closed: "",
};

/** The notice shown in place of the closed service's time slots. */
export function closureNotice(closure: BookingClosure): NoticeSegment[] {
  const day = formatClosureDay(closure.date);
  const { range } = closure;
  const period = range && range.from !== range.to
    ? `Del ${formatClosureDays(range.from, range.to)}`
    : undefined;
  const open = openService(closure.services);
  const closed = open === "lunch" ? "dinner" : "lunch";

  if (closure.reason === "nearly_full") {
    const inquiry = {
      label: "Escribinos por WhatsApp",
      whatsappMessage: open
        ? `¡Hola! Quería consultar si tienen lugar para ${VERB[closed]} el ${day}.`
        : `¡Hola! Quería consultar si tienen lugar el ${day}.`,
    };
    const when = period ?? (open ? `Para ${MEAL[closed]} del ${day}` : `Para el ${day}`);
    const service = period && open ? ` para ${MEAL[closed]}` : "";
    return [
      `${when} ya tenemos el salón casi completo${service}. `,
      inquiry,
      " y te confirmamos si todavía hay lugar." +
        (open ? ` Para ${MEAL[open]} podés reservar acá como siempre.` : ""),
    ];
  }

  if (!period && closure.reason === "private_event" && open) {
    return [`${SERVICE_LABELS[closed]} no disponible por un evento privado`];
  }

  const why = CLOSED_BECAUSE[closure.reason];
  if (!open) return [`${period ?? `El ${day}`} el restaurante está cerrado${why}.`];
  if (period) {
    return [`${period} no ofrecemos ${SERVICE_LABELS[closed].toLowerCase()}${why}. Podés reservar para ${MEAL[open]} los días de atención.`];
  }
  return [`El ${day} ${TIME_OF_DAY[closed]} el restaurante está cerrado${why}. Podés reservar para ${MEAL[open]}.`];
}

/** The time field's error when a closed slot of `closure`'s date is picked. */
export function closedSlotMessage(closure: BookingClosure): string {
  const open = openService(closure.services);
  switch (closure.reason) {
    case "nearly_full":
      return open
        ? `Este horario está casi completo. Consultanos disponibilidad por WhatsApp o elegí un horario para ${MEAL[open]}.`
        : "Este horario está casi completo. Consultanos disponibilidad por WhatsApp.";
    case "private_event":
      return open
        ? "Este horario no está disponible por un evento privado. Elegí otro horario."
        : "Este día no está disponible por un evento privado. Elegí otra fecha.";
    case "vacation":
      return open
        ? "Este horario no está disponible por vacaciones. Elegí otro horario."
        : "Este día el restaurante está cerrado por vacaciones. Elegí otra fecha.";
    case "closed":
      return open
        ? "Este horario no está disponible. Elegí otro horario."
        : "Este día el restaurante está cerrado. Elegí otra fecha.";
  }
}

import { DINNER_SLOTS, LUNCH_SLOTS, parseLocalDate } from "./booking";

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
}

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

/** The note shown under the date picker when `closure`'s date is picked. */
export function closureNotice(closure: BookingClosure): NoticeSegment[] {
  const day = formatClosureDay(closure.date);
  const open = openService(closure.services);
  const closed = open === "lunch" ? "dinner" : "lunch";

  if (closure.reason === "nearly_full") {
    const inquiry = {
      label: "Escribinos por WhatsApp",
      whatsappMessage: open
        ? `¡Hola! Quería consultar si tienen lugar para ${VERB[closed]} el ${day}.`
        : `¡Hola! Quería consultar si tienen lugar el ${day}.`,
    };
    return open
      ? [
          `Para ${MEAL[closed]} del ${day} ya tenemos el salón casi completo. `,
          inquiry,
          ` y te confirmamos si todavía hay lugar. Para ${MEAL[open]} podés reservar acá como siempre.`,
        ]
      : [
          `Para el ${day} ya tenemos el salón casi completo. `,
          inquiry,
          " y te confirmamos si todavía hay lugar.",
        ];
  }

  const why = CLOSED_BECAUSE[closure.reason];
  return open
    ? [
        `El ${day} ${TIME_OF_DAY[closed]} el restaurante está cerrado${why}. Podés reservar para ${MEAL[open]}.`,
      ]
    : [`El ${day} el restaurante está cerrado${why}.`];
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

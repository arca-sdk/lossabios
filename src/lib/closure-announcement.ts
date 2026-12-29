import type { Doc } from "../../convex/_generated/dataModel";
import type { NoticeIndicator } from "../../convex/lib/notices";
import { REASON_LABELS, SERVICE_LABELS, formatClosureDays, formatServices } from "./booking-closures";

export type ClosureForNotice = Pick<Doc<"bookingClosures">, "services" | "reason"> & {
  from: string;
  to: string;
};

/** Whitelist the fields used for a public draft. In particular, never copy a staff note. */
export function closureForNotice(run: Doc<"bookingClosures">[]): ClosureForNotice {
  const { date, services, reason } = run[0];
  return { from: date, to: run[run.length - 1].date, services, reason };
}

export function closureSummary({ from, to, services, reason }: ClosureForNotice) {
  return [REASON_LABELS[reason], formatServices(services), formatClosureDays(from, to)].join(" · ");
}

const day = new Intl.DateTimeFormat("es-AR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

function dateLabel(date: string) {
  return day.format(new Date(date + "T00:00:00Z")).replace(",", "");
}

export function closureAnnouncement({ from, to, reason, services }: ClosureForNotice) {
  const dates = from === to ? `El ${dateLabel(from)}` : `Del ${dateLabel(from)} al ${dateLabel(to)}`;
  const service = services.length === 1 ? services[0] : undefined;
  const when = service ? (service === "lunch" ? " al mediodía" : " a la noche") : "";
  const explanation = {
    nearly_full: "tenemos el salón casi completo. Consultanos por WhatsApp",
    private_event: "estamos cerrados por un evento privado",
    vacation: "estamos cerrados por vacaciones",
    closed: "estamos cerrados",
  };
  const label = reason === "vacation" ? "Cerrado por vacaciones" : REASON_LABELS[reason];
  const indicator: NoticeIndicator = {
    label: service ? `${SERVICE_LABELS[service]} · ${label}` : label,
    color: reason === "nearly_full" || reason === "private_event" ? "orange" : "red",
    startDate: from,
    endDate: to,
  };
  return {
    startDate: from,
    endDate: to,
    message: `${dates}${when} ${explanation[reason]}.`,
    indicator,
  };
}

import { useMemo, useState } from "react";
import { convexQuery, useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  SERVICE_LABELS,
  SERVICE_SLOTS,
  type Service,
} from "@/lib/booking-closures";
import { api } from "../../convex/_generated/api";
import { formatWhatsappNumber } from "../../convex/lib/phone";
import { latestSubmission } from "../../convex/lib/repeats";
import {
  RESTAURANT_NAME,
  addDays,
  formatLongDate,
  formatPeople,
  parseISODate,
  restaurantNow,
} from "../../convex/lib/reservationRules";

export const Route = createFileRoute("/admin/_authed/_admin/reservas")({
  component: BookingsPage,
});

type Booking = FunctionReturnType<
  typeof api.reservations.listForDay
>["bookings"][number];
type WhatsappStatus = Booking["whatsappStatus"];

const SERVICES: Service[] = ["lunch", "dinner"];

/** Best first: a booking counts as delivered if any of its sends arrived. */
const DELIVERY_ORDER: WhatsappStatus[] = [
  "read",
  "delivered",
  "sent",
  "accepted",
  "queued",
  "failed",
  "not_configured",
];

const DELIVERY_BADGES: Record<
  WhatsappStatus,
  { label: string; variant: "secondary" | "outline" | "destructive" }
> = {
  read: { label: "Leída", variant: "secondary" },
  delivered: { label: "Entregada", variant: "secondary" },
  sent: { label: "Enviada", variant: "outline" },
  accepted: { label: "Enviando", variant: "outline" },
  queued: { label: "Enviando", variant: "outline" },
  failed: { label: "No le llegó", variant: "destructive" },
  not_configured: { label: "Sin enviar", variant: "destructive" },
};

const submittedAt = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * The confirmation that got furthest among the booking and its repeats.
 * Only those with the latest name and party size count: an earlier one for
 * a different party doesn't confirm what the customer asked for last.
 */
function deliveryOf(booking: Booking): WhatsappStatus {
  const latest = latestSubmission(booking);
  const statuses = [booking, ...booking.repeats]
    .filter((b) => b.name === latest.name && b.people === latest.people)
    .map((b) => b.whatsappStatus);
  return DELIVERY_ORDER.find((s) => statuses.includes(s)) ?? "queued";
}

function isUndelivered(booking: Booking): boolean {
  const status = deliveryOf(booking);
  return status === "failed" || status === "not_configured";
}

function serviceOf(time: string): Service {
  return SERVICE_SLOTS.lunch.includes(time) ? "lunch" : "dinner";
}

/** Opens the chat with the customer, with `message` typed if given. */
function customerChatUrl(phone: string, message?: string): string {
  const base = `https://wa.me/${phone.replace(/^\+/, "")}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

/** Bookings made on the website, one day at a time. */
function BookingsPage() {
  const today = useMemo(() => restaurantNow().date, []);
  const [date, setDate] = useState(today);

  // See the closures page: wait for the Clerk token, and "skip" rather than
  // `enabled`, which the Convex adapter ignores.
  const { isAuthenticated } = useConvexAuth();
  const { data, isError } = useQuery(
    convexQuery(
      api.reservations.listForDay,
      isAuthenticated ? { date } : "skip",
    ),
  );
  const bookings = data?.bookings;

  const changeStatus = useConvexMutation(api.reservations.setStatus);
  const setStatus = useMutation({ mutationFn: changeStatus });

  const undelivered = (bookings ?? []).filter(
    (b) => b.status === "confirmed" && isUndelivered(b),
  ).length;

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Reservas</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Las reservas hechas en la página. Cuando un cliente pida cancelar por
          WhatsApp, cancelala acá para que no cuente en el día.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Día anterior"
          onClick={() => setDate(addDays(date, -1))}
        >
          <ChevronLeft />
        </Button>
        <Input
          type="date"
          aria-label="Fecha"
          value={date}
          onChange={(event) => {
            if (parseISODate(event.target.value)) setDate(event.target.value);
          }}
          className="w-auto"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Día siguiente"
          onClick={() => setDate(addDays(date, 1))}
        >
          <ChevronRight />
        </Button>
        {date !== today ? (
          <Button type="button" variant="ghost" onClick={() => setDate(today)}>
            Hoy
          </Button>
        ) : null}
        <span className="text-sm font-medium capitalize">
          {formatLongDate(date)}
        </span>
      </div>

      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar las reservas</AlertTitle>
          <AlertDescription>
            Recargá la página para reintentar.
          </AlertDescription>
        </Alert>
      ) : null}

      {data?.truncated ? (
        <Alert variant="destructive">
          <AlertTitle>Faltan reservas en esta lista</AlertTitle>
          <AlertDescription>
            Este día recibió más envíos de los que la página puede mostrar, así
            que la lista y los totales están incompletos. Avisale a quien
            mantiene la página.
          </AlertDescription>
        </Alert>
      ) : null}

      {undelivered > 0 ? (
        <Alert variant="destructive">
          <AlertTitle>
            {undelivered === 1
              ? "A un cliente no le llegó la confirmación"
              : `A ${undelivered} clientes no les llegó la confirmación`}
          </AlertTitle>
          <AlertDescription>
            Su reserva está hecha igual. Escribiles desde el WhatsApp del
            restaurante con el botón de cada reserva.
          </AlertDescription>
        </Alert>
      ) : null}

      {SERVICES.map((service) => {
        const list = (bookings ?? []).filter(
          (b) => serviceOf(b.time) === service,
        );
        const confirmed = list.filter((b) => b.status === "confirmed");
        const people = confirmed.reduce(
          (sum, b) => sum + latestSubmission(b).people,
          0,
        );
        return (
          <Card key={service}>
            <CardHeader>
              <CardTitle>{SERVICE_LABELS[service]}</CardTitle>
              <CardDescription>
                {bookings === undefined
                  ? "Cargando…"
                  : confirmed.length === 0
                    ? "Sin reservas."
                    : `${confirmed.length} ${confirmed.length === 1 ? "reserva" : "reservas"} · ${formatPeople(people)}`}
              </CardDescription>
            </CardHeader>
            {list.length > 0 ? (
              <CardContent>
                <ul className="divide-y">
                  {list.map((booking) => (
                    <BookingRow
                      key={booking._id}
                      booking={booking}
                      date={date}
                      pending={
                        setStatus.isPending &&
                        setStatus.variables?.id === booking._id
                      }
                      failed={
                        setStatus.isError &&
                        setStatus.variables?.id === booking._id
                      }
                      onSetStatus={(status) =>
                        setStatus.mutate({ id: booking._id, status })
                      }
                    />
                  ))}
                </ul>
              </CardContent>
            ) : null}
          </Card>
        );
      })}
    </>
  );
}

function BookingRow({
  booking,
  date,
  pending,
  failed,
  onSetStatus,
}: {
  booking: Booking;
  date: string;
  pending: boolean;
  failed: boolean;
  onSetStatus: (status: "confirmed" | "cancelled") => void;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const cancelled = booking.status === "cancelled";
  const delivery = DELIVERY_BADGES[deliveryOf(booking)];
  const undelivered = !cancelled && isUndelivered(booking);
  // Show what the customer asked for last; earlier submissions go below.
  const latest = latestSubmission(booking);
  const earlier = [booking, ...booking.repeats]
    .filter((submission) => submission !== latest)
    .sort((a, b) => a._creationTime - b._creationTime);
  const summary = `${formatLongDate(date)} a las ${booking.time} hs, ${formatPeople(latest.people)}`;

  return (
    <li className="flex flex-col gap-2 py-3">
      <div
        className={
          cancelled ? "flex flex-col gap-1 opacity-60" : "flex flex-col gap-1"
        }
      >
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold tabular-nums">{booking.time}</span>
          <span
            className={cancelled ? "font-medium line-through" : "font-medium"}
          >
            {latest.name}
          </span>
          <span className="text-sm text-muted-foreground">
            {formatPeople(latest.people)}
          </span>
        </div>
        <a
          href={customerChatUrl(booking.phone)}
          target="_blank"
          rel="noopener noreferrer"
          className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          {formatWhatsappNumber(booking.phone)}
        </a>
        {latest.notes ? (
          <p className="text-sm whitespace-pre-line">{latest.notes}</p>
        ) : null}
        <div className="flex flex-wrap gap-1.5">
          {cancelled ? <Badge variant="outline">Cancelada</Badge> : null}
          <Badge
            variant={delivery.variant}
            title={undelivered ? booking.whatsappError : undefined}
          >
            WhatsApp: {delivery.label}
          </Badge>
        </div>
        {earlier.length > 0 ? (
          <div className="text-xs text-muted-foreground">
            <p>
              La envió {earlier.length + 1} veces; arriba está el último envío.
              Los anteriores:
            </p>
            <ul>
              {earlier.map((submission) => (
                <li key={submission._id}>
                  {submittedAt.format(submission._creationTime)} ·{" "}
                  {submission.name} · {formatPeople(submission.people)}
                  {submission.notes ? ` · ${submission.notes}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {undelivered ? (
          <a
            href={customerChatUrl(
              booking.phone,
              `¡Hola ${latest.name}! Te escribimos de ${RESTAURANT_NAME}: tu reserva para el ${summary} está confirmada. ¡Te esperamos!`,
            )}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Escribirle por WhatsApp
          </a>
        ) : null}
        {cancelled ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => onSetStatus("confirmed")}
          >
            {pending ? "Restaurando…" : "Restaurar"}
          </Button>
        ) : confirmingCancel ? (
          <>
            <span className="text-sm">¿Cancelar esta reserva?</span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={pending}
              onClick={() => {
                onSetStatus("cancelled");
                setConfirmingCancel(false);
              }}
            >
              Sí, cancelar
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmingCancel(false)}
            >
              No
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => setConfirmingCancel(true)}
          >
            {pending ? "Cancelando…" : "Cancelar reserva"}
          </Button>
        )}
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            No se pudo guardar. Revisá la conexión y probá de nuevo.
          </p>
        ) : null}
      </div>
    </li>
  );
}

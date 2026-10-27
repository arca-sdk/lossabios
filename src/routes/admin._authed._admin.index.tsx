import { useEffect, useRef, useState } from "react";
import { convexQuery, useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";

import {
  BookingForm,
  type BookingToEdit,
  type SavedBooking,
} from "@/components/booking-form";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  groupByDate,
  serviceOf,
  serviceTotals,
  type ServiceTotals,
} from "@/lib/admin-bookings";
import {
  SERVICE_LABELS,
  formatClosureDay,
  type Service,
} from "@/lib/booking-closures";
import { cn } from "@/lib/utils";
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

export const Route = createFileRoute("/admin/_authed/_admin/")({
  // `?dia=YYYY-MM-DD` lists that day alone; without it, everything ahead.
  validateSearch: (search: Record<string, unknown>): { dia?: string } =>
    typeof search.dia === "string" && parseISODate(search.dia)
      ? { dia: search.dia }
      : {},
  component: BookingsPage,
});

type Booking = FunctionReturnType<
  typeof api.reservations.listUpcoming
>["bookings"][number];
type WhatsappStatus = Booking["whatsappStatus"];

const SERVICES: Service[] = ["lunch", "dinner"];

/**
 * Best first: a booking counts as delivered if any of its sends arrived.
 * "skipped" goes last: when a staff booking without a confirmation gets a
 * repeat from /reserva, that repeat's send is the one to show.
 */
const DELIVERY_ORDER: WhatsappStatus[] = [
  "read",
  "delivered",
  "sent",
  "accepted",
  "queued",
  "failed",
  "not_configured",
  "skipped",
];

/**
 * Filled, without the outline of a button: they say what happened to the
 * booking, and the buttons below it are what can be done.
 */
const DELIVERY_BADGES: Record<
  WhatsappStatus,
  { label: string; variant: "secondary" | "destructive" }
> = {
  read: { label: "Leída", variant: "secondary" },
  delivered: { label: "Entregada", variant: "secondary" },
  sent: { label: "Enviada", variant: "secondary" },
  accepted: { label: "Enviando", variant: "secondary" },
  queued: { label: "Enviando", variant: "secondary" },
  failed: { label: "No le llegó", variant: "destructive" },
  not_configured: { label: "Sin enviar", variant: "destructive" },
  // Added in /admin with the box unticked: nothing was meant to be sent.
  skipped: { label: "No enviada", variant: "secondary" },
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

/** "sin reservas", or "3 reservas · 14 personas". */
function formatTotals({ bookings, people }: ServiceTotals): string {
  if (bookings === 0) return "sin reservas";
  return `${bookings} ${bookings === 1 ? "reserva" : "reservas"} · ${formatPeople(people)}`;
}

/** "Hoy" for today, "Mañana" for tomorrow, nothing for later days. */
function relativeDay(date: string, today: string): string | undefined {
  if (date === today) return "Hoy";
  if (date === addDays(today, 1)) return "Mañana";
  return undefined;
}

/** Opens the chat with the customer, with `message` typed if given. */
function customerChatUrl(phone: string, message?: string): string {
  const base = `https://wa.me/${phone.replace(/^\+/, "")}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

const viewLinkClass =
  "rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-background data-[status=active]:text-foreground data-[status=active]:shadow-sm";

/**
 * The restaurant's date, kept current while the page stays open (a tablet
 * left on overnight), so "Hoy" and the upcoming list move on at midnight.
 */
function useRestaurantToday(): string {
  const [today, setToday] = useState(() => restaurantNow().date);
  useEffect(() => {
    const id = setInterval(() => setToday(restaurantNow().date), 60_000);
    return () => clearInterval(id);
  }, []);
  return today;
}

/** The form above the list: adding a booking, or changing one. */
type OpenForm = { kind: "add" } | { kind: "edit"; booking: BookingToEdit };

/** Bookings made on the website: everything ahead, or one day at a time. */
function BookingsPage() {
  const { dia } = Route.useSearch();
  const today = useRestaurantToday();
  const [form, setForm] = useState<OpenForm>();
  const [saved, setSaved] = useState<SavedBooking>();
  const openForm = (next: OpenForm) => {
    setSaved(undefined);
    setForm(next);
  };

  // "Modificar reserva" is on a booking further down: bring the form up.
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (form?.kind === "edit") {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [form]);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Reservas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Las reservas hechas en la página y las que agrega el equipo. Los
            clientes pueden cancelar con el botón de su confirmación por
            WhatsApp; si te piden cancelar por el chat, cancelala acá para que
            no cuente en el día, y si te piden un cambio, modificala. Una
            reserva cancelada se puede restaurar, o eliminar si no hace falta
            guardarla.
          </p>
        </div>
        {!form ? (
          <Button type="button" onClick={() => openForm({ kind: "add" })}>
            <Plus />
            Agregar reserva
          </Button>
        ) : null}
      </div>

      {form ? (
        <div ref={formRef} className="scroll-mt-4">
          <BookingForm
            key={form.kind === "edit" ? form.booking._id : "add"}
            booking={form.kind === "edit" ? form.booking : undefined}
            // The day on screen, unless it's already past.
            defaultDate={dia && dia >= today ? dia : today}
            onSaved={(booking) => {
              setSaved(booking);
              setForm(undefined);
            }}
            onClose={() => setForm(undefined)}
          />
        </div>
      ) : null}

      {saved ? <SavedAlert booking={saved} /> : null}

      <nav
        aria-label="Vista"
        className="flex w-fit gap-1 rounded-lg bg-muted p-1 text-sm"
      >
        {/* `exact` compares the search too: active only on its own view. */}
        <Link
          to="/admin"
          activeOptions={{ exact: true }}
          className={viewLinkClass}
        >
          Próximas
        </Link>
        <Link
          to="/admin"
          search={{ dia: dia ?? today }}
          activeOptions={{ exact: true }}
          className={viewLinkClass}
        >
          Por día
        </Link>
      </nav>

      {dia ? (
        <DayView
          date={dia}
          today={today}
          onEdit={(booking) => openForm({ kind: "edit", booking })}
        />
      ) : (
        <UpcomingView
          today={today}
          onEdit={(booking) => openForm({ kind: "edit", booking })}
        />
      )}
    </>
  );
}

/** The booking just added or changed, and what the customer was told. */
function SavedAlert({ booking }: { booking: SavedBooking }) {
  const summary = `${formatLongDate(booking.date)} a las ${booking.time} hs, ${formatPeople(booking.people)}`;
  if (booking.kind === "added") {
    return (
      <Alert>
        <AlertTitle>Reserva agregada</AlertTitle>
        <AlertDescription>
          {booking.name}, {summary}.{" "}
          {booking.sendConfirmation
            ? "Le estamos mandando la confirmación por WhatsApp; la reserva en la lista muestra si le llegó."
            : "No le mandamos nada por WhatsApp."}
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert>
      <AlertTitle>Reserva modificada</AlertTitle>
      <AlertDescription>
        {booking.name}, {summary}.
        {booking.tellCustomer
          ? " No le mandamos nada al cliente: avisale del cambio por WhatsApp."
          : null}
      </AlertDescription>
      {booking.tellCustomer ? (
        // Outside the description, which underlines its links.
        <a
          href={customerChatUrl(
            booking.phone,
            `¡Hola ${booking.name}! Te escribimos de ${RESTAURANT_NAME}: cambiamos tu reserva, ahora es para el ${summary}. ¡Te esperamos!`,
          )}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "mt-2 w-fit",
          )}
        >
          Avisarle por WhatsApp
        </a>
      ) : null}
    </Alert>
  );
}

/** Every booking from today on: a summary of each day, then its bookings. */
function UpcomingView({
  today,
  onEdit,
}: {
  today: string;
  onEdit: (booking: BookingToEdit) => void;
}) {
  // See the closures page: wait for the Clerk token, and "skip" rather than
  // `enabled`, which the Convex adapter ignores.
  const { isAuthenticated } = useConvexAuth();
  const { data, isError } = useQuery(
    convexQuery(
      api.reservations.listUpcoming,
      isAuthenticated ? { from: today } : "skip",
    ),
  );
  const days = groupByDate(data?.bookings ?? []);

  return (
    <>
      <ListAlerts
        isError={isError}
        bookings={data?.bookings}
        truncated={
          data?.missingFrom
            ? `Hay más reservas de las que la página puede mostrar juntas: faltan las del ${formatLongDate(data.missingFrom)} en adelante, y los totales y avisos de esta página cuentan solo los días que se ven. Para los demás, usá la vista por día. Avisale a quien mantiene la página.`
            : undefined
        }
      />

      {data === undefined ? (
        isError ? null : (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        )
      ) : days.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              No hay reservas de hoy en adelante.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Resumen</CardTitle>
              <CardDescription>
                Personas y reservas confirmadas de cada servicio. Tocá un día
                para ir a sus reservas.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Día</TableHead>
                    {SERVICES.map((service) => (
                      <TableHead key={service}>
                        {SERVICE_LABELS[service]}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {days.map((day) => (
                    <TableRow key={day.date}>
                      {/* Wraps on phones, so the three columns fit. */}
                      <TableCell className="whitespace-normal">
                        <a
                          href={`#dia-${day.date}`}
                          className="font-medium capitalize underline-offset-4 hover:underline"
                        >
                          {formatClosureDay(day.date)}
                        </a>
                        {relativeDay(day.date, today) ? (
                          <span className="block text-xs text-muted-foreground">
                            {relativeDay(day.date, today)}
                          </span>
                        ) : null}
                      </TableCell>
                      {SERVICES.map((service) => (
                        <TotalsCell
                          key={service}
                          totals={serviceTotals(day.bookings, service)}
                        />
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {days.map((day) => (
            <Card
              key={day.date}
              id={`dia-${day.date}`}
              className="scroll-mt-4"
            >
              <CardHeader>
                <CardTitle className="capitalize">
                  {[relativeDay(day.date, today), formatLongDate(day.date)]
                    .filter(Boolean)
                    .join(" · ")}
                </CardTitle>
                <CardDescription>
                  {SERVICES.map(
                    (service) =>
                      `${SERVICE_LABELS[service]}: ${formatTotals(serviceTotals(day.bookings, service))}`,
                  ).join(". ")}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {SERVICES.map((service) => {
                  const list = day.bookings.filter(
                    (b) => serviceOf(b.time) === service,
                  );
                  if (list.length === 0) return null;
                  return (
                    <section key={service}>
                      <h2 className="text-sm font-semibold text-muted-foreground">
                        {SERVICE_LABELS[service]}
                      </h2>
                      <ul className="divide-y">
                        {list.map((booking) => (
                          <BookingRow
                            key={booking._id}
                            booking={booking}
                            onEdit={onEdit}
                          />
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </>
  );
}

function TotalsCell({ totals }: { totals: ServiceTotals }) {
  if (totals.bookings === 0) {
    return <TableCell className="text-muted-foreground">—</TableCell>;
  }
  return (
    <TableCell className="tabular-nums">
      <span className="font-medium">{formatPeople(totals.people)}</span>
      <span className="block text-xs text-muted-foreground">
        {totals.bookings} {totals.bookings === 1 ? "reserva" : "reservas"}
      </span>
    </TableCell>
  );
}

/** One day at a time, past days included. */
function DayView({
  date,
  today,
  onEdit,
}: {
  date: string;
  today: string;
  onEdit: (booking: BookingToEdit) => void;
}) {
  const navigate = Route.useNavigate();
  const goTo = (next: string) =>
    navigate({ search: { dia: next }, replace: true });

  const { isAuthenticated } = useConvexAuth();
  const { data, isError } = useQuery(
    convexQuery(
      api.reservations.listForDay,
      isAuthenticated ? { date } : "skip",
    ),
  );
  const bookings = data?.bookings;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Día anterior"
          onClick={() => goTo(addDays(date, -1))}
        >
          <ChevronLeft />
        </Button>
        <Input
          type="date"
          aria-label="Fecha"
          value={date}
          onChange={(event) => {
            if (parseISODate(event.target.value)) goTo(event.target.value);
          }}
          className="w-auto"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Día siguiente"
          onClick={() => goTo(addDays(date, 1))}
        >
          <ChevronRight />
        </Button>
        {date !== today ? (
          <Button type="button" variant="ghost" onClick={() => goTo(today)}>
            Hoy
          </Button>
        ) : null}
        <span className="text-sm font-medium capitalize">
          {formatLongDate(date)}
        </span>
      </div>

      <ListAlerts
        isError={isError}
        bookings={bookings}
        truncated={
          data?.truncated
            ? "Este día recibió más envíos de los que la página puede mostrar, así que la lista y los totales están incompletos. Avisale a quien mantiene la página."
            : undefined
        }
      />

      {SERVICES.map((service) => {
        const list = (bookings ?? []).filter(
          (b) => serviceOf(b.time) === service,
        );
        const totals = serviceTotals(list, service);
        return (
          <Card key={service}>
            <CardHeader>
              <CardTitle>{SERVICE_LABELS[service]}</CardTitle>
              <CardDescription>
                {bookings === undefined
                  ? "Cargando…"
                  : totals.bookings === 0
                    ? "Sin reservas."
                    : formatTotals(totals)}
              </CardDescription>
            </CardHeader>
            {list.length > 0 ? (
              <CardContent>
                <ul className="divide-y">
                  {list.map((booking) => (
                    <BookingRow
                      key={booking._id}
                      booking={booking}
                      onEdit={onEdit}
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

/**
 * Why the list can't be trusted (it didn't load, or `truncated` says what's
 * missing), and how many customers didn't get their confirmation.
 */
function ListAlerts({
  isError,
  bookings,
  truncated,
}: {
  isError: boolean;
  bookings: Booking[] | undefined;
  truncated: string | undefined;
}) {
  const undelivered = (bookings ?? []).filter(
    (b) => b.status === "confirmed" && isUndelivered(b),
  ).length;

  return (
    <>
      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar las reservas</AlertTitle>
          <AlertDescription>
            Recargá la página para reintentar.
          </AlertDescription>
        </Alert>
      ) : null}

      {truncated ? (
        <Alert variant="destructive">
          <AlertTitle>Faltan reservas en esta lista</AlertTitle>
          <AlertDescription>{truncated}</AlertDescription>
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
    </>
  );
}

/**
 * One booking and its actions. Each row has its own mutations, so changes on
 * several rows at once each keep their own pending state and error. Changing
 * the booking happens in the page's form (`onEdit`).
 */
function BookingRow({
  booking,
  onEdit,
}: {
  booking: Booking;
  onEdit: (booking: BookingToEdit) => void;
}) {
  const changeStatus = useConvexMutation(api.reservations.setStatus);
  const setStatus = useMutation({ mutationFn: changeStatus });
  const removeBooking = useConvexMutation(api.reservations.remove);
  const remove = useMutation({ mutationFn: removeBooking });
  const pending = setStatus.isPending;
  const removing = remove.isPending;
  const error = setStatus.isError
    ? "No se pudo guardar. Revisá la conexión y probá de nuevo."
    : remove.isError
      ? "No se pudo eliminar. Revisá la conexión y probá de nuevo."
      : undefined;
  const onSetStatus = (status: "confirmed" | "cancelled") => {
    remove.reset();
    setStatus.mutate({ id: booking._id, status });
  };
  const onRemove = () => {
    setStatus.reset();
    remove.mutate({ id: booking._id });
  };

  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const cancelled = booking.status === "cancelled";
  const delivery = DELIVERY_BADGES[deliveryOf(booking)];
  const undelivered = !cancelled && isUndelivered(booking);
  // Show what the customer asked for last; earlier submissions go below.
  const latest = latestSubmission(booking);
  const earlier = [booking, ...booking.repeats]
    .filter((submission) => submission !== latest)
    .sort((a, b) => a._creationTime - b._creationTime);
  const summary = `${formatLongDate(booking.date)} a las ${booking.time} hs, ${formatPeople(latest.people)}`;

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
          {cancelled ? (
            <Badge variant="secondary">
              {booking.cancelledByCustomer
                ? "La canceló el cliente"
                : "Cancelada"}
            </Badge>
          ) : null}
          {booking.addedByStaff ? (
            <Badge variant="secondary">La agregó el equipo</Badge>
          ) : null}
          {booking.editedByStaff ? (
            <Badge variant="secondary">La modificó el equipo</Badge>
          ) : null}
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
            // Through `cn`, like `Button`: the outline's border has to
            // replace the base's `border-transparent`.
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Escribirle por WhatsApp
          </a>
        ) : null}
        {cancelled && confirmingRemove ? (
          <>
            <span className="text-sm">
              ¿Eliminarla? No se puede deshacer.
            </span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={removing}
              onClick={() => {
                onRemove();
                setConfirmingRemove(false);
              }}
            >
              Sí, eliminar
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmingRemove(false)}
            >
              No
            </Button>
          </>
        ) : cancelled ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending || removing}
              onClick={() => onSetStatus("confirmed")}
            >
              {pending ? "Restaurando…" : "Restaurar"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending || removing}
              onClick={() => setConfirmingRemove(true)}
            >
              {removing ? "Eliminando…" : "Eliminar"}
            </Button>
          </>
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
              variant="outline"
              size="sm"
              onClick={() => setConfirmingCancel(false)}
            >
              No
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() =>
                onEdit({
                  _id: booking._id,
                  name: latest.name,
                  phone: booking.phone,
                  date: booking.date,
                  time: booking.time,
                  people: latest.people,
                  notes: latest.notes,
                })
              }
            >
              Modificar reserva
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => setConfirmingCancel(true)}
            >
              {pending ? "Cancelando…" : "Cancelar reserva"}
            </Button>
          </>
        )}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </li>
  );
}

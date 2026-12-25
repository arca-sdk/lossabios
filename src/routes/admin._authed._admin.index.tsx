import { useEffect, useId, useState } from "react";
import { convexQuery, useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, TriangleAlert } from "lucide-react";

import {
  BookingDialog,
  type AddedBooking,
  type BookingToEdit,
} from "@/components/booking-form";
import { ConfirmationMark } from "@/components/confirmation-mark";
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
import { DateInput } from "@/components/date-input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  customerChatUrl,
  isPrivateEvent,
  serviceHoursWarning,
  serviceOf,
  serviceTotals,
  upcomingDays,
  type ServiceTotals,
} from "@/lib/admin-bookings";
import { RESTAURANT_TIME_ZONE, formatMoment } from "@/lib/admin-moment";
import { bookingSearch } from "@/lib/booking-search";
import {
  SERVICE_LABELS,
  formatClosureDay,
  type Service,
} from "@/lib/booking-closures";
import { cn } from "@/lib/utils";
import { COUNTRY_RESTRICTION_STAFF } from "@/lib/whatsapp-messages";
import { api } from "../../convex/_generated/api";
import { formatWhatsappNumber } from "../../convex/lib/phone";
import { latestSubmission } from "../../convex/lib/repeats";
import { whatsappFailureReason } from "../../convex/lib/whatsappStatus";
import {
  RESTAURANT_NAME,
  addDays,
  formatLongDate,
  formatPeople,
  restaurantNow,
} from "../../convex/lib/reservationRules";

export const Route = createFileRoute("/admin/_authed/_admin/")({
  // `?dia=YYYY-MM-DD` lists that day alone; without it, everything ahead.
  validateSearch: bookingSearch,
  component: BookingsPage,
});

type Booking = FunctionReturnType<
  typeof api.reservations.listUpcoming
>["bookings"][number];
type WhatsappStatus = Booking["whatsappStatus"];
/** A closure from Cierres; the page shows the private events among them. */
type Closure = FunctionReturnType<typeof api.bookingClosures.list>[number];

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
 * What the WhatsApp confirmation did, in the booking's details. It takes the
 * place of the column where the staff's old spreadsheet said who confirmed
 * the booking: the list shows `ConfirmationMark`, with WhatsApp's own ticks.
 */
const CONFIRMATION_DETAILS: Record<WhatsappStatus, string> = {
  read: "Le llegó por WhatsApp y la leyó.",
  delivered: "Le llegó por WhatsApp; todavía no la leyó.",
  sent: "Se la mandamos por WhatsApp; todavía no figura como entregada.",
  accepted: "Se la estamos mandando por WhatsApp.",
  queued: "Se la estamos mandando por WhatsApp.",
  failed:
    "No le llegó el WhatsApp. La reserva está hecha igual: escribile para confirmársela.",
  not_configured:
    "No se mandó el WhatsApp porque el envío no está configurado. La reserva está hecha igual: escribile para confirmársela.",
  // Added in /admin with the box unticked: the staff confirmed it themselves.
  skipped:
    "No se le mandó WhatsApp: el equipo la agregó sin enviar la confirmación.",
};

const submittedAt = new Intl.DateTimeFormat("es-AR", {
  timeZone: RESTAURANT_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * The confirmation that got furthest among the booking and its repeats.
 * Only those with the latest name and party size count: an earlier one for
 * a different party doesn't confirm what the customer asked for last. Break
 * ties with the newest submission so staff see its failure reason.
 */
function deliveryOf(booking: Booking) {
  const latest = latestSubmission(booking);
  const [best] = [booking, ...booking.repeats]
    .filter((b) => b.name === latest.name && b.people === latest.people)
    .sort((a, b) =>
      DELIVERY_ORDER.indexOf(a.whatsappStatus) - DELIVERY_ORDER.indexOf(b.whatsappStatus) ||
      b._creationTime - a._creationTime,
    );
  return { status: best.whatsappStatus, error: best.whatsappError };
}

function isUndelivered(status: WhatsappStatus): boolean {
  return status === "failed" || status === "not_configured";
}

/**
 * "sin reservas", or "3 reservas · 14 personas", followed by the cancelled
 * ones the list shows apart: "sin reservas (1 cancelada)".
 */
function formatTotals({ bookings, people, cancelled }: ServiceTotals): string {
  const confirmed =
    bookings === 0
      ? "sin reservas"
      : `${bookings} ${bookings === 1 ? "reserva" : "reservas"} · ${formatPeople(people)}`;
  if (cancelled === 0) return confirmed;
  return `${confirmed} (${cancelled} ${cancelled === 1 ? "cancelada" : "canceladas"})`;
}

/**
 * `formatTotals` of a service, after "evento privado" when it has one: just
 * that when the event is all it has.
 */
function formatService(totals: ServiceTotals, event: boolean): string {
  if (!event) return formatTotals(totals);
  if (totals.bookings + totals.cancelled === 0) return "evento privado";
  return `evento privado, ${formatTotals(totals)}`;
}

/** "Hoy" for today, "Mañana" for tomorrow, nothing for later days. */
function relativeDay(date: string, today: string): string | undefined {
  if (date === today) return "Hoy";
  if (date === addDays(today, 1)) return "Mañana";
  return undefined;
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

/** The booking dialog: adding a booking, or changing one. */
type OpenForm = { kind: "add" } | { kind: "edit"; booking: BookingToEdit };

/** Bookings made on the website: everything ahead, or one day at a time. */
function BookingsPage() {
  const { isPrimary, site, whatsappReady } = Route.useRouteContext();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { dia } = Route.useSearch();
  const today = useRestaurantToday();
  // `form` outlives `formOpen` while the dialog animates out; each opening
  // gets a new `formKey`, so it starts from a blank (or the booking's) form.
  const [form, setForm] = useState<OpenForm>();
  const [formOpen, setFormOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [added, setAdded] = useState<AddedBooking>();
  const openForm = (next: OpenForm) => {
    setAdded(undefined);
    setForm(next);
    setFormOpen(true);
    setFormKey((key) => key + 1);
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Reservas</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isPrimary || site
              ? "Las reservas hechas en la página y las que agrega el equipo."
              : "Las reservas que agrega el equipo de este restaurante."}{" "}
            {whatsappReady && "Los clientes pueden cancelar desde la confirmación por WhatsApp. "}
            Tocá una para ver los datos, modificarla o cancelarla.
          </p>
        </div>
        <Button type="button" onClick={() => openForm({ kind: "add" })}>
          <Plus />
          Agregar reserva
        </Button>
      </div>

      {form ? (
        <BookingDialog
          key={formKey}
          open={formOpen}
          booking={form.kind === "edit" ? form.booking : undefined}
          // The day on screen, unless it's already past.
          defaultDate={dia && dia >= today ? dia : today}
          onAdded={(booking) => {
            setAdded(booking);
            setFormOpen(false);
          }}
          onClose={() => setFormOpen(false)}
          onClosed={() => setForm(undefined)}
        />
      ) : null}

      {added ? <AddedAlert booking={added} /> : null}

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

      {!isLoading && !isAuthenticated ? (
        <ListAlerts isError />
      ) : dia ? (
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

/**
 * The booking just added, and what the customer was told. It shows where
 * "Agregar reserva" is, above the list; a changed booking's dialog says
 * what's next itself, where the booking is.
 */
function AddedAlert({ booking }: { booking: AddedBooking }) {
  return (
    <Alert>
      <AlertTitle>Reserva agregada</AlertTitle>
      <AlertDescription>
        {booking.name}, {formatLongDate(booking.date)} a las {booking.time} hs,{" "}
        {formatPeople(booking.people)}.{" "}
        {booking.sendConfirmation
          ? "Le estamos mandando la confirmación por WhatsApp; la reserva en la lista muestra si le llegó."
          : "No le mandamos nada por WhatsApp."}
      </AlertDescription>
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
  // Keep the server's result on screen while Clerk connects. Placeholder
  // data doesn't seed the shared "skip" key or start an anonymous subscription.
  const { isAuthenticated } = useConvexAuth();
  const { initialBookings: snapshot } = Route.useRouteContext();
  const initial =
    snapshot?.kind === "upcoming" && snapshot.from === today ? snapshot : undefined;
  const { data, isError } = useQuery({
    ...convexQuery(
      api.reservations.listUpcoming,
      isAuthenticated ? { from: today } : "skip",
    ),
    placeholderData: initial?.data,
  });
  const { data: closures, isError: closuresError } = useQuery({
    ...convexQuery(
      api.bookingClosures.list,
      isAuthenticated ? { from: today } : "skip",
    ),
    placeholderData: initial?.closures,
  });
  const days = upcomingDays(
    data?.bookings ?? [],
    closures ?? [],
    data?.missingFrom ?? undefined,
  );
  // Both, so the days with an event don't pop in after the rest. Without
  // the events, the bookings still show, under the error.
  const loading =
    data === undefined || (closures === undefined && !closuresError);

  return (
    <>
      <ListAlerts
        isError={isError || closuresError}
        bookings={data?.bookings}
        truncated={
          data?.missingFrom
            ? `Hay más reservas de las que la página puede mostrar juntas: faltan las del ${formatLongDate(data.missingFrom)} en adelante, y los totales y avisos de esta página cuentan solo los días que se ven. Para los demás, usá la vista por día. Avisale a quien mantiene la página.`
            : undefined
        }
      />

      {loading ? (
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
                Personas y reservas confirmadas de cada servicio, y los eventos
                privados. Tocá un día para ir a sus reservas.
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
                          event={eventOf(day.event, service) !== undefined}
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
                      `${SERVICE_LABELS[service]}: ${formatService(
                        serviceTotals(day.bookings, service),
                        eventOf(day.event, service) !== undefined,
                      )}`,
                  ).join(". ")}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {SERVICES.map((service) => {
                  const list = day.bookings.filter(
                    (b) => serviceOf(b.time) === service,
                  );
                  const event = eventOf(day.event, service);
                  if (list.length === 0 && !event) return null;
                  return (
                    <section key={service} className="flex flex-col gap-2">
                      <h2 className="text-sm font-semibold">
                        {SERVICE_LABELS[service]}
                      </h2>
                      {event ? (
                        <PrivateEvent event={event} today={today} />
                      ) : null}
                      {list.length > 0 ? (
                        <ServiceBookings bookings={list} onEdit={onEdit} />
                      ) : null}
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

function TotalsCell({
  totals,
  event,
}: {
  totals: ServiceTotals;
  event: boolean;
}) {
  if (totals.bookings === 0 && !event) {
    return <TableCell className="text-muted-foreground">—</TableCell>;
  }
  return (
    <TableCell className="tabular-nums">
      {event ? (
        <Badge variant="outline" className="mb-1 flex">
          Evento privado
        </Badge>
      ) : null}
      {totals.bookings > 0 ? (
        <>
          <span className="font-medium">{formatPeople(totals.people)}</span>
          <span className="block text-xs text-muted-foreground">
            {totals.bookings} {totals.bookings === 1 ? "reserva" : "reservas"}
          </span>
        </>
      ) : null}
    </TableCell>
  );
}

/** `event`, if it takes `service`. */
function eventOf(
  event: Closure | undefined,
  service: Service,
): Closure | undefined {
  return event?.services.includes(service) ? event : undefined;
}

/**
 * A private event from Cierres, where its service's bookings go: a reminder
 * that the restaurant is booked out. It's changed in Cierres, which "Editar"
 * opens on its date; past ones can't be.
 */
function PrivateEvent({ event, today }: { event: Closure; today: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/50 px-3 py-2.5">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">Evento privado</span>
        {event.note ? (
          <span className="text-sm break-words text-muted-foreground">
            {event.note}
          </span>
        ) : null}
      </div>
      {event.date >= today ? (
        <Link
          to="/admin/cierres"
          search={{ dia: event.date }}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Editar
        </Link>
      ) : null}
    </div>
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
  const { initialBookings: snapshot } = Route.useRouteContext();
  const initial =
    snapshot?.kind === "day" && snapshot.date === date ? snapshot : undefined;
  const { data, isError } = useQuery({
    ...convexQuery(
      api.reservations.listForDay,
      isAuthenticated ? { date } : "skip",
    ),
    placeholderData: initial?.data,
  });
  const bookings = data?.bookings;
  const { data: closure, isError: closureError } = useQuery({
    ...convexQuery(
      api.bookingClosures.forDay,
      isAuthenticated ? { date } : "skip",
    ),
    placeholderData: initial?.closure,
  });
  const event = closure && isPrivateEvent(closure) ? closure : undefined;
  // Both, like the upcoming list: a service with just an event mustn't say
  // "Sin reservas." until its event loads. `null` is a day without one.
  const loading =
    bookings === undefined || (closure === undefined && !closureError);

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
        <DateInput
          aria-label="Fecha"
          value={date}
          onValueChange={(next) => {
            if (next) goTo(next);
          }}
          className="w-36"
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
        isError={isError || closureError}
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
        const serviceEvent = eventOf(event, service);
        return (
          <Card key={service}>
            <CardHeader>
              <CardTitle>{SERVICE_LABELS[service]}</CardTitle>
              <CardDescription className="first-letter:uppercase">
                {loading
                  ? "Cargando…"
                  : list.length === 0 && !serviceEvent
                    ? "Sin reservas."
                    : formatService(totals, serviceEvent !== undefined)}
              </CardDescription>
            </CardHeader>
            {!loading && (list.length > 0 || serviceEvent) ? (
              <CardContent className="flex flex-col gap-4">
                {serviceEvent ? (
                  <PrivateEvent event={serviceEvent} today={today} />
                ) : null}
                {list.length > 0 ? (
                  <ServiceBookings bookings={list} onEdit={onEdit} />
                ) : null}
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
  bookings?: Booking[];
  truncated?: string;
}) {
  const undelivered = (bookings ?? []).filter(
    (b) => b.status === "confirmed" && isUndelivered(deliveryOf(b).status),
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
 * The columns of the spreadsheet the staff kept before: time, name, people
 * and notes, then the confirmation where the sheet had who confirmed. On
 * phones the notes and the confirmation go under the name.
 */
const ROW_COLUMNS =
  "grid grid-cols-[2.75rem_minmax(0,1fr)_2.5rem_1rem] items-baseline gap-x-3 gap-y-1 px-2 sm:grid-cols-[2.75rem_minmax(0,1fr)_4.5rem_minmax(0,1.25fr)_7.5rem_1rem]";

/**
 * A service's bookings, a row each: the confirmed ones by time, then the
 * cancelled ones apart, so the list adds up to the totals above it.
 */
function ServiceBookings({
  bookings,
  onEdit,
}: {
  bookings: Booking[];
  onEdit: (booking: BookingToEdit) => void;
}) {
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const cancelled = bookings.filter((b) => b.status === "cancelled");
  // One flat list of keyed rows, so a row cancelled or restored moves to its
  // place with its details still open.
  const items = [
    ...confirmed.map((booking) => (
      <BookingRow key={booking._id} booking={booking} onEdit={onEdit} />
    )),
    ...(confirmed.length === 0
      ? [
          <li key="none" className="px-2 py-3 text-muted-foreground">
            Sin reservas confirmadas.
          </li>,
        ]
      : []),
    ...(cancelled.length > 0
      ? [
          <li
            key="cancelled"
            className="px-2 pt-4 pb-1 text-xs font-medium text-muted-foreground"
          >
            Canceladas
          </li>,
        ]
      : []),
    ...cancelled.map((booking) => (
      <BookingRow key={booking._id} booking={booking} onEdit={onEdit} />
    )),
  ];

  return (
    <div>
      {/* Each row reads in full to a screen reader; the names are visual. */}
      <div
        aria-hidden
        className={cn(
          ROW_COLUMNS,
          "border-b pb-1.5 text-xs font-medium text-muted-foreground",
        )}
      >
        <span>Hora</span>
        <span>Nombre</span>
        <span className="text-center">
          <span className="sm:hidden">Pers.</span>
          <span className="hidden sm:inline">Personas</span>
        </span>
        <span className="hidden sm:col-start-4 sm:row-start-1 sm:block">
          Notas
        </span>
        <span className="hidden sm:col-start-5 sm:row-start-1 sm:block">
          Confirmación
        </span>
      </div>
      <ul className="divide-y">{items}</ul>
    </div>
  );
}

/** One labelled fact in a booking's details. */
function Detail({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-xs font-medium text-muted-foreground sm:text-sm sm:font-normal">
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * One booking: a row with what the sheet had, which opens to everything else
 * about it and its actions. Each row has its own mutations, so changes on
 * several rows at once each keep their own pending state and error. Changing
 * the booking happens in the page's booking dialog (`onEdit`).
 */
function BookingRow({
  booking,
  onEdit,
}: {
  booking: Booking;
  onEdit: (booking: BookingToEdit) => void;
}) {
  const { isPrimary, restaurantName } = Route.useRouteContext();
  const changeStatus = useConvexMutation(api.reservations.setStatus);
  const setStatus = useMutation({ mutationFn: changeStatus });
  const removeBooking = useConvexMutation(api.reservations.remove);
  const remove = useMutation({ mutationFn: removeBooking });
  const pending = setStatus.isPending;
  const removing = remove.isPending;
  // The server-rendered rows can be opened before the socket can accept writes.
  const { isAuthenticated } = useConvexAuth();
  const canChange = isAuthenticated && !pending && !removing;
  const error = setStatus.isError
    ? "No se pudo guardar. Revisá la conexión y probá de nuevo."
    : remove.isError
      ? "No se pudo eliminar. Revisá la conexión y probá de nuevo."
      : undefined;
  // Closed until tapped, except when the confirmation didn't arrive: the
  // button to write to the customer is what the alert above points to.
  const [open, setOpen] = useState<boolean>();
  const onSetStatus = (status: "confirmed" | "cancelled") => {
    remove.reset();
    // Kept open as the row moves, so undoing it is right there, even when it
    // was only open because the confirmation didn't arrive.
    setOpen(true);
    setStatus.mutate({ id: booking._id, status });
  };
  const onRemove = () => {
    setStatus.reset();
    remove.mutate({ id: booking._id });
  };

  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const cancelled = booking.status === "cancelled";
  const warning = cancelled || !isPrimary ? undefined : serviceHoursWarning(booking.time);
  const delivery = deliveryOf(booking);
  const undelivered = !cancelled && isUndelivered(delivery.status);
  const expanded = open ?? undelivered;
  const detailsId = useId();
  // Show what the customer asked for last; earlier submissions go below.
  const latest = latestSubmission(booking);
  const earlier = [booking, ...booking.repeats]
    .filter((submission) => submission !== latest)
    .sort((a, b) => a._creationTime - b._creationTime);
  const summary = `${formatLongDate(booking.date)} a las ${booking.time} hs, ${formatPeople(latest.people)}`;

  return (
    <li className={cn("py-1", cancelled && "text-muted-foreground")}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setOpen(!expanded)}
        className={cn(
          ROW_COLUMNS,
          "w-full rounded-md py-2 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50",
          warning &&
            "bg-amber-50 ring-1 ring-amber-300 ring-inset hover:bg-amber-100 dark:bg-amber-950/50 dark:ring-amber-700 dark:hover:bg-amber-950",
        )}
      >
        <span className="font-medium tabular-nums">{booking.time}</span>
        <span
          className={cn("font-medium break-words", cancelled && "line-through")}
        >
          {latest.name}
        </span>
        <span className="text-center font-semibold tabular-nums">
          {latest.people}
          <span className="sr-only">
            {latest.people === 1 ? " persona" : " personas"}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "col-start-4 row-start-1 mt-0.5 size-4 self-start text-muted-foreground transition-transform sm:col-start-6",
            expanded && "rotate-180",
          )}
        />
        {warning ? (
          <span className="col-span-full flex items-center gap-1.5 text-sm font-semibold text-amber-900 dark:text-amber-200">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            {warning}
          </span>
        ) : null}
        {latest.notes ? (
          <span
            className={cn(
              "col-span-2 col-start-2 break-words whitespace-pre-line sm:col-span-1 sm:col-start-4 sm:row-start-1",
              !expanded && "line-clamp-2",
            )}
          >
            {latest.notes}
          </span>
        ) : null}
        <span className="col-span-2 col-start-2 sm:col-span-1 sm:col-start-5 sm:row-start-1">
          {cancelled ? (
            <span className="text-xs">
              {booking.cancelledByCustomer
                ? "Canceló el cliente"
                : "Canceló el equipo"}
            </span>
          ) : (
            <ConfirmationMark status={delivery.status} />
          )}
        </span>
      </button>

      {expanded ? (
        <div
          id={detailsId}
          // Lined up with the name on wider screens.
          className="mx-2 mt-1 mb-2 flex flex-col gap-3 rounded-lg bg-muted/50 p-3 text-foreground sm:ml-13"
        >
          <dl className="flex flex-col gap-2">
            {booking.phone ? (
              <Detail label="WhatsApp">
                <a
                  href={customerChatUrl(booking.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4"
                >
                  {formatWhatsappNumber(booking.phone)}
                </a>
              </Detail>
            ) : null}
            <Detail label="Reserva">
              {booking.addedByStaff
                ? "La agregó el equipo"
                : "Hecha en la página"}{" "}
              {formatMoment(booking._creationTime)}.
            </Detail>
            {/* Like the row, which shows who cancelled it instead: a failed
                send's "escribile para confirmársela" would be wrong here. */}
            {!cancelled ? (
              <Detail label="Confirmación">
                <span title={undelivered ? delivery.error : undefined}>
                  {whatsappFailureReason(delivery) === "country_restricted"
                    ? `${COUNTRY_RESTRICTION_STAFF} La reserva está confirmada. Escribile desde el WhatsApp del restaurante.`
                    : CONFIRMATION_DETAILS[delivery.status]}
                </span>
              </Detail>
            ) : null}
            {booking.editedAt !== undefined ? (
              <Detail label="Cambios">
                La modificó el equipo {formatMoment(booking.editedAt)}.
              </Detail>
            ) : null}
            {cancelled ? (
              <Detail label="Cancelación">
                {booking.cancelledByCustomer
                  ? "La canceló el cliente con el botón de su WhatsApp"
                  : "La canceló el equipo"}
                {booking.cancelledAt !== undefined
                  ? ` ${formatMoment(booking.cancelledAt)}`
                  : ""}
                .
              </Detail>
            ) : null}
            {earlier.length > 0 ? (
              <Detail label="Envíos">
                <p>
                  La envió {earlier.length + 1} veces; arriba está el último
                  envío. Los anteriores:
                </p>
                <ul className="text-muted-foreground">
                  {earlier.map((submission) => (
                    <li key={submission._id}>
                      {submittedAt.format(submission._creationTime)} ·{" "}
                      {submission.name} · {formatPeople(submission.people)}
                      {submission.notes ? ` · ${submission.notes}` : ""}
                    </li>
                  ))}
                </ul>
              </Detail>
            ) : null}
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            {undelivered && booking.phone ? (
              <a
                href={customerChatUrl(
                  booking.phone,
                  `¡Hola ${latest.name}! Te escribimos de ${isPrimary ? RESTAURANT_NAME : restaurantName ?? "nuestro restaurante"}: tu reserva para el ${summary} está confirmada. ¡Te esperamos!`,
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
                  disabled={!canChange}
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
                  disabled={!canChange}
                  onClick={() => onSetStatus("confirmed")}
                >
                  {pending ? "Restaurando…" : "Restaurar"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canChange}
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
                  disabled={!canChange}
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
                  disabled={!canChange}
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
                  disabled={!canChange}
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
        </div>
      ) : null}
    </li>
  );
}

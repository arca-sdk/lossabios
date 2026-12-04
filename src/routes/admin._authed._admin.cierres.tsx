import { useEffect, useMemo, useRef, useState } from "react";
import { convexQuery, useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { es } from "react-day-picker/locale";

import { ClosureNotice } from "@/components/closure-notice";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  CLOSED_WEEKDAYS,
  parseLocalDate,
  toLocalISODate,
  todayISO,
} from "@/lib/booking";
import {
  REASON_LABELS,
  formatClosureDay,
  formatServices,
  type ClosureReason,
  type Service,
} from "@/lib/booking-closures";
import { api } from "../../convex/_generated/api";
import { parseISODate } from "../../convex/lib/reservationRules";

export const Route = createFileRoute("/admin/_authed/_admin/cierres")({
  // `?dia=YYYY-MM-DD` opens that date in the form: Reservas links each
  // private event here to change it.
  validateSearch: (search: Record<string, unknown>): { dia?: string } =>
    typeof search.dia === "string" && parseISODate(search.dia)
      ? { dia: search.dia }
      : {},
  component: ClosuresPage,
});

type ServiceChoice = "lunch" | "dinner" | "both";

const SERVICE_CHOICES: Record<
  ServiceChoice,
  { label: string; services: Service[] }
> = {
  lunch: { label: "Almuerzo", services: ["lunch"] },
  dinner: { label: "Cena", services: ["dinner"] },
  both: { label: "Todo el día", services: ["lunch", "dinner"] },
};

const REASON_DESCRIPTIONS: Record<ClosureReason, string> = {
  nearly_full: "Les pedimos que consulten por WhatsApp si queda lugar.",
  private_event:
    "El restaurante está reservado para un evento. Aparece también en Reservas, como recordatorio.",
  vacation: "Les avisamos que el restaurante está cerrado por vacaciones.",
  closed: "Feriado o cualquier otro cierre.",
};

const MAX_NOTE_LENGTH = 200;

function serviceChoiceOf(services: readonly Service[]): ServiceChoice {
  if (services.includes("lunch") && services.includes("dinner")) return "both";
  return services.includes("dinner") ? "dinner" : "lunch";
}

/** Closes online booking for a lunch, a dinner or a whole day. */
function ClosuresPage() {
  const today = useMemo(todayISO, []);
  const firstBookableDay = useMemo(() => parseLocalDate(today), [today]);

  // Wait for Convex to have the Clerk token: asked before, `list` would
  // fail as signed out. "skip", not React Query's `enabled`: the Convex
  // adapter subscribes to every query it sees, enabled or not.
  const { isAuthenticated } = useConvexAuth();
  const { data: closures, isError } = useQuery(
    convexQuery(
      api.bookingClosures.list,
      isAuthenticated ? { from: today } : "skip",
    ),
  );

  const [date, setDate] = useState<string>();
  // The calendar's month, so a date picked from outside it (`?dia=`, or a
  // closure's "Editar") brings it to that date's month.
  const [month, setMonth] = useState<Date>();
  const [serviceChoice, setServiceChoice] = useState<ServiceChoice>("lunch");
  const [reason, setReason] = useState<ClosureReason>("nearly_full");
  const [note, setNote] = useState("");
  const formRef = useRef<HTMLDivElement>(null);

  const existing = closures?.find((c) => c.date === date);

  const saveClosure = useConvexMutation(api.bookingClosures.save);
  const save = useMutation({ mutationFn: saveClosure });
  const removeClosure = useConvexMutation(api.bookingClosures.remove);
  const remove = useMutation({ mutationFn: removeClosure });

  /** Picks `next` and loads its closure, if it has one, into the form. */
  function selectDate(next: string) {
    const closure = closures?.find((c) => c.date === next);
    setDate(next);
    setMonth(parseLocalDate(next) ?? undefined);
    setServiceChoice(closure ? serviceChoiceOf(closure.services) : "lunch");
    setReason(closure?.reason ?? "nearly_full");
    setNote(closure?.note ?? "");
    save.reset();
    remove.reset();
  }

  // Opened from Reservas with `?dia=`: once the closures load (picked
  // before, the date would open with the defaults), that date goes in the
  // form, if the calendar offers it. The address then drops it, so a reload
  // doesn't bring it back over a date picked since.
  const { dia } = Route.useSearch();
  const navigate = Route.useNavigate();
  // Once per `dia`: the closures changing before the address does mustn't
  // reset the form.
  const openedDia = useRef<string>(undefined);
  useEffect(() => {
    if (!dia || closures === undefined || openedDia.current === dia) return;
    openedDia.current = dia;
    const day = parseLocalDate(dia);
    if (day && dia >= today && !CLOSED_WEEKDAYS.has(day.getDay())) {
      selectDate(dia);
    }
    void navigate({ search: {}, replace: true });
  });

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!date || save.isPending) return;
    remove.reset();
    save.mutate({
      date,
      services: SERVICE_CHOICES[serviceChoice].services,
      reason,
      note: note.trim() || undefined,
    });
  }

  function onRemove() {
    if (!existing || remove.isPending) return;
    save.reset();
    remove.mutate({ id: existing._id });
  }

  const services = SERVICE_CHOICES[serviceChoice].services;
  const closedDates = useMemo(
    () =>
      (closures ?? []).flatMap((c) => {
        const d = parseLocalDate(c.date);
        return d ? [d] : [];
      }),
    [closures],
  );

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Cierres de reservas
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Dejá de tomar reservas online para un almuerzo, una cena o un día
          entero. Quien elija esa fecha en la página de reservas ve el aviso;
          el resto de los días sigue igual.
        </p>
      </div>

      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los cierres</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      ) : null}

      <Card ref={formRef}>
        <CardHeader>
          <CardTitle>
            {!date
              ? "Cerrar una fecha"
              : existing
                ? `Cierre del ${formatClosureDay(date)}`
                : `Cerrar el ${formatClosureDay(date)}`}
          </CardTitle>
          <CardDescription>
            {existing
              ? "Esta fecha ya tiene un cierre. Cambialo o quitalo para volver a tomar reservas."
              : "Elegí la fecha y qué servicio deja de tomar reservas online. Las fechas en rojo ya tienen un cierre."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-6">
            <Calendar
              mode="single"
              locale={es}
              selected={date ? (parseLocalDate(date) ?? undefined) : undefined}
              month={month}
              onMonthChange={setMonth}
              onSelect={(next) => {
                if (next) selectDate(toLocalISODate(next));
              }}
              // Picked before the closures load, a date would open with the
              // defaults and saving would overwrite its closure.
              disabled={(day) =>
                closures === undefined ||
                (firstBookableDay !== null && day < firstBookableDay) ||
                CLOSED_WEEKDAYS.has(day.getDay())
              }
              modifiers={{ closed: closedDates }}
              modifiersClassNames={{
                closed: "[&_button]:font-semibold [&_button]:text-destructive",
              }}
              // Day cells big enough for a thumb: staff use this on phones.
              className="mx-auto rounded-lg border [--cell-size:--spacing(9)]"
            />

            {date ? (
              <>
                <FieldSet>
                  <FieldLegend variant="label">Servicio</FieldLegend>
                  <RadioGroup
                    value={serviceChoice}
                    onValueChange={(value) =>
                      setServiceChoice(value as ServiceChoice)
                    }
                    className="flex flex-wrap gap-x-6 gap-y-3"
                  >
                    {(
                      Object.entries(SERVICE_CHOICES) as [
                        ServiceChoice,
                        (typeof SERVICE_CHOICES)[ServiceChoice],
                      ][]
                    ).map(([value, choice]) => (
                      <Field
                        key={value}
                        orientation="horizontal"
                        className="w-auto"
                      >
                        <RadioGroupItem value={value} id={`service-${value}`} />
                        <FieldLabel
                          htmlFor={`service-${value}`}
                          className="font-normal"
                        >
                          {choice.label}
                        </FieldLabel>
                      </Field>
                    ))}
                  </RadioGroup>
                </FieldSet>

                <FieldSet>
                  <FieldLegend variant="label">Motivo</FieldLegend>
                  <RadioGroup
                    value={reason}
                    onValueChange={(value) => setReason(value as ClosureReason)}
                  >
                    {(Object.keys(REASON_LABELS) as ClosureReason[]).map(
                      (value) => (
                        <Field key={value} orientation="horizontal">
                          <RadioGroupItem
                            value={value}
                            id={`reason-${value}`}
                          />
                          <div className="flex flex-col gap-0.5">
                            <FieldLabel
                              htmlFor={`reason-${value}`}
                              className="font-normal"
                            >
                              {REASON_LABELS[value]}
                            </FieldLabel>
                            <FieldDescription className="text-xs">
                              {REASON_DESCRIPTIONS[value]}
                            </FieldDescription>
                          </div>
                        </Field>
                      ),
                    )}
                  </RadioGroup>
                </FieldSet>

                <Field>
                  <FieldLabel htmlFor="closure-note">
                    Nota interna (opcional)
                  </FieldLabel>
                  <Input
                    id="closure-note"
                    value={note}
                    maxLength={MAX_NOTE_LENGTH}
                    placeholder="Ej.: casamiento de los Pérez"
                    onChange={(event) => setNote(event.target.value)}
                  />
                  <FieldDescription className="text-xs">
                    Solo la ve el equipo, no los clientes.
                  </FieldDescription>
                </Field>

                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">
                    Así lo ven los clientes
                  </p>
                  <p className="rounded-md border border-[#7c6344]/15 bg-[#f7f1e2]/70 p-3 text-sm leading-relaxed text-[#7c6344] [&_a]:underline [&_a]:underline-offset-4">
                    <ClosureNotice closure={{ date, services, reason }} />
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" disabled={save.isPending}>
                    {save.isPending
                      ? "Guardando…"
                      : existing
                        ? "Guardar cambios"
                        : "Guardar cierre"}
                  </Button>
                  {existing ? (
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={remove.isPending}
                      onClick={onRemove}
                    >
                      {remove.isPending ? "Quitando…" : "Quitar cierre"}
                    </Button>
                  ) : null}
                  <p role="status" className="text-sm text-muted-foreground">
                    {save.isSuccess
                      ? "Guardado. La página de reservas ya lo muestra."
                      : remove.isSuccess
                        ? "Cierre quitado. Esa fecha vuelve a tomar reservas."
                        : null}
                  </p>
                  {save.isError || remove.isError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {save.isError
                        ? "No se pudo guardar. Revisá la conexión y probá de nuevo."
                        : "No se pudo quitar. Revisá la conexión y probá de nuevo."}
                    </p>
                  ) : null}
                </div>
              </>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Próximos cierres</CardTitle>
        </CardHeader>
        <CardContent>
          {closures === undefined ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : closures.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay cierres: la reserva online está abierta todos los días
              (salvo los martes).
            </p>
          ) : (
            <ul className="divide-y">
              {closures.map((closure) => (
                <li
                  key={closure._id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium capitalize">
                      {formatClosureDay(closure.date)}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="secondary">
                        {formatServices(closure.services)}
                      </Badge>
                      <Badge variant="outline">
                        {REASON_LABELS[closure.reason]}
                      </Badge>
                    </div>
                    {closure.note ? (
                      <span className="truncate text-sm text-muted-foreground">
                        {closure.note}
                      </span>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      selectDate(closure.date);
                      formRef.current?.scrollIntoView({ behavior: "smooth" });
                    }}
                  >
                    Editar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

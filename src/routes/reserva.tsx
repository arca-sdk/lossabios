import { useMemo, useState, type ReactNode } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { Link, createFileRoute } from "@tanstack/react-router";
import { es } from "react-day-picker/locale";
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  MessageCircle,
  NotebookPen,
  User,
  Users,
} from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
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
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/reserva")({
  head: () => ({
    meta: [
      { title: "Reservas - Los Sabios" },
      { name: "description", content: "Reservá tu mesa en Los Sabios" },
      { property: "og:title", content: "Reservas - Los Sabios" },
      {
        property: "og:description",
        content: "Reservá tu mesa en Los Sabios",
      },
      { property: "og:image", content: "/LOGOS6.svg" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: Reserva,
});

/* --------------------------------------------------------------------------
 * Configuration
 *
 * The WhatsApp number, name and schedule mirror the values displayed in
 * `menu.tsx` (`ContactFooter` + `PRICING`). If those change, update them here
 * too — there's currently no shared source of truth.
 * ------------------------------------------------------------------------ */
const RESTAURANT_NAME = "Los Sabios";
const RESTAURANT_WHATSAPP = "5491128845383";

// 0 = Sunday, 1 = Monday, ..., 6 = Saturday. Tuesday is closed all day in
// `PRICING` (`menu.tsx`).
const CLOSED_WEEKDAYS = new Set<number>([2]);

// Service windows (Wed–Mon): 11:30–15:00 lunch, 19:30–23:00 dinner. We offer
// 30-minute reservation slots up to a last-seating that gives the kitchen
// time to plate before service ends.
const LUNCH_SLOTS = [
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
];
const DINNER_SLOTS = [
  "19:30",
  "20:00",
  "20:30",
  "21:00",
  "21:30",
];

const PRIVATE_EVENT_SLOT_MESSAGE =
  "Este horario no está disponible por un evento privado. Elegí otro horario.";
const NEARLY_FULL_SLOT_MESSAGE =
  "Este horario está casi completo. Consultanos disponibilidad por WhatsApp o elegí un horario para la cena.";

// One-off closures for specific services (private events, services that are
// nearly full, etc.). Keyed by `YYYY-MM-DD`; the listed slots can't be
// booked on that date. `message` is shown under the date picker and
// `slotMessage` when a closed slot is picked.
const SLOT_CLOSURES = new Map<
  string,
  { slots: readonly string[]; message: ReactNode; slotMessage: string }
>([
  [
    // Wedding — full-restaurant booking for lunch.
    "2026-10-10",
    {
      slots: LUNCH_SLOTS,
      message:
        "El sábado 10/10 al mediodía el restaurante está cerrado por un evento privado. Podés reservar para la cena.",
      slotMessage: PRIVATE_EVENT_SLOT_MESSAGE,
    },
  ],
  [
    // Lunch is nearly full already.
    "2026-10-18",
    {
      slots: LUNCH_SLOTS,
      message: (
        <>
          Para el almuerzo del domingo 18/10 ya tenemos el salón casi completo.{" "}
          <WhatsappInquiryLink message="¡Hola! Quería consultar si tienen lugar para almorzar el domingo 18/10.">
            Escribinos por WhatsApp
          </WhatsappInquiryLink>{" "}
          y te confirmamos si todavía hay lugar. Para la cena podés reservar acá
          como siempre.
        </>
      ),
      slotMessage: NEARLY_FULL_SLOT_MESSAGE,
    },
  ],
]);

const MIN_PARTY_SIZE = 4;
const PARTY_SIZE_PRESET_COUNT = 10;
const CUSTOM_PARTY_SIZE_VALUE = "custom";
const MIN_PARTY_SIZE_MESSAGE = `Solo tomamos reservas de ${MIN_PARTY_SIZE} o más personas.`;

const brandText = "text-[#5a4830]";
const brandAccent = "text-[#7c6344]";

const fieldClass =
  "w-full rounded-md border border-[#7c6344]/25 bg-white/80 px-3 py-2 text-sm text-[#5a4830] shadow-sm transition-colors placeholder:text-[#7c6344]/50 focus:border-[#7c6344]/50 focus:outline-none focus:ring-2 focus:ring-[#7c6344]/30 disabled:cursor-not-allowed disabled:opacity-50";

const labelClass = cn(
  "mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide",
  brandAccent,
);
const fieldErrorClass =
  "border-[#a13d2a]/60 focus:border-[#a13d2a]/70 focus:ring-[#a13d2a]/25";

type ReservaFormValues = {
  name: string;
  date: string;
  time: string;
  people: string;
  notes: string;
};

const defaultReservaFormValues: ReservaFormValues = {
  name: "",
  date: "",
  time: "",
  people: String(MIN_PARTY_SIZE),
  notes: "",
};

/* --------------------------------------------------------------------------
 * Date helpers
 *
 * `<input type="date">` exchanges values as `YYYY-MM-DD` strings. We parse
 * them explicitly in **local** time to avoid the well-known pitfall where
 * `new Date("2026-05-23")` is interpreted as UTC and shifts a day in
 * negative-offset timezones.
 * ------------------------------------------------------------------------ */
function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayISO(): string {
  return toLocalISODate(new Date());
}

function maxDateISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 90);
  return toLocalISODate(d);
}

function parseLocalDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [, y, m, d] = match;
  return new Date(Number(y), Number(m) - 1, Number(d));
}

function formatDisplayDate(iso: string): string {
  const d = parseLocalDate(iso);
  if (!d) return iso;
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${d.getFullYear()}`;
}

/* --------------------------------------------------------------------------
 * Message builder
 *
 * Produces the exact text body sent to WhatsApp. Kept pure so it can also
 * be rendered in the on-page preview without duplicating logic.
 * ------------------------------------------------------------------------ */
function buildMessage(input: {
  name: string;
  date: string;
  time: string;
  people: number;
  notes: string;
}): string {
  const peopleLabel =
    input.people === 1 ? "1 persona" : `${input.people} personas`;

  const lines = [
    `¡Hola! Quiero hacer una reserva en ${RESTAURANT_NAME} 🍽️`,
    "",
    `👤 Nombre: ${input.name.trim()}`,
    `📅 Fecha: ${formatDisplayDate(input.date)}`,
    `⏰ Hora: ${input.time}`,
    `👥 Personas: ${peopleLabel}`,
  ];

  if (input.notes.trim()) {
    lines.push(`📝 Notas: ${input.notes.trim()}`);
  }

  return lines.join("\n") + "\n";
}

function buildWhatsappUrl(message: string): string {
  return `https://api.whatsapp.com/send/?phone=${RESTAURANT_WHATSAPP}&text=${encodeURIComponent(message)}&type=phone_number&app_absent=0`;
}

/** Inline link that opens a WhatsApp chat with `message` already typed. */
function WhatsappInquiryLink({
  message,
  children,
}: {
  message: string;
  children: ReactNode;
}) {
  return (
    <a
      href={buildWhatsappUrl(message)}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold"
    >
      {children}
    </a>
  );
}

function validateName(value: string): string | undefined {
  return value.trim() ? undefined : "Ingresá tu nombre.";
}

function validateDate(
  value: string,
  minDate: string,
  maxDate: string,
): string | undefined {
  if (!value) return "Elegí una fecha.";

  const parsedDate = parseLocalDate(value);
  if (!parsedDate || value < minDate || value > maxDate) {
    return "Elegí una fecha disponible.";
  }

  if (CLOSED_WEEKDAYS.has(parsedDate.getDay())) {
    return "Los martes el restaurante está cerrado. Elegí otra fecha.";
  }

  return undefined;
}

function isClosedSlot(date: string, time: string): boolean {
  return SLOT_CLOSURES.get(date)?.slots.includes(time) ?? false;
}

function validateTime(value: string, date: string): string | undefined {
  if (!value) return "Elegí un horario.";

  if (isClosedSlot(date, value)) {
    return SLOT_CLOSURES.get(date)?.slotMessage;
  }

  return undefined;
}

function validatePeople(value: string): string | undefined {
  const peopleNum = Number(value);
  return Number.isInteger(peopleNum) && peopleNum >= MIN_PARTY_SIZE
    ? undefined
    : MIN_PARTY_SIZE_MESSAGE;
}

function getErrorMessage(errors: unknown[]): string | undefined {
  const firstError = errors[0];
  if (!firstError) return undefined;
  if (typeof firstError === "string") return firstError;
  if (typeof firstError === "object" && "message" in firstError) {
    const message = (firstError as { message?: unknown }).message;
    return typeof message === "string" ? message : undefined;
  }
  return String(firstError);
}

function toFieldErrors(error: string | undefined) {
  return error ? [{ message: error }] : undefined;
}

/* --------------------------------------------------------------------------
 * Component
 * ------------------------------------------------------------------------ */
function Reserva() {
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isCustomPeopleSelected, setIsCustomPeopleSelected] = useState(false);

  const minDate = useMemo(todayISO, []);
  const maxDate = useMemo(maxDateISO, []);
  const minBookingDate = useMemo(() => parseLocalDate(minDate), [minDate]);
  const maxBookingDate = useMemo(() => parseLocalDate(maxDate), [maxDate]);

  const form = useForm({
    defaultValues: defaultReservaFormValues,
  });

  const values = useStore(form.store, (state) => state.values);
  const selectedDate = useMemo(
    () => (values.date ? parseLocalDate(values.date) : null),
    [values.date],
  );
  const isClosedDay = selectedDate
    ? CLOSED_WEEKDAYS.has(selectedDate.getDay())
    : false;
  const slotClosure = SLOT_CLOSURES.get(values.date);
  const peopleNum = Number(values.people);
  const hasValidPeople =
    Number.isInteger(peopleNum) && peopleNum >= MIN_PARTY_SIZE;
  const canPreview =
    !validateName(values.name) &&
    !validateDate(values.date, minDate, maxDate) &&
    !validateTime(values.time, values.date) &&
    hasValidPeople;

  const whatsappMessage = canPreview
    ? buildMessage({
        name: values.name,
        date: values.date,
        time: values.time,
        people: peopleNum,
        notes: values.notes,
      })
    : null;
  const whatsappUrl = whatsappMessage ? buildWhatsappUrl(whatsappMessage) : null;

  return (
    <div
      className="relative min-h-screen w-full scroll-smooth bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/FONDO.webp')" }}
    >
      {/* Decorative logo watermark — layered above FONDO.webp but behind content. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-center bg-no-repeat opacity-15 mix-blend-multiply"
        style={{
          backgroundImage: "url('/LOGOS6.svg')",
          backgroundSize: "min(70vmin, 720px)",
        }}
      />
      {/* Soft cream wash to lift content readability on top of FONDO.webp. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-linear-to-b from-[#f7f1e2]/30 via-transparent to-[#f7f1e2]/40"
      />

      <div className="relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
        {/* ----- Back link ----- */}
        <div className="mb-6">
          <Link
            to="/menu"
            className={cn(
              "inline-flex items-center gap-1.5 text-sm font-medium transition-colors hover:underline",
              brandAccent,
            )}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Volver al menú
          </Link>
        </div>

        {/* ----- Hero ----- */}
        <header className="mb-10 text-center">
          <div className="mx-auto mb-6 flex size-20 items-center justify-center rounded-full bg-[#f0eada] shadow-md ring-1 ring-[#7c6344]/20 sm:size-24">
            <img
              src="/LOGOS6.svg"
              alt="Los Sabios"
              className="size-16 sm:size-20"
            />
          </div>
          <h1
            className={cn(
              "text-4xl font-bold tracking-tight sm:text-5xl",
              brandText,
            )}
          >
            Reservá tu mesa
          </h1>
          <p
            className={cn(
              "mx-auto mt-3 max-w-lg text-sm sm:text-base",
              brandAccent,
            )}
          >
            Completá tus datos y te llevamos a WhatsApp para enviarnos el
            pedido. Confirmamos la reserva por ese mismo chat.
          </p>
        </header>

        {/* ----- Form card ----- */}
        <Card className="border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md">
          <CardHeader>
            <CardTitle className={cn("text-xl", brandText)}>
              Datos de la reserva
            </CardTitle>
            <CardDescription className={brandAccent}>
              Todos los campos son obligatorios salvo las notas.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void form.handleSubmit();
              }}
              noValidate
              className="space-y-5"
            >
              <FieldGroup>
                {/* Name */}
                <form.Field
                  name="name"
                  validators={{
                    onChange: ({ value }) => validateName(value),
                    onSubmit: ({ value }) => validateName(value),
                  }}
                >
                  {(field) => {
                    const error = getErrorMessage(field.state.meta.errors);

                    return (
                      <Field data-invalid={Boolean(error)}>
                        <FieldLabel htmlFor={field.name} className={labelClass}>
                          <User className="size-4" aria-hidden="true" />
                          Nombre
                        </FieldLabel>
                        <Input
                          id={field.name}
                          name={field.name}
                          type="text"
                          autoComplete="name"
                          required
                          maxLength={60}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="Ej: María González"
                          aria-invalid={Boolean(error)}
                          aria-describedby={error ? "name-error" : undefined}
                          className={cn(fieldClass, error && fieldErrorClass)}
                        />
                        <FieldError
                          id="name-error"
                          className="mt-1 text-xs font-medium text-[#a13d2a]"
                          errors={toFieldErrors(error)}
                        />
                      </Field>
                    );
                  }}
                </form.Field>

                {/* Date + Time */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <form.Field
                    name="date"
                    validators={{
                      onChange: ({ value }) =>
                        validateDate(value, minDate, maxDate),
                      onSubmit: ({ value }) =>
                        validateDate(value, minDate, maxDate),
                    }}
                  >
                    {(field) => {
                      const error = getErrorMessage(field.state.meta.errors);

                      return (
                        <Field data-invalid={Boolean(error)}>
                          <FieldLabel
                            htmlFor={field.name}
                            className={labelClass}
                          >
                            <CalendarDays
                              className="size-4"
                              aria-hidden="true"
                            />
                            Fecha
                          </FieldLabel>
                          <input
                            type="hidden"
                            name={field.name}
                            value={field.state.value}
                          />
                          <Popover
                            open={isDatePickerOpen}
                            onOpenChange={setIsDatePickerOpen}
                          >
                            <PopoverTrigger
                              id={field.name}
                              type="button"
                              aria-invalid={Boolean(error)}
                              aria-describedby={
                                error ? "date-error" : undefined
                              }
                              className={cn(
                                fieldClass,
                                "flex h-10 items-center justify-between text-left font-normal",
                                !field.state.value && "text-[#7c6344]/50",
                                error && fieldErrorClass,
                              )}
                            >
                              <span>
                                {field.state.value
                                  ? formatDisplayDate(field.state.value)
                                  : "Elegí una fecha"}
                              </span>
                              <CalendarDays
                                className="size-4 opacity-70"
                                aria-hidden="true"
                              />
                            </PopoverTrigger>
                            <PopoverContent
                              align="start"
                              className="w-auto border-[#7c6344]/15 bg-white/95 p-0 text-[#5a4830]"
                            >
                              <Calendar
                                mode="single"
                                locale={es}
                                selected={selectedDate ?? undefined}
                                onSelect={(next) => {
                                  if (!next) return;
                                  field.handleChange(toLocalISODate(next));
                                  setIsDatePickerOpen(false);
                                }}
                                disabled={(day) =>
                                  (minBookingDate !== null &&
                                    day < minBookingDate) ||
                                  (maxBookingDate !== null &&
                                    day > maxBookingDate) ||
                                  CLOSED_WEEKDAYS.has(day.getDay())
                                }
                                className="bg-transparent text-[#5a4830]"
                                buttonVariant="ghost"
                              />
                            </PopoverContent>
                          </Popover>
                          <FieldError
                            id="date-error"
                            className="mt-1 text-xs font-medium text-[#a13d2a]"
                            errors={toFieldErrors(error)}
                          />
                          {!error && !field.state.value && (
                            <FieldDescription className="mt-1 text-xs text-[#7c6344]/70">
                              Elegí una fecha disponible. Los martes está
                              cerrado.
                            </FieldDescription>
                          )}
                          {!error && isClosedDay && (
                            <FieldError className="mt-1 text-xs font-medium text-[#a13d2a]">
                              Los martes el restaurante está cerrado.
                            </FieldError>
                          )}
                          {!error && slotClosure && (
                            <FieldDescription className="mt-1 rounded-md border border-[#7c6344]/15 bg-[#f7f1e2]/70 p-2 text-xs leading-relaxed text-[#7c6344]">
                              {slotClosure.message}
                            </FieldDescription>
                          )}
                        </Field>
                      );
                    }}
                  </form.Field>

                  <form.Field
                    name="time"
                    validators={{
                      // Also re-run when the date changes, so a slot picked
                      // before choosing a date with closed slots gets flagged.
                      // The empty check is left to submit so picking a date
                      // first doesn't flag the untouched time field.
                      onChangeListenTo: ["date"],
                      onChange: ({ value, fieldApi }) =>
                        value
                          ? validateTime(
                              value,
                              fieldApi.form.getFieldValue("date"),
                            )
                          : undefined,
                      onSubmit: ({ value, fieldApi }) =>
                        validateTime(value, fieldApi.form.getFieldValue("date")),
                    }}
                  >
                    {(field) => {
                      const error = getErrorMessage(field.state.meta.errors);

                      return (
                        <Field data-invalid={Boolean(error)}>
                          <FieldLabel
                            htmlFor={field.name}
                            className={labelClass}
                          >
                            <Clock className="size-4" aria-hidden="true" />
                            Hora
                          </FieldLabel>
                          <Select
                            value={field.state.value}
                            onValueChange={(value) => {
                              if (value === null) return;
                              field.handleChange(value);
                            }}
                            disabled={isClosedDay}
                          >
                            <SelectTrigger
                              id={field.name}
                              onBlur={field.handleBlur}
                              aria-invalid={Boolean(error)}
                              aria-describedby={
                                error ? "time-error" : undefined
                              }
                              className={cn(
                                fieldClass,
                                error && fieldErrorClass,
                              )}
                            >
                              <SelectValue>
                                {field.state.value || "Elegí un horario"}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectLabel>Almuerzo</SelectLabel>
                                {LUNCH_SLOTS.map((slot) => (
                                  <SelectItem
                                    key={slot}
                                    value={slot}
                                    disabled={isClosedSlot(values.date, slot)}
                                  >
                                    {slot}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                              <SelectGroup>
                                <SelectLabel>Cena</SelectLabel>
                                {DINNER_SLOTS.map((slot) => (
                                  <SelectItem
                                    key={slot}
                                    value={slot}
                                    disabled={isClosedSlot(values.date, slot)}
                                  >
                                    {slot}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                          <FieldError
                            id="time-error"
                            className="mt-1 text-xs font-medium text-[#a13d2a]"
                            errors={toFieldErrors(error)}
                          />
                          {!error && !values.date && (
                            <FieldDescription className="mt-1 text-xs text-[#7c6344]/70">
                              Podés elegir el horario antes o después de la
                              fecha.
                            </FieldDescription>
                          )}
                        </Field>
                      );
                    }}
                  </form.Field>
                </div>

                {/* People */}
                <form.Field
                  name="people"
                  validators={{
                    onChange: ({ value }) => validatePeople(value),
                    onSubmit: ({ value }) => validatePeople(value),
                  }}
                >
                  {(field) => {
                    const error = getErrorMessage(field.state.meta.errors);
                    const fieldPeopleNum = Number(field.state.value);
                    const isPresetPeopleValue =
                      Number.isInteger(fieldPeopleNum) &&
                      fieldPeopleNum >= MIN_PARTY_SIZE &&
                      fieldPeopleNum <= PARTY_SIZE_PRESET_COUNT;
                    const isCustomPeople =
                      isCustomPeopleSelected || !isPresetPeopleValue;
                    const peopleSelectValue = isCustomPeople
                      ? CUSTOM_PARTY_SIZE_VALUE
                      : String(fieldPeopleNum);
                    const peopleSelectLabel = isCustomPeople
                      ? "Otra cantidad"
                      : fieldPeopleNum === 1
                        ? "1 persona"
                        : `${fieldPeopleNum} personas`;

                    return (
                      <Field data-invalid={Boolean(error)}>
                        <FieldLabel htmlFor={field.name} className={labelClass}>
                          <Users className="size-4" aria-hidden="true" />
                          Personas
                        </FieldLabel>
                        <Select
                          value={peopleSelectValue}
                          onValueChange={(value) => {
                            if (value === null) return;

                            const isCustomValue =
                              value === CUSTOM_PARTY_SIZE_VALUE;
                            setIsCustomPeopleSelected(isCustomValue);
                            field.handleChange(isCustomValue ? "" : value);
                          }}
                        >
                          <SelectTrigger
                            id={field.name}
                            onBlur={field.handleBlur}
                            aria-invalid={Boolean(error)}
                            aria-describedby={
                              error ? "people-error" : undefined
                            }
                            className={cn(fieldClass, error && fieldErrorClass)}
                          >
                            <SelectValue>{peopleSelectLabel}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {Array.from(
                              { length: PARTY_SIZE_PRESET_COUNT },
                              (_, i) => i + 1,
                            ).map((n) => {
                              const isBelowMinimum = n < MIN_PARTY_SIZE;

                              return (
                                <SelectItem
                                  key={n}
                                  value={String(n)}
                                  disabled={isBelowMinimum}
                                  title={
                                    isBelowMinimum
                                      ? MIN_PARTY_SIZE_MESSAGE
                                      : undefined
                                  }
                                  aria-label={
                                    isBelowMinimum
                                      ? `${n === 1 ? "1 persona" : `${n} personas`}. ${MIN_PARTY_SIZE_MESSAGE}`
                                      : undefined
                                  }
                                  className={cn(
                                    isBelowMinimum &&
                                      "group data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
                                  )}
                                >
                                  <span>{n === 1 ? "1 persona" : `${n} personas`}</span>
                                  {isBelowMinimum && (
                                    <span className="hidden text-xs text-[#a13d2a] group-hover:inline group-focus-visible:inline">
                                      {MIN_PARTY_SIZE_MESSAGE}
                                    </span>
                                  )}
                                </SelectItem>
                              );
                            })}
                            <SelectItem value={CUSTOM_PARTY_SIZE_VALUE}>
                              Otra cantidad
                            </SelectItem>
                          </SelectContent>
                        </Select>

                        {isCustomPeople && (
                          <Input
                            id="custom-people"
                            name={field.name}
                            type="number"
                            inputMode="numeric"
                            required
                            min={MIN_PARTY_SIZE}
                            step={1}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(e) => field.handleChange(e.target.value)}
                            placeholder="Ej: 12"
                            aria-label="Cantidad de personas"
                            aria-invalid={Boolean(error)}
                            aria-describedby={
                              error ? "people-error" : undefined
                            }
                            className={cn(
                              fieldClass,
                              "mt-3",
                              error && fieldErrorClass,
                            )}
                          />
                        )}

                        <FieldError
                          id="people-error"
                          className="mt-1 text-xs font-medium text-[#a13d2a]"
                          errors={toFieldErrors(error)}
                        />

                        <FieldDescription className="mt-1 text-xs text-[#7c6344]/70">
                          Tomamos reservas para {MIN_PARTY_SIZE} o más personas.
                          Elegí hasta {PARTY_SIZE_PRESET_COUNT} personas o ingresá
                          una cantidad personalizada.
                        </FieldDescription>
                      </Field>
                    );
                  }}
                </form.Field>

                {/* Notes */}
                <form.Field name="notes">
                  {(field) => (
                    <Field>
                      <FieldLabel htmlFor={field.name} className={labelClass}>
                        <NotebookPen className="size-4" aria-hidden="true" />
                        Notas{" "}
                        <span className="font-normal normal-case opacity-70">
                          (opcional)
                        </span>
                      </FieldLabel>
                      <Textarea
                        id={field.name}
                        name={field.name}
                        rows={3}
                        maxLength={500}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="Restricciones alimentarias, sillas para niños, celebraciones, etc."
                        className={cn(fieldClass, "resize-none")}
                      />
                    </Field>
                  )}
                </form.Field>
              </FieldGroup>

              {/* Reservation hold notice */}
              <section className="rounded-lg border border-[#7c6344]/15 bg-[#f7f1e2]/70 p-3">
                <div className={cn("flex items-start gap-2", brandText)}>
                  <Clock
                    className="mt-0.5 size-4 shrink-0 text-[#7c6344]"
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="text-sm font-semibold">Importante</h2>
                    <p className="mt-1 text-sm leading-relaxed text-[#7c6344]">
                      Guardamos tu mesa durante 15 minutos a partir del horario
                      reservado.
                    </p>
                  </div>
                </div>
              </section>

              {/* WhatsApp link */}
              <Link
                to={whatsappUrl ?? "/reserva"}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => {
                  if (!whatsappUrl) {
                    event.preventDefault();
                    event.stopPropagation();
                    void form.handleSubmit();
                  }
                }}
                className={cn(
                  buttonVariants(),
                  "h-11 w-full gap-2 bg-[#25d366] px-4 text-base font-semibold text-white shadow-md transition-colors hover:bg-[#1ebe5d] focus-visible:ring-[#25d366]/40",
                )}
              >
                <MessageCircle className="size-5" aria-hidden="true" />
                Enviar por WhatsApp
              </Link>

              <p className="text-center text-xs text-[#7c6344]/70">
                Al enviar, abrimos WhatsApp con el mensaje listo. La reserva
                queda confirmada cuando te respondemos por ese chat.
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

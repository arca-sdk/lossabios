import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useForm, useStore } from "@tanstack/react-form";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import { es } from "react-day-picker/locale";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  MessageCircle,
  NotebookPen,
  Smartphone,
  User,
  Users,
} from "lucide-react";

import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { CreateReservationError } from "../../convex/reservations";
import {
  formatWhatsappNumber,
  normalizeWhatsappNumber,
} from "../../convex/lib/phone";
import {
  BOOKING_WINDOW_DAYS,
  MAX_PARTY_SIZE,
  MIN_PARTY_SIZE,
  MIN_PARTY_SIZE_MESSAGE,
  NAME_MAX_LENGTH,
  BOOKING_NOTES_MAX_LENGTH,
  addDays,
  formatLongDate,
  formatPeople,
  formatShortDate,
  isPastSlot,
  restaurantNow,
  validateDate,
  validateName,
  validatePeople,
  validateTime,
  weekdayOf,
} from "../../convex/lib/reservationRules";
import {
  BookingPageLogo,
  BookingPageShell,
  brandAccent,
  brandText,
} from "@/components/booking-page";
import { ReservationTimes } from "@/components/reservation-times";
import { NoticeIndicators } from "@/components/promo-banner";
import {
  CLOSED_WEEKDAYS,
  buildWhatsappUrl,
  parseLocalDate,
  toLocalISODate,
} from "@/lib/booking";
import { findClosure, isClosedSlot } from "@/lib/booking-closures";
import { reportUnexpected } from "@/lib/monitoring";
import { track } from "@/lib/posthog";
import { useReceiptStalled } from "@/lib/receipt";
import {
  missingConfirmationMessage,
  typedBookingMessage,
} from "@/lib/booking-messages";
import { COUNTRY_RESTRICTION_GUEST } from "@/lib/whatsapp-messages";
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/reserva")({
  // Warm availability on booking intent. This page is prerendered, so its
  // static document must never contain a build-time list of available dates.
  loader: ({ context }) => {
    if (!import.meta.env.SSR) {
      void context.queryClient.prefetchQuery(
        convexQuery(api.bookingClosures.listUpcoming, { from: restaurantNow().date }),
      );
    }
  },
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
 * The schedule lives in `@/lib/booking` and the closures staff set in /admin
 * come from Convex (`@/lib/booking-closures` words them). Party-size limits
 * and validation live in `convex/lib/reservationRules.ts`, shared with the
 * backend that confirms the booking.
 * ------------------------------------------------------------------------ */

const PARTY_SIZE_PRESET_COUNT = 10;
const CUSTOM_PARTY_SIZE_VALUE = "custom";

/** After this long without an answer, offer WhatsApp as a way out. */
const SLOW_SUBMIT_MS = 15_000;


const fieldClass =
  "w-full rounded-md border border-[#7c6344]/25 bg-white/80 px-3 py-2 text-sm text-[#5a4830] shadow-sm transition-colors placeholder:text-[#7c6344]/50 focus:border-[#7c6344]/50 focus:outline-none focus:ring-2 focus:ring-[#7c6344]/30 disabled:cursor-not-allowed disabled:opacity-50";

const labelClass = cn(
  "mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide",
  brandAccent,
);
const fieldErrorClass =
  "border-[#a13d2a]/60 focus:border-[#a13d2a]/70 focus:ring-[#a13d2a]/25";
const noticeClass =
  "rounded-lg border border-[#7c6344]/15 bg-[#f7f1e2]/70 p-3";

type ReservaFormValues = {
  name: string;
  phone: string;
  date: string;
  time: string;
  people: string;
  notes: string;
};

const defaultReservaFormValues: ReservaFormValues = {
  name: "",
  phone: "",
  date: "",
  time: "",
  people: String(MIN_PARTY_SIZE),
  notes: "",
};

/** A booking the backend accepted; drives the confirmation screen. */
type ConfirmedBooking = {
  reservationId: Id<"reservations">;
  phone: string;
  name: string;
  date: string;
  time: string;
  people: number;
};

/* --------------------------------------------------------------------------
 * WhatsApp links to the restaurant (questions, and the fallback when the
 * automatic confirmation can't be delivered).
 * ------------------------------------------------------------------------ */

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
      className="font-semibold underline underline-offset-2"
    >
      {children}
    </a>
  );
}

function validatePhone(value: string): string | undefined {
  const result = normalizeWhatsappNumber(value);
  return result.ok ? undefined : result.error;
}

function validatePeopleInput(value: string): string | undefined {
  if (!value.trim()) return MIN_PARTY_SIZE_MESSAGE;
  return validatePeople(Number(value));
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

/** Message for a failed `reservations.create` call. */
function submitErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as Partial<CreateReservationError> | undefined;
    if (data?.message) return data.message;
  }
  return "No pudimos confirmar la reserva. Revisá tu conexión e intentá de nuevo, o escribinos por WhatsApp.";
}

/* --------------------------------------------------------------------------
 * Component
 * ------------------------------------------------------------------------ */
function Reserva() {
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | null>(null);

  return (
    <BookingPageShell>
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
        <BookingPageLogo />
        <h1
          className={cn(
            "text-4xl font-bold tracking-tight sm:text-5xl",
            brandText,
          )}
        >
          Reservá tu mesa
        </h1>
        <NoticeIndicators />
        <p
          className={cn(
            "mx-auto mt-3 max-w-lg text-sm sm:text-base",
            brandAccent,
          )}
        >
          Completá tus datos y tu reserva queda confirmada al instante. Te
          enviamos la confirmación por WhatsApp.
        </p>
      </header>

      {confirmed ? (
        <ReservationConfirmed
          booking={confirmed}
          onNewBooking={() => setConfirmed(null)}
        />
      ) : (
        <ReservationForm
          onConfirmed={(booking) => {
            setConfirmed(booking);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}
    </BookingPageShell>
  );
}

function ReservationForm({
  onConfirmed,
}: {
  onConfirmed: (booking: ConfirmedBooking) => void;
}) {
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [isCustomPeopleSelected, setIsCustomPeopleSelected] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSlow, setIsSlow] = useState(false);
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the last submit sent. The WhatsApp links below describe it, even if
  // the customer edits the form while it's pending or after it failed.
  const [submitted, setSubmitted] = useState(defaultReservaFormValues);

  // Public pages have no Convex provider (see __root.tsx); the router's
  // client sends the mutation.
  const { convexClient } = Route.useRouteContext();

  // Refresh availability when guests interact, even after a long idle tab.
  const [clock, setClock] = useState(() => restaurantNow());
  const minDate = clock.date;
  const maxDate = useMemo(
    () => addDays(clock.date, BOOKING_WINDOW_DAYS),
    [clock.date],
  );

  // An unanswered query doesn't mean every service is available. The server
  // checks again in case staff close a service while the form is open.
  const { data: closures, isError, isFetching, refetch } = useQuery(
    convexQuery(api.bookingClosures.listUpcoming, { from: minDate }),
  );
  const availabilityKnown = closures !== undefined && !isError;

  const form = useForm({
    defaultValues: defaultReservaFormValues,
    onSubmit: async ({ value }) => {
      if (!availabilityKnown) return;
      setSubmitted(value);
      setSubmitError(null);
      setIsSlow(false);
      slowTimer.current = setTimeout(() => setIsSlow(true), SLOW_SUBMIT_MS);
      try {
        const people = Number(value.people);
        const result = await convexClient.mutation(api.reservations.create, {
          name: value.name,
          phone: value.phone,
          date: value.date,
          time: value.time,
          people,
          notes: value.notes || undefined,
        });
        track("reservation_confirmed", { people });
        onConfirmed({
          reservationId: result.reservationId,
          phone: result.phone,
          name: value.name.trim(),
          date: value.date,
          time: value.time,
          people,
        });
      } catch (error) {
        reportUnexpected(error);
        setSubmitError(submitErrorMessage(error));
      } finally {
        if (slowTimer.current) clearTimeout(slowTimer.current);
        setIsSlow(false);
      }
    },
  });

  // Contact fields update independently of the calendar and time picker.
  const selectedISO = useStore(form.store, (state) => state.values.date);
  const selectedTime = useStore(form.store, (state) => state.values.time);
  const isSubmitting = useStore(form.store, (state) => state.isSubmitting);
  // Convex can keep waiting while offline. Leave the query live so a late
  // answer replaces the inquiry link with the actual availability.
  const availabilityStalled = useReceiptStalled(!!selectedISO && !availabilityKnown && !isError);
  const selectedDate = useMemo(
    () => (selectedISO ? parseLocalDate(selectedISO) : null),
    [selectedISO],
  );
  const selectedWeekday = selectedISO ? weekdayOf(selectedISO) : null;
  const isClosedDay =
    selectedWeekday !== null && CLOSED_WEEKDAYS.has(selectedWeekday);
  const slotClosure = findClosure(closures, selectedISO);
  const fullyClosed = slotClosure?.services.length === 2;

  // A date change or live closure can disable or remove the selected time.
  useEffect(() => {
    if (!selectedTime) return;
    if (
      isClosedSlot(slotClosure, selectedTime) ||
      isPastSlot(selectedISO, selectedTime, clock)
    ) {
      form.setFieldValue("time", "");
    }
  }, [clock, form, slotClosure, selectedISO, selectedTime]);

  return (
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
            setClock(restaurantNow());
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
                      maxLength={NAME_MAX_LENGTH}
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

            {/* WhatsApp number */}
            <form.Field
              name="phone"
              validators={{
                // Don't flag a half-typed number; check once the customer
                // leaves the field, then live while they fix it.
                onChange: ({ value, fieldApi }) =>
                  fieldApi.state.meta.isBlurred
                    ? validatePhone(value)
                    : undefined,
                onBlur: ({ value }) => validatePhone(value),
                onSubmit: ({ value }) => validatePhone(value),
              }}
            >
              {(field) => {
                const error = getErrorMessage(field.state.meta.errors);
                const normalized = normalizeWhatsappNumber(field.state.value);

                return (
                  <Field data-invalid={Boolean(error)}>
                    <FieldLabel htmlFor={field.name} className={labelClass}>
                      <Smartphone className="size-4" aria-hidden="true" />
                      WhatsApp
                    </FieldLabel>
                    <Input
                      id={field.name}
                      name={field.name}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      required
                      maxLength={25}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="Ej: 11 2884-5383"
                      aria-invalid={Boolean(error)}
                      aria-describedby={
                        error ? "phone-error" : "phone-description"
                      }
                      className={cn(fieldClass, error && fieldErrorClass)}
                    />
                    <FieldError
                      id="phone-error"
                      className="mt-1 text-xs font-medium text-[#a13d2a]"
                      errors={toFieldErrors(error)}
                    />
                    {!error && (
                      <FieldDescription
                        id="phone-description"
                        // ph-mask: session replays hide the number.
                        className="ph-mask mt-1 text-xs text-[#7c6344]/70"
                      >
                        {normalized.ok
                          ? `Te enviamos la confirmación al ${formatWhatsappNumber(normalized.e164)}.`
                          : "Te enviamos la confirmación de la reserva a este número."}
                      </FieldDescription>
                    )}
                  </Field>
                );
              }}
            </form.Field>

            {/* Date + party size */}
            <div className="grid gap-3 @min-[19rem]/field-group:grid-cols-2">
              <form.Field
                name="date"
                validators={{
                  onChange: ({ value }) => validateDate(value, restaurantNow()),
                  onSubmit: ({ value }) => validateDate(value, restaurantNow()),
                }}
              >
                {(field) => {
                  const error = getErrorMessage(field.state.meta.errors);

                  return (
                    <Field data-invalid={Boolean(error)}>
                      <FieldLabel htmlFor={field.name} className={labelClass}>
                        <CalendarDays className="size-4" aria-hidden="true" />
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
                          aria-describedby={error ? "date-error" : undefined}
                          className={cn(
                            fieldClass,
                            "flex h-11 items-center justify-between text-left font-normal",
                            !field.state.value && "text-[#7c6344]/50",
                            error && fieldErrorClass,
                          )}
                        >
                          <span>
                            {field.state.value
                              ? formatShortDate(field.state.value)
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
                            defaultMonth={
                              selectedDate ?? parseLocalDate(minDate) ?? undefined
                            }
                            onSelect={(next) => {
                              if (!next) return;
                              setClock(restaurantNow());
                              field.handleChange(toLocalISODate(next));
                              setIsDatePickerOpen(false);
                            }}
                            disabled={(day) => {
                              const iso = toLocalISODate(day);
                              return (
                                iso < minDate ||
                                iso > maxDate ||
                                CLOSED_WEEKDAYS.has(day.getDay())
                              );
                            }}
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
                          Elegí una fecha disponible. Los martes está cerrado.
                        </FieldDescription>
                      )}
                      {!error && isClosedDay && (
                        <FieldError className="mt-1 text-xs font-medium text-[#a13d2a]">
                          Los martes el restaurante está cerrado.
                        </FieldError>
                      )}
                    </Field>
                  );
                }}
              </form.Field>

              <form.Field
                name="people"
                validators={{
                  onChange: ({ value }) => validatePeopleInput(value),
                  onSubmit: ({ value }) => validatePeopleInput(value),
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
                    : formatPeople(fieldPeopleNum);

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

                          const isCustomValue = value === CUSTOM_PARTY_SIZE_VALUE;
                          setIsCustomPeopleSelected(isCustomValue);
                          field.handleChange(isCustomValue ? "" : value);
                        }}
                      >
                        <SelectTrigger
                          id={field.name}
                          onBlur={field.handleBlur}
                          aria-invalid={Boolean(error)}
                          aria-describedby={error ? "people-error" : undefined}
                          className={cn(
                            fieldClass,
                            "data-[size=default]:h-11",
                            error && fieldErrorClass,
                          )}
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
                                  isBelowMinimum ? MIN_PARTY_SIZE_MESSAGE : undefined
                                }
                                aria-label={
                                  isBelowMinimum
                                    ? `${formatPeople(n)}. ${MIN_PARTY_SIZE_MESSAGE}`
                                    : undefined
                                }
                                className={cn(
                                  isBelowMinimum &&
                                    "group data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
                                )}
                              >
                                <span>{formatPeople(n)}</span>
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
                          max={MAX_PARTY_SIZE}
                          step={1}
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="Ej: 12"
                          aria-label="Cantidad de personas"
                          aria-invalid={Boolean(error)}
                          aria-describedby={error ? "people-error" : undefined}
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
                        Reservas a partir de {MIN_PARTY_SIZE} personas.
                      </FieldDescription>
                    </Field>
                  );
                }}
              </form.Field>
            </div>

            <form.Field
              name="time"
              validators={{
                // Check a time picked before the date against the new date.
                // The empty check is left to submit so picking a date
                // first doesn't flag the untouched time field.
                onChangeListenTo: ["date"],
                onChange: ({ value, fieldApi }) => {
                  const date = fieldApi.form.getFieldValue("date");
                  return value
                    ? validateTime(value, date, restaurantNow(), findClosure(closures, date))
                    : undefined;
                },
                onSubmit: ({ value, fieldApi }) => {
                  const date = fieldApi.form.getFieldValue("date");
                  return validateTime(
                    value,
                    date,
                    restaurantNow(),
                    findClosure(closures, date),
                  );
                },
              }}
            >
              {(field) => {
                const error = getErrorMessage(field.state.meta.errors);

                if (selectedISO && !availabilityKnown) {
                  if (!isError && !availabilityStalled) {
                    return <p role="status" className={noticeClass}>Verificando horarios…</p>;
                  }
                  return (
                    <div role={isError ? "alert" : "status"} className={noticeClass}>
                      <p>{isError ? "No pudimos verificar los horarios." : "Estamos tardando en verificar los horarios."}</p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                        {isError && (
                          <button
                            type="button"
                            className="underline underline-offset-2"
                            disabled={isFetching}
                            onClick={() => void refetch()}
                          >
                            Reintentar
                          </button>
                        )}
                        <WhatsappInquiryLink
                          message={`¡Hola! ¿Tienen disponibilidad para el ${formatLongDate(selectedISO)}?`}
                        >
                          Consultá por WhatsApp
                        </WhatsappInquiryLink>
                      </div>
                    </div>
                  );
                }
                return (
                  <div>
                    <ReservationTimes
                      value={field.state.value}
                      onChange={(slot) => {
                        setClock(restaurantNow());
                        field.handleChange(slot);
                      }}
                      onBlur={field.handleBlur}
                      closure={slotClosure}
                      onChangeDate={() => setIsDatePickerOpen(true)}
                      isDisabled={(slot) =>
                        isClosedDay || isPastSlot(selectedISO, slot, clock)
                      }
                      invalid={Boolean(error)}
                    />
                    <FieldError
                      id="time-error"
                      className="mt-1 text-xs font-medium text-[#a13d2a]"
                      errors={toFieldErrors(error)}
                    />
                  </div>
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
                    maxLength={BOOKING_NOTES_MAX_LENGTH}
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
          <HoldNotice />

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#a13d2a]/30 bg-[#fbeee9]/90 p-3 text-sm text-[#a13d2a]"
            >
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <p>
                {submitError}{" "}
                <WhatsappInquiryLink
                  message={typedBookingMessage(
                    submitted,
                    "La página no me dejó completar la reserva.",
                  )}
                >
                  Abrir el chat de WhatsApp
                </WhatsappInquiryLink>
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || fullyClosed || !availabilityKnown}
            className={cn(
              buttonVariants(),
              "h-11 w-full gap-2 bg-[#5a4830] px-4 text-base font-semibold text-white shadow-md transition-colors hover:bg-[#4a3b27] focus-visible:ring-[#7c6344]/40",
            )}
          >
            {isSubmitting ? (
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-5" aria-hidden="true" />
            )}
            {isSubmitting ? "Confirmando…" : "Confirmar reserva"}
          </button>

          {isSlow && (
            <p className="text-center text-xs text-[#7c6344]" role="status">
              Está tardando más de lo normal. Si no se confirma en un momento,{" "}
              <WhatsappInquiryLink
                message={typedBookingMessage(
                  submitted,
                  "La página no respondía, ¿me confirman si quedó hecha?",
                )}
              >
                escribinos por WhatsApp
              </WhatsappInquiryLink>
              .
            </p>
          )}

          <p className="text-center text-xs text-[#7c6344]/70">
            Al confirmar, aceptás recibir por WhatsApp la confirmación y los
            avisos sobre tu reserva.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

function HoldNotice() {
  return (
    <section className={noticeClass}>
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
  );
}

/* --------------------------------------------------------------------------
 * Confirmation screen
 * ------------------------------------------------------------------------ */
function ReservationConfirmed({
  booking,
  onNewBooking,
}: {
  booking: ConfirmedBooking;
  onNewBooking: () => void;
}) {
  // Live: the WhatsApp delivery status updates as YCloud reports it.
  const { data: details } = useQuery(
    convexQuery(api.reservations.confirmation, {
      reservationId: booking.reservationId,
    }),
  );

  const summary = `${formatLongDate(booking.date)} a las ${booking.time} hs, ${formatPeople(booking.people)}`;
  const rows = [
    { icon: CalendarDays, label: "Fecha", value: formatLongDate(booking.date) },
    { icon: Clock, label: "Hora", value: `${booking.time} hs` },
    { icon: Users, label: "Personas", value: formatPeople(booking.people) },
    { icon: Smartphone, label: "WhatsApp", value: booking.phone },
  ];

  return (
    // ph-mask: session replays hide the booking.
    <Card className="ph-mask border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md">
      <CardContent className="space-y-6 py-2 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#e7f4ea] text-[#2f7a45] ring-1 ring-[#2f7a45]/20">
          <CheckCircle2 className="size-8" aria-hidden="true" />
        </div>

        <div>
          <h2 className={cn("text-2xl font-bold", brandText)}>
            ¡Reserva confirmada!
          </h2>
          <p className={cn("mt-2 text-sm sm:text-base", brandAccent)}>
            Gracias, {booking.name}. Te esperamos.
          </p>
        </div>

        <dl className="divide-y divide-[#7c6344]/10 rounded-xl border border-[#7c6344]/20 bg-[#f7f1e2]/80 px-4 text-left">
          {rows.map(({ icon: Icon, label, value }) => (
            <div key={label} className="flex items-center gap-3 py-3">
              <Icon className="size-4 shrink-0 text-[#7c6344]" aria-hidden="true" />
              <dt
                className={cn(
                  "w-24 shrink-0 text-xs font-semibold uppercase tracking-wide",
                  brandAccent,
                )}
              >
                {label}
              </dt>
              <dd className={cn("text-sm font-medium sm:text-base", brandText)}>
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <WhatsappDeliveryStatus
          status={details?.whatsappStatus}
          countryRestricted={details?.whatsappFailureReason === "country_restricted"}
          phone={booking.phone}
          name={booking.name}
          summary={summary}
        />

        {/* Without a delivered message there is nothing to reply to; the
            failure notice above links to the restaurant's chat instead. */}
        {details?.whatsappStatus !== "failed" &&
          details?.whatsappStatus !== "not_configured" && (
            <p className="text-sm text-[#7c6344]">
              ¿No podés venir? Cancelala con el botón «Cancelar reserva» del
              mensaje de WhatsApp. Para cambiar algo, respondé a ese mensaje.
            </p>
          )}

        <div className="text-left">
          <HoldNotice />
        </div>

        <button
          type="button"
          onClick={onNewBooking}
          className={cn(
            "text-sm font-medium underline-offset-2 hover:underline",
            brandAccent,
          )}
        >
          Hacer otra reserva
        </button>
      </CardContent>
    </Card>
  );
}

function WhatsappDeliveryStatus({
  status,
  countryRestricted,
  phone,
  name,
  summary,
}: {
  status: string | undefined;
  countryRestricted: boolean;
  phone: string;
  name: string;
  summary: string;
}) {
  if (status === "failed" || status === "not_configured") {
    return (
      <div
        role="status"
        className="flex items-start gap-2 rounded-lg border border-[#a13d2a]/25 bg-[#fbeee9]/80 p-3 text-left text-sm text-[#7a3a2a]"
      >
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          {countryRestricted
            ? `${COUNTRY_RESTRICTION_GUEST} Tu reserva está confirmada. Si tenés dudas o querés hacer cambios, `
            : `No pudimos enviarte el WhatsApp al ${phone}. Tu reserva está confirmada igual. Si el número está mal o querés recibir la confirmación, `}
          <WhatsappInquiryLink
            message={missingConfirmationMessage(name, summary)}
          >
            escribinos por WhatsApp
          </WhatsappInquiryLink>
          .
        </p>
      </div>
    );
  }

  // queued (or still loading): the send hasn't happened yet. accepted/sent:
  // handed to WhatsApp. delivered/read: it reached the customer's phone.
  const pending = status === undefined || status === "queued";
  const delivered = status === "delivered" || status === "read";
  return (
    <div className="space-y-2">
      <p
        role="status"
        className={cn(
          "flex items-center justify-center gap-2 text-sm",
          brandAccent,
        )}
      >
        {pending ? (
          <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
        ) : delivered ? (
          <Check className="size-4 shrink-0 text-[#2f7a45]" aria-hidden="true" />
        ) : (
          <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
        )}
        {pending
          ? `Enviando la confirmación por WhatsApp al ${phone}…`
          : delivered
            ? `Te llegó la confirmación por WhatsApp al ${phone}.`
            : `Te enviamos la confirmación por WhatsApp al ${phone}.`}
      </p>
      {/* Until WhatsApp reports it delivered, offer the chat right away, as
          booking sites do with a confirmation email: most customers leave
          this screen within seconds, and the send may be stuck or its
          delivery status (YCloud's webhook) may never come. */}
      {!delivered ? (
        <p className="text-sm text-[#7c6344]">
          Si no te llega,{" "}
          <WhatsappInquiryLink
            message={missingConfirmationMessage(name, summary)}
          >
            escribinos
          </WhatsappInquiryLink>{" "}
          y te confirmamos por ahí.
        </p>
      ) : null}
    </div>
  );
}

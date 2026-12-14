import { useEffect, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useForm, useStore } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import { ConvexError } from "convex/values";

import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { DateInput } from "@/components/date-input";
import { Input } from "@/components/ui/input";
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
import { customerChatUrl } from "@/lib/admin-bookings";
import {
  SERVICE_LABELS,
  SERVICE_SLOTS,
  type Service,
} from "@/lib/booking-closures";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { CreateReservationError } from "../../convex/reservations";
import {
  formatWhatsappNumber,
  normalizeWhatsappNumber,
} from "../../convex/lib/phone";
import {
  NAME_MAX_LENGTH,
  RESTAURANT_NAME,
  STAFF_BOOKING_NOTES_MAX_LENGTH,
  STAFF_MAX_PARTY_SIZE,
  formatLongDate,
  formatPeople,
  isPastSlot,
  restaurantNow,
  validateName,
  validateNotes,
  validateStaffDate,
  validateStaffPeople,
  validateTime,
} from "../../convex/lib/reservationRules";

type FieldName = NonNullable<CreateReservationError["field"]>;

/** A booking to change, as /admin shows it: with its latest submission. */
export type BookingToEdit = {
  _id: Id<"reservations">;
  name: string;
  /** E.164. */
  phone: string;
  date: string;
  time: string;
  people: number;
  notes?: string;
};

type SavedSummary = {
  name: string;
  date: string;
  time: string;
  people: number;
};

/** A booking just added, for the page to confirm above the list. */
export type AddedBooking = SavedSummary & { sendConfirmation: boolean };

/** A booking just changed: the dialog itself says what's next. */
type EditedBooking = SavedSummary & {
  /** E.164, for the chat with the customer. */
  phone: string;
  /** The number, date, time or party size changed: the customer should hear. */
  tellCustomer: boolean;
};

type SavedBooking =
  | ({ kind: "added" } & AddedBooking)
  | ({ kind: "edited" } & EditedBooking);

type BookingValues = {
  name: string;
  phone: string;
  date: string;
  time: string;
  people: number;
  notes: string | undefined;
};

const SERVICES: Service[] = ["lunch", "dinner"];

/**
 * A dialog that adds a booking taken over the phone or WhatsApp
 * (`reservations.add`), or changes `booking` (`reservations.update`). The
 * backend validates everything; its message shows under the field it's
 * about. Mount it anew (a new `key`) for each booking: it keeps what was
 * typed while it closes.
 */
export function BookingDialog({
  open,
  booking,
  defaultDate,
  onAdded,
  onClose,
  onClosed,
}: {
  open: boolean;
  /** The booking to change; without one, the form adds a new booking. */
  booking?: BookingToEdit;
  /** The date a new booking starts with. */
  defaultDate: string;
  /** A new booking was saved; the page closes the dialog. */
  onAdded: (booking: AddedBooking) => void;
  /** Asks the page to close the dialog. */
  onClose: () => void;
  /** The dialog finished closing: the page can unmount it. */
  onClosed: () => void;
}) {
  const [edited, setEdited] = useState<EditedBooking>();
  // Closing mid-save would hide whether the booking was saved.
  const [saving, setSaving] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
      // A stray tap outside shouldn't lose a half-typed booking; Escape,
      // the close button and "Cancelar" still close it.
      disablePointerDismissal
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto p-5 sm:max-w-2xl sm:p-6">
        {edited ? (
          <EditedNotice booking={edited} onDone={onClose} />
        ) : (
          <BookingForm
            booking={booking}
            defaultDate={defaultDate}
            onSavingChange={setSaving}
            onSaved={(saved) => {
              if (saved.kind === "added") {
                const { kind: _, ...added } = saved;
                onAdded(added);
              } else if (saved.tellCustomer) {
                const { kind: _, ...rest } = saved;
                setEdited(rest);
              } else {
                // Nothing to tell: the row behind already shows the change.
                onClose();
              }
            }}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The booking just changed, and the chat to tell the customer about it. */
function EditedNotice({
  booking,
  onDone,
}: {
  booking: EditedBooking;
  onDone: () => void;
}) {
  const summary = `${formatLongDate(booking.date)} a las ${booking.time} hs, ${formatPeople(booking.people)}`;
  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle>Reserva modificada</DialogTitle>
        <DialogDescription>
          {booking.name}, {summary}. No le mandamos nada al cliente: avisale
          del cambio por WhatsApp.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Listo
        </Button>
        <a
          href={customerChatUrl(
            booking.phone,
            `¡Hola ${booking.name}! Te escribimos de ${RESTAURANT_NAME}: cambiamos tu reserva, ahora es para el ${summary}. ¡Te esperamos!`,
          )}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants()}
        >
          Avisarle por WhatsApp
        </a>
      </DialogFooter>
    </>
  );
}

/**
 * The form's own checks are the backend's (`reservations.add` and
 * `reservations.update`), so most mistakes show before saving; what only the
 * backend can know (a booking already at that slot) shows after.
 */
function BookingForm({
  booking,
  defaultDate,
  onSavingChange,
  onSaved,
  onClose,
}: {
  booking?: BookingToEdit;
  defaultDate: string;
  onSavingChange: (saving: boolean) => void;
  onSaved: (booking: SavedBooking) => void;
  onClose: () => void;
}) {
  const addReservation = useConvexMutation(api.reservations.add);
  const updateReservation = useConvexMutation(api.reservations.update);
  const save = useMutation({
    // From the values sent, not the form: it can change while saving.
    mutationFn: async ({
      sendConfirmation,
      ...values
    }: BookingValues & {
      sendConfirmation: boolean;
    }): Promise<SavedBooking> => {
      const saved = {
        name: values.name.replace(/\s+/g, " ").trim(),
        date: values.date,
        time: values.time,
        people: values.people,
      };
      if (!booking) {
        await addReservation({ ...values, sendConfirmation });
        return { ...saved, kind: "added", sendConfirmation };
      }
      const { phone } = await updateReservation({ id: booking._id, ...values });
      return {
        ...saved,
        kind: "edited",
        phone,
        tellCustomer:
          phone !== booking.phone ||
          values.date !== booking.date ||
          values.time !== booking.time ||
          values.people !== booking.people,
      };
    },
  });
  const saveError = saveErrorOf(
    save.error,
    booking
      ? "No se pudieron guardar los cambios. Revisá la conexión y probá de nuevo."
      : "No se pudo agregar la reserva. Revisá la conexión y probá de nuevo.",
  );

  const form = useForm({
    defaultValues: {
      name: booking?.name ?? "",
      phone: booking ? formatWhatsappNumber(booking.phone) : "",
      date: booking?.date ?? defaultDate,
      time: booking?.time ?? "",
      people: booking ? String(booking.people) : "",
      notes: booking?.notes ?? "",
      sendConfirmation: true,
    },
    listeners: {
      // The last save's error was about the old values.
      onChange: () => {
        if (save.isError) save.reset();
      },
    },
    onSubmit: ({ value }) => {
      if (save.isPending) return;
      // Now, not from the effect after the next render: a close request in
      // between would get past the dialog's guard.
      onSavingChange(true);
      save.mutate(
        {
          name: value.name,
          phone: value.phone,
          date: value.date,
          time: value.time,
          people: Number(value.people),
          notes: value.notes.trim() || undefined,
          sendConfirmation: value.sendConfirmation,
        },
        { onSuccess: onSaved },
      );
    },
  });

  // Also cleared on unmount: a save that ends by swapping the form for
  // `EditedNotice` unmounts it before it could report the new `isPending`.
  useEffect(() => {
    onSavingChange(save.isPending);
    return () => onSavingChange(false);
  }, [save.isPending, onSavingChange]);

  const date = useStore(form.store, (state) => state.values.date);
  const clock = restaurantNow();
  // A booking keeps its date and time even once they've passed: the backend
  // checks them against the clock only when one of them changes.
  const isOwnSlot = (slotDate: string, slot: string) =>
    booking?.date === slotDate && booking.time === slot;
  const minDate =
    booking && booking.date < clock.date ? booking.date : clock.date;

  /**
   * Re-checks the date or the time when the other one changes, once it has
   * a value. Not `onChangeListenTo`: it would leave the field's error from
   * the last submit (TanStack clears that only when the field itself is
   * validated), and flag an empty time as soon as the date changes.
   */
  const recheck = (name: "date" | "time") => {
    const meta = form.getFieldMeta(name);
    if (meta?.isTouched || form.getFieldValue(name)) {
      void form.validateField(name, "change");
    }
  };

  const idPrefix = booking ? "edit" : "add";
  const errorId = (field: FieldName) => `${idPrefix}-${field}-error`;
  /** The form's own error for `field`, or else the last save's. */
  const errorOf = (field: FieldName, errors: unknown[]) =>
    errorMessage(errors) ??
    (saveError?.field === field ? saveError.message : undefined);

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle>
          {booking ? "Modificar la reserva" : "Agregar una reserva"}
        </DialogTitle>
        <DialogDescription>
          {booking
            ? `${booking.name}, ${formatLongDate(booking.date)} a las ${booking.time} hs. No le mandamos nada al cliente: si cambiás el día, el horario o las personas, al guardar te dejamos el chat para avisarle.`
            : "Para las reservas que tomás por teléfono o por WhatsApp. Podés reservar aunque el servicio esté cerrado online, y para menos de 4 personas."}
        </DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
        noValidate
        className="flex flex-col gap-5"
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <form.Field
            name="name"
            validators={{
              onChange: ({ value }) => validateName(value),
              onSubmit: ({ value }) => validateName(value),
            }}
          >
            {(field) => {
              const error = errorOf("name", field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor={`${idPrefix}-name`}>Nombre</FieldLabel>
                  <Input
                    id={`${idPrefix}-name`}
                    required
                    autoComplete="off"
                    maxLength={NAME_MAX_LENGTH}
                    value={field.state.value}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId("name") : undefined}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                  />
                  <FieldError id={errorId("name")} errors={toFieldErrors(error)} />
                </Field>
              );
            }}
          </form.Field>
          <form.Field
            name="phone"
            validators={{
              // Don't flag a half-typed number; check once the staff leave
              // the field, then live while they fix it.
              onChange: ({ value, fieldApi }) =>
                fieldApi.state.meta.isBlurred ? validatePhone(value) : undefined,
              onSubmit: ({ value }) => validatePhone(value),
            }}
            // Leaving the field runs the change check (now past `isBlurred`)
            // instead of an `onBlur` validator: a change only re-runs
            // `onChange`, so an `onBlur` error would stay after the fix.
            listeners={{
              onBlur: ({ fieldApi }) => {
                void fieldApi.validate("change");
              },
            }}
          >
            {(field) => {
              const error = errorOf("phone", field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor={`${idPrefix}-phone`}>WhatsApp</FieldLabel>
                  <Input
                    id={`${idPrefix}-phone`}
                    type="tel"
                    required
                    autoComplete="off"
                    placeholder="11 2884-5383"
                    value={field.state.value}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId("phone") : undefined}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                  />
                  <FieldError id={errorId("phone")} errors={toFieldErrors(error)} />
                </Field>
              );
            }}
          </form.Field>
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <form.Field
            name="date"
            listeners={{ onChange: () => recheck("time") }}
            validators={{
              onChange: ({ value, fieldApi }) =>
                validateDateOf(value, fieldApi.form.getFieldValue("time")),
              onSubmit: ({ value, fieldApi }) =>
                validateDateOf(value, fieldApi.form.getFieldValue("time")),
            }}
          >
            {(field) => {
              const error = errorOf("date", field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor={`${idPrefix}-date`}>Fecha</FieldLabel>
                  <DateInput
                    id={`${idPrefix}-date`}
                    required
                    min={minDate}
                    value={field.state.value}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId("date") : undefined}
                    onBlur={field.handleBlur}
                    onValueChange={field.handleChange}
                  />
                  <FieldError id={errorId("date")} errors={toFieldErrors(error)} />
                </Field>
              );
            }}
          </form.Field>
          <form.Field
            name="time"
            listeners={{ onChange: () => recheck("date") }}
            validators={{
              onChange: ({ value, fieldApi }) =>
                validateTimeOf(value, fieldApi.form.getFieldValue("date")),
              onSubmit: ({ value, fieldApi }) =>
                validateTimeOf(value, fieldApi.form.getFieldValue("date")),
            }}
          >
            {(field) => {
              const error = errorOf("time", field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor={`${idPrefix}-time`}>Hora</FieldLabel>
                  <Select
                    value={field.state.value}
                    onValueChange={(value) => {
                      if (value !== null) field.handleChange(value);
                    }}
                  >
                    <SelectTrigger
                      id={`${idPrefix}-time`}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? errorId("time") : undefined}
                      className="w-full"
                      onBlur={field.handleBlur}
                    >
                      <SelectValue>
                        {field.state.value || "Elegí un horario"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {SERVICES.map((service) => (
                        <SelectGroup key={service}>
                          <SelectLabel>{SERVICE_LABELS[service]}</SelectLabel>
                          {SERVICE_SLOTS[service].map((slot) => (
                            <SelectItem
                              key={slot}
                              value={slot}
                              disabled={
                                isPastSlot(date, slot, clock) &&
                                !isOwnSlot(date, slot)
                              }
                            >
                              {slot}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError id={errorId("time")} errors={toFieldErrors(error)} />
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
              const error = errorOf("people", field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor={`${idPrefix}-people`}>Personas</FieldLabel>
                  <Input
                    id={`${idPrefix}-people`}
                    type="number"
                    inputMode="numeric"
                    required
                    min={1}
                    max={STAFF_MAX_PARTY_SIZE}
                    value={field.state.value}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId("people") : undefined}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                  />
                  <FieldError id={errorId("people")} errors={toFieldErrors(error)} />
                </Field>
              );
            }}
          </form.Field>
        </div>

        <form.Field
          name="notes"
          validators={{
            onChange: ({ value }) => validateNotes(value, STAFF_BOOKING_NOTES_MAX_LENGTH),
            onSubmit: ({ value }) => validateNotes(value, STAFF_BOOKING_NOTES_MAX_LENGTH),
          }}
        >
          {(field) => {
            const error = errorOf("notes", field.state.meta.errors);
            return (
              <Field data-invalid={Boolean(error)}>
                <FieldLabel htmlFor={`${idPrefix}-notes`}>
                  Notas (opcional)
                </FieldLabel>
                <Textarea
                  id={`${idPrefix}-notes`}
                  maxLength={STAFF_BOOKING_NOTES_MAX_LENGTH}
                  placeholder="Ej.: cumpleaños, llegan con un cochecito"
                  value={field.state.value}
                  aria-invalid={Boolean(error)}
                  aria-describedby={
                    [
                      booking ? undefined : `${idPrefix}-notes-description`,
                      error ? errorId("notes") : undefined,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                />
                {/* An edited booking's notes may be the customer's, sent in
                    its confirmation. */}
                {booking ? null : (
                  <FieldDescription
                    id={`${idPrefix}-notes-description`}
                    className="text-xs"
                  >
                    Solo las ve el equipo; no van en el WhatsApp.
                  </FieldDescription>
                )}
                <FieldError id={errorId("notes")} errors={toFieldErrors(error)} />
              </Field>
            );
          }}
        </form.Field>

        {booking ? null : (
          <form.Field name="sendConfirmation">
            {(field) => (
              <Field orientation="horizontal">
                <Checkbox
                  id="add-send-confirmation"
                  checked={field.state.value}
                  onCheckedChange={(checked) => field.handleChange(checked)}
                />
                <FieldContent>
                  <FieldLabel
                    htmlFor="add-send-confirmation"
                    className="font-normal"
                  >
                    Mandarle la confirmación por WhatsApp
                  </FieldLabel>
                  <FieldDescription className="text-xs">
                    El mismo mensaje que reciben quienes reservan en la página.
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}
          </form.Field>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.isPending}>
            {booking
              ? save.isPending
                ? "Guardando…"
                : "Guardar cambios"
              : save.isPending
                ? "Agregando…"
                : "Agregar reserva"}
          </Button>
          {/* Closing mid-save would hide whether the booking was saved. */}
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending}
            onClick={onClose}
          >
            {/* Not "Cancelar", which could read as cancelling the booking. */}
            {booking ? "Descartar cambios" : "Cancelar"}
          </Button>
          {saveError && !saveError.field ? (
            <p role="alert" className="text-sm text-destructive">
              {saveError.message}
            </p>
          ) : null}
        </div>
      </form>
    </>
  );

  /** Like the backend: a booking's own date and time are kept as they are. */
  function validateDateOf(value: string, time: string): string | undefined {
    if (isOwnSlot(value, time)) return undefined;
    return validateStaffDate(value, restaurantNow());
  }

  function validateTimeOf(value: string, date: string): string | undefined {
    if (isOwnSlot(date, value)) return undefined;
    // No closure: the staff can book a service closed online.
    return validateTime(value, date, restaurantNow(), undefined);
  }
}

function validatePhone(value: string): string | undefined {
  const result = normalizeWhatsappNumber(value);
  return result.ok ? undefined : result.error;
}

function validatePeopleInput(value: string): string | undefined {
  return validateStaffPeople(value.trim() ? Number(value) : Number.NaN);
}

/** The first of a field's errors: the validators above return strings. */
function errorMessage(errors: unknown[]): string | undefined {
  const [first] = errors;
  return typeof first === "string" ? first : undefined;
}

function toFieldErrors(error: string | undefined) {
  return error ? [{ message: error }] : undefined;
}

/** The backend's message for a failed save, and the field it's about. */
function saveErrorOf(
  error: Error | null,
  fallback: string,
): { field?: FieldName; message: string } | undefined {
  if (!error) return undefined;
  if (error instanceof ConvexError) {
    const data = error.data as Partial<CreateReservationError> | undefined;
    if (data?.message) return { field: data.field, message: data.message };
  }
  return { message: fallback };
}

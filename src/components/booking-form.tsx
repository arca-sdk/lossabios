import { useEffect, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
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
import { formatWhatsappNumber } from "../../convex/lib/phone";
import {
  NAME_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  RESTAURANT_NAME,
  STAFF_MAX_PARTY_SIZE,
  formatLongDate,
  formatPeople,
  isPastSlot,
  restaurantNow,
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
  const [name, setName] = useState(booking?.name ?? "");
  const [phone, setPhone] = useState(
    booking ? formatWhatsappNumber(booking.phone) : "",
  );
  const [date, setDate] = useState(booking?.date ?? defaultDate);
  const [time, setTime] = useState(booking?.time ?? "");
  const [people, setPeople] = useState(booking ? String(booking.people) : "");
  const [notes, setNotes] = useState(booking?.notes ?? "");
  const [sendConfirmation, setSendConfirmation] = useState(true);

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
  const error = saveErrorOf(
    save.error,
    booking
      ? "No se pudieron guardar los cambios. Revisá la conexión y probá de nuevo."
      : "No se pudo agregar la reserva. Revisá la conexión y probá de nuevo.",
  );
  const idPrefix = booking ? "edit" : "add";
  const errorFor = (field: FieldName) =>
    error?.field === field ? [{ message: error.message }] : undefined;
  const errorId = (field: FieldName) => `${idPrefix}-${field}-error`;
  /** Points a field at its error, so screen readers read it on focus. */
  const describedBy = (field: FieldName) =>
    errorFor(field) ? errorId(field) : undefined;
  /** Applies an edit, clearing the last error: it was about the old values. */
  const edited =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      if (save.isError) save.reset();
      set(value);
    };

  // Also cleared on unmount: a save that ends by swapping the form for
  // `EditedNotice` unmounts it before it could report the new `isPending`.
  useEffect(() => {
    onSavingChange(save.isPending);
    return () => onSavingChange(false);
  }, [save.isPending, onSavingChange]);

  const clock = restaurantNow();
  // A booking whose time has passed keeps it (the backend only checks a new
  // date or time against the clock).
  const isOwnSlot = (slot: string) =>
    booking?.date === date && booking.time === slot;
  const minDate =
    booking && booking.date < clock.date ? booking.date : clock.date;

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    // Now, not from the effect after the next render: a close request in
    // between would get past the dialog's guard.
    onSavingChange(true);
    save.mutate(
      {
        name,
        phone,
        date,
        time,
        people: Number(people),
        notes: notes.trim() || undefined,
        sendConfirmation,
      },
      { onSuccess: onSaved },
    );
  }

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
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field data-invalid={Boolean(errorFor("name"))}>
            <FieldLabel htmlFor={`${idPrefix}-name`}>Nombre</FieldLabel>
            <Input
              id={`${idPrefix}-name`}
              required
              autoComplete="off"
              maxLength={NAME_MAX_LENGTH}
              value={name}
              aria-invalid={Boolean(errorFor("name"))}
              aria-describedby={describedBy("name")}
              onChange={(event) => edited(setName)(event.target.value)}
            />
            <FieldError id={errorId("name")} errors={errorFor("name")} />
          </Field>
          <Field data-invalid={Boolean(errorFor("phone"))}>
            <FieldLabel htmlFor={`${idPrefix}-phone`}>WhatsApp</FieldLabel>
            <Input
              id={`${idPrefix}-phone`}
              type="tel"
              required
              autoComplete="off"
              placeholder="11 2884-5383"
              value={phone}
              aria-invalid={Boolean(errorFor("phone"))}
              aria-describedby={describedBy("phone")}
              onChange={(event) => edited(setPhone)(event.target.value)}
            />
            <FieldError id={errorId("phone")} errors={errorFor("phone")} />
          </Field>
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <Field data-invalid={Boolean(errorFor("date"))}>
            <FieldLabel htmlFor={`${idPrefix}-date`}>Fecha</FieldLabel>
            <Input
              id={`${idPrefix}-date`}
              type="date"
              required
              min={minDate}
              value={date}
              aria-invalid={Boolean(errorFor("date"))}
              aria-describedby={describedBy("date")}
              onChange={(event) => edited(setDate)(event.target.value)}
            />
            <FieldError id={errorId("date")} errors={errorFor("date")} />
          </Field>
          <Field data-invalid={Boolean(errorFor("time"))}>
            <FieldLabel htmlFor={`${idPrefix}-time`}>Hora</FieldLabel>
            <Select
              value={time}
              onValueChange={(value) => {
                if (value !== null) edited(setTime)(value);
              }}
            >
              <SelectTrigger
                id={`${idPrefix}-time`}
                aria-invalid={Boolean(errorFor("time"))}
                aria-describedby={describedBy("time")}
                className="w-full"
              >
                <SelectValue>{time || "Elegí un horario"}</SelectValue>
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
                          isPastSlot(date, slot, clock) && !isOwnSlot(slot)
                        }
                      >
                        {slot}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <FieldError id={errorId("time")} errors={errorFor("time")} />
          </Field>
          <Field data-invalid={Boolean(errorFor("people"))}>
            <FieldLabel htmlFor={`${idPrefix}-people`}>Personas</FieldLabel>
            <Input
              id={`${idPrefix}-people`}
              type="number"
              inputMode="numeric"
              required
              min={1}
              max={STAFF_MAX_PARTY_SIZE}
              value={people}
              aria-invalid={Boolean(errorFor("people"))}
              aria-describedby={describedBy("people")}
              onChange={(event) => edited(setPeople)(event.target.value)}
            />
            <FieldError id={errorId("people")} errors={errorFor("people")} />
          </Field>
        </div>

        <Field data-invalid={Boolean(errorFor("notes"))}>
          <FieldLabel htmlFor={`${idPrefix}-notes`}>Notas (opcional)</FieldLabel>
          <Textarea
            id={`${idPrefix}-notes`}
            maxLength={NOTES_MAX_LENGTH}
            placeholder="Ej.: cumpleaños, llegan con un cochecito"
            value={notes}
            aria-invalid={Boolean(errorFor("notes"))}
            aria-describedby={
              [
                booking ? undefined : `${idPrefix}-notes-description`,
                describedBy("notes"),
              ]
                .filter(Boolean)
                .join(" ") || undefined
            }
            onChange={(event) => edited(setNotes)(event.target.value)}
          />
          {/* An edited booking's notes may be the customer's, sent in its
              confirmation. */}
          {booking ? null : (
            <FieldDescription
              id={`${idPrefix}-notes-description`}
              className="text-xs"
            >
              Solo las ve el equipo; no van en el WhatsApp.
            </FieldDescription>
          )}
          <FieldError id={errorId("notes")} errors={errorFor("notes")} />
        </Field>

        {booking ? null : (
          <Field orientation="horizontal">
            <Checkbox
              id="add-send-confirmation"
              checked={sendConfirmation}
              onCheckedChange={(checked) => setSendConfirmation(checked)}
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
          {error && !error.field ? (
            <p role="alert" className="text-sm text-destructive">
              {error.message}
            </p>
          ) : null}
        </div>
      </form>
    </>
  );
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

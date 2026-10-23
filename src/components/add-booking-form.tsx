import { useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation } from "@tanstack/react-query";
import { ConvexError } from "convex/values";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  SERVICE_LABELS,
  SERVICE_SLOTS,
  type Service,
} from "@/lib/booking-closures";
import { api } from "../../convex/_generated/api";
import type { CreateReservationError } from "../../convex/reservations";
import {
  NAME_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  STAFF_MAX_PARTY_SIZE,
  isPastSlot,
  restaurantNow,
} from "../../convex/lib/reservationRules";

type FieldName = NonNullable<CreateReservationError["field"]>;

/** What the page says about the booking once it's saved. */
export type AddedBooking = {
  name: string;
  date: string;
  time: string;
  people: number;
  sendConfirmation: boolean;
};

const SERVICES: Service[] = ["lunch", "dinner"];

/**
 * Adds a booking taken over the phone or WhatsApp (`reservations.add`). The
 * backend validates everything; its message shows under the field it's
 * about.
 */
export function AddBookingForm({
  defaultDate,
  onAdded,
  onClose,
}: {
  defaultDate: string;
  onAdded: (booking: AddedBooking) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("");
  const [people, setPeople] = useState("");
  const [notes, setNotes] = useState("");
  const [sendConfirmation, setSendConfirmation] = useState(true);

  const addReservation = useConvexMutation(api.reservations.add);
  const add = useMutation({ mutationFn: addReservation });
  const error = addErrorOf(add.error);
  const errorFor = (field: FieldName) =>
    error?.field === field ? [{ message: error.message }] : undefined;
  const errorId = (field: FieldName) => `add-${field}-error`;
  /** Points a field at its error, so screen readers read it on focus. */
  const describedBy = (field: FieldName) =>
    errorFor(field) ? errorId(field) : undefined;
  /** Applies an edit, clearing the last error: it was about the old values. */
  const edited =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      if (add.isError) add.reset();
      set(value);
    };

  const clock = restaurantNow();

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (add.isPending) return;
    const booking = {
      name,
      phone,
      date,
      time,
      people: Number(people),
      notes: notes.trim() || undefined,
      sendConfirmation,
    };
    add.mutate(booking, {
      onSuccess: () =>
        onAdded({
          name: name.replace(/\s+/g, " ").trim(),
          date,
          time,
          people: booking.people,
          sendConfirmation,
        }),
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Agregar una reserva</CardTitle>
        <CardDescription>
          Para las reservas que tomás por teléfono o por WhatsApp. Podés
          reservar aunque el servicio esté cerrado online, y para menos de 4
          personas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field data-invalid={Boolean(errorFor("name"))}>
              <FieldLabel htmlFor="add-name">Nombre</FieldLabel>
              <Input
                id="add-name"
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
              <FieldLabel htmlFor="add-phone">WhatsApp</FieldLabel>
              <Input
                id="add-phone"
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
              <FieldLabel htmlFor="add-date">Fecha</FieldLabel>
              <Input
                id="add-date"
                type="date"
                required
                min={clock.date}
                value={date}
                aria-invalid={Boolean(errorFor("date"))}
                aria-describedby={describedBy("date")}
                onChange={(event) => edited(setDate)(event.target.value)}
              />
              <FieldError id={errorId("date")} errors={errorFor("date")} />
            </Field>
            <Field data-invalid={Boolean(errorFor("time"))}>
              <FieldLabel htmlFor="add-time">Hora</FieldLabel>
              <Select
                value={time}
                onValueChange={(value) => {
                  if (value !== null) edited(setTime)(value);
                }}
              >
                <SelectTrigger
                  id="add-time"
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
                          disabled={isPastSlot(date, slot, clock)}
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
              <FieldLabel htmlFor="add-people">Personas</FieldLabel>
              <Input
                id="add-people"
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
            <FieldLabel htmlFor="add-notes">Notas (opcional)</FieldLabel>
            <Textarea
              id="add-notes"
              maxLength={NOTES_MAX_LENGTH}
              placeholder="Ej.: cumpleaños, llegan con un cochecito"
              value={notes}
              aria-invalid={Boolean(errorFor("notes"))}
              aria-describedby={["add-notes-description", describedBy("notes")]
                .filter(Boolean)
                .join(" ")}
              onChange={(event) => edited(setNotes)(event.target.value)}
            />
            <FieldDescription id="add-notes-description" className="text-xs">
              Solo las ve el equipo; no van en el WhatsApp.
            </FieldDescription>
            <FieldError id={errorId("notes")} errors={errorFor("notes")} />
          </Field>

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

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? "Agregando…" : "Agregar reserva"}
            </Button>
            {/* Closing mid-save would hide whether the booking was saved. */}
            <Button
              type="button"
              variant="ghost"
              disabled={add.isPending}
              onClick={onClose}
            >
              Cancelar
            </Button>
            {error && !error.field ? (
              <p role="alert" className="text-sm text-destructive">
                {error.message}
              </p>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** The backend's message for a failed `add`, and the field it's about. */
function addErrorOf(
  error: Error | null,
): { field?: FieldName; message: string } | undefined {
  if (!error) return undefined;
  if (error instanceof ConvexError) {
    const data = error.data as Partial<CreateReservationError> | undefined;
    if (data?.message) return { field: data.field, message: data.message };
  }
  return {
    message:
      "No se pudo agregar la reserva. Revisá la conexión y probá de nuevo.",
  };
}

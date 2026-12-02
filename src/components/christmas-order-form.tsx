import { useEffect, useRef, useState } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { lineKey, linesOf, type LineKey } from "@/lib/christmas-orders";
import { api } from "../../convex/_generated/api";
import type { StaffOrderError } from "../../convex/christmasOrders";
import {
  COMBOS,
  STAFF_MAX_QUANTITY_PER_LINE,
  formatPrice,
  orderTotal,
  validateStaffLines,
  type OrderLine,
} from "../../convex/lib/christmasMenu";
import {
  PICKUP_DATE,
  PICKUP_SLOTS,
  validateStaffPickup,
  type Pickup,
} from "../../convex/lib/christmasPickup";
import { normalizeWhatsappNumber } from "../../convex/lib/phone";
import {
  NAME_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  isPastSlot,
  restaurantNow,
  validateName,
  validateNotes,
} from "../../convex/lib/reservationRules";

type FieldName = NonNullable<StaffOrderError["field"]>;

/** An order just added, for the page to confirm above the list. */
export type AddedOrder = {
  number: number;
  name: string;
  /** E.164, for the chat with the customer. */
  phone: string;
  lines: OrderLine[];
  total: number;
  pickup: Pickup;
  paid: boolean;
};

type OrderValues = {
  name: string;
  phone: string;
  lines: OrderLine[];
  pickup: Pickup;
  notes: string | undefined;
  paid: boolean;
  requestId: string;
};

/**
 * A dialog that adds a Christmas order taken over WhatsApp or the phone
 * (`christmasOrders.add`), paid outside Mercado Pago. The backend validates
 * everything; its message shows under the field it's about. Mount it anew
 * (a new `key`) for each order: it keeps what was typed while it closes.
 */
export function ChristmasOrderDialog({
  open,
  onAdded,
  onClose,
  onClosed,
}: {
  open: boolean;
  /** The order was saved; the page closes the dialog. */
  onAdded: (order: AddedOrder) => void;
  /** Asks the page to close the dialog. */
  onClose: () => void;
  /** The dialog finished closing: the page can unmount it. */
  onClosed: () => void;
}) {
  // Closing mid-save would hide whether the order was saved.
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
      // A stray tap outside shouldn't lose a half-typed order; Escape, the
      // close button and "Cancelar" still close it.
      disablePointerDismissal
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto p-5 sm:max-w-2xl sm:p-6">
        <OrderForm onSavingChange={setSaving} onAdded={onAdded} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * The form's own checks are the backend's, so mistakes show before saving;
 * a failed save shows the backend's message.
 */
function OrderForm({
  onSavingChange,
  onAdded,
  onClose,
}: {
  onSavingChange: (saving: boolean) => void;
  onAdded: (order: AddedOrder) => void;
  onClose: () => void;
}) {
  // An action (it makes the order's token), so through the client.
  const { convexClient } = useRouteContext({ from: "__root__" });

  // One id per order as typed, as on /navidad. An action's answer can be
  // lost after it saved (the phone's connection drops); saved again, `add`
  // answers with that order instead of a second one. Changing anything
  // makes it a new order.
  const lastRequest = useRef<{ order: string; id: string } | null>(null);
  function requestIdFor(order: object): string {
    const typed = JSON.stringify(order);
    if (lastRequest.current?.order !== typed) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      lastRequest.current = { order: typed, id };
    }
    return lastRequest.current.id;
  }
  const save = useMutation({
    // From the values sent, not the form: it can change while saving.
    mutationFn: async (values: OrderValues): Promise<AddedOrder> => {
      const { number, phone } = await convexClient.action(api.christmasOrders.add, values);
      return {
        number,
        phone,
        name: values.name.replace(/\s+/g, " ").trim(),
        lines: values.lines,
        total: orderTotal(values.lines),
        pickup: values.pickup,
        paid: values.paid,
      };
    },
  });
  const saveError = saveErrorOf(save.error);

  const form = useForm({
    defaultValues: {
      name: "",
      phone: "",
      quantities: {} as Partial<Record<LineKey, number>>,
      date: PICKUP_DATE,
      time: "",
      notes: "",
      paid: false,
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
      const order = {
        name: value.name,
        phone: value.phone,
        lines: linesOf(value.quantities),
        pickup: { date: value.date, time: value.time },
        notes: value.notes.trim() || undefined,
        paid: value.paid,
      };
      save.mutate({ ...order, requestId: requestIdFor(order) }, { onSuccess: onAdded });
    },
  });

  useEffect(() => {
    onSavingChange(save.isPending);
    return () => onSavingChange(false);
  }, [save.isPending, onSavingChange]);

  const date = useStore(form.store, (state) => state.values.date);
  const quantities = useStore(form.store, (state) => state.values.quantities);
  const total = orderTotal(linesOf(quantities));
  const clock = restaurantNow();

  /** Re-checks the date or the time when the other one changes, once it has a value. */
  const recheck = (name: "date" | "time") => {
    const meta = form.getFieldMeta(name);
    if (meta?.isTouched || form.getFieldValue(name)) {
      void form.validateField(name, "change");
    }
  };

  const errorId = (field: FieldName) => `add-order-${field}-error`;
  /** The form's own error for `field`, or else the last save's. */
  const errorOf = (field: FieldName, errors: unknown[]) =>
    errorMessage(errors) ?? (saveError?.field === field ? saveError.message : undefined);

  return (
    <>
      <DialogHeader className="pr-8">
        <DialogTitle>Agregar un pedido</DialogTitle>
        <DialogDescription>
          Para los pedidos que tomás por WhatsApp o por teléfono. Se pagan por
          fuera de Mercado Pago, como lo acuerdes con el cliente: marcá el
          pago cuando llegue. No le mandamos nada por WhatsApp.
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
                  <FieldLabel htmlFor="add-order-name">Nombre</FieldLabel>
                  <Input
                    id="add-order-name"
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
                  <FieldLabel htmlFor="add-order-phone">WhatsApp</FieldLabel>
                  <Input
                    id="add-order-phone"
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

        <form.Field
          name="quantities"
          validators={{
            // Only once submitted: an empty order isn't wrong while it's
            // being filled in.
            onChange: ({ value, fieldApi }) =>
              fieldApi.form.state.submissionAttempts > 0
                ? validateStaffLines(linesOf(value))
                : undefined,
            onSubmit: ({ value }) => validateStaffLines(linesOf(value)),
          }}
        >
          {(field) => {
            const error = errorOf("lines", field.state.meta.errors);
            return (
              <fieldset
                className="flex flex-col gap-3"
                aria-describedby={error ? errorId("lines") : undefined}
              >
                <legend className="mb-2 text-sm font-medium">Combos</legend>
                {COMBOS.map((combo) => (
                  <div key={combo.id} className="rounded-lg border p-3">
                    <p className="text-sm font-medium">
                      {combo.name}{" "}
                      <span className="font-normal text-muted-foreground">
                        · {formatPrice(combo.price)}
                      </span>
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
                      {[false, true].map((vegan) => {
                        const key = lineKey(combo.id, vegan);
                        return (
                          <QuantityInput
                            key={key}
                            id={`add-order-${key.replace(":", "-")}`}
                            label={vegan ? "Vegano" : "Clásico"}
                            comboName={combo.name}
                            value={field.state.value[key] ?? 0}
                            onChange={(quantity) =>
                              field.handleChange({ ...field.state.value, [key]: quantity })
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
                <p className="text-sm">
                  Total: <span className="font-semibold">{formatPrice(total)}</span>
                </p>
                <FieldError id={errorId("lines")} errors={toFieldErrors(error)} />
              </fieldset>
            );
          }}
        </form.Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <form.Field
            name="date"
            listeners={{ onChange: () => recheck("time") }}
            validators={{
              onChange: ({ value, fieldApi }) =>
                pickupError("date", value, fieldApi.form.getFieldValue("time")),
              onSubmit: ({ value, fieldApi }) =>
                pickupError("date", value, fieldApi.form.getFieldValue("time")),
            }}
          >
            {(field) => {
              const error = errorOf("date", field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor="add-order-date">Día de retiro</FieldLabel>
                  <Input
                    id="add-order-date"
                    type="date"
                    required
                    min={clock.date}
                    value={field.state.value}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? errorId("date") : undefined}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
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
                pickupError("time", fieldApi.form.getFieldValue("date"), value),
              onSubmit: ({ value, fieldApi }) =>
                pickupError("time", fieldApi.form.getFieldValue("date"), value),
            }}
          >
            {(field) => {
              const error = errorOf("time", field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor="add-order-time">Horario</FieldLabel>
                  <Select
                    value={field.state.value}
                    onValueChange={(value) => {
                      if (value !== null) field.handleChange(value);
                    }}
                  >
                    <SelectTrigger
                      id="add-order-time"
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? errorId("time") : undefined}
                      className="w-full"
                      onBlur={field.handleBlur}
                    >
                      <SelectValue>{field.state.value || "Elegí un horario"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {PICKUP_SLOTS.map((slot) => (
                        <SelectItem
                          key={slot}
                          value={slot}
                          disabled={isPastSlot(date, slot, clock)}
                        >
                          {slot}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError id={errorId("time")} errors={toFieldErrors(error)} />
                </Field>
              );
            }}
          </form.Field>
        </div>

        <form.Field
          name="notes"
          validators={{
            onChange: ({ value }) => validateNotes(value),
            onSubmit: ({ value }) => validateNotes(value),
          }}
        >
          {(field) => {
            const error = errorOf("notes", field.state.meta.errors);
            return (
              <Field data-invalid={Boolean(error)}>
                <FieldLabel htmlFor="add-order-notes">Notas (opcional)</FieldLabel>
                <Textarea
                  id="add-order-notes"
                  maxLength={NOTES_MAX_LENGTH}
                  placeholder="Ej.: lo retira su hija, sin cilantro"
                  value={field.state.value}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? errorId("notes") : undefined}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                />
                <FieldError id={errorId("notes")} errors={toFieldErrors(error)} />
              </Field>
            );
          }}
        </form.Field>

        <form.Field name="paid">
          {(field) => (
            <Field orientation="horizontal">
              <Checkbox
                id="add-order-paid"
                checked={field.state.value}
                onCheckedChange={(checked) => field.handleChange(checked)}
              />
              <FieldContent>
                <FieldLabel htmlFor="add-order-paid" className="font-normal">
                  Ya recibí el pago
                </FieldLabel>
                <FieldDescription className="text-xs">
                  Si no, marcalo con «Recibí el pago» cuando llegue. Hasta
                  entonces el pedido figura con «Falta el pago».
                </FieldDescription>
              </FieldContent>
            </Field>
          )}
        </form.Field>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Agregando…" : "Agregar pedido"}
          </Button>
          {/* Closing mid-save would hide whether the order was saved. */}
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
            Cancelar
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
}

/**
 * How many of one version of a combo: buttons for the usual one or two, and
 * the number itself to type a big order.
 */
function QuantityInput({
  id,
  label,
  comboName,
  value,
  onChange,
}: {
  id: string;
  label: string;
  comboName: string;
  value: number;
  onChange: (quantity: number) => void;
}) {
  const clamp = (quantity: number) =>
    Math.min(STAFF_MAX_QUANTITY_PER_LINE, Math.max(0, quantity));
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="w-14 text-sm text-muted-foreground">
        {label}
      </label>
      <Button
        type="button"
        size="icon-sm"
        variant="outline"
        disabled={value === 0}
        aria-label={`Quitar uno: ${comboName}, ${label.toLowerCase()}`}
        onClick={() => onChange(clamp(value - 1))}
      >
        <Minus />
      </Button>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={STAFF_MAX_QUANTITY_PER_LINE}
        className="h-8 w-14 text-center tabular-nums"
        aria-label={`${comboName}, ${label.toLowerCase()}`}
        value={value}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          const typed = Number.parseInt(event.target.value, 10);
          onChange(Number.isNaN(typed) ? 0 : clamp(typed));
        }}
      />
      <Button
        type="button"
        size="icon-sm"
        variant="outline"
        disabled={value >= STAFF_MAX_QUANTITY_PER_LINE}
        aria-label={`Agregar uno: ${comboName}, ${label.toLowerCase()}`}
        onClick={() => onChange(clamp(value + 1))}
      >
        <Plus />
      </Button>
    </div>
  );
}

/** The backend's check of the pickup, for one of its two fields. */
function pickupError(field: "date" | "time", date: string, time: string): string | undefined {
  const error = validateStaffPickup(date, time, restaurantNow());
  return error?.field === field ? error.message : undefined;
}

function validatePhone(value: string): string | undefined {
  const result = normalizeWhatsappNumber(value);
  return result.ok ? undefined : result.error;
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
function saveErrorOf(error: Error | null): { field?: FieldName; message: string } | undefined {
  if (!error) return undefined;
  if (error instanceof ConvexError) {
    const data = error.data as Partial<StaffOrderError> | undefined;
    if (data?.message) return { field: data.field, message: data.message };
  }
  return { message: "No se pudo agregar el pedido. Revisá la conexión y probá de nuevo." };
}

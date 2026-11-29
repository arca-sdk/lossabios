import { useId, useMemo, useState } from "react";
import { convexQuery, useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";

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
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { customerChatUrl } from "@/lib/admin-bookings";
import { formatClosureDay } from "@/lib/booking-closures";
import {
  groupByPickup,
  kitchenTotals,
  orderStage,
  paymentLabel,
  transferConfirmedMessage,
} from "@/lib/christmas-orders";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { formatLine, formatPrice } from "../../convex/lib/christmasMenu";
import {
  PICKUP_DINNER_SLOTS,
  PICKUP_LUNCH_SLOTS,
  type Pickup,
} from "../../convex/lib/christmasPickup";
import {
  canChangePaymentMethod,
  type PaymentStatus,
} from "../../convex/lib/christmasPayments";
import { formatWhatsappNumber } from "../../convex/lib/phone";
import { restaurantNow } from "../../convex/lib/reservationRules";

export const Route = createFileRoute("/admin/_authed/_admin/navidad")({
  component: ChristmasOrdersPage,
});

type Order = FunctionReturnType<typeof api.christmasOrders.list>[number];
type WhatsappStatus = NonNullable<Order["whatsapp"]["confirmed"]>["status"];

const PAYMENT_TONES: Record<PaymentStatus, "ok" | "pending" | "problem"> = {
  paid: "ok",
  unpaid: "pending",
  in_process: "pending",
  rejected: "problem",
  refunded: "problem",
  review: "problem",
};

const toneClass = {
  ok: "bg-[#e7f4ea] text-[#2f7a45]",
  pending: "bg-muted text-muted-foreground",
  problem: "bg-destructive/10 text-destructive",
};

/** The Christmas take-away orders from /navidad. */
function ChristmasOrdersPage() {
  // Wait for Convex to have the Clerk token: asked before, `list` would
  // fail as signed out. "skip", not React Query's `enabled`: the Convex
  // adapter subscribes to every query it sees, enabled or not.
  const { isAuthenticated } = useConvexAuth();
  const { data: orders, isError } = useQuery(
    convexQuery(api.christmasOrders.list, isAuthenticated ? {} : "skip"),
  );

  const stages = useMemo(() => {
    const byStage = { active: [] as Order[], checkout: [] as Order[], cancelled: [] as Order[] };
    for (const order of orders ?? []) byStage[orderStage(order)].push(order);
    return byStage;
  }, [orders]);
  const days = useMemo(() => groupByPickup(stages.active), [stages.active]);

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Pedidos de Navidad
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Los pedidos para llevar de la página{" "}
          <a href="/navidad" target="_blank" rel="noreferrer" className="underline underline-offset-4">
            /navidad
          </a>
          , por día de retiro. Cuando llegue una transferencia, marcala como
          recibida; cuando acuerdes un día por WhatsApp, cargalo en «Cambiar
          retiro».
        </p>
      </div>

      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los pedidos</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      ) : null}

      {orders === undefined ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : orders.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Todavía no hay pedidos.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {days.map((day) => (
            <OrderGroup
              key={day.date ?? "coordinate"}
              title={
                day.date
                  ? `Retiro el ${formatClosureDay(day.date)}`
                  : "Retiro a coordinar"
              }
              description={
                day.date
                  ? undefined
                  : "Escribiles para acordar el día y cargalo en «Cambiar retiro»."
              }
              orders={day.orders}
              showTotals
            />
          ))}
          {stages.active.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay pedidos para preparar.
            </p>
          ) : null}
          {stages.checkout.length > 0 ? (
            <OrderGroup
              title="Sin pagar en Mercado Pago"
              description="Empezaron a pagar con Mercado Pago y no terminaron (o se les rechazó el pago). No hay que prepararlos. Si te dicen por WhatsApp que prefieren transferir, usá «Pasar a transferencia»."
              orders={stages.checkout}
            />
          ) : null}
          {stages.cancelled.length > 0 ? (
            <OrderGroup title="Cancelados" orders={stages.cancelled} />
          ) : null}
        </>
      )}
    </>
  );
}

function OrderGroup({
  title,
  description,
  orders,
  showTotals = false,
}: {
  title: string;
  description?: string;
  orders: Order[];
  showTotals?: boolean;
}) {
  const totals = showTotals
    ? kitchenTotals(orders.filter((order) => order.pickedUpAt === undefined))
    : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {totals.length > 0 ? (
          <div className="mt-2 rounded-md bg-muted/60 p-3 text-sm">
            <p className="font-medium">Para preparar</p>
            <ul className="mt-1 text-muted-foreground">
              {totals.map((total) => (
                <li key={total.name}>
                  {total.quantity} × {total.name}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {orders.map((order) => (
            // Day groups name the day in their title.
            <OrderRow key={order._id} order={order} showPickupDay={!showTotals} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function OrderRow({
  order,
  showPickupDay,
}: {
  order: Order;
  showPickupDay: boolean;
}) {
  const [editingPickup, setEditingPickup] = useState(false);
  // Set once this row marked the transfer as received: offers the chat with
  // the confirmation typed, the order's only confirmation.
  const [confirmTransfer, setConfirmTransfer] = useState(false);
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
  });
  const setTransferPaid = useConvexMutation(api.christmasOrders.setTransferPaid);
  const switchToTransfer = useConvexMutation(api.christmasOrders.switchToTransfer);
  const setPickedUp = useConvexMutation(api.christmasOrders.setPickedUp);
  const setStatus = useConvexMutation(api.christmasOrders.setStatus);
  const remove = useConvexMutation(api.christmasOrders.remove);

  const active = order.status === "active";
  const paid = order.paymentStatus === "paid";
  /** Nothing paid or under way: the payment method can still change. */
  const unpaid = canChangePaymentMethod(order.paymentStatus);
  const pickedUp = order.pickedUpAt !== undefined;
  const canDelete =
    !active &&
    (order.paymentStatus === "unpaid" ||
      order.paymentStatus === "rejected" ||
      order.paymentStatus === "refunded");

  return (
    <li className="flex flex-col gap-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          #{order.number} · {order.name}
          <span className="font-normal text-muted-foreground">
            {order.pickup.kind === "scheduled"
              ? ` · ${showPickupDay ? `${formatClosureDay(order.pickup.date)} ` : ""}${order.pickup.time} hs`
              : showPickupDay
                ? " · retiro a coordinar"
                : ""}
          </span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {pickedUp ? <Badge className={toneClass.ok}>Entregado</Badge> : null}
          <Badge className={toneClass[PAYMENT_TONES[order.paymentStatus]]}>
            {paymentLabel(order.paymentMethod, order.paymentStatus)}
          </Badge>
        </div>
      </div>

      <ul className="text-sm">
        {order.lines.map((line) => (
          <li key={`${line.combo}:${line.vegan}`}>{formatLine(line)}</li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {formatPrice(order.total)} ·{" "}
        {order.paymentMethod === "transfer" ? "Transferencia" : "Mercado Pago"}{" "}
        ·{" "}
        <a
          href={customerChatUrl(order.phone)}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-4"
        >
          {formatWhatsappNumber(order.phone)}
        </a>
      </p>
      {order.notes ? <p className="text-sm">Notas: {order.notes}</p> : null}
      <WhatsappLine order={order} />

      <OrderWarnings order={order} />

      <div className="flex flex-wrap gap-2">
        {active && unpaid && order.paymentMethod === "transfer" ? (
          <Button
            size="sm"
            disabled={run.isPending}
            onClick={() =>
              run.mutate(() => setTransferPaid({ id: order._id, paid: true }), {
                onSuccess: () => setConfirmTransfer(true),
              })
            }
          >
            Recibí la transferencia
          </Button>
        ) : null}
        {/* When a customer says on WhatsApp they'd rather transfer. */}
        {active && unpaid && order.paymentMethod === "mercadopago" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={run.isPending}
            onClick={() => {
              if (
                window.confirm(
                  `¿El pedido #${order.number} se va a pagar por transferencia? Su link de pago de Mercado Pago deja de funcionar.`,
                )
              ) {
                run.mutate(() => switchToTransfer({ id: order._id }));
              }
            }}
          >
            Pasar a transferencia
          </Button>
        ) : null}
        {active && paid ? (
          <Button
            size="sm"
            variant={pickedUp ? "outline" : "default"}
            disabled={run.isPending}
            onClick={() => run.mutate(() => setPickedUp({ id: order._id, pickedUp: !pickedUp }))}
          >
            {pickedUp ? "No lo retiró todavía" : "Lo retiró"}
          </Button>
        ) : null}
        {active && !pickedUp ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setEditingPickup((open) => !open)}
            aria-expanded={editingPickup}
          >
            Cambiar retiro
          </Button>
        ) : null}
        {order.transferPaidAt !== undefined ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={run.isPending}
            onClick={() => run.mutate(() => setTransferPaid({ id: order._id, paid: false }))}
          >
            Desmarcar transferencia
          </Button>
        ) : null}
        <a
          href={customerChatUrl(order.phone)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          Escribirle
        </a>
        {active ? (
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={run.isPending}
            onClick={() => {
              if (window.confirm(`¿Cancelar el pedido #${order.number}?`)) {
                run.mutate(() => setStatus({ id: order._id, status: "cancelled" }));
              }
            }}
          >
            Cancelar pedido
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={run.isPending}
            onClick={() => run.mutate(() => setStatus({ id: order._id, status: "active" }))}
          >
            Restaurar
          </Button>
        )}
        {canDelete ? (
          <Button
            size="sm"
            variant="destructive"
            disabled={run.isPending}
            onClick={() => {
              if (window.confirm(`¿Eliminar el pedido #${order.number} para siempre?`)) {
                run.mutate(() => remove({ id: order._id }));
              }
            }}
          >
            Eliminar
          </Button>
        ) : null}
      </div>
      {confirmTransfer && paid && order.paymentMethod === "transfer" ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-md border border-[#2f7a45]/30 bg-[#e7f4ea] p-3 text-sm text-[#1f5a33]"
        >
          <span>
            Transferencia recibida. Confirmale el pedido por WhatsApp; el
            mensaje ya está escrito.
          </span>
          <a
            href={customerChatUrl(order.phone, transferConfirmedMessage(order))}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ size: "sm" })}
          >
            Enviar confirmación por WhatsApp
          </a>
        </div>
      ) : null}
      {run.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(run.error, "No se pudo guardar. Revisá la conexión y probá de nuevo.")}
        </p>
      ) : null}

      {editingPickup ? (
        <PickupEditor
          id={order._id}
          pickup={order.pickup}
          onDone={() => setEditingPickup(false)}
        />
      ) : null}
    </li>
  );
}

const MESSAGE_LABELS = {
  received: "Pedido recibido",
  confirmed: "Confirmación",
} as const;

const WHATSAPP_STATUS_LABELS: Record<WhatsappStatus, string> = {
  queued: "enviando",
  accepted: "enviando",
  sent: "enviado",
  delivered: "entregado",
  read: "leído",
  failed: "no le llegó",
  not_configured: "sin enviar (WhatsApp no configurado)",
  skipped: "no enviado (pedido cancelado)",
};

/**
 * The order's WhatsApp messages and how each went, like the bookings'
 * confirmations in /admin. One that didn't arrive is in red: write to the
 * customer from the chat.
 */
function WhatsappLine({ order }: { order: Order }) {
  const sent = (["received", "confirmed"] as const).flatMap((kind) => {
    const message = order.whatsapp[kind];
    return message ? [{ kind, ...message }] : [];
  });
  if (sent.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      WhatsApp:{" "}
      {sent.map((message, index) => {
        const problem =
          message.status === "failed" || message.status === "not_configured";
        return (
          <span key={message.kind}>
            {index > 0 ? " · " : null}
            {MESSAGE_LABELS[message.kind]}{" "}
            <span
              className={problem ? "text-destructive" : undefined}
              title={message.error}
            >
              {WHATSAPP_STATUS_LABELS[message.status]}
            </span>
          </span>
        );
      })}
    </p>
  );
}

/** What the staff must sort out in Mercado Pago or with the customer. */
function OrderWarnings({ order }: { order: Order }) {
  const warnings: string[] = [];
  if (order.timesPaid > 1) {
    warnings.push(
      `Pagó ${order.timesPaid} veces. Devolvé lo que sobra desde Mercado Pago.`,
    );
  }
  if (order.status === "cancelled" && order.paymentStatus === "paid") {
    warnings.push("Está cancelado pero pagado: devolvé el pago.");
  }
  if (order.paymentStatus === "review") {
    warnings.push(
      "Mercado Pago tiene un pago que no coincide con el pedido, o un reclamo. Revisalo en Mercado Pago.",
    );
  }
  if (warnings.length === 0) return null;
  return (
    <ul className="space-y-1 text-sm text-destructive">
      {warnings.map((warning) => (
        <li key={warning}>{warning}</li>
      ))}
    </ul>
  );
}

/** Sets the pickup agreed with the customer, or leaves it to agree. */
function PickupEditor({
  id,
  pickup,
  onDone,
}: {
  id: Id<"christmasOrders">;
  pickup: Pickup;
  onDone: () => void;
}) {
  const idPrefix = useId();
  const today = useMemo(() => restaurantNow().date, []);
  const [kind, setKind] = useState<Pickup["kind"]>(pickup.kind);
  const [date, setDate] = useState(pickup.kind === "scheduled" ? pickup.date : "");
  const [time, setTime] = useState(pickup.kind === "scheduled" ? pickup.time : "");
  const setPickup = useConvexMutation(api.christmasOrders.setPickup);
  const save = useMutation({
    mutationFn: setPickup,
    onSuccess: onDone,
  });
  const fieldError =
    save.error instanceof ConvexError
      ? (save.error.data as { field?: "date" | "time"; message?: string })
      : undefined;

  return (
    <form
      className="flex flex-col gap-4 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        save.mutate({
          id,
          pickup: kind === "scheduled" ? { kind, date, time } : { kind: "coordinate" },
        });
      }}
    >
      <RadioGroup
        value={kind}
        onValueChange={(value) => setKind(value as Pickup["kind"])}
        aria-label="Retiro"
        className="flex flex-wrap gap-x-6 gap-y-3"
      >
        <Field orientation="horizontal" className="w-auto">
          <RadioGroupItem value="scheduled" id={`${idPrefix}-scheduled`} />
          <FieldLabel htmlFor={`${idPrefix}-scheduled`} className="font-normal">
            Día y horario
          </FieldLabel>
        </Field>
        <Field orientation="horizontal" className="w-auto">
          <RadioGroupItem value="coordinate" id={`${idPrefix}-coordinate`} />
          <FieldLabel htmlFor={`${idPrefix}-coordinate`} className="font-normal">
            A coordinar
          </FieldLabel>
        </Field>
      </RadioGroup>

      {kind === "scheduled" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={fieldError?.field === "date"}>
            <FieldLabel htmlFor={`${idPrefix}-date`}>Día</FieldLabel>
            <Input
              id={`${idPrefix}-date`}
              type="date"
              required
              min={today}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
            {fieldError?.field === "date" ? (
              <FieldError>{fieldError.message}</FieldError>
            ) : null}
          </Field>
          <Field data-invalid={fieldError?.field === "time"}>
            <FieldLabel htmlFor={`${idPrefix}-time`}>Horario</FieldLabel>
            <Select
              value={time}
              onValueChange={(value) => {
                if (value !== null) setTime(value);
              }}
            >
              <SelectTrigger id={`${idPrefix}-time`} className="w-full">
                <SelectValue>{time || "Elegí un horario"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Mediodía</SelectLabel>
                  {PICKUP_LUNCH_SLOTS.map((slot) => (
                    <SelectItem key={slot} value={slot}>
                      {slot}
                    </SelectItem>
                  ))}
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>Noche</SelectLabel>
                  {PICKUP_DINNER_SLOTS.map((slot) => (
                    <SelectItem key={slot} value={slot}>
                      {slot}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            {fieldError?.field === "time" ? (
              <FieldError>{fieldError.message}</FieldError>
            ) : null}
          </Field>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? "Guardando…" : "Guardar retiro"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cerrar
        </Button>
        {save.isError && !fieldError?.field ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(save.error, "No se pudo guardar. Revisá la conexión y probá de nuevo.")}
          </p>
        ) : null}
      </div>
    </form>
  );
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ConvexError) {
    const message = (error.data as { message?: unknown } | undefined)?.message;
    if (typeof message === "string") return message;
  }
  return fallback;
}

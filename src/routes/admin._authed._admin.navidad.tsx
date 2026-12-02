import { useEffect, useId, useMemo, useState } from "react";
import { convexQuery, useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { Plus } from "lucide-react";

import {
  ChristmasOrderDialog,
  type AddedOrder,
} from "@/components/christmas-order-form";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { customerChatUrl } from "@/lib/admin-bookings";
import { formatMoment } from "@/lib/admin-moment";
import { formatClosureDay } from "@/lib/booking-closures";
import {
  addedOrderMessage,
  groupByPickup,
  kitchenTotals,
  orderStage,
  paymentLabel,
  paymentLinkMessage,
  paymentReceivedMessage,
} from "@/lib/christmas-orders";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { formatLine, formatPrice } from "../../convex/lib/christmasMenu";
import { PICKUP_SLOTS, type Pickup } from "../../convex/lib/christmasPickup";
import {
  canChangePaymentMethod,
  holdsNoMoney,
  type PaymentStatus,
} from "../../convex/lib/christmasPayments";
import { formatWhatsappNumber } from "../../convex/lib/phone";
import { restaurantNow } from "../../convex/lib/reservationRules";

export const Route = createFileRoute("/admin/_authed/_admin/navidad")({
  component: ChristmasOrdersPage,
});

type Order = FunctionReturnType<typeof api.christmasOrders.list>[number];
type WhatsappStatus = NonNullable<Order["whatsapp"]>["status"];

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

/** The Christmas take-away orders from /navidad, and those the staff add. */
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

  // `adding` outlives `addOpen` while the dialog animates out; each opening
  // gets a new key, so it starts from a blank form.
  const [adding, setAdding] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addKey, setAddKey] = useState(0);
  const [added, setAdded] = useState<AddedOrder>();
  // The order just added as it is now: its row may have moved its pickup or
  // marked its payment since. As saved until it reaches the list.
  const addedNow = useMemo((): AddedOrder | undefined => {
    const row = added && orders?.find((order) => order.number === added.number);
    if (!added || !row) return added;
    return {
      ...added,
      name: row.name,
      lines: row.lines,
      total: row.total,
      pickup: row.pickup,
      paid: row.paymentStatus === "paid",
    };
  }, [added, orders]);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Pedidos de Navidad
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Los pedidos para llevar de la página{" "}
            <a href="/navidad" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              /navidad
            </a>
            , por día de retiro. Se pagan con Mercado Pago; a quien no terminó
            de pagar podés mandarle el link de pago por WhatsApp. Los que
            tomás por WhatsApp o por teléfono agregalos con «Agregar pedido»:
            se pagan por fuera de Mercado Pago y marcás el pago cuando llega.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setAdded(undefined);
            setAdding(true);
            setAddOpen(true);
            setAddKey((key) => key + 1);
          }}
        >
          <Plus />
          Agregar pedido
        </Button>
      </div>

      {adding ? (
        <ChristmasOrderDialog
          key={addKey}
          open={addOpen}
          onAdded={(order) => {
            setAdded(order);
            setAddOpen(false);
          }}
          onClose={() => setAddOpen(false)}
          onClosed={() => setAdding(false)}
        />
      ) : null}

      {addedNow ? <AddedAlert order={addedNow} /> : null}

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
              key={day.date}
              title={`Retiro el ${formatClosureDay(day.date)}`}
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
              description="Empezaron a pagar con Mercado Pago y no terminaron (o se les rechazó el pago). No hay que prepararlos. Con «Enviar link de pago» les escribís por WhatsApp con el link para pagarlo; si ya pasó su horario de retiro, cambialo primero."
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

/**
 * The order just added, and the chat to send the customer what was written
 * down, typed for the staff.
 */
function AddedAlert({ order }: { order: AddedOrder }) {
  return (
    <Alert>
      <AlertTitle>Pedido #{order.number} agregado</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>
          {order.name}, {formatPrice(order.total)}, retiro el{" "}
          {formatClosureDay(order.pickup.date)} a las {order.pickup.time} hs.{" "}
          {order.paid
            ? "Ya figura como pagado."
            : "Figura con «Falta el pago» hasta que marques que lo recibiste."}{" "}
          No le mandamos nada: mandale el resumen por WhatsApp para que lo
          revise.
        </p>
        <a
          href={customerChatUrl(order.phone, addedOrderMessage(order))}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ size: "sm" })}
        >
          Mandarle el resumen por WhatsApp
        </a>
      </AlertDescription>
    </Alert>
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
  // Set once this row marked the payment as received: offers the chat with
  // the confirmation typed, the order's only confirmation.
  const [confirmPayment, setConfirmPayment] = useState(false);
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
  });
  const setTransferPaid = useConvexMutation(api.christmasOrders.setTransferPaid);
  const setPickedUp = useConvexMutation(api.christmasOrders.setPickedUp);
  const setStatus = useConvexMutation(api.christmasOrders.setStatus);
  const remove = useConvexMutation(api.christmasOrders.remove);

  const active = order.status === "active";
  const paid = order.paymentStatus === "paid";
  /** Nothing paid or under way: the payment method can still change. */
  const unpaid = canChangePaymentMethod(order.paymentStatus);
  const pickedUp = order.pickedUpAt !== undefined;

  return (
    <li className="flex flex-col gap-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          #{order.number} · {order.name}
          <span className="font-normal text-muted-foreground">
            {` · ${showPickupDay ? `${formatClosureDay(order.pickup.date)} ` : ""}${order.pickup.time} hs`}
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
        {order.paymentMethod === "transfer" ? "Pago manual" : "Mercado Pago"}{" "}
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
      <p className="text-sm text-muted-foreground">
        {order.addedByStaff ? "Lo agregó el equipo" : "Pedido"}{" "}
        {formatMoment(order._creationTime)}
        {order.cancelledAt !== undefined
          ? ` · cancelado ${formatMoment(order.cancelledAt)}`
          : ""}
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
                onSuccess: () => setConfirmPayment(true),
              })
            }
          >
            Recibí el pago
          </Button>
        ) : null}
        {order.paymentUrl ? (
          <>
            <a
              href={customerChatUrl(
                order.phone,
                paymentLinkMessage(order, order.paymentUrl),
              )}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ size: "sm" })}
            >
              Enviar link de pago
            </a>
            <CopyLinkButton url={order.paymentUrl} />
          </>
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
            Desmarcar el pago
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
        {/* An order with money to return stays until it's returned. */}
        {!active && holdsNoMoney(order.paymentStatus) ? (
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={run.isPending}
            onClick={() => {
              if (
                window.confirm(
                  `¿Borrar el pedido #${order.number}? Deja de aparecer en esta página.`,
                )
              ) {
                run.mutate(() => remove({ id: order._id }));
              }
            }}
          >
            Borrar
          </Button>
        ) : null}
      </div>
      {confirmPayment && paid && order.paymentMethod === "transfer" ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-md border border-[#2f7a45]/30 bg-[#e7f4ea] p-3 text-sm text-[#1f5a33]"
        >
          <span>
            Pago recibido. Confirmale el pedido por WhatsApp; el mensaje ya
            está escrito.
          </span>
          <a
            href={customerChatUrl(order.phone, paymentReceivedMessage(order))}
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

/**
 * Copies the payment link, to send it some other way than the WhatsApp
 * chat. Where the clipboard can't be written, the link is shown to copy by
 * hand.
 */
function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={async () => {
        try {
          // Missing outside https.
          await navigator.clipboard.writeText(url);
          setCopied(true);
        } catch {
          window.prompt("Copiá el link de pago:", url);
        }
      }}
    >
      {copied ? "Link copiado" : "Copiar link"}
    </Button>
  );
}

const WHATSAPP_STATUS_LABELS: Record<WhatsappStatus, string> = {
  queued: "enviando",
  accepted: "enviando",
  sent: "enviado",
  delivered: "entregado",
  read: "leído",
  failed: "no le llegó",
  not_configured: "sin enviar (WhatsApp no configurado)",
  // No longer true when it was due to go out: the order was cancelled, or
  // its payment was refunded.
  skipped: "no enviado",
};

/**
 * The order's WhatsApp confirmation and how it went, like the bookings'
 * in /admin. One that didn't arrive is in red: write to the customer from
 * the chat.
 */
function WhatsappLine({ order }: { order: Order }) {
  const message = order.whatsapp;
  if (!message) return null;
  const problem =
    message.status === "failed" || message.status === "not_configured";
  return (
    <p className="text-sm text-muted-foreground">
      WhatsApp: confirmación{" "}
      <span
        className={problem ? "text-destructive" : undefined}
        title={message.error}
      >
        {WHATSAPP_STATUS_LABELS[message.status]}
      </span>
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
  // Kept with the orders to prepare until the staff decide: a full refund
  // usually means it's off, but only they know.
  if (order.status === "active" && order.paymentStatus === "refunded") {
    warnings.push("Mercado Pago devolvió el pago. Si no lo van a retirar, cancelá el pedido.");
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

/** Sets the pickup agreed with the customer. */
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
  const [date, setDate] = useState(pickup.date);
  const [time, setTime] = useState(pickup.time);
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
        save.mutate({ id, pickup: { date, time } });
      }}
    >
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
              {PICKUP_SLOTS.map((slot) => (
                <SelectItem key={slot} value={slot}>
                  {slot}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fieldError?.field === "time" ? (
            <FieldError>{fieldError.message}</FieldError>
          ) : null}
        </Field>
      </div>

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

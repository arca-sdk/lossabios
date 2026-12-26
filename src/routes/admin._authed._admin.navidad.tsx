import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { Ban, ChefHat, ChevronDown, ClipboardList, Clock, Ellipsis, Gift, MessageCircle, Plus } from "lucide-react";

import { ChristmasOrdersExport } from "@/components/christmas-orders-export";
import { ChristmasKitchen } from "@/components/christmas-kitchen";
import { lazyControl } from "@/components/lazy-control";
import {
  ConfirmationMark,
  type ConfirmationMarkStyle,
} from "@/components/confirmation-mark";
import { ChristmasOrderNotes } from "@/components/christmas-order-notes";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { DateInput } from "@/components/date-input";
import { DeferredItems } from "@/components/deferred-items";
import { Input } from "@/components/ui/input";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { customerChatUrl } from "@/lib/admin-bookings";
import { formatMoment } from "@/lib/admin-moment";
import { formatClosureDay } from "@/lib/booking-closures";
import {
  addedOrderMessage,
  adminPickupDays,
  cancelConsequence,
  kitchenTotals,
  orderStage,
  paymentLabel,
  paymentLinkMessage,
  paymentReceivedMessage,
  pickupReminderMessage,
  type PickupDay,
} from "@/lib/christmas-orders";
import { formatDayMonth } from "@/lib/christmas-zh";
import { cn } from "@/lib/utils";
import { COUNTRY_RESTRICTION_STAFF } from "@/lib/whatsapp-messages";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { formatLine, formatPrice } from "../../convex/lib/christmasMenu";
import { couponOffered, type Pickup } from "../../convex/lib/christmasPickup";
import {
  canChangePaymentMethod,
  holdsNoMoney,
  type PaymentStatus,
} from "../../convex/lib/christmasPayments";
import { formatWhatsappNumber } from "../../convex/lib/phone";
import { whatsappFailureReason } from "../../convex/lib/whatsappStatus";
import { RESTAURANT_NAME, restaurantNow } from "../../convex/lib/reservationRules";

const { Control: ChristmasOrderDialog, intent: dialogIntent } = lazyControl(
  async () => (await import("@/components/christmas-order-form")).ChristmasOrderDialog,
);

export const Route = createFileRoute("/admin/_authed/_admin/navidad")({
  validateSearch: (search: Record<string, unknown>): { vista?: "cocina" } =>
    search.vista === "cocina" ? { vista: "cocina" } : {},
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

/**
 * The orders whose payment was marked received on this page: their rows
 * offer the chat with the confirmation typed, the order's only one. Kept
 * above the rows because one placed on /navidad moves, once paid, from
 * its day's unpaid orders to its pickup time, and its row starts anew there.
 */
const PaymentMarked = createContext<{
  ids: ReadonlySet<Id<"christmasOrders">>;
  add: (id: Id<"christmasOrders">) => void;
  readOnly: boolean;
}>({ ids: new Set(), add: () => {}, readOnly: true });

const viewLinkClass =
  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-background data-[status=active]:text-foreground data-[status=active]:shadow-sm";

/** The Christmas take-away orders from /navidad, and those the staff add. */
function ChristmasOrdersPage() {
  const { isPrimary, initialPage } = Route.useRouteContext();
  const kitchen = Route.useSearch().vista === "cocina";
  // Wait for Convex to have the Clerk token: asked before, `list` would
  // fail as signed out. "skip", not React Query's `enabled`: the Convex
  // adapter subscribes to every query it sees, enabled or not.
  const { isAuthenticated } = useConvexAuth();
  const { data: orders, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.christmasOrders.list, isAuthenticated ? {} : "skip"),
    placeholderData: initialPage?.kind === "orders" ? initialPage.data : undefined,
  });

  const stages = useMemo(() => {
    const byStage = { active: [] as Order[], checkout: [] as Order[], cancelled: [] as Order[] };
    for (const order of orders ?? []) byStage[orderStage(order)].push(order);
    return byStage;
  }, [orders]);
  // Each pickup day with its orders to prepare and, apart, those not paid
  // with Mercado Pago yet: they aren't prepared until they're paid.
  const days = useMemo(
    () => adminPickupDays(stages.active, stages.checkout),
    [stages.active, stages.checkout],
  );
  const [paymentMarked, setPaymentMarked] = useState<
    ReadonlySet<Id<"christmasOrders">>
  >(new Set());
  const readOnly = !isAuthenticated || isPlaceholderData || isError;
  const paymentMarkedValue = useMemo(
    () => ({
      ids: paymentMarked,
      readOnly,
      add: (id: Id<"christmasOrders">) =>
        setPaymentMarked((ids) => new Set(ids).add(id)),
    }),
    [paymentMarked, readOnly],
  );

  // `adding` outlives `addOpen` while the dialog animates out; each opening
  // gets a new key, so it starts from a blank form.
  const [adding, setAdding] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addKey, setAddKey] = useState(0);
  const [addedNumber, setAddedNumber] = useState<number>();
  // A saved form can outlive a cancellation or refund. Only the live row
  // can tell us what payment and pickup details to send the customer.
  const addedNow = useMemo(() => {
    if (readOnly || addedNumber === undefined) return;
    return orders?.find((order) => order.number === addedNumber);
  }, [addedNumber, orders, readOnly]);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Pedidos de Navidad
          </h1>
          {kitchen ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Cantidades para preparar por horario de retiro. Los pedidos
              retirados ya están descontados.
            </p>
          ) : !isPrimary ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Acá aparecen los pedidos online y los que agrega el equipo.
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              Los pedidos para llevar de la página{" "}
              <a href="/navidad" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                /navidad
              </a>
              , por día y horario de retiro. Se pagan con Mercado Pago; a quien
              no terminó de pagar podés mandarle el link de pago por WhatsApp. Los que
              tomás por WhatsApp o por teléfono agregalos con «Agregar pedido»:
              se pagan por fuera de Mercado Pago y marcás el pago cuando llega.
            </p>
          )}
        </div>
        {!kitchen ? (
          <Button
            type="button"
            {...dialogIntent}
            disabled={readOnly}
            onClick={() => {
              setAddedNumber(undefined);
              setAdding(true);
              setAddOpen(true);
              setAddKey((key) => key + 1);
            }}
          >
            <Plus />
            Agregar pedido
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Vista" className="flex w-fit gap-1 rounded-lg bg-muted p-1 text-sm">
          <Link to="/admin/navidad" preload={false} activeOptions={{ exact: true }} className={viewLinkClass}>
            <ClipboardList className="size-4" aria-hidden />
            Pedidos
          </Link>
          <Link
            to="/admin/navidad"
            preload={false}
            search={{ vista: "cocina" }}
            activeOptions={{ exact: true }}
            className={viewLinkClass}
          >
            <ChefHat className="size-4" aria-hidden />
            Cocina
          </Link>
        </nav>
        {!kitchen && (
          <ChristmasOrdersExport orders={isError || isPlaceholderData ? [] : orders ?? []} includeVoucher={isPrimary} />
        )}
      </div>

      {kitchen ? (
        <p role="note" className="rounded-md bg-muted px-4 py-3 text-sm">
          Algunos clientes pidieron cambios en sus pedidos. Antes de cocinar,{" "}
          <Link to="/admin/navidad" preload={false} className="font-medium underline underline-offset-4">
            revisá las notas en la pestaña «Pedidos»
          </Link>
          .
        </p>
      ) : null}

      {adding ? (
        <Suspense fallback={<p role="status">Abriendo formulario…</p>}>
          <ChristmasOrderDialog
            key={addKey}
            open={addOpen}
            onAdded={(number) => {
              setAddedNumber(number);
              setAddOpen(false);
            }}
            onClose={() => setAddOpen(false)}
            onClosed={() => setAdding(false)}
          />
        </Suspense>
      ) : null}

      {!kitchen && addedNow ? <AddedAlert order={addedNow} /> : null}

      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los pedidos</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      ) : null}

      {isError ? null : orders === undefined ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : kitchen ? (
        <ChristmasKitchen days={days} />
      ) : orders.length === 0 ? (
        <Card>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Todavía no hay pedidos.
            </p>
          </CardContent>
        </Card>
      ) : (
        <PaymentMarked.Provider value={paymentMarkedValue}>
          {stages.active.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay pedidos para preparar.
            </p>
          ) : null}
          <DeferredItems initial={1}>
            {days.map((day) => (
              <OrderGroup
                key={day.date}
                title={`Retiro el ${formatClosureDay(day.date)}`}
                orders={day.orders}
                slots={day.slots}
                unpaid={day.unpaid}
              />
            ))}
            {stages.cancelled.length > 0 ? (
              <OrderGroup title="Cancelados" orders={stages.cancelled} />
            ) : null}
          </DeferredItems>
        </PaymentMarked.Provider>
      )}
    </>
  );
}

/**
 * The order just added, and the chat to send the customer what was written
 * down, typed for the staff.
 */
function AddedAlert({ order }: { order: Order }) {
  const { isPrimary, address } = Route.useRouteContext();
  const paid = order.paymentStatus === "paid";
  if (
    order.status !== "active" ||
    order.pickedUpAt !== undefined ||
    (!paid && order.paymentStatus !== "unpaid")
  ) return null;
  return (
    <Alert>
      <AlertTitle>Pedido #{order.number} agregado</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>
          {order.name}, {formatPrice(order.total)}, retiro el{" "}
          {formatClosureDay(order.pickup.date)} a las {order.pickup.time} hs.{" "}
          {paid
            ? "Ya figura como pagado."
            : "Figura con «Falta el pago» hasta que marques que lo recibiste."}{" "}
          No le mandamos nada: mandale el resumen por WhatsApp para que lo
          revise.
        </p>
        <a
          href={customerChatUrl(
            order.phone,
            addedOrderMessage({ ...order, paid }, isPrimary ? undefined : address),
          )}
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

/**
 * A card of orders. A pickup day's (with `slots`) adds up what is left to
 * prepare, lists its `unpaid` orders apart and above the rest, where they
 * are seen without scrolling, and then its orders under each slot; the
 * others list them with their pickup.
 */
function OrderGroup({
  title,
  orders,
  slots,
  unpaid = [],
}: {
  title: string;
  orders: Order[];
  slots?: PickupDay<Order>["slots"];
  unpaid?: Order[];
}) {
  const totals = slots ? kitchenTotals(orders) : [];
  return (
    // The default overflow-hidden would keep the time from sticking to the viewport.
    <Card className="overflow-clip">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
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
        {slots ? (
          <div className="flex flex-col gap-6">
            {unpaid.length > 0 ? <UnpaidOrders orders={unpaid} /> : null}
            <DeferredItems initial={1}>
              {slots.map((slot) => (
                <PickupSlot key={slot.time} orders={slot.orders} />
              ))}
            </DeferredItems>
          </div>
        ) : (
          <ul className="divide-y">
            <DeferredItems initial={4}>
              {orders.map((order) => (
                <OrderRow key={order._id} order={order} pickup="day" />
              ))}
            </DeferredItems>
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** How many of a day's unpaid orders are listed until the rest are asked for. */
const UNPAID_SHOWN = 4;

/**
 * A pickup day's orders that started paying with Mercado Pago and didn't
 * finish (or had the payment rejected), with what the staff do about them.
 * Apart from the slots, so the kitchen doesn't take them as orders to
 * prepare. Past a few, the rest are folded, to keep the slots within reach.
 */
function UnpaidOrders({ orders }: { orders: Order[] }) {
  const [all, setAll] = useState(false);
  const listId = useId();
  const one = orders.length === 1;
  const shown = all ? orders : orders.slice(0, UNPAID_SHOWN);
  return (
    <section className="overflow-hidden rounded-md border border-[#e3c26b]">
      <div className="bg-[#fdf5dc] px-3 py-2.5 text-sm text-[#6b4a00]">
        <h2 className="font-medium">
          {orders.length} {one ? "pedido" : "pedidos"} sin pagar en Mercado
          Pago
        </h2>
        <p className="mt-0.5">
          {one
            ? "No lo prepares hasta que pague: no cuenta en «Para preparar». Mandale el link de pago por WhatsApp (si ya pasó su horario de retiro, cambialo primero) o, si te paga por transferencia o en efectivo, tocá «Marcar como pagado»."
            : "No los prepares hasta que paguen: no cuentan en «Para preparar». Mandales el link de pago por WhatsApp (si ya pasó su horario de retiro, cambialo primero) o, si te pagan por transferencia o en efectivo, tocá «Marcar como pagado»."}
        </p>
      </div>
      <ul id={listId} className="divide-y px-3">
        {shown.map((order) => (
          // The card says the day.
          <OrderRow key={order._id} order={order} pickup="time" />
        ))}
      </ul>
      {orders.length > UNPAID_SHOWN ? (
        <div className="border-t px-3 py-2">
          <Button
            size="sm"
            variant="outline"
            aria-expanded={all}
            aria-controls={listId}
            onClick={() => setAll((open) => !open)}
          >
            {all ? "Ver menos" : `Ver los ${orders.length} pedidos sin pagar`}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** Each nonempty group shares the exact pickup the customer or staff chose. */
function PickupSlot({ orders }: { orders: Order[] }) {
  const { date, time } = orders[0].pickup;
  const pickedUp = orders.filter((order) => order.pickedUpAt !== undefined).length;
  return (
    <section>
      <h2 className="sticky top-[var(--admin-banner-height,0px)] z-10 -mx-4 flex items-center justify-between gap-2 border-b bg-card px-4 py-2 tabular-nums">
        <span className="flex items-center gap-2">
          <Clock className="size-5" aria-hidden />
          <span>
            <span className="block text-xs text-muted-foreground">
              Retiro · {formatDayMonth(date)}
            </span>
            <time dateTime={`${date}T${time}`} className="block text-2xl leading-7 font-semibold">
              {time}
            </time>
          </span>
        </span>
        <span className="text-xs text-muted-foreground">
          {pickedUp} de {orders.length} {orders.length === 1 ? "retirado" : "retirados"}
          <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-[#2f7a45]"
              style={{ width: `${(pickedUp / orders.length) * 100}%` }}
            />
          </span>
        </span>
      </h2>
      <ul className="divide-y">
        <DeferredItems initial={4}>
          {orders.map((order) => (
            <OrderRow key={order._id} order={order} pickup="grouped" />
          ))}
        </DeferredItems>
      </ul>
    </section>
  );
}

function OrderRow({
  order,
  pickup,
}: {
  order: Order;
  /** How much of the pickup the row says: what its heading doesn't. */
  pickup: "grouped" | "time" | "day";
}) {
  const grouped = pickup === "grouped";
  const { isPrimary, restaurantName, address } = Route.useRouteContext();
  const [expanded, setExpanded] = useState(false);
  const showDetails = !grouped || expanded;
  const [editingPickup, setEditingPickup] = useState(false);
  const paymentMarked = useContext(PaymentMarked);
  const rowRef = useRef<HTMLLIElement>(null);
  /**
   * Cancelling, deleting or returning the payment, asked about in the row
   * before it's done.
   */
  const [confirming, setConfirming] = useState<ConfirmedAction>();
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
  });
  const setTransferPaid = useConvexMutation(api.christmasOrders.setTransferPaid);
  const setPickedUp = useConvexMutation(api.christmasOrders.setPickedUp);
  const setStatus = useConvexMutation(api.christmasOrders.setStatus);
  const remove = useConvexMutation(api.christmasOrders.remove);
  const refundPayment = useConvexMutation(api.christmasOrders.refundPayment);
  const confirmed = (action: () => Promise<unknown>) => {
    run.mutate(action);
    setConfirming(undefined);
  };

  const active = order.status === "active";
  const paid = order.paymentStatus === "paid";
  const voucher = isPrimary && active && couponOffered(order._creationTime);
  /** Nothing paid or under way: the payment method can still change. */
  const unpaid = canChangePaymentMethod(order.paymentStatus);
  const pickedUp = order.pickedUpAt !== undefined;
  // Both confirmation messages say payment arrived and pickup is still ahead.
  const canConfirm = !paymentMarked.readOnly && active && paid && !pickedUp;
  const confirmPayment =
    canConfirm && paymentMarked.ids.has(order._id) && order.paymentMethod === "transfer";
  // Marked among its day's unpaid orders, the row is now under its pickup
  // time: brought into view, so the confirmation isn't missed.
  useEffect(() => {
    if (confirmPayment) {
      rowRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [confirmPayment]);
  /**
   * The payment arrived outside Mercado Pago. Kept above the row
   * (`PaymentMarked`) once saved, as the row may have moved by then.
   */
  const markPaid = () =>
    run.mutate(async () => {
      await setTransferPaid({ id: order._id, paid: true });
      paymentMarked.add(order._id);
    });

  return (
    <li ref={rowRef} className="flex scroll-mt-16 flex-col gap-2 py-3 wrap-anywhere">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          #{order.number} · {order.name}
          {grouped ? null : (
            <span className="font-normal text-muted-foreground">
              {pickup === "day"
                ? ` · ${formatClosureDay(order.pickup.date)} ${order.pickup.time} hs`
                : ` · ${order.pickup.time} hs`}
            </span>
          )}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {voucher ? (
            <Badge className="border-[#c9a04e]/60 bg-[#fdf6df] text-[#8a1c1c]">
              <Gift aria-hidden />
              Voucher 2x1
            </Badge>
          ) : null}
          {pickedUp ? <Badge className={toneClass.ok}>Entregado</Badge> : null}
          <Badge className={toneClass[PAYMENT_TONES[order.paymentStatus]]}>
            {paymentLabel(order.paymentMethod, order.paymentStatus)}
          </Badge>
        </div>
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <ul>
          {order.lines.map((line) => (
            <li key={`${line.combo}:${line.vegan}`}>{formatLine(line)}</li>
          ))}
        </ul>
        <span className="shrink-0 font-medium tabular-nums">
          <span className="sr-only">Total </span>
          {formatPrice(order.total)}
        </span>
      </div>
      {showDetails ? (
        <div className="space-y-1 text-muted-foreground">
          <p>
            {!paid && (order.paymentMethod === "transfer" ? "Pago manual · " : "Mercado Pago · ")}
            <a
              href={customerChatUrl(order.phone)}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-4"
            >
              {formatWhatsappNumber(order.phone)}
            </a>
          </p>
          <p>
            {order.addedByStaff ? "Lo agregó el equipo" : "Pedido"}{" "}
            {formatMoment(order._creationTime)}
            {order.cancelledAt !== undefined
              ? ` · cancelado ${formatMoment(order.cancelledAt)}`
              : ""}
          </p>
        </div>
      ) : null}
      <ChristmasOrderNotes id={order._id} notes={order.notes} compact={!showDetails || paymentMarked.readOnly} />
      <WhatsappLine order={order} compact={!showDetails} canConfirm={canConfirm} />

      <OrderWarnings order={order} />
      <RefundLine order={order} />

      {/* Wait for live payment data before offering actions or payment links. */}
      {paymentMarked.readOnly ? null : confirming ? (
        <ConfirmAction
          order={order}
          action={confirming}
          onCancel={() => confirmed(() => setStatus({ id: order._id, status: "cancelled" }))}
          onRefund={() => confirmed(() => refundPayment({ id: order._id }))}
          onRemove={() => confirmed(() => remove({ id: order._id }))}
          onDismiss={() => setConfirming(undefined)}
        />
      ) : (
        // The order's next step as a button; what is done now and then
        // goes under «Más», the cancellation last and apart.
        <div className="flex flex-wrap gap-1.5 *:min-h-9">
          {active && unpaid && order.paymentMethod === "transfer" ? (
            <Button size="sm" disabled={run.isPending} onClick={markPaid}>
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
          {/* Paid by transfer or in cash instead, as agreed on WhatsApp. */}
          {active && unpaid && order.paymentMethod === "mercadopago" ? (
            <Button size="sm" variant="outline" disabled={run.isPending} onClick={markPaid}>
              Marcar como pagado
            </Button>
          ) : null}
          {active && paid ? (
            <Button
              size="sm"
              className="max-[350px]:px-2"
              variant={pickedUp ? "outline" : "default"}
              disabled={run.isPending}
              onClick={() => run.mutate(() => setPickedUp({ id: order._id, pickedUp: !pickedUp }))}
            >
              {pickedUp ? "Marcar como no retirado" : "Marcar como retirado"}
            </Button>
          ) : null}
          {!active && order.refundable ? (
            <Button size="sm" disabled={run.isPending} onClick={() => setConfirming("refund")}>
              Devolver el pago
            </Button>
          ) : null}
          {!active ? (
            <Button
              size="sm"
              variant="outline"
              disabled={run.isPending}
              onClick={() => run.mutate(() => setStatus({ id: order._id, status: "active" }))}
            >
              Restaurar
            </Button>
          ) : null}
          {grouped ? (
            <Button
              size="sm"
              variant="outline"
              className="max-[350px]:px-2"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              Detalles
              <ChevronDown className={cn("max-[350px]:hidden", expanded && "rotate-180")} aria-hidden />
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={run.isPending}
              aria-label="Más"
              render={<Button size={grouped ? "icon-sm" : "sm"} variant="outline" />}
            >
              {grouped ? (
                <Ellipsis aria-hidden />
              ) : (
                <>
                  Más <ChevronDown aria-hidden />
                </>
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-auto min-w-48 [&_[role=menuitem]]:py-2">
              <DropdownMenuLinkItem
                href={customerChatUrl(order.phone)}
                target="_blank"
                rel="noopener noreferrer"
                closeOnClick
              >
                Escribirle por WhatsApp
              </DropdownMenuLinkItem>
              {active && !pickedUp ? (
                <DropdownMenuItem onClick={() => setEditingPickup(true)}>
                  Cambiar el retiro
                </DropdownMenuItem>
              ) : null}
              {order.transferPaidAt !== undefined ? (
                <DropdownMenuItem
                  onClick={() => run.mutate(() => setTransferPaid({ id: order._id, paid: false }))}
                >
                  Marcar como no pagado
                </DropdownMenuItem>
              ) : null}
              {active ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => setConfirming("cancel")}
                  >
                    Cancelar el pedido
                  </DropdownMenuItem>
                </>
              ) : // An order with money to return stays until it's returned.
              holdsNoMoney(order.paymentStatus) ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => setConfirming("remove")}
                  >
                    Borrar el pedido
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
          {active && paid && !pickedUp ? (
            <a
              href={customerChatUrl(
                order.phone,
                pickupReminderMessage(order, {
                  name: isPrimary ? RESTAURANT_NAME : restaurantName,
                  address: isPrimary ? "Av. Corrientes 3733, CABA" : address,
                  voucher,
                }),
              )}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "w-full text-[#2f7a45] sm:w-auto",
              )}
            >
              <MessageCircle aria-hidden />
              Recordar retiro por WhatsApp
            </a>
          ) : null}
        </div>
      )}
      {confirmPayment ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-md border border-[#2f7a45]/30 bg-[#e7f4ea] p-3 text-sm text-[#1f5a33]"
        >
          <span>
            Pago recibido. Confirmale el pedido por WhatsApp; el mensaje ya
            está escrito.
          </span>
          <a
            href={customerChatUrl(order.phone, paymentReceivedMessage(order, isPrimary ? undefined : address))}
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

      {editingPickup && !paymentMarked.readOnly ? (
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

/**
 * An order's confirmation that never went out, in place of the bookings'
 * "Por el equipo": by the time it was due the order was cancelled, or its
 * payment refunded.
 */
const SKIPPED_MARK: ConfirmationMarkStyle = {
  label: "No se envió",
  icon: Ban,
  tone: "pending",
};

/** What each mark means, for whoever hovers it. */
const CONFIRMATION_DETAILS: Record<WhatsappStatus, string> = {
  read: "Le llegó por WhatsApp y la leyó.",
  delivered: "Le llegó por WhatsApp; todavía no la leyó.",
  sent: "Se la mandamos por WhatsApp; todavía no figura como entregada.",
  accepted: "Se la estamos mandando por WhatsApp.",
  queued: "Se la estamos mandando por WhatsApp.",
  failed: "No le llegó el WhatsApp. El pedido está hecho igual.",
  not_configured:
    "No se mandó el WhatsApp porque el envío no está configurado. El pedido está hecho igual.",
  skipped:
    "No se le mandó: para cuando tocaba, el pedido estaba cancelado o el pago devuelto.",
};

/**
 * The order's WhatsApp confirmation and how it went, with the ticks the
 * bookings have in /admin. One that didn't arrive is in red, with the chat
 * to confirm the order by hand.
 */
function WhatsappLine({
  order,
  compact,
  canConfirm,
}: {
  order: Order;
  compact: boolean;
  canConfirm: boolean;
}) {
  const message = order.whatsapp;
  const { isPrimary, address } = Route.useRouteContext();
  if (!message) return null;
  const problem =
    message.status === "failed" || message.status === "not_configured";
  if (compact && !problem) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <p
        className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground"
        title={message.error ?? CONFIRMATION_DETAILS[message.status]}
      >
        Confirmación por WhatsApp:
        <ConfirmationMark
          status={message.status}
          mark={message.status === "skipped" ? SKIPPED_MARK : undefined}
          className="text-sm"
        />
      </p>
      {problem && canConfirm ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>
            {whatsappFailureReason(message) === "country_restricted"
              ? `${COUNTRY_RESTRICTION_STAFF} El pedido está confirmado. Escribile desde el WhatsApp del restaurante.`
              : "El pedido está hecho igual: confirmáselo vos."}
          </span>
          <a
            href={customerChatUrl(order.phone, paymentReceivedMessage(order, isPrimary ? undefined : address))}
            target="_blank"
            rel="noopener noreferrer"
            // Through `cn`, like `Button`: the outline's border has to
            // replace the base's `border-transparent`.
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Escribirle por WhatsApp
          </a>
        </div>
      ) : null}
    </div>
  );
}

type ConfirmedAction = "cancel" | "remove" | "refund";

/**
 * Asks before cancelling or deleting an order, or returning its payment, in
 * its row like the bookings do. Cancelling says what happens to a payment,
 * and offers to return one made with Mercado Pago: that is always chosen
 * here, never done by cancelling alone.
 */
function ConfirmAction({
  order,
  action,
  onCancel,
  onRefund,
  onRemove,
  onDismiss,
}: {
  order: Order;
  action: ConfirmedAction;
  onCancel: () => void;
  onRefund: () => void;
  onRemove: () => void;
  onDismiss: () => void;
}) {
  const whose = `#${order.number} de ${order.name}`;
  const { label, question, detail } = {
    cancel: {
      label: "Cancelar el pedido",
      question: `¿Cancelar el pedido ${whose}?`,
      detail: cancelConsequence(order),
    },
    remove: {
      label: "Borrar el pedido",
      question: `¿Borrar el pedido ${whose}?`,
      detail: "Deja de aparecer en esta página.",
    },
    refund: {
      label: "Devolver el pago",
      question: `¿Devolver el pago del pedido ${whose}?`,
      detail:
        "Se le devuelve por Mercado Pago lo que pagó con Mercado Pago. No se puede deshacer.",
    },
  }[action];
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-col items-start gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
    >
      <div className="flex flex-col gap-1">
        <p className="font-medium">{question}</p>
        <p className="text-muted-foreground">{detail}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {action === "cancel" && order.refundable ? (
          <>
            <Button type="button" size="sm" variant="destructive" onClick={onRefund}>
              Cancelar y devolver el pago
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={onCancel}>
              Cancelar sin devolver
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={{ cancel: onCancel, remove: onRemove, refund: onRefund }[action]}
          >
            {
              {
                cancel: "Sí, cancelar el pedido",
                remove: "Sí, borrarlo",
                refund: "Sí, devolver el pago",
              }[action]
            }
          </Button>
        )}
        {/* Focused, so Enter right after opening this changes nothing. */}
        <Button type="button" size="sm" variant="outline" autoFocus onClick={onDismiss}>
          No
        </Button>
      </div>
    </div>
  );
}

/**
 * How the return of the payment the staff asked for is going
 * (`christmasOrders.refundPayment`), until the payment's badge says
 * «Pago devuelto».
 */
function RefundLine({ order }: { order: Order }) {
  // Nothing left to return: the badge says the rest.
  if (!order.refund || !order.refundable) return null;
  if (order.refund.status === "failed") {
    // Restored since: there is nothing to try again while it's on.
    if (order.status === "active") return null;
    return (
      <p role="alert" className="text-sm text-destructive" title={order.refund.error}>
        Mercado Pago no devolvió el pago. Probá de nuevo o devolvelo desde tu
        cuenta de Mercado Pago.
      </p>
    );
  }
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {order.refund.status === "requested"
        ? "Devolviendo el pago por Mercado Pago…"
        : "Mercado Pago aceptó la devolución; todavía no figura devuelta."}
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
  // Once a return was asked for, `RefundLine` says how it's going. Not
  // for a payment received outside Mercado Pago, which that doesn't return.
  if (
    order.status === "cancelled" &&
    order.paymentStatus === "paid" &&
    !(order.refund && order.refundable && order.transferPaidAt === undefined)
  ) {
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
          <DateInput
            id={`${idPrefix}-date`}
            required
            min={today}
            value={date}
            onValueChange={setDate}
          />
          {fieldError?.field === "date" ? (
            <FieldError>{fieldError.message}</FieldError>
          ) : null}
        </Field>
        <Field data-invalid={fieldError?.field === "time"}>
          <FieldLabel htmlFor={`${idPrefix}-time`}>Horario</FieldLabel>
          <Input
            id={`${idPrefix}-time`}
            type="time"
            required
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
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

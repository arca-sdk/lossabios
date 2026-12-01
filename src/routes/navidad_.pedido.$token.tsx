import { useEffect, useState, type ReactNode } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  Landmark,
  Loader2,
  MapPin,
  MessageCircle,
  NotebookPen,
  ShoppingBag,
  Smartphone,
  User,
  XCircle,
} from "lucide-react";

import { api } from "../../convex/_generated/api";
import { formatLine, formatPrice } from "../../convex/lib/christmasMenu";
import { isCheckoutId } from "../../convex/lib/christmasPayments";
import { formatPickup } from "../../convex/lib/christmasPickup";
import {
  BookingPageLogo,
  BookingPageShell,
  brandAccent,
  brandText,
} from "@/components/booking-page";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { buildWhatsappUrl } from "@/lib/booking";
import { orderChatMessage } from "@/lib/christmas-orders";
import { withTimeout } from "@/lib/with-timeout";
import { cn } from "@/lib/utils";

type OrderSearch = {
  /**
   * Mercado Pago adds them when it sends the customer back: the checkout
   * (its "order"), and the payment made in it. Either one says the customer
   * is back. The router reads `?payment_id=123` as a number, and keeping it
   * one leaves the address as Mercado Pago wrote it (as a string it would be
   * rewritten as "123").
   */
  order_id?: string;
  payment_id?: number;
  /** Set by /navidad when the checkout couldn't be opened. */
  error?: "checkout";
};

/**
 * The page of one Christmas order: what was ordered, whether it's paid, and
 * the way to pay or to talk to the restaurant. /navidad opens it after the
 * order is placed, and Mercado Pago sends the customer back here.
 */
export const Route = createFileRoute("/navidad_/pedido/$token")({
  head: () => ({
    meta: [
      { title: "Tu pedido de Navidad - Los Sabios" },
      // The link is the key to the order: keep it out of search results,
      // and out of the Referer of links followed from here.
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): OrderSearch => ({
    ...(typeof search.order_id === "string" && isCheckoutId(search.order_id)
      ? { order_id: search.order_id }
      : {}),
    ...(typeof search.payment_id === "number" &&
    Number.isSafeInteger(search.payment_id) &&
    search.payment_id > 0
      ? { payment_id: search.payment_id }
      : {}),
    ...(search.error === "checkout" ? { error: "checkout" as const } : {}),
  }),
  component: OrderPage,
});

type Order = NonNullable<FunctionReturnType<typeof api.christmasOrders.byToken>>;
type WhatsappStatus = NonNullable<Order["whatsapp"]["confirmed"]>;

const RESTAURANT_ADDRESS = "Av. Corrientes 3733, CABA";

/** How long to wait for the order before saying it couldn't be loaded. */
const LOAD_TIMEOUT_MS = 15_000;
/**
 * How long the buttons wait for an answer. Opening Mercado Pago's checkout
 * can take up to 15 s on its own (`convex/lib/mercadoPago.ts`).
 */
const CALL_TIMEOUT_MS = 20_000;
const RESTAURANT_MAPS_URL = "https://maps.app.goo.gl/WrFzpjL4uaYg4vf47";

const primaryButtonClass =
  "h-11 w-full gap-2 bg-[#5a4830] px-4 text-base font-semibold text-white shadow-md transition-colors hover:bg-[#4a3b27] focus-visible:ring-[#7c6344]/40";
const whatsappButtonClass =
  "h-11 w-full gap-2 bg-[#1f7a4d] px-4 text-base font-semibold text-white shadow-md transition-colors hover:bg-[#19663f] focus-visible:ring-[#1f7a4d]/40";
const linkButtonClass = cn(
  "text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50",
  brandAccent,
);

function OrderPage() {
  const { token } = Route.useParams();
  const search = Route.useSearch();
  const { convexClient } = Route.useRouteContext();
  // Live, so a payment shows up as soon as it's applied.
  const {
    data: order,
    isPending,
    isError,
  } = useQuery(convexQuery(api.christmasOrders.byToken, { token }));
  // Convex waits for the connection rather than fail: say so after a while.
  // The order still shows up if it comes back.
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (!isPending) return;
    const timer = setTimeout(() => setStalled(true), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [isPending]);

  // Back from Mercado Pago: look the checkout up now rather than wait for
  // its notification.
  const checkoutId = search.order_id;
  const returned = checkoutId !== undefined || search.payment_id !== undefined;
  const [checking, setChecking] = useState(returned);
  useEffect(() => {
    if (!returned) {
      setChecking(false);
      return;
    }
    let active = true;
    setChecking(true);
    withTimeout(
      convexClient.action(api.christmasOrders.confirmReturn, {
        token,
        checkoutId,
      }),
      CALL_TIMEOUT_MS,
    )
      .catch(() => {
        // The webhook still brings it; the page updates when it does.
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [convexClient, token, returned, checkoutId]);

  return (
    <BookingPageShell>
      <header className="mb-8 text-center">
        <BookingPageLogo />
        <h1
          className={cn(
            "text-3xl font-bold tracking-tight sm:text-4xl",
            brandText,
          )}
        >
          Tu pedido de Navidad
        </h1>
      </header>

      <Card className="border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md">
        <CardContent className="space-y-6 py-2">
          {isError || (isPending && stalled) ? (
            <Notice
              tone="problem"
              title="No pudimos cargar tu pedido"
              text="Revisá tu conexión y recargá la página."
            />
          ) : isPending ? (
            <p
              role="status"
              className={cn(
                "flex items-center justify-center gap-2 py-6 text-sm",
                brandAccent,
              )}
            >
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Buscando tu pedido…
            </p>
          ) : order === null ? (
            <>
              <Notice
                tone="problem"
                title="Este link no es válido"
                text="Puede que el pedido ya no exista. Si tenés dudas, escribinos por WhatsApp."
              />
              <WhatsappButton message="¡Hola! Tengo una consulta sobre mi pedido navideño." />
            </>
          ) : (
            <OrderView
              token={token}
              order={order}
              checking={checking && isUnpaid(order)}
              checkoutFailed={search.error === "checkout"}
            />
          )}
        </CardContent>
      </Card>

      <p className="mt-6 text-center">
        <Link to="/navidad" className={linkButtonClass}>
          Hacer otro pedido
        </Link>
      </p>
    </BookingPageShell>
  );
}

function isUnpaid(order: Order): boolean {
  return order.paymentStatus === "unpaid" || order.paymentStatus === "rejected";
}

function OrderView({
  token,
  order,
  checking,
  checkoutFailed,
}: {
  token: string;
  order: Order;
  checking: boolean;
  checkoutFailed: boolean;
}) {
  const chat = orderChatMessage(order);
  return (
    <>
      <OrderStatus
        token={token}
        order={order}
        checking={checking}
        checkoutFailed={checkoutFailed}
        chat={chat}
      />
      <OrderDetails order={order} />
      {/* The status above already offers the chat when it's the next step. */}
      {!(order.paymentMethod === "transfer" && isUnpaid(order)) &&
        order.status === "active" && (
          <p className={cn("text-center text-sm", brandAccent)}>
            ¿Dudas o cambios?{" "}
            <a
              href={buildWhatsappUrl(chat)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-2"
            >
              Escribinos por WhatsApp
            </a>
            .
          </p>
        )}
    </>
  );
}

/** What the customer needs to know, and do, next. */
function OrderStatus({
  token,
  order,
  checking,
  checkoutFailed,
  chat,
}: {
  token: string;
  order: Order;
  checking: boolean;
  checkoutFailed: boolean;
  chat: string;
}) {
  const pickupLine =
    order.pickup.kind === "scheduled"
      ? `Te esperamos el ${formatPickup(order.pickup)}.`
      : "Escribinos por WhatsApp para acordar el día de retiro.";

  if (order.status === "cancelled") {
    return (
      <>
        <Notice
          tone="problem"
          title="Este pedido fue cancelado"
          text="Si tenés dudas, escribinos por WhatsApp."
        />
        <WhatsappButton message={chat} />
      </>
    );
  }
  if (order.pickedUp) {
    return (
      <Notice
        tone="ok"
        title="¡Gracias por tu pedido!"
        text="Ya lo retiraste. ¡Feliz Navidad!"
      />
    );
  }

  switch (order.paymentStatus) {
    case "paid":
      return (
        <>
          <Notice
            tone="ok"
            title="¡Pedido confirmado!"
            text={`${
              order.paymentMethod === "transfer"
                ? "Recibimos tu transferencia."
                : "Recibimos tu pago con Mercado Pago."
            } ${pickupLine}`}
          />
          <WhatsappNote
            status={order.whatsapp.confirmed}
            phone={order.phone}
            sentText={`Te mandamos la confirmación por WhatsApp al ${order.phone}.`}
          />
          {order.pickup.kind === "coordinate" && <WhatsappButton message={chat} />}
        </>
      );
    case "in_process":
      return (
        <Notice
          tone="wait"
          title="Tu pago está en proceso"
          text="Mercado Pago lo está revisando. Esta página se actualiza sola cuando se acredite."
        />
      );
    case "review":
      return (
        <Notice
          tone="wait"
          title="Estamos revisando tu pago"
          text="Te escribimos por WhatsApp para confirmarte el pedido."
        />
      );
    case "refunded":
      return (
        <Notice
          tone="problem"
          title="Te devolvimos el pago"
          text="Si tenés dudas, escribinos por WhatsApp."
        />
      );
    case "unpaid":
    case "rejected":
      if (checking) {
        return (
          <p
            role="status"
            className={cn(
              "flex items-center justify-center gap-2 py-4 text-sm",
              brandAccent,
            )}
          >
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Confirmando tu pago…
          </p>
        );
      }
      return order.paymentMethod === "transfer" ? (
        <TransferPending
          token={token}
          chat={chat}
          phone={order.phone}
          messageStatus={order.whatsapp.received}
        />
      ) : (
        <CheckoutPending
          token={token}
          rejected={order.paymentStatus === "rejected"}
          checkoutFailed={checkoutFailed}
        />
      );
  }
}

function TransferPending({
  token,
  chat,
  phone,
  messageStatus,
}: {
  token: string;
  chat: string;
  phone: string;
  messageStatus: WhatsappStatus | undefined;
}) {
  return (
    <>
      <Notice
        tone="wait"
        title="Falta la transferencia"
        text={
          messageStatus && !undelivered(messageStatus)
            ? `Tu pedido está guardado. ${messageStatus === "queued" ? "Te estamos mandando" : "Te mandamos"} un WhatsApp al ${phone}: respondelo y te pasamos los datos para transferir. Queda confirmado cuando recibimos la transferencia.`
            : "Tu pedido está guardado. Escribinos por WhatsApp y te pasamos los datos para transferir; queda confirmado cuando la recibimos."
        }
      />
      {messageStatus && undelivered(messageStatus) && (
        <WhatsappNote status={messageStatus} phone={phone} sentText="" />
      )}
      <WhatsappButton message={chat} label="Coordinar la transferencia por WhatsApp" />
      <SwitchPayment token={token} to="mercadopago" />
    </>
  );
}

function CheckoutPending({
  token,
  rejected,
  checkoutFailed,
}: {
  token: string;
  rejected: boolean;
  checkoutFailed: boolean;
}) {
  return (
    <>
      {rejected ? (
        <Notice
          tone="problem"
          title="El pago no se aprobó"
          text="Probá de nuevo con otra tarjeta o medio de pago, o pagá por transferencia."
        />
      ) : checkoutFailed ? (
        <Notice
          tone="problem"
          title="No pudimos abrir Mercado Pago"
          text="Tu pedido está guardado. Probá de nuevo, o pagá por transferencia."
        />
      ) : (
        <Notice
          tone="wait"
          title="Falta el pago"
          text="Tu pedido está guardado. Pagalo con Mercado Pago para confirmarlo."
        />
      )}
      <SwitchPayment token={token} to="mercadopago" primary />
      <SwitchPayment token={token} to="transfer" />
    </>
  );
}

/**
 * Pays with Mercado Pago (opening its checkout), or switches the order to a
 * transfer agreed on WhatsApp.
 */
function SwitchPayment({
  token,
  to,
  primary = false,
}: {
  token: string;
  to: "mercadopago" | "transfer";
  primary?: boolean;
}) {
  const { convexClient } = Route.useRouteContext();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setError(null);
    try {
      if (to === "mercadopago") {
        const { checkoutUrl } = await withTimeout(
          convexClient.action(api.christmasOrders.checkout, { token }),
          CALL_TIMEOUT_MS,
        );
        window.location.assign(checkoutUrl);
        return; // Keep the spinner while the browser leaves.
      }
      await withTimeout(
        convexClient.mutation(api.christmasOrders.payByTransfer, { token }),
        CALL_TIMEOUT_MS,
      );
    } catch (e) {
      setError(
        e instanceof ConvexError && typeof e.data?.message === "string"
          ? e.data.message
          : "No pudimos hacerlo. Revisá tu conexión e intentá de nuevo.",
      );
    }
    setPending(false);
  }

  const Icon = to === "mercadopago" ? CreditCard : Landmark;
  return (
    <div className="space-y-2 text-center">
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={pending}
        className={primary ? cn(buttonVariants(), primaryButtonClass) : linkButtonClass}
      >
        {primary &&
          (pending ? (
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          ) : (
            <Icon className="size-5" aria-hidden="true" />
          ))}
        {to === "mercadopago"
          ? primary
            ? pending
              ? "Abriendo Mercado Pago…"
              : "Pagar con Mercado Pago"
            : "Prefiero pagar con Mercado Pago"
          : "Prefiero pagar por transferencia"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-[#a13d2a]">
          {error}
        </p>
      )}
    </div>
  );
}

function OrderDetails({ order }: { order: Order }) {
  const rows: Array<{ icon: typeof User; label: string; value: ReactNode }> = [
    {
      icon: ShoppingBag,
      label: "Pedido",
      value: (
        <>
          <ul className="space-y-0.5">
            {order.lines.map((line) => (
              <li key={`${line.combo}:${line.vegan}`}>{formatLine(line)}</li>
            ))}
          </ul>
          <p className="mt-1 font-bold">Total: {formatPrice(order.total)}</p>
        </>
      ),
    },
    {
      icon: order.pickup.kind === "scheduled" ? CalendarDays : Clock,
      label: "Retiro",
      value: (
        <>
          <span className="first-letter:uppercase">
            {order.pickup.kind === "scheduled"
              ? formatPickup(order.pickup)
              : "A coordinar por WhatsApp"}
          </span>
          <a
            href={RESTAURANT_MAPS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 flex items-center gap-1 text-xs underline underline-offset-2"
          >
            <MapPin className="size-3.5" aria-hidden="true" />
            {RESTAURANT_ADDRESS}
          </a>
        </>
      ),
    },
    { icon: User, label: "Nombre", value: order.name },
    { icon: Smartphone, label: "WhatsApp", value: order.phone },
    ...(order.notes
      ? [{ icon: NotebookPen, label: "Notas", value: order.notes }]
      : []),
  ];
  return (
    <dl className="divide-y divide-[#7c6344]/10 rounded-xl border border-[#7c6344]/20 bg-[#f7f1e2]/80 px-4 text-left">
      {rows.map(({ icon: Icon, label, value }) => (
        <div key={label} className="flex items-start gap-3 py-3">
          <Icon
            className="mt-0.5 size-4 shrink-0 text-[#7c6344]"
            aria-hidden="true"
          />
          <dt
            className={cn(
              "w-20 shrink-0 text-xs font-semibold uppercase tracking-wide",
              brandAccent,
            )}
          >
            {label}
          </dt>
          <dd className={cn("flex min-w-0 flex-col text-sm", brandText)}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** No message reached the customer, and none is on its way. */
function undelivered(status: WhatsappStatus): boolean {
  return status === "failed" || status === "not_configured" || status === "skipped";
}

/**
 * How the order's WhatsApp went: `sentText` while it's on its way or
 * arrived, or that it didn't arrive. Nothing when there was no message.
 */
function WhatsappNote({
  status,
  phone,
  sentText,
}: {
  status: WhatsappStatus | undefined;
  phone: string;
  sentText: string;
}) {
  // Not sent yet: it goes out in a moment, and this updates when it does.
  if (!status || status === "queued") return null;
  if (undelivered(status)) {
    return (
      <p role="status" className="text-center text-sm text-[#a13d2a]">
        No pudimos mandarte el WhatsApp al {phone}. Si el número está mal,
        escribinos por WhatsApp.
      </p>
    );
  }
  return (
    <p role="status" className={cn("text-center text-sm", brandAccent)}>
      {sentText}
    </p>
  );
}

function Notice({
  tone,
  title,
  text,
}: {
  tone: "ok" | "wait" | "problem";
  title: string;
  text: string;
}) {
  const Icon = tone === "ok" ? CheckCircle2 : tone === "wait" ? Clock : XCircle;
  return (
    <div role="status" className="space-y-3 text-center">
      <div
        className={cn(
          "mx-auto flex size-14 items-center justify-center rounded-full ring-1",
          tone === "ok" && "bg-[#e7f4ea] text-[#2f7a45] ring-[#2f7a45]/20",
          tone === "wait" && "bg-[#f7f1e2] text-[#7c6344] ring-[#7c6344]/20",
          tone === "problem" && "bg-[#fbeee9] text-[#a13d2a] ring-[#a13d2a]/20",
        )}
      >
        <Icon className="size-8" aria-hidden="true" />
      </div>
      <h2 className={cn("text-2xl font-bold", brandText)}>{title}</h2>
      <p className={cn("text-sm sm:text-base", brandAccent)}>{text}</p>
    </div>
  );
}

function WhatsappButton({
  message,
  label = "Escribinos por WhatsApp",
}: {
  message: string;
  label?: string;
}) {
  return (
    <a
      href={buildWhatsappUrl(message)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(buttonVariants(), whatsappButtonClass)}
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      {label}
    </a>
  );
}

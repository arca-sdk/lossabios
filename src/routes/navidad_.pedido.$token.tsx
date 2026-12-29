import { useEffect, useState, type ReactNode } from "react";
import { currentDomain } from "@/lib/site-host";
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
  ReceiptPage,
  useReceiptContact,
  useReceiptLive,
  brandAccent,
  brandText,
} from "@/components/booking-page";
import { NoticeIndicators } from "@/components/promo-banner";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { buildWhatsappUrl } from "@/lib/booking";
import { orderChatMessage } from "@/lib/christmas-orders";
import { reportUnexpected } from "@/lib/monitoring";
import { track } from "@/lib/posthog";
import { useReceiptStalled } from "@/lib/receipt";
import { privateQueryOptions } from "@/lib/live-query";
import { withTimeout } from "@/lib/with-timeout";
import { COUNTRY_RESTRICTION_GUEST } from "@/lib/whatsapp-messages";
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
  gcTime: 0,
  preloadGcTime: 0,
  remountDeps: ({ params }) => params.token,
  loader: async ({ params }) => {
    if (!import.meta.env.SSR) return;
    const { preloadReceipt } = await import("@/server/receipt");
    return preloadReceipt(api.christmasOrders.byToken, {
      token: params.token,
      domain: currentDomain(),
    });
  },
  head: () => ({
    meta: [
      { title: "Tu pedido de Navidad" },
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
type WhatsappStatus = NonNullable<Order["whatsapp"]>;

const RESTAURANT_ADDRESS = "Av. Corrientes 3733, CABA";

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
  const domain = currentDomain();
  const search = Route.useSearch();
  const { convexClient } = Route.useRouteContext();
  // Live, so a payment shows up as soon as it's applied.
  const {
    data: order,
    isPending,
    isPlaceholderData,
    isError,
  } = useQuery({
    ...convexQuery(api.christmasOrders.byToken, { token, domain }),
    placeholderData: Route.useLoaderData(),
    ...privateQueryOptions,
  });
  const stalled = useReceiptStalled(isPending);

  // Back from Mercado Pago: look the checkout up now rather than wait for
  // its notification.
  const checkoutId = search.order_id;
  const reference = checkoutId ?? search.payment_id;
  const returned = reference !== undefined && !!order && !isError;
  const [checked, setChecked] = useState<string | number>();
  const checking = returned && checked !== reference;
  useEffect(() => {
    if (!returned) {
      setChecked(undefined);
      return;
    }
    let active = true;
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
        if (active) setChecked(reference);
      });
    return () => {
      active = false;
    };
  }, [convexClient, token, returned, checkoutId, reference]);

  return (
    <ReceiptPage restaurant={order?.restaurant} refreshing={isPlaceholderData}>
      <header className="mb-8 text-center">
        {order?.restaurant === null && <BookingPageLogo />}
        <h1
          className={cn(
            "text-3xl font-bold tracking-tight sm:text-4xl",
            brandText,
          )}
        >
          Tu pedido de Navidad
        </h1>
        <NoticeIndicators />
      </header>

      {/* ph-mask: session replays hide the order. */}
      <Card className="ph-mask border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md">
        <CardContent className="space-y-6 py-2">
          {isError || stalled ? (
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
                text="Puede que el pedido ya no exista. Consultá con el restaurante."
              />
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
        {order?.restaurant?.slug && order.restaurant.domain ? (
          <a href={`https://${order.restaurant.domain}/?vista=navidad`} className={linkButtonClass}>
            Volver al restaurante
          </a>
        ) : order?.restaurant?.slug ? (
          <Link to="/r/$slug" params={{ slug: order.restaurant.slug }} search={{ vista: "navidad" }} className={linkButtonClass}>
            Volver al restaurante
          </Link>
        ) : order?.restaurant === null ? <Link to="/navidad" className={linkButtonClass}>Hacer otro pedido</Link> : null}
      </p>
    </ReceiptPage>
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
              href={buildWhatsappUrl(chat, order.restaurant?.whatsapp)}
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
  const pickupLine = `Te esperamos el ${formatPickup(order.pickup)}.`;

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
                ? "Recibimos tu pago."
                : "Recibimos tu pago con Mercado Pago."
            } ${pickupLine}`}
          />
          <WhatsappNote order={order} />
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
        <PaymentAgreed token={token} chat={chat} />
      ) : (
        <CheckoutPending
          token={token}
          rejected={order.paymentStatus === "rejected"}
          checkoutFailed={checkoutFailed}
        />
      );
  }
}

/**
 * Paid outside Mercado Pago, as agreed with the staff on WhatsApp: they
 * added the order, or moved it to a transfer.
 */
function PaymentAgreed({ token, chat }: { token: string; chat: string }) {
  return (
    <>
      <Notice
        tone="wait"
        title="Falta el pago"
        text="Acordamos el pago por WhatsApp. Tu pedido queda confirmado cuando lo recibimos."
      />
      <WhatsappButton message={chat} label="Coordinar el pago por WhatsApp" />
      <PayButton token={token} />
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
          text="Probá de nuevo con otra tarjeta o medio de pago. Si no podés, escribinos por WhatsApp."
        />
      ) : checkoutFailed ? (
        <Notice
          tone="problem"
          title="No pudimos abrir Mercado Pago"
          text="Tu pedido está guardado. Probá de nuevo en un rato; si sigue sin abrir, escribinos por WhatsApp."
        />
      ) : (
        <Notice
          tone="wait"
          title="Falta el pago"
          text="Tu pedido está guardado. Pagalo con Mercado Pago para confirmarlo."
        />
      )}
      <PayButton token={token} primary />
    </>
  );
}

/**
 * Opens Mercado Pago's checkout for the order. Not `primary` on an order paid
 * as agreed with the staff, where it is the other way to pay.
 */
function PayButton({ token, primary = false }: { token: string; primary?: boolean }) {
  const { convexClient } = Route.useRouteContext();
  const live = useReceiptLive();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    if (!live || pending) return;
    setPending(true);
    setError(null);
    try {
      const { checkoutUrl } = await withTimeout(
        convexClient.action(api.christmasOrders.checkout, { token }),
        CALL_TIMEOUT_MS,
      );
      track("christmas_checkout_opened");
      window.location.assign(checkoutUrl);
      return; // Keep the spinner while the browser leaves.
    } catch (e) {
      reportUnexpected(e);
      setError(
        e instanceof ConvexError && typeof e.data?.message === "string"
          ? e.data.message
          : "No pudimos hacerlo. Revisá tu conexión e intentá de nuevo.",
      );
    }
    setPending(false);
  }

  return (
    <div className="space-y-2 text-center">
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={!live || pending}
        className={primary ? cn(buttonVariants(), primaryButtonClass) : linkButtonClass}
      >
        {primary &&
          (pending ? (
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          ) : (
            <CreditCard className="size-5" aria-hidden="true" />
          ))}
        {primary
          ? pending
            ? "Abriendo Mercado Pago…"
            : "Pagar con Mercado Pago"
          : "Prefiero pagar con Mercado Pago"}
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
      icon: CalendarDays,
      label: "Retiro",
      value: (
        <>
          <span className="first-letter:uppercase">
            {formatPickup(order.pickup)}
          </span>
          <a
            href={order.restaurant ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.restaurant.address)}` : RESTAURANT_MAPS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 flex items-center gap-1 text-xs underline underline-offset-2"
          >
            <MapPin className="size-3.5" aria-hidden="true" />
            {order.restaurant?.address ?? RESTAURANT_ADDRESS}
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
 * How the order's WhatsApp confirmation went: that it's on its way or
 * arrived, or that it didn't arrive. Nothing when there was no message (an
 * order paid outside Mercado Pago is confirmed in the chat).
 */
function WhatsappNote({ order }: { order: Order }) {
  const { whatsapp: status, phone } = order;
  // Not sent yet: it goes out in a moment, and this updates when it does.
  if (!status || status === "queued") return null;
  if (undelivered(status)) {
    return (
      <p role="status" className="text-center text-sm text-[#a13d2a]">
        {order.whatsappFailureReason === "country_restricted"
          ? COUNTRY_RESTRICTION_GUEST
          : `No pudimos mandarte el WhatsApp al ${phone}. Si el número está mal, escribinos por WhatsApp.`}
      </p>
    );
  }
  return (
    <p role="status" className={cn("text-center text-sm", brandAccent)}>
      Te mandamos la confirmación por WhatsApp al {phone}.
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
  const restaurant = useReceiptContact();
  return (
    <a
      href={buildWhatsappUrl(message, restaurant?.whatsapp)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(buttonVariants(), whatsappButtonClass)}
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      {label}
    </a>
  );
}

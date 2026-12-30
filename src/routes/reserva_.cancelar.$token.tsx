import { useState } from "react";
import { currentDomain } from "@/lib/site-host";
import { convexQuery } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  Users,
  XCircle,
} from "lucide-react";

import { api } from "../../convex/_generated/api";
import {
  formatLongDate,
  formatPeople,
} from "../../convex/lib/reservationRules";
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
import { useReceiptStalled } from "@/lib/receipt";
import { privateQueryOptions } from "@/lib/live-query";
import { cn } from "@/lib/utils";

/**
 * Where the "Cancelar reserva" button of the WhatsApp confirmation leads
 * (`CANCEL_LINK_BASE` in convex/lib/cancelLink.ts). Opening it only shows the
 * booking; it's cancelled when the customer taps "Cancelar reserva" here.
 */
export const Route = createFileRoute("/reserva_/cancelar/$token")({
  gcTime: 0,
  preloadGcTime: 0,
  remountDeps: ({ params }) => params.token,
  loader: async ({ params }) => {
    if (!import.meta.env.SSR) return;
    const { preloadReceipt } = await import("@/server/receipt");
    return preloadReceipt(api.reservations.cancelLink, {
      token: params.token,
      domain: currentDomain(),
    });
  },
  head: () => ({
    meta: [
      { title: "Tu reserva" },
      // The link works like a key to the booking: keep it out of search
      // results, and out of the Referer of links followed from here.
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: CancelBooking,
});

type LinkedBooking = NonNullable<
  FunctionReturnType<typeof api.reservations.cancelLink>
>;

const primaryButtonClass =
  "h-11 w-full gap-2 bg-[#5a4830] px-4 text-base font-semibold text-white shadow-md transition-colors hover:bg-[#4a3b27] focus-visible:ring-[#7c6344]/40";
const secondaryButtonClass =
  "h-11 w-full border-[#7c6344]/30 bg-white/70 px-4 text-base font-medium text-[#5a4830] hover:bg-[#f7f1e2]";

function CancelBooking() {
  const { token } = Route.useParams();
  const domain = currentDomain();
  // Live, so the page shows the cancellation as soon as it's saved.
  const {
    data: booking,
    isPending,
    isPlaceholderData,
    isError,
  } = useQuery({
    ...convexQuery(api.reservations.cancelLink, { token, domain }),
    placeholderData: Route.useLoaderData(),
    ...privateQueryOptions,
  });
  const stalled = useReceiptStalled(isPending);

  return (
    <ReceiptPage restaurant={booking?.restaurant} refreshing={isPlaceholderData}>
      <header className="mb-8 text-center">
        {booking?.restaurant === null && <BookingPageLogo />}
        <h1
          className={cn(
            "text-3xl font-bold tracking-tight sm:text-4xl",
            brandText,
          )}
        >
          Tu reserva
        </h1>
        <NoticeIndicators />
      </header>

      {/* ph-mask: session replays hide the booking. */}
      <Card className="ph-mask border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md">
        <CardContent className="space-y-6 py-2 text-center">
          {isError || stalled ? (
            <Problem
              title="No pudimos cargar tu reserva"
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
              Buscando tu reserva…
            </p>
          ) : booking === null ? (
            <>
              <Problem
                title="Este link no es válido"
                text="Puede que la reserva ya no exista. Consultá con el restaurante."
              />
            </>
          ) : (
            <LinkedBookingView token={token} booking={booking} />
          )}
        </CardContent>
      </Card>
    </ReceiptPage>
  );
}

function LinkedBookingView({
  token,
  booking,
}: {
  token: string;
  booking: LinkedBooking;
}) {
  const { convexClient } = Route.useRouteContext();
  const live = useReceiptLive();
  const cancel = useMutation({
    mutationFn: () =>
      convexClient.mutation(api.reservations.cancelWithLink, { token }),
  });
  const delayed = useReceiptStalled(cancel.isPending);
  const [kept, setKept] = useState(false);
  const when = `${formatLongDate(booking.date)} a las ${booking.time} hs`;

  if (booking.state === "past") {
    return (
      <>
        <Problem title="Esta reserva ya pasó" text={`Era para el ${when}.`} />
        <NewBookingLink />
      </>
    );
  }

  if (booking.state === "cancelled") {
    return (
      <>
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#fbeee9] text-[#a13d2a] ring-1 ring-[#a13d2a]/20">
          <XCircle className="size-8" aria-hidden="true" />
        </div>
        <div role="status">
          <h2 className={cn("text-2xl font-bold", brandText)}>
            Reserva cancelada
          </h2>
          <p className={cn("mt-2 text-sm sm:text-base", brandAccent)}>
            Cancelamos tu reserva del {when}. ¡Esperamos verte pronto!
          </p>
        </div>
        <NewBookingLink />
      </>
    );
  }

  return (
    <>
      <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#e7f4ea] text-[#2f7a45] ring-1 ring-[#2f7a45]/20">
        <CheckCircle2 className="size-8" aria-hidden="true" />
      </div>
      <div>
        <h2 className={cn("text-2xl font-bold", brandText)}>
          Tu reserva está confirmada
        </h2>
        <p className={cn("mt-2 text-sm sm:text-base", brandAccent)}>
          A nombre de {booking.name}.
        </p>
      </div>

      <BookingDetails booking={booking} />

      {kept ? (
        <p role="status" className={cn("text-sm sm:text-base", brandAccent)}>
          Listo, tu reserva sigue en pie. ¡Te esperamos!
        </p>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            disabled={!live || cancel.isPending}
            onClick={() => cancel.mutate()}
            className={cn(buttonVariants(), primaryButtonClass)}
          >
            {cancel.isPending ? (
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            ) : null}
            {cancel.isPending ? "Cancelando…" : "Cancelar reserva"}
          </button>
          <button
            type="button"
            disabled={!live || cancel.isPending}
            onClick={() => setKept(true)}
            className={cn(
              buttonVariants({ variant: "outline" }),
              secondaryButtonClass,
            )}
          >
            Mantener reserva
          </button>
          {delayed && (
            <p role="alert" className="text-sm text-[#7a3a2a]">
              Todavía no pudimos confirmar la cancelación. Revisá tu conexión. El pedido sigue en curso.
            </p>
          )}
          {cancel.isError ? (
            <p role="alert" className="text-sm text-[#7a3a2a]">
              {cancelErrorMessage(cancel.error)}
            </p>
          ) : null}
        </div>
      )}

      <p className="text-sm text-[#7c6344]">
        ¿Querés cambiar el horario o la cantidad de personas?{" "}
        <a
          href={buildWhatsappUrl(
            `¡Hola! Quiero cambiar mi reserva a nombre de ${booking.name} para el ${when}.`,
            booking.restaurant?.whatsapp,
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline underline-offset-2"
        >
          Escribinos por WhatsApp
        </a>
        .
      </p>
    </>
  );
}

function BookingDetails({ booking }: { booking: LinkedBooking }) {
  const rows = [
    { icon: CalendarDays, label: "Fecha", value: formatLongDate(booking.date) },
    { icon: Clock, label: "Hora", value: `${booking.time} hs` },
    { icon: Users, label: "Personas", value: formatPeople(booking.people) },
  ];
  return (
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
  );
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <div role="status" className="space-y-2">
      <AlertTriangle
        className="mx-auto size-8 text-[#a13d2a]"
        aria-hidden="true"
      />
      <h2 className={cn("text-xl font-bold", brandText)}>{title}</h2>
      <p className={cn("text-sm sm:text-base", brandAccent)}>{text}</p>
    </div>
  );
}

function NewBookingLink() {
  const restaurant = useReceiptContact();
  if (restaurant?.slug && restaurant.domain) {
    return <a href={`https://${restaurant.domain}/?vista=reserva`} className="text-sm underline">Hacer otra reserva</a>;
  }
  if (restaurant?.slug) return (
    <Link to="/r/$slug" params={{ slug: restaurant.slug }} search={{ vista: "reserva" }} className="text-sm underline">
      Hacer otra reserva
    </Link>
  );
  if (restaurant) return null;
  return (
    <Link
      to="/reserva"
      className={cn(
        "inline-block text-sm font-medium underline-offset-2 hover:underline",
        brandAccent,
      )}
    >
      Hacer otra reserva
    </Link>
  );
}

/** Message for a failed `reservations.cancelWithLink` call. */
function cancelErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | undefined;
    if (data?.message) return data.message;
  }
  return "No pudimos cancelar la reserva. Revisá tu conexión e intentá de nuevo, o escribinos por WhatsApp.";
}

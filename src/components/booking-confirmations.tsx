import { createContext, useContext, useEffect, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { CircleAlert, CircleCheck, MessageCircle, Undo2 } from "lucide-react";

import { api } from "../../convex/_generated/api";
import { RESTAURANT_NAME, formatLongDate, formatPeople } from "../../convex/lib/reservationRules";
import {
  bookingDelivery,
  isUndelivered,
  whatsappFailureReason,
  type WhatsappStatus,
} from "../../convex/lib/whatsappStatus";
import { customerChatUrl } from "@/lib/admin-bookings";
import { formatClosureDay } from "@/lib/booking-closures";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";

type Booking = FunctionReturnType<typeof api.reservations.listUpcoming>["bookings"][number];
type Submission = Booking["repeats"][number];

/** Authentication can finish while the page still shows the server copy.
 * Wait for live rows before changing a booking or confirming it to a guest. */
export const BookingsLive = createContext(false);

/** The delivery history stays accurate after staff resolve a warning. */
const CONFIRMATION_DETAILS: Record<WhatsappStatus, string> = {
  read: "Le llegó por WhatsApp y la leyó.",
  delivered: "Le llegó por WhatsApp; todavía no la leyó.",
  sent: "Se la mandamos por WhatsApp; todavía no figura como entregada.",
  accepted: "Se la estamos mandando por WhatsApp.",
  queued: "Se la estamos mandando por WhatsApp.",
  failed: "No le llegó el WhatsApp.",
  not_configured: "El envío automático de WhatsApp no está configurado.",
  // Added in /admin with the box unticked: the staff confirmed it themselves.
  skipped: "No se le mandó WhatsApp: el equipo la agregó sin enviar la confirmación.",
};

/** Keep the provider's diagnostic out of the notice. A prefix alone is never a failure reason. */
export function confirmationText(booking: Booking, delivery: ReturnType<typeof bookingDelivery>) {
  if (whatsappFailureReason(delivery) === "country_restricted") {
    // Staff may have corrected the number since the unsuccessful send.
    return booking.editedAt === undefined && booking.phone?.startsWith("+55")
      ? "WhatsApp bloqueó el envío automático a Brasil (+55)."
      : "WhatsApp bloqueó el envío automático por una restricción del país de destino.";
  }
  return CONFIRMATION_DETAILS[delivery.status];
}

const actionClass =
  "max-sm:min-h-10 max-sm:basis-28 max-sm:grow max-sm:px-2 max-sm:text-center max-sm:text-xs max-sm:leading-tight max-sm:whitespace-normal max-sm:[&_svg]:hidden";

type ActionProps = {
  submission: Submission;
  disabled?: boolean;
  onSaved?: () => void;
};

function ResolveButton({ submission, disabled, onSaved }: ActionProps) {
  const live = useContext(BookingsLive);
  const resolved = submission.confirmationResolvedAt !== undefined;
  const mutationFn = useConvexMutation(api.reservations.setConfirmationResolved);
  // The notice and the expanded row can both show the same action.
  const mutationKey = ["confirmation-resolution", submission._id];
  const pending = useIsMutating({ mutationKey }) > 0;
  const save = useMutation({ mutationKey, mutationFn, onSuccess: onSaved });

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={resolved ? undefined : actionClass}
        disabled={disabled || !live || pending}
        onClick={() =>
          save.mutate({
            id: submission._id,
            expectedStatus: submission.whatsappStatus,
            resolved: !resolved,
          })
        }
      >
        {resolved ? <Undo2 /> : <CircleCheck />}
        {pending ? "Guardando…" : resolved ? "Deshacer" : "Quitar de pendientes"}
      </Button>
      {save.isError && (
        <span role="alert" className="text-sm text-destructive">
          No se pudo guardar. Revisá la reserva y volvé a intentar.
        </span>
      )}
    </>
  );
}

/** Opening the chat only prepares a draft. Staff decide when to resolve the warning. */
export function ConfirmationActions({ submission, disabled, onSaved }: ActionProps) {
  const live = useContext(BookingsLive);
  const { isPrimary, restaurantName } = useRouteContext({ from: "/admin/_authed" });
  const { name, phone, date, time, people } = submission;
  const restaurant = isPrimary ? RESTAURANT_NAME : (restaurantName ?? "nuestro restaurante");
  const summary = `${formatLongDate(date)} a las ${time} hs, ${formatPeople(people)}`;

  return (
    <>
      {live && phone && submission.confirmationResolvedAt === undefined && (
        <a
          href={customerChatUrl(
            phone,
            `¡Hola ${name}! Te escribimos de ${restaurant}: tu reserva para el ${summary} está confirmada. ¡Te esperamos!`,
          )}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ size: "sm" }), actionClass)}
        >
          <MessageCircle aria-hidden="true" />
          Escribirle por WhatsApp
        </a>
      )}
      <ResolveButton submission={submission} disabled={disabled} onSaved={onSaved} />
    </>
  );
}

const VISIBLE_FAILURES = 3;
const UNDO_NOTICE_MS = 8000;

/** One follow-up per table, even if several submissions failed. */
export function ConfirmationAlerts({ bookings }: { bookings: Booking[] }) {
  const [showAll, setShowAll] = useState(false);
  const [lastResolved, setLastResolved] = useState<Submission["_id"]>();
  useEffect(() => {
    if (!lastResolved) return;
    const timer = setTimeout(() => setLastResolved(undefined), UNDO_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [lastResolved]);

  const pending = [];
  let recent: Submission | undefined;
  for (const booking of bookings) {
    if (booking.status !== "confirmed") continue;
    const delivery = bookingDelivery(booking);
    const { latest } = delivery;
    if (!isUndelivered(delivery.status)) continue;
    if (latest.confirmationResolvedAt === undefined) {
      pending.push({ latest, reason: confirmationText(booking, delivery) });
    } else if (latest._id === lastResolved) {
      recent = latest;
    }
  }

  return (
    <>
      {pending.length > 0 && (
        <section
          aria-label="Confirmaciones pendientes"
          className="min-w-0 rounded-xl border border-amber-500/40 bg-amber-50/70 px-4 py-3 text-sm dark:bg-amber-950/25"
        >
          <h2 aria-live="polite" className="flex items-start gap-2 font-semibold">
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400"
            />
            {pending.length === 1
              ? pending[0].reason
              : `A ${pending.length} clientes no les llegó la confirmación`}
          </h2>
          <p className="mt-1 text-muted-foreground">
            {pending.length === 1
              ? "La reserva está confirmada."
              : "Las reservas están confirmadas."}
          </p>
          <ul className="divide-y divide-amber-500/25">
            {(showAll ? pending : pending.slice(0, VISIBLE_FAILURES)).map(({ latest, reason }) => (
              <li key={latest._id} className="py-3 last:pb-0">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <strong className="min-w-0 font-medium wrap-anywhere">{latest.name}</strong>
                  <span className="text-muted-foreground">
                    {formatClosureDay(latest.date)} · {latest.time} hs ·{" "}
                    {formatPeople(latest.people)}
                  </span>
                </div>
                {pending.length > 1 && <p className="mt-0.5">{reason}</p>}
                <div
                  role="group"
                  aria-label={`Confirmación de ${latest.name}`}
                  className="mt-2 flex flex-wrap gap-2"
                >
                  <ConfirmationActions
                    submission={latest}
                    onSaved={() => setLastResolved(latest._id)}
                  />
                </div>
              </li>
            ))}
          </ul>
          {pending.length > VISIBLE_FAILURES && (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="mt-2 px-0"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? "Mostrar menos" : `Ver ${pending.length - VISIBLE_FAILURES} más`}
            </Button>
          )}
        </section>
      )}
      {recent && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
          <span role="status" className="min-w-0 flex-1 wrap-anywhere">
            La confirmación de {recent.name} ya no figura como pendiente.
          </span>
          <ResolveButton
            key={recent._id}
            submission={recent}
            onSaved={() => setLastResolved(undefined)}
          />
        </div>
      )}
    </>
  );
}

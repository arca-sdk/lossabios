import { useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { ArrowLeft, ArrowRight, RotateCcw, Trash2 } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { formatLongDate } from "../../convex/lib/reservationRules";
import { formatMoment } from "@/lib/admin-moment";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { REASON_LABELS, formatServices } from "@/lib/booking-closures";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "./ui/dialog";

type Entry = FunctionReturnType<typeof api.bookingClosures.history>["entries"][number];

const deleteText = "text-red-800 dark:text-red-300";

export function ClosureBadges({ closure }: { closure: Pick<Entry, "services" | "reason"> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge variant="secondary">{formatServices(closure.services)}</Badge>
      <Badge variant="outline">{REASON_LABELS[closure.reason]}</Badge>
    </div>
  );
}

function dates({ from, to }: Entry) {
  return from === to ? formatLongDate(from) : `${formatLongDate(from)} al ${formatLongDate(to)}`;
}

export function ClosureHistory({ before, busy }: { before?: string; busy: boolean }) {
  const [trash, setTrash] = useState(false);
  const [confirm, setConfirm] = useState<Entry>();
  const softDelete = useConvexMutation(api.bookingClosures.softDelete);
  const restore = useConvexMutation(api.bookingClosures.restore);
  const change = useMutation({
    mutationFn: ({ id, from, to, deletedAt }: Entry) => deletedAt === undefined
      ? softDelete({ id, from, to })
      : restore({ id, deletedAt }),
    onSuccess: () => setConfirm(undefined),
  });
  const disabled = busy || change.isPending;
  function cancelDelete() {
    if (change.isPending) return;
    change.reset();
    setConfirm(undefined);
  }

  const error = change.isError && (
    <p role="alert" className="text-sm text-destructive">
      {change.error instanceof ConvexError ? change.error.data
        : "No se pudo guardar el cambio. Revisá la conexión y probá de nuevo."}
    </p>
  );
  if (!before) {
    return <p role="status" className="text-muted-foreground">Cargando cierres anteriores…</p>;
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b pb-2">
        <Button
          type="button"
          variant="link"
          className="min-h-10 px-0 text-blue-700 underline dark:text-blue-300"
          disabled={change.isPending}
          onClick={() => {
            change.reset();
            setTrash(!trash);
          }}
        >
          {trash ? <><ArrowLeft aria-hidden /> Volver al historial</> : <>Ver papelera <ArrowRight aria-hidden /></>}
        </Button>
        <p role="status" className="text-muted-foreground">
          {change.isPending && trash && "Restaurando…"}
          {change.isSuccess && (trash ? "Cierre restaurado." : "Cierre enviado a la papelera.")}
        </p>
      </div>
      {trash && <h3 className="mt-3 font-medium">Cierres eliminados</h3>}
      {!confirm && error}
      <HistoryPage
        key={trash ? "trash" : "history"}
        position={trash ? { cursor: null } : { before }}
        disabled={disabled}
        onAction={(entry) => {
          change.reset();
          if (entry.deletedAt === undefined) setConfirm(entry);
          else change.mutate(entry);
        }}
      />
      {confirm && (
        <Dialog open onOpenChange={(open) => { if (!open) cancelDelete(); }}>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>¿Eliminar este cierre?</DialogTitle>
              <DialogDescription>
                Podés restaurarlo desde la papelera. Las reservas y los avisos no cambian.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <p className="font-medium first-letter:uppercase">{dates(confirm)}</p>
              <ClosureBadges closure={confirm} />
            </div>
            {error}
            <DialogFooter>
              <Button variant="outline" disabled={change.isPending} onClick={cancelDelete}>Cancelar</Button>
              <Button variant="destructive" className={deleteText} disabled={disabled} onClick={() => change.mutate(confirm)}>
                {change.isPending ? "Eliminando…" : "Mover a la papelera"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** Only subscribe to older pages when staff ask for them. */
function HistoryPage({ position, disabled, onAction }: {
  position: { before: string } | { cursor: string | null };
  disabled: boolean;
  onAction: (entry: Entry) => void;
}) {
  const [showMore, setShowMore] = useState(false);
  const trash = "cursor" in position;
  const active = useQuery(adminTabQuery(api.bookingClosures.history, trash ? "skip" : position));
  const deleted = useQuery(adminTabQuery(api.bookingClosures.trash, trash ? position : "skip"));
  const { data, isError, refetch } = trash ? deleted : active;
  if (isError) {
    return (
      <Alert variant="destructive" className="mt-3">
        <AlertTitle>{trash ? "No se pudo cargar la papelera." : "No se pudieron cargar los cierres anteriores."}</AlertTitle>
        <AlertDescription>
          <Button type="button" variant="outline" onClick={() => void refetch()}>Volver a intentar</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!data) {
    return <p role="status" className="mt-3 text-muted-foreground">{trash ? "Cargando papelera…" : "Cargando cierres anteriores…"}</p>;
  }
  if (!data.entries.length) {
    return <p className="mt-3 text-muted-foreground">{trash ? "La papelera está vacía." : "No hay cierres anteriores."}</p>;
  }
  return (
    <>
      <ul className="divide-y [&+ul]:border-t">
        {data.entries.map((entry) => (
          <li key={entry.id} className="flex flex-col items-start justify-between gap-3 py-4 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-col gap-1">
              <span id={`history-${entry.id}`} className="font-medium text-balance first-letter:uppercase">
                {dates(entry)}
              </span>
              <ClosureBadges closure={entry} />
              {entry.note && <span className="wrap-anywhere text-muted-foreground">{entry.note}</span>}
              {entry.deletedAt !== undefined && (
                <span className="text-xs text-muted-foreground">Eliminado {formatMoment(entry.deletedAt)}</span>
              )}
            </div>
            <Button
              type="button"
              variant={trash ? "outline" : "destructive"}
              className={trash ? undefined : deleteText}
              aria-haspopup={trash ? undefined : "dialog"}
              aria-describedby={`history-${entry.id}`}
              disabled={disabled}
              onClick={() => onAction(entry)}
            >
              {trash ? <><RotateCcw aria-hidden /> Restaurar</> : <><Trash2 aria-hidden /> Eliminar</>}
            </Button>
          </li>
        ))}
      </ul>
      {data.nextBefore && (showMore ? (
        <HistoryPage key={data.nextBefore} position={trash ? { cursor: data.nextBefore } : { before: data.nextBefore }}
          disabled={disabled} onAction={onAction} />
      ) : (
        <Button type="button" variant="outline" className="w-full" onClick={() => setShowMore(true)}>
          Ver más cierres
        </Button>
      ))}
    </>
  );
}

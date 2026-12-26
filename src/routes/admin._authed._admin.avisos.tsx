import { useId, useRef, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";

import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import type { NoticeError } from "../../convex/notices";
import {
  NOTICE_MESSAGE_MAX_LENGTH,
  NOTICE_SHORT_MAX_LENGTH,
  noticeShowsOn,
  type NoticeField,
} from "../../convex/lib/notices";
import { useRestaurantToday } from "@/lib/restaurant-day";
import { NoticePromo } from "@/components/promos/notice-promo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { DateInput } from "@/components/date-input";
import { Input } from "@/components/ui/input";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { formatClosureDay } from "@/lib/booking-closures";

export const Route = createFileRoute("/admin/_authed/_admin/avisos")({
  component: NoticesPage,
});

type FormValues = {
  message: string;
  shortMessage: string;
  startDate: string;
  endDate: string;
};

const emptyForm = (today: string): FormValues => ({
  message: "",
  shortMessage: "",
  startDate: today,
  endDate: today,
});

/** "del sábado 10/10 al domingo 11/10", or "el sábado 10/10" for one day. */
function formatDays(startDate: string, endDate: string): string {
  return startDate === endDate
    ? `el ${formatClosureDay(startDate)}`
    : `del ${formatClosureDay(startDate)} al ${formatClosureDay(endDate)}`;
}

/**
 * Notices for the top of the public pages: a late opening, a service closed
 * for an event, anything the customers should know for some days.
 */
function NoticesPage() {
  const { isPrimary, initialPage } = Route.useRouteContext();
  const idPrefix = useId();
  const today = useRestaurantToday();

  const { isAuthenticated } = useConvexAuth();
  const { data: notices, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.notices.list, isAuthenticated ? { from: today } : "skip"),
    placeholderData: initialPage?.kind === "notices" && initialPage.from === today ? initialPage.data : undefined,
  });

  // The notice being changed, or undefined for a new one.
  const [editing, setEditing] = useState<Doc<"notices">>();
  // Only defaults follow midnight. Keep typed fields and existing notices intact.
  const [draft, setDraft] = useState<Partial<FormValues>>({});
  const form = { ...emptyForm(today), ...draft };
  const formRef = useRef<HTMLDivElement>(null);

  const saveNotice = useConvexMutation(api.notices.save);
  const save = useMutation({
    mutationFn: saveNotice,
    onSuccess: () => {
      setEditing(undefined);
      setDraft({});
    },
  });
  const removeNotice = useConvexMutation(api.notices.remove);
  const remove = useMutation({
    mutationFn: removeNotice,
    onSuccess: () => {
      setEditing(undefined);
      setDraft({});
    },
  });

  // While a save or removal is on its way the form is disabled, and these
  // wait: resetting the mutation would re-enable "Publicar aviso" (a second
  // notice), and its `onSuccess` would still clear the form afterwards.
  const busy = !isAuthenticated || isPlaceholderData || save.isPending || remove.isPending;

  function set(values: Partial<FormValues>) {
    if (busy) return;
    save.reset();
    remove.reset();
    setDraft((current) => ({ ...current, ...values }));
  }

  function startEditing(notice: Doc<"notices"> | undefined) {
    if (busy) return;
    save.reset();
    remove.reset();
    setEditing(notice);
    setDraft(
      notice
        ? {
            message: notice.message,
            shortMessage: notice.shortMessage ?? "",
            startDate: notice.startDate,
            endDate: notice.endDate,
          }
        : {},
    );
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    remove.reset();
    save.mutate({
      id: editing?._id,
      message: form.message,
      shortMessage: form.shortMessage || undefined,
      startDate: form.startDate,
      endDate: form.endDate,
    });
  }

  const failure = save.error ?? remove.error;
  const error =
    failure instanceof ConvexError ? (failure.data as NoticeError) : undefined;
  const fieldError = (field: NoticeField) =>
    error?.field === field ? error.message : undefined;

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Avisos</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isPrimary
            ? "Los avisos aparecen en la parte superior de la página los días que elijas. Para dejar de tomar reservas de un día, usá Cierres."
            : "Estos avisos aparecen en el sitio del restaurante durante los días que elijas."}
        </p>
      </div>

      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los avisos</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      ) : null}

      <Card ref={formRef}>
        <CardHeader>
          <CardTitle>{editing ? "Cambiar el aviso" : "Nuevo aviso"}</CardTitle>
          <CardDescription>
            Se ven hasta dos mensajes de entrada, {isPrimary && "primero las promociones y después "}los avisos que terminan antes. Si hay más, se pueden
            desplegar. Quien cierra un aviso no vuelve a verlo. Para avisar
            otra cosa, publicá uno nuevo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit}>
            <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
              <Field data-invalid={Boolean(fieldError("message"))}>
                <FieldLabel htmlFor={`${idPrefix}-message`}>Aviso</FieldLabel>
                <Input
                  id={`${idPrefix}-message`}
                  required
                  maxLength={NOTICE_MESSAGE_MAX_LENGTH}
                  placeholder="Ej.: Este sábado 10/10 al mediodía estamos cerrados por un evento privado"
                  value={form.message}
                  onChange={(event) => set({ message: event.target.value })}
                />
                {fieldError("message") ? (
                  <FieldError>{fieldError("message")}</FieldError>
                ) : null}
              </Field>

              <Field data-invalid={Boolean(fieldError("shortMessage"))}>
                <FieldLabel htmlFor={`${idPrefix}-short`}>
                  Versión corta, para celulares (opcional)
                </FieldLabel>
                <Input
                  id={`${idPrefix}-short`}
                  maxLength={NOTICE_SHORT_MAX_LENGTH}
                  placeholder="Ej.: Sáb 10/10 al mediodía: cerrado"
                  value={form.shortMessage}
                  onChange={(event) => set({ shortMessage: event.target.value })}
                />
                <FieldDescription className="text-xs">
                  Si la dejás vacía, los celulares muestran el aviso entero.
                </FieldDescription>
                {fieldError("shortMessage") ? (
                  <FieldError>{fieldError("shortMessage")}</FieldError>
                ) : null}
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={Boolean(fieldError("startDate"))}>
                  <FieldLabel htmlFor={`${idPrefix}-start`}>Desde el</FieldLabel>
                  <DateInput
                    id={`${idPrefix}-start`}
                    required
                    value={form.startDate}
                    onValueChange={(startDate) => set({ startDate })}
                  />
                  {fieldError("startDate") ? (
                    <FieldError>{fieldError("startDate")}</FieldError>
                  ) : null}
                </Field>
                <Field data-invalid={Boolean(fieldError("endDate"))}>
                  <FieldLabel htmlFor={`${idPrefix}-end`}>
                    Hasta el (incluido)
                  </FieldLabel>
                  <DateInput
                    id={`${idPrefix}-end`}
                    required
                    min={form.startDate > today ? form.startDate : today}
                    value={form.endDate}
                    onValueChange={(endDate) => set({ endDate })}
                  />
                  {fieldError("endDate") ? (
                    <FieldError>{fieldError("endDate")}</FieldError>
                  ) : null}
                </Field>
              </div>

              {form.message.trim() ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">Así lo ven los clientes</p>
                  <div className="overflow-hidden rounded-md border">
                    <NoticePromo
                      message={form.message.trim()}
                      shortMessage={form.shortMessage.trim() || undefined}
                      onDismiss={() => {}}
                    />
                  </div>
                  {form.shortMessage.trim() ? (
                    <p className="text-xs text-muted-foreground">
                      En un celular dice la versión corta.
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending
                    ? "Guardando…"
                    : editing
                      ? "Guardar cambios"
                      : "Publicar aviso"}
                </Button>
                {editing ? (
                  <>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (busy) return;
                        save.reset();
                        remove.mutate({ id: editing._id });
                      }}
                    >
                      {remove.isPending ? "Quitando…" : "Quitar aviso"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => startEditing(undefined)}
                    >
                      Cancelar
                    </Button>
                  </>
                ) : null}
                <p role="status" className="text-sm text-muted-foreground">
                  {save.isSuccess
                    ? "Aviso guardado."
                    : remove.isSuccess
                      ? "Aviso quitado."
                      : null}
                </p>
                {(save.isError || remove.isError) && !error?.field ? (
                  <p role="alert" className="text-sm text-destructive">
                    {error?.message ??
                      (save.isError
                        ? "No se pudo guardar. Revisá la conexión y probá de nuevo."
                        : "No se pudo quitar. Revisá la conexión y probá de nuevo.")}
                  </p>
                ) : null}
              </div>
            </fieldset>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Avisos de hoy en adelante</CardTitle>
        </CardHeader>
        <CardContent>
          {isError ? null : notices === undefined ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : notices.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay avisos.
            </p>
          ) : (
            <ul className="divide-y">
              {notices.map((notice) => (
                <li
                  key={notice._id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium first-letter:uppercase">
                        {formatDays(notice.startDate, notice.endDate)}
                      </span>
                      {noticeShowsOn(notice, today) ? (
                        <Badge variant="secondary">Vigente hoy</Badge>
                      ) : null}
                    </div>
                    <span className="text-sm text-muted-foreground">
                      {notice.message}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      startEditing(notice);
                      formRef.current?.scrollIntoView({ behavior: "smooth" });
                    }}
                  >
                    Editar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

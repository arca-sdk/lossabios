import { useEffect, useId, useRef, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import { AppWindow, Eye, PanelTop, Plus } from "lucide-react";

import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import type { NoticeError } from "../../convex/notices";
import {
  NOTICE_MESSAGE_MAX_LENGTH,
  NOTICE_SHORT_MAX_LENGTH,
  noticeShowsOn,
  type NoticeField,
} from "../../convex/lib/notices";
import { NoticePopup } from "@/components/promos/notice-popup";
import { NoticePromo } from "@/components/promos/notice-promo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { DateInput } from "@/components/date-input";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { formatClosureDay } from "@/lib/booking-closures";

type FormValues = {
  display: NonNullable<Doc<"notices">["display"]>;
  message: string;
  shortMessage: string;
  startDate: string;
  endDate: string;
};

const emptyForm = (today: string): FormValues => ({
  display: "banner",
  message: "",
  shortMessage: "",
  startDate: today,
  endDate: today,
});

function keepNoticeDraft() {
  return !window.confirm("¿Descartar los cambios sin guardar en el aviso?");
}

/** "del sábado 10/10 al domingo 11/10", or "el sábado 10/10" for one day. */
function formatDays(startDate: string, endDate: string): string {
  return startDate === endDate
    ? `el ${formatClosureDay(startDate)}`
    : `del ${formatClosureDay(startDate)} al ${formatClosureDay(endDate)}`;
}

/** Cierres starts with the list so the booking calendar stays within reach. */
export function AdminNotices({
  today,
  initialNotices,
  inClosures = false,
  selectedDays,
  onDirtyChange,
}: {
  today: string;
  initialNotices?: Doc<"notices">[];
  inClosures?: boolean;
  selectedDays?: { startDate: string; endDate: string };
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const idPrefix = useId();
  const { isAuthenticated } = useConvexAuth();
  const {
    data: notices,
    isError,
    isPlaceholderData,
  } = useQuery({
    ...adminTabQuery(api.notices.list, isAuthenticated ? { from: today } : "skip"),
    placeholderData: initialNotices,
  });

  // Snapshot the saved notice or prefilled dates when the editor opens.
  // Neither a live update nor another calendar pick should change the baseline.
  const [editor, setEditor] = useState<{
    id?: Id<"notices">;
    initial: Partial<FormValues>;
  }>();
  const editingId = editor?.id;
  const [preview, setPreview] = useState(false);
  const showForm = !inClosures || !!editor;
  // Only defaults follow midnight. Keep typed fields and existing notices intact.
  const [draft, setDraft] = useState<Partial<FormValues>>({});
  const initial = { ...emptyForm(today), ...editor?.initial };
  const form = { ...initial, ...draft };
  const formRef = useRef<HTMLDivElement>(null);

  const dirty =
    form.display !== initial.display ||
    form.message.trim() !== initial.message.trim() ||
    form.shortMessage.trim() !== initial.shortMessage.trim() ||
    form.startDate !== initial.startDate ||
    form.endDate !== initial.endDate;

  // Cierres has one prompt for both drafts. Avisos guards its own navigation.
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  useBlocker({
    shouldBlockFn: keepNoticeDraft,
    disabled: !dirty || inClosures,
  });

  function resetForm() {
    setEditor(undefined);
    setDraft({});
  }

  const saveNotice = useConvexMutation(api.notices.save);
  const save = useMutation({
    mutationFn: saveNotice,
    onSuccess: resetForm,
  });
  const removeNotice = useConvexMutation(api.notices.remove);
  const remove = useMutation({
    mutationFn: removeNotice,
    onSuccess: resetForm,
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

  function startEditing(notice?: Doc<"notices">) {
    if (busy || (dirty && keepNoticeDraft())) return;
    save.reset();
    remove.reset();
    setEditor({
      id: notice?._id,
      initial: notice
        ? {
            display: notice.display ?? "banner",
            message: notice.message,
            shortMessage: notice.shortMessage ?? "",
            startDate: notice.startDate,
            endDate: notice.endDate,
          }
        : (selectedDays ?? {}),
    });
    setDraft({});
    formRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    remove.reset();
    save.mutate({
      id: editingId,
      display: form.display,
      message: form.message,
      shortMessage: form.shortMessage || undefined,
      startDate: form.startDate,
      endDate: form.endDate,
    });
  }

  const failure = save.error ?? remove.error;
  const error = failure instanceof ConvexError ? (failure.data as NoticeError) : undefined;
  const fieldError = (field: NoticeField) =>
    error?.field === field ? error.message : undefined;
  const status = save.isSuccess
    ? "Aviso guardado."
    : remove.isSuccess
      ? "Aviso quitado."
      : null;

  return (
    <>
      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los avisos</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      ) : null}

      {showForm && (
        <Card ref={formRef}>
          <CardHeader>
            <CardTitle>{editingId ? "Cambiar el aviso" : "Nuevo aviso"}</CardTitle>
            <CardDescription>
              Publicar un aviso no cambia la disponibilidad de las reservas.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit}>
              <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
                <Field>
                  <span id={`${idPrefix}-display`} className="font-medium">
                    Cómo se muestra
                  </span>
                  <RadioGroup
                    aria-labelledby={`${idPrefix}-display`}
                    aria-describedby={`${idPrefix}-display-info`}
                    value={form.display}
                    disabled={busy}
                    onValueChange={(display) => {
                      if (display === "banner" || display === "popup") set({ display });
                    }}
                    className="sm:grid-cols-2"
                  >
                    <FieldLabel
                      htmlFor={`${idPrefix}-banner`}
                      className="w-full cursor-pointer rounded-lg border p-3"
                    >
                      <RadioGroupItem id={`${idPrefix}-banner`} value="banner" />
                      <PanelTop aria-hidden="true" className="size-4" />
                      Banner
                    </FieldLabel>
                    <FieldLabel
                      htmlFor={`${idPrefix}-popup`}
                      className="w-full cursor-pointer rounded-lg border p-3"
                    >
                      <RadioGroupItem id={`${idPrefix}-popup`} value="popup" />
                      <AppWindow aria-hidden="true" className="size-4" />
                      Ventana emergente
                    </FieldLabel>
                  </RadioGroup>
                  <FieldDescription id={`${idPrefix}-display-info`}>
                    {form.display === "popup"
                      ? "Muestra el mensaje completo al entrar al sitio. Si el cliente la cierra, vuelve a verla al día siguiente mientras el aviso siga vigente."
                      : "Aparece arriba de la página. Se ven hasta dos banners y los demás se pueden desplegar. Si el cliente lo cierra, no vuelve a verlo."}
                  </FieldDescription>
                </Field>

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

                {form.display === "banner" && (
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
                )}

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
                    <FieldLabel htmlFor={`${idPrefix}-end`}>Hasta el (incluido)</FieldLabel>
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

                {form.message.trim() &&
                  (form.display === "popup" ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="self-start"
                      onClick={() => setPreview(true)}
                    >
                      <Eye aria-hidden="true" />
                      Vista previa del aviso
                    </Button>
                  ) : (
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
                  ))}

                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" disabled={save.isPending}>
                    {save.isPending
                      ? "Guardando…"
                      : editingId
                        ? inClosures
                          ? "Guardar aviso"
                          : "Guardar cambios"
                        : "Publicar aviso"}
                  </Button>
                  {editingId && (
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (busy) return;
                        save.reset();
                        remove.mutate({ id: editingId });
                      }}
                    >
                      {remove.isPending ? "Quitando…" : "Quitar aviso"}
                    </Button>
                  )}
                  {(editingId || inClosures) && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        save.reset();
                        remove.reset();
                        resetForm();
                      }}
                    >
                      Cancelar
                    </Button>
                  )}
                  <p role="status" className="text-sm text-muted-foreground">
                    {status}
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
      )}

      {(!inClosures || !showForm) && (
        <Card ref={inClosures ? formRef : undefined}>
          <CardHeader>
            <CardTitle>
              {inClosures ? "Avisos en el sitio" : "Avisos de hoy en adelante"}
            </CardTitle>
            {inClosures && (
              <>
                <CardDescription>
                  Elegí un banner o una ventana emergente para cada aviso.
                  {selectedDays && " Los avisos nuevos usan las fechas del calendario."}
                </CardDescription>
                <CardAction>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => startEditing()}
                  >
                    <Plus aria-hidden="true" />
                    Nuevo aviso
                  </Button>
                </CardAction>
              </>
            )}
          </CardHeader>
          <CardContent>
            {isError ? null : notices === undefined ? (
              <p className="text-sm text-muted-foreground">Cargando avisos…</p>
            ) : notices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay avisos.</p>
            ) : (
              <ul className={inClosures ? "max-h-64 divide-y overflow-y-auto" : "divide-y"}>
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
                        <Badge variant="outline">
                          {notice.display === "popup" ? "Ventana emergente" : "Banner"}
                        </Badge>
                      </div>
                      <span className="text-sm wrap-anywhere text-muted-foreground">
                        {notice.message}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => startEditing(notice)}
                    >
                      {inClosures ? "Editar aviso" : "Editar"}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {inClosures && (
              <p role="status" className="text-muted-foreground">
                {status}
              </p>
            )}
          </CardContent>
        </Card>
      )}
      {preview && (
        <NoticePopup messages={[form.message.trim()]} onDismiss={() => setPreview(false)} />
      )}
    </>
  );
}

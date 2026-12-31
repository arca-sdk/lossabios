import { useEffect, useId, useRef, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import { AppWindow, ArrowLeft, Eye, Link2, PanelTop } from "lucide-react";

import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import type { NoticeError } from "../../convex/notices";
import {
  NOTICE_MESSAGE_MAX_LENGTH,
  NOTICE_SHORT_MAX_LENGTH,
  noticeConflict,
  type NoticeEditVersion,
  type NoticeField,
  type NoticeIndicator,
} from "../../convex/lib/notices";
import { IndicatorFields } from "@/components/admin-notice-indicator";
import { AdminNoticeList } from "./admin-notice-list";
import { NoticePopup } from "@/components/promos/notice-popup";
import { NoticePromo } from "@/components/promos/notice-promo";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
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
import { groupClosures, sharedClosure } from "@/lib/booking-closures";
import {
  closureAnnouncement,
  closureForNotice,
  closureSummary,
  type ClosureForNotice,
} from "@/lib/closure-announcement";
import type { NoticeSearch } from "@/routes/admin._authed._admin.avisos";

type FormValues = {
  display: NonNullable<Doc<"notices">["display"]>;
  message: string;
  shortMessage: string;
  startDate: string;
  endDate: string;
  showIndicator: boolean;
  indicator?: NoticeIndicator;
};

const emptyForm = (today: string): FormValues => ({
  display: "banner",
  message: "",
  shortMessage: "",
  startDate: today,
  endDate: today,
  showIndicator: false,
});

function indicatorFor(form: FormValues): NoticeIndicator {
  return form.indicator ?? {
    label: "Aviso importante",
    color: "blue",
    startDate: form.startDate,
    endDate: form.endDate,
  };
}

function indicatorChanged(form: FormValues, initial: FormValues) {
  if (form.showIndicator !== initial.showIndicator) return true;
  if (!form.showIndicator) return false;
  const current = indicatorFor(form);
  const saved = indicatorFor(initial);
  return current.label.trim() !== saved.label.trim() ||
    current.color !== saved.color ||
    current.startDate !== saved.startDate ||
    current.endDate !== saved.endDate;
}

function keepNoticeDraft() {
  return !window.confirm("¿Descartar los cambios sin guardar en el aviso?");
}

type Editor = NoticeEditVersion & {
  id?: Id<"notices">;
  initial: Partial<FormValues>;
  closure?: ClosureForNotice;
};

export function AdminNotices({
  today, isPrimary, initialNotices, request, onOpened,
}: {
  today: string;
  isPrimary: boolean;
  initialNotices?: Doc<"notices">[];
  request: NoticeSearch;
  onOpened: () => void;
}) {
  const idPrefix = useId();
  const { isAuthenticated } = useConvexAuth();
  const { data: notices, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.notices.list, isAuthenticated ? { from: today } : "skip"),
    placeholderData: initialNotices,
  });
  const { data: closures, isError: closureError } = useQuery(
    adminTabQuery(api.bookingClosures.list, isAuthenticated ? { from: today } : "skip"),
  );
  const links = new Map<string, ClosureForNotice[]>();
  for (const run of groupClosures(closures ?? [], isPrimary)) {
    const id = run[0].noticeId;
    if (id) links.set(id, [...(links.get(id) ?? []), closureForNotice(run)]);
  }

  const [editor, setEditor] = useState<Editor>();
  const [preview, setPreview] = useState(false);
  const [openError, setOpenError] = useState<string>();
  const editingId = editor?.id;
  const linked = editor?.closure ? [editor.closure] : editingId ? links.get(editingId) ?? [] : [];
  const reviewing = editor?.reviewedChange !== undefined;
  const [draft, setDraft] = useState<Partial<FormValues>>({});
  const initial = { ...emptyForm(today), ...editor?.initial };
  const form = { ...initial, ...draft };
  const dirty =
    form.display !== initial.display ||
    form.message.trim() !== initial.message.trim() ||
    form.shortMessage.trim() !== initial.shortMessage.trim() ||
    form.startDate !== initial.startDate ||
    form.endDate !== initial.endDate ||
    indicatorChanged(form, initial);

  useBlocker({
    shouldBlockFn: keepNoticeDraft,
    disabled: !dirty,
    enableBeforeUnload: dirty,
  });

  function resetForm() {
    setEditor(undefined);
    setDraft({});
    setPreview(false);
    setOpenError(undefined);
  }

  const save = useMutation({
    mutationFn: useConvexMutation(api.notices.save),
    onSuccess: resetForm,
  });
  const remove = useMutation({
    mutationFn: useConvexMutation(api.notices.remove),
    onSuccess: resetForm,
  });
  const busy = !isAuthenticated || isPlaceholderData || save.isPending || remove.isPending;
  const failure = save.error ?? remove.error;
  const error = failure instanceof ConvexError ? (failure.data as NoticeError) : undefined;
  const latest = editingId ? notices?.find((notice) => notice._id === editingId) : undefined;
  const liveConflict = latest && editor && noticeConflict(latest, editor);
  // The server can reject a stale save before the live list has caught up.
  const conflict = !save.isPending && (!!liveConflict || error?.kind === "conflict");

  function set(values: Partial<FormValues>) {
    if (busy) return;
    if (!conflict) save.reset();
    setDraft((current) => ({ ...current, ...values }));
  }

  function startEditing(notice?: Doc<"notices">, closure?: ClosureForNotice) {
    if (busy) return;
    save.reset();
    remove.reset();
    setOpenError(undefined);
    setEditor({
      id: notice?._id,
      version: notice?.version,
      closureRevision: notice?.closureRevision,
      reviewedChange: notice?.closureChangedAt,
      closure,
      initial: notice
        ? {
            display: notice.display ?? "banner",
            message: notice.message,
            shortMessage: notice.shortMessage ?? "",
            startDate: notice.startDate,
            endDate: notice.endDate,
            showIndicator: !!notice.indicator,
            indicator: notice.indicator,
          }
        : closure
          ? {
              ...closureAnnouncement(closure),
              display: closure.reason === "vacation" ? "popup" : "banner",
              showIndicator: true,
            }
          : {},
    });
    setDraft({});
    window.scrollTo({ top: 0 });
  }

  // Resolve the requested saved days against live staff data once. Subsequent
  // calendar updates must not rewrite a draft while someone is typing.
  const consumed = useRef(false);
  useEffect(() => {
    const { editar, desde, hasta } = request;
    if (!editar && !desde) {
      consumed.current = false;
      return;
    }
    if (busy || consumed.current || !notices) return;
    if (desde && !closures && !closureError) return;
    consumed.current = true;
    if (editar) {
      const notice = notices.find((item) => item._id === editar);
      if (notice) startEditing(notice);
      else setOpenError("El aviso ya no está disponible.");
    } else if (desde && hasta) {
      const saved = sharedClosure(desde, hasta, closures ?? [], isPrimary);
      if (!saved) {
        setOpenError("No pudimos encontrar ese cierre. Revisá las fechas en Cierres.");
      } else {
        const existing = notices.find((item) => item._id === saved.noticeId);
        startEditing(existing, existing ? undefined : {
          from: desde, to: hasta, services: saved.services, reason: saved.reason,
        });
      }
    }
    onOpened();
  });

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !editor || conflict) return;
    save.mutate({
      id: editingId,
      version: editor.version,
      display: form.display,
      message: form.message,
      shortMessage: form.shortMessage || undefined,
      startDate: form.startDate,
      endDate: form.endDate,
      indicator: form.showIndicator ? indicatorFor(form) : initial.showIndicator ? null : undefined,
      closure: editor.closure,
      closureRevision: editor.closureRevision,
      reviewedChange: editor.reviewedChange,
    });
  }

  function applySuggestion(closure: ClosureForNotice) {
    const suggested = closureAnnouncement(closure);
    set({
      ...suggested,
      showIndicator: true,
      // Keep an earlier publication date for advance announcements.
      startDate: form.startDate && form.startDate < closure.from ? form.startDate : closure.from,
      // A stale mobile version would still advertise the previous dates.
      shortMessage: "",
    });
  }

  const fieldError = (field: NoticeField) =>
    error?.field === field ? error.message : undefined;

  return (
    <>
      {(isError || closureError || openError) && (
        <Alert variant="destructive">
          <AlertTitle>{openError ?? (isError ? "No se pudieron cargar los avisos" : "No se pudieron cargar los cierres")}</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      )}
      {!editor ? (
        <>
          {!isError && (
            <AdminNoticeList
              notices={notices}
              today={today}
              links={closures && !closureError ? links : undefined}
              busy={busy || !!request.desde || !!request.editar}
              edit={startEditing}
              remove={(notice) => {
                save.reset();
                remove.mutate({ id: notice._id });
              }}
            />
          )}
          {remove.isError && (
            <p role="alert" className="text-sm text-destructive">
              {error?.message ?? "No se pudo quitar el aviso. Revisá la conexión y probá de nuevo."}
            </p>
          )}
          <p role="status" className="text-sm text-muted-foreground">
            {save.isSuccess ? "Aviso guardado." : remove.isSuccess ? "Aviso quitado." : null}
          </p>
        </>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{editingId ? "Editar aviso" : "Nuevo aviso"}</CardTitle>
            <CardAction>
              <Button
                type="button" size="sm" variant="ghost" disabled={busy}
                onClick={() => {
                  if (dirty && keepNoticeDraft()) return;
                  save.reset();
                  resetForm();
                }}
              >
                <ArrowLeft aria-hidden="true" /> Ver avisos
              </Button>
            </CardAction>
            <CardDescription>
              {editor.closure
                ? "El cierre ya está guardado. Revisá el mensaje antes de publicarlo en el sitio."
                : "Los cambios del aviso no modifican la disponibilidad de las reservas."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit}>
              <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
                {(linked.length > 0 || reviewing) && (
                  <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
                    {linked.map((closure) => (
                      <p key={closure.from} className="flex items-center gap-2 font-medium">
                        <Link2 aria-hidden="true" className="size-4 shrink-0" />
                        Cierre vinculado · {closureSummary(closure)}
                      </p>
                    ))}
                    {reviewing && !conflict && (
                      <>
                        <p>El cierre cambió. Revisá el texto, las fechas y el indicador antes de guardar.</p>
                        {linked.length === 1 && (
                          <>
                            <p className="text-muted-foreground">{closureAnnouncement(linked[0]).message}</p>
                            {form.shortMessage && (
                              <p className="text-xs text-muted-foreground">
                                Si usás la sugerencia, se borrará la versión corta anterior.
                              </p>
                            )}
                            <Button variant="outline" type="button" className="h-auto max-w-full py-2 whitespace-normal"
                              onClick={() => applySuggestion(linked[0])}>
                              Usar texto, fechas e indicador del cierre
                            </Button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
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
                      : "Aparece arriba de la página. Se ven hasta dos banners y los demás se pueden desplegar. Al cerrarlo, no vuelve a aparecer automáticamente."}
                  </FieldDescription>
                </Field>

                <Field data-invalid={Boolean(fieldError("message"))}>
                  <FieldLabel htmlFor={`${idPrefix}-message`}>Aviso</FieldLabel>
                  <Textarea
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

                <IndicatorFields
                  enabled={form.showIndicator}
                  onToggle={(showIndicator) => set({ showIndicator })}
                  value={indicatorFor(form)}
                  onChange={(indicator) => set({ indicator })}
                  notice={form}
                  disabled={busy}
                  fieldError={fieldError}
                />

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

                {conflict && (
                  <Alert variant="destructive">
                    <AlertTitle>{liveConflict ?? error?.message}</AlertTitle>
                    <AlertDescription className="flex flex-col items-start gap-3">
                      <p>Tu borrador sigue acá. Copiá lo que quieras conservar antes de cargar la última versión.</p>
                      <Button
                        type="button" variant="outline" size="sm" disabled={!liveConflict}
                        onClick={() => {
                          if (latest && liveConflict && (!dirty || !keepNoticeDraft())) startEditing(latest);
                        }}
                      >
                        Cargar última versión
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" disabled={conflict}>
                    {save.isPending ? "Guardando…" : editingId ? "Guardar cambios" : "Publicar aviso"}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => {
                    save.reset();
                    resetForm();
                  }}>
                    Cancelar
                  </Button>
                  {save.isError && !conflict && !error?.field && (
                    <p role="alert" className="text-sm text-destructive">
                      {error?.message ?? "No se pudo guardar. Revisá la conexión y probá de nuevo."}
                    </p>
                  )}
                </div>
              </fieldset>
            </form>
          </CardContent>
        </Card>
      )}
      {preview && (
        <NoticePopup messages={[form.message.trim()]} onDismiss={() => setPreview(false)} />
      )}
    </>
  );
}

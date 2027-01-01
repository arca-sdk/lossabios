import { useEffect, useMemo, useRef, useState } from "react";
import { Tabs } from "@base-ui/react/tabs";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { es } from "react-day-picker/locale";

import { ConvexError } from "convex/values";
import { CalendarCheck, CalendarDays, Megaphone } from "lucide-react";
import { DateInput } from "@/components/date-input";
import { Checkbox } from "@/components/ui/checkbox";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { ClosureNotice } from "@/components/closure-notice";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ClosureBadges, ClosureHistory } from "@/components/admin-closure-history";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { parseLocalDate, toLocalISODate } from "@/lib/booking";
import {
  MAX_CLOSURE_DAYS,
  REASON_LABELS,
  backdatedExtension,
  closureForEdit,
  daysInSpan,
  firstServiceDay,
  formatClosureDay,
  formatClosureDays,
  formatServices,
  groupClosures,
  isOpenWeekday,
  type ClosureReason,
  type Service,
} from "@/lib/booking-closures";
import { useRestaurantToday } from "@/lib/restaurant-day";
import { cn } from "@/lib/utils";
import { api } from "../../convex/_generated/api";
import { addDays, parseISODate } from "../../convex/lib/reservationRules";

export const Route = createFileRoute("/admin/_authed/_admin/cierres")({
  // `?dia=YYYY-MM-DD` opens that date in the form: Reservas links each
  // private event here to change it.
  validateSearch: (search: Record<string, unknown>): { dia?: string } =>
    typeof search.dia === "string" && parseISODate(search.dia)
      ? { dia: search.dia }
      : {},
  component: ClosuresPage,
});

type ServiceChoice = "lunch" | "dinner" | "both";

const SERVICE_CHOICES: Record<
  ServiceChoice,
  { label: string; services: Service[] }
> = {
  lunch: { label: "Almuerzo", services: ["lunch"] },
  dinner: { label: "Cena", services: ["dinner"] },
  both: { label: "Todo el día", services: ["lunch", "dinner"] },
};

const REASON_DESCRIPTIONS: Record<ClosureReason, string> = {
  nearly_full: "Les pedimos que consulten por WhatsApp si queda lugar.",
  private_event:
    "El restaurante está reservado para un evento. Aparece también en Reservas, como recordatorio.",
  vacation: "Les avisamos que el restaurante está cerrado por vacaciones.",
  closed: "Feriado o cualquier otro cierre.",
};

const MAX_NOTE_LENGTH = 200;

function serviceChoiceOf(services: readonly Service[]): ServiceChoice {
  if (services.includes("lunch") && services.includes("dinner")) return "both";
  return services.includes("dinner") ? "dinner" : "lunch";
}

/** What the form holds for a date: what "Guardar" would store. */
type FormValues = {
  serviceChoice: ServiceChoice;
  reason: ClosureReason;
  note: string;
};

/** A date without a closure opens with these. */
const NEW_CLOSURE: FormValues = {
  serviceChoice: "lunch",
  reason: "nearly_full",
  note: "",
};

/** Several days without a closure open with these: mostly, a vacation. */
const NEW_RANGE: FormValues = {
  serviceChoice: "both",
  reason: "vacation",
  note: "",
};

const REGULAR_DAY_OFF: FormValues = { ...NEW_RANGE, reason: "closed" };

/** "Un día" or "Varios días": what a tap in the calendar picks. */
type Mode = "day" | "range";

// The chosen one filled like the picked day in the calendar: the toggle's
// own light grey, the same as hovering, didn't tell which one was on.
const MODE_OPTION =
  "px-4 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/80 aria-pressed:hover:text-primary-foreground";

const LIST_TAB =
  "min-h-11 border-b-2 border-transparent px-1 font-medium text-muted-foreground hover:bg-muted data-active:border-primary data-active:text-foreground";

/**
 * The days the form is for, both included: one (`from === to`) or several.
 * In "Varios días", `to` is missing until the second tap.
 */
type Selection = { from: string; to?: string };

/** A tap in the calendar, "Editar", or Reservas' link. */
type Pick = {
  mode: Mode;
  selection?: Selection;
  /** Picked from outside the calendar: it moves to the picked month. */
  jump?: boolean;
  /** "Editar", down in the list: the page scrolls up to the form. */
  scroll?: boolean;
};

function valuesOf(closure: {
  services: readonly Service[];
  reason: ClosureReason;
  note?: string;
}): FormValues {
  return {
    serviceChoice: serviceChoiceOf(closure.services),
    reason: closure.reason,
    note: closure.note ?? "",
  };
}

/** Whether saving `a` stores the same as `b`: the note is saved trimmed. */
function sameValues(a: FormValues, b: FormValues): boolean {
  return (
    a.serviceChoice === b.serviceChoice &&
    a.reason === b.reason &&
    a.note.trim() === b.note.trim()
  );
}

// The blocker is on only while the form has unsaved changes, and then any
// navigation away asks first.
const blockNavigation = () => true;

/** Closes online booking for a lunch, a dinner or a whole day. */
function ClosuresPage() {
  const { isPrimary, initialPage } = Route.useRouteContext();
  const today = useRestaurantToday();
  const earliestStart = addDays(today, 1 - MAX_CLOSURE_DAYS);

  // Wait for Convex to have the Clerk token: asked before, `list` would
  // fail as signed out. "skip", not React Query's `enabled`: the Convex
  // adapter subscribes to every query it sees, enabled or not.
  const { isAuthenticated } = useConvexAuth();
  const { data: closures, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.bookingClosures.list, isAuthenticated ? { from: today } : "skip"),
    placeholderData: initialPage?.kind === "closures" && initialPage.from === today ? initialPage.data : undefined,
  });

  const { data: notices, isError: noticeError } = useQuery(
    adminTabQuery(api.notices.list, isAuthenticated ? { from: today } : "skip"),
  );
  const [inform, setInform] = useState(false);
  const [moving, setMoving] = useState<{
    from: string;
    to: string;
    original: Doc<"bookingClosures">;
  }>();
  const [review, setReview] = useState<Id<"notices">[]>([]);
  const [removal, setRemoval] = useState<Doc<"notices">[]>();
  const [mode, setMode] = useState<Mode>("day");
  const [selection, setSelection] = useState<Selection>();
  const { data: recent, isError: recentError } = useQuery(
    adminTabQuery(api.bookingClosures.recent, isAuthenticated && (mode === "range" || moving)
      ? { before: today } : "skip"),
  );
  // The live list already includes the start of an ongoing closure. Keep
  // those days out of both the history and the range picker's extra rows.
  const historyBefore = closures?.[0] && closures[0].date < today ? closures[0].date : today;
  const finished = useMemo(() => (recent ?? []).filter(
    (day) => day.date < historyBefore,
  ), [recent, historyBefore]);
  const calendarRows = useMemo(() => [...finished, ...(closures ?? [])], [finished, closures]);
  // The calendar's month, so a date picked from outside it (`?dia=`, or a
  // closure's "Editar") brings it to that date's month.
  const [month, setMonth] = useState<Date>();
  const [values, setValues] = useState<FormValues>(NEW_CLOSURE);
  // What the date has saved (a new date: the defaults). The form differing
  // from it is what "Cambios sin guardar" means.
  const [savedValues, setSavedValues] = useState<FormValues>(NEW_CLOSURE);
  const formRef = useRef<HTMLDivElement>(null);

  const from = selection?.from;
  const to = selection?.to;
  const calendarDays = from && to ? daysInSpan(from, to) : 0;
  const tooLong = calendarDays > MAX_CLOSURE_DAYS;
  // The form shows once the days are picked: in "Varios días", the last one.
  const isOpen = calendarDays > 0 && !tooLong;
  // The closures among the picked days ("Quitar" removes them all), and the
  // one they share, if every day has the same: "Guardar cambios" edits it.
  const picked = useMemo(
    () =>
      from && to
        ? (closures ?? []).filter((c) => c.date >= from && c.date <= to)
        : [],
    [closures, from, to],
  );
  function editForRange(start: string, end: string) {
    const saved = closureForEdit(start, end, closures ?? [], isPrimary);
    if (saved) return saved;
    // A selection partway through the ongoing group is a partial edit.
    if (closures?.length && closures[0].date < start) return;
    const source = backdatedExtension(start, end, calendarRows, today, isPrimary);
    return source && { closure: source, extendsRange: true };
  }
  const edit = from && to ? editForRange(from, to) : undefined;
  const existing = edit?.closure;
  const linked = (notices ?? []).filter((notice) =>
    existing?.noticeId === notice._id || picked.some((day) => day.noticeId === notice._id),
  );
  const prepare = inform && !!notices && linked.length === 0;
  const datesChanged = !!moving && (moving.from !== from || moving.to !== to);
  const previewStart = moving?.from ?? from;
  const previewEnd = moving?.to ?? to;
  const past = previewStart && previewEnd && previewStart < today && previewEnd >= today
    ? groupClosures(finished, isPrimary).find((run) => run[run.length - 1].date >= previewStart)?.[0]
    : undefined;
  const extension = past && previewStart && previewEnd
    ? backdatedExtension(previewStart, previewEnd, calendarRows, today, isPrimary)
    : undefined;
  let pastConflict: string | undefined;
  if (past && previewStart) {
    if (past.date < previewStart) {
      pastConflict = "Incluí el cierre anterior completo o elegí una fecha de inicio posterior al cierre.";
    } else if (!extension) {
      pastConflict = "Los cierres tienen datos o avisos distintos. Elegí una fecha de inicio posterior al cierre anterior.";
    } else if (moving && to && moving.to < to) {
      pastConflict = "Para unir los cierres, mantené la fecha de fin o elegí una posterior.";
    } else if (!sameValues(values, valuesOf(extension))) {
      pastConflict = "Para ampliarlo, mantené el mismo servicio, motivo y nota.";
    }
  }
  const checkingPast = !!previewStart && previewStart < today && (recent === undefined || recentError);
  // The server won't replace a closure outside the original selection.
  const conflict = datesChanged && from && to && moving.from && moving.to
    ? closures?.find(({ date }) =>
        date >= moving.from && date <= moving.to && (date < from || date > to),
      )
    : undefined;
  const closureChanged = datesChanged || !sameValues(values, savedValues);
  const isDirty = isOpen && (closureChanged || prepare);
  const unchanged = !!edit && !edit.extendsRange && !isDirty;

  const saveClosure = useConvexMutation(api.bookingClosures.save);
  const save = useMutation({ mutationFn: saveClosure });
  const removeClosure = useConvexMutation(api.bookingClosures.remove);
  const remove = useMutation({ mutationFn: removeClosure });
  // One request at a time: each resets the other's result when it starts.
  const busy = isPlaceholderData || !isAuthenticated || save.isPending || remove.isPending;
  const canSave = !busy && !unchanged && !conflict && !pastConflict && !checkingPast;

  function editValues(changes: Partial<FormValues>) {
    setValues((current) => ({ ...current, ...changes }));
  }

  /**
   * Puts `next` in the calendar and, once its days are picked, what they
   * have saved in the form: the closure they share, or the defaults.
   */
  function applyPick(next: Pick) {
    setInform(false);
    setMoving(undefined);
    setMode(next.mode);
    setSelection(next.selection);
    if (next.jump && next.selection) {
      setMonth(parseLocalDate(next.selection.from) ?? undefined);
    }
    if (next.selection?.to) {
      const { from, to } = next.selection;
      const shared = editForRange(from, to)?.closure;
      const loaded = shared
        ? valuesOf(shared)
        : isPrimary && from === to && !isOpenWeekday(from)
          ? REGULAR_DAY_OFF
          : next.mode === "range"
            ? NEW_RANGE
            : NEW_CLOSURE;
      setValues(loaded);
      setSavedValues(loaded);
    }
    save.reset();
    remove.reset();
  }

  function showPick(next: Pick) {
    applyPick(next);
    if (next.scroll) formRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }

  // A pick (in the calendar, or with "Editar") that would close the form
  // while it has unsaved changes waits here for "¿Descartar los cambios?".
  const [pendingPick, setPendingPick] = useState<Pick>();
  const [askDiscard, setAskDiscard] = useState(false);
  // Leaving the page (another admin section, back, reload, closing the tab)
  // with unsaved changes asks the same. A reload or a closed tab gets the
  // browser's own prompt instead.
  const leaving = useBlocker({
    shouldBlockFn: blockNavigation,
    disabled: !isDirty,
    enableBeforeUnload: isDirty,
    withResolver: true,
  });

  /** Shows `next`, asking first if that loses unsaved changes. */
  function pick(next: Pick) {
    // Mid-save, what the days have saved isn't known yet, and switching
    // would hide whether it worked: as with "Cancelar", the pick waits.
    if (busy) return;
    if (isDirty) {
      setPendingPick(next);
      setAskDiscard(true);
    } else {
      showPick(next);
    }
  }

  /** "Un día": a tap opens that day. */
  function tapDay(day: Date) {
    const date = toLocalISODate(day);
    pick({ mode: "day", selection: { from: date, to: date } });
  }

  /**
   * "Varios días": a tap picks the first day, the next one the last (taps
   * in either order), and a third starts over.
   */
  function tapRangeDay(day: Date) {
    const date = toLocalISODate(day);
    if (from === undefined || to !== undefined) {
      pick({ mode: "range", selection: { from: date } });
    } else {
      pick({
        mode: "range",
        selection: date < from ? { from: date, to: from } : { from, to: date },
      });
    }
  }

  function changeMode(next: Mode) {
    if (next === mode) return;
    // A day picked in "Un día" stays, as the first of the range.
    pick({
      mode: next,
      selection: next === "range" && from ? { from } : undefined,
    });
  }

  function keepEditing() {
    setAskDiscard(false);
    setPendingPick(undefined);
    leaving.reset?.();
  }

  function discardChanges() {
    if (leaving.status === "blocked") leaving.proceed();
    // The picked date opens once the dialog has closed, so the form doesn't
    // change under it (see `onOpenChangeComplete`).
    else setAskDiscard(false);
  }

  /** "Cancelar": drops what wasn't saved and goes back to picking a date. */
  function closeForm() {
    setInform(false);
    setMoving(undefined);
    setSelection(undefined);
    save.reset();
    remove.reset();
  }

  // Opened from Reservas with `?dia=`: once the closures load (picked
  // before, the date would open with the defaults), that date goes in the
  // form, if the calendar offers it. The address then drops it, so a reload
  // doesn't bring it back over a date picked since.
  const { dia } = Route.useSearch();
  const navigate = Route.useNavigate();
  // Once per `dia`: the closures changing before the address does mustn't
  // reset the form.
  const openedDia = useRef<string>(undefined);
  useEffect(() => {
    if (!dia || isPlaceholderData || closures === undefined || openedDia.current === dia) return;
    openedDia.current = dia;
    if (dia >= today) {
      applyPick({ mode: "day", selection: { from: dia, to: dia }, jump: true });
    }
    void navigate({ search: {}, replace: true });
  });

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!isOpen || !from || !to || !canSave) return;
    remove.reset();
    const submitted = { ...values, note: values.note.trim() };
    const start = moving?.from ?? from;
    const end = moving?.to ?? to;
    const original = moving?.original;
    save.mutate(
      {
        from: start,
        to: end,
        services: SERVICE_CHOICES[submitted.serviceChoice].services,
        reason: submitted.reason,
        note: submitted.note || undefined,
        replace: datesChanged && original ? {
          from, to,
          reason: original.reason,
          services: original.services,
          note: original.note,
          noticeId: original.noticeId,
        } : undefined,
      },
      {
        onSuccess: ({ review }) => {
          setSavedValues(submitted);
          setMoving(undefined);
          setInform(false);
          if (datesChanged) {
            setSelection({ from: start, to: end });
            setMode(start === end ? "day" : "range");
            setMonth(parseLocalDate(start) ?? undefined);
          }
          if (review.length > 0) setReview(review);
          else if (prepare) {
            // The guard may still see the previous render's dirty state.
            void navigate({
              to: "/admin/avisos", search: { desde: start, hasta: announcedEnd ?? end }, ignoreBlocker: true,
            });
          }
        },
      },
    );
  }

  function removeDays(action?: "keep" | "remove") {
    if (!from || !to || picked.length === 0 || busy) return;
    save.reset();
    const ids = removal?.map((notice) => notice._id) ?? [];
    setRemoval(undefined);
    remove.mutate(
      { from, to, notices: action ? { ids, action } : undefined },
      { onSuccess: () => {
        setMoving(undefined);
        setInform(false);
        setSavedValues(values);
        if (action === "keep") setReview(ids);
      } },
    );
  }

  const services = SERVICE_CHOICES[values.serviceChoice].services;
  const failed = save.isError || remove.isError;
  const status =
    busy || failed
      ? null
      : isDirty
        ? "Cambios sin guardar."
        : save.isSuccess
          ? "Cierre guardado."
          : remove.isSuccess
            ? calendarDays > 1
              ? "Cierres quitados. Rige el horario habitual."
              : "Cierre quitado. Rige el horario habitual."
            : unchanged ? "No hay cambios para guardar." : null;
  const closedDates = useMemo(
    () =>
      calendarRows.flatMap((c) => {
        const d = parseLocalDate(c.date);
        return d ? [d] : [];
      }),
    [calendarRows],
  );
  // A vacation is one row, not one per day.
  const runs = useMemo(() => groupClosures(closures ?? [], isPrimary), [closures, isPrimary]);
  // A calendar selection can cover just part of a saved closure. Use the
  // staff's actual closure dates, independent of any linked notice.
  const widerRange = from && to && existing ? enclosingClosure(runs, from, to) : undefined;
  // Picking the missing start through the first day of an ongoing vacation
  // keeps the rest of the vacation. Show the period guests will actually see.
  const continuation = edit?.extendsRange && !moving && !closureChanged && from && to && from < today
    ? runs.find((run) => run[0].date <= to && run[run.length - 1].date > to)
    : undefined;
  const extendedTo = continuation?.[continuation.length - 1].date;
  const announcedEnd = from && extendedTo && daysInSpan(from, extendedTo) <= MAX_CLOSURE_DAYS
    ? extendedTo : previewEnd;
  const span = from && to ? formatClosureDays(from, to) : undefined;
  const selectedPeriod = from && to ? closurePeriod(from, to) : undefined;
  // Days of the range that already had another closure, which saving
  // replaces.
  const replaced = existing ? 0 : picked.length;
  // A Tuesday can be in the announcement, but guests can't pick it in Reservas.
  const previewDay = isPrimary && previewStart ? firstServiceDay(previewStart) : undefined;
  const tuesdaySelected = isPrimary && (
    (previewStart && !isOpenWeekday(previewStart)) || (previewEnd && !isOpenWeekday(previewEnd))
  );

  // An ongoing range can start in the past. Once a past start is picked,
  // its other endpoint must be today or later.
  const pickingEnd = from !== undefined && to === undefined;
  const firstSelectable = mode === "day" || (pickingEnd && from < today) ? today : earliestStart;
  const calendarProps = {
    locale: es,
    month,
    onMonthChange: setMonth,
    // Picked before the closures load, a date would open with the defaults
    // and saving would overwrite its closure.
    disabled: (day: Date) => {
      const date = toLocalISODate(day);
      return isPlaceholderData || closures === undefined ||
        date < firstSelectable || (date < today && (!recent || recentError));
    },
    modifiers: { closed: closedDates },
    modifiersClassNames: {
      closed: "[&:not([data-selected])_button]:font-semibold [&:not([data-selected])_button]:text-destructive",
    },
    classNames: {
      day_button: cn(
        "data-[selected-single=true]:bg-blue-700 data-[selected-single=true]:text-white",
        "data-[range-start=true]:bg-blue-700 data-[range-start=true]:text-white",
        "data-[range-end=true]:bg-blue-700 data-[range-end=true]:text-white",
        "data-[range-middle=true]:border-y-2 data-[range-middle=true]:border-blue-700",
        "data-[range-middle=true]:bg-blue-200 data-[range-middle=true]:font-semibold data-[range-middle=true]:text-blue-950",
        calendarDays > 1 && "data-[range-start=true]:rounded-r-none data-[range-end=true]:rounded-l-none",
      ),
    },
    // Day cells big enough for a thumb: staff use this on phones.
    className: "rounded-lg border [--cell-size:--spacing(9)]",
  };

  const dateEditor = moving && from && to && (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{widerRange ? "Nuevas fechas" : "Cambiar fechas del cierre"}</p>
        <Button type="button" variant="link" className="h-auto p-0 underline" disabled={busy}
          onClick={() => {
            setMoving(undefined);
            save.reset();
          }}>
          Cancelar cambio de fechas
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="move-from">Nueva fecha de inicio</FieldLabel>
          <DateInput id="move-from" required min={earliestStart} value={moving.from}
            onValueChange={(date) => setMoving({ ...moving, from: date })} />
        </Field>
        <Field>
          <FieldLabel htmlFor="move-to">Nueva fecha de fin</FieldLabel>
          <DateInput id="move-to" required min={moving.from > today ? moving.from : today} value={moving.to}
            onValueChange={(date) => setMoving({ ...moving, to: date })} />
        </Field>
      </div>
      <div aria-live="polite" className="space-y-1 text-sm">
        {conflict ? (
          <p id="closure-date-conflict" className="text-destructive">
            El {formatClosureDay(conflict.date)} ya tiene un cierre. Elegí otras fechas.
          </p>
        ) : !pastConflict && !checkingPast && datesChanged && moving.from >= earliestStart && moving.to >= today &&
          moving.from <= moving.to && daysInSpan(moving.from, moving.to) <= MAX_CLOSURE_DAYS ? (
          <DateChangeSummary from={from} to={to} next={moving} />
        ) : (
          <FieldDescription>
            {!widerRange && "Si el cierre ya empezó, podés indicar la fecha real de inicio. "}
            Los días que queden fuera del nuevo período vuelven al horario habitual.
          </FieldDescription>
        )}
        {widerRange && <p>El resto del cierre no cambia.</p>}
      </div>
    </div>
  );

  return (
    <>
      {noticeError && (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los avisos vinculados.</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      )}

      {recentError && (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los cierres anteriores en el calendario.</AlertTitle>
          <AlertDescription>Recargá la página para elegir una fecha de inicio anterior a hoy.</AlertDescription>
        </Alert>
      )}

      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudieron cargar los cierres</AlertTitle>
          <AlertDescription>Recargá la página para reintentar.</AlertDescription>
        </Alert>
      ) : null}

      <Card ref={formRef}>
        <CardHeader>
          <CardTitle>
            {!from
              ? mode === "range"
                ? "Cerrar varios días"
                : "Cerrar una fecha"
              : !span
                ? `Cerrar desde el ${formatClosureDay(from)}`
                : widerRange
                  ? "Editar parte de un cierre"
                  : edit?.extendsRange
                    ? "Ampliar cierre"
                    : existing
                      ? `Cierre del ${span}`
                      : `Cerrar ${selectedPeriod}`}
          </CardTitle>
          <CardDescription>
            {tooLong
              ? `Se pueden cerrar hasta ${MAX_CLOSURE_DAYS} días de una vez. Tocá otra fecha para empezar de nuevo.`
              : mode === "range" && !from
                ? "Tocá el primer día y después el último. Si el cierre ya empezó, elegí la fecha real de inicio."
                : mode === "range" && !to
                  ? "Ahora tocá el último día, de hoy en adelante."
                  : widerRange
                    ? "Podés cambiar el servicio, el motivo y la nota de los días seleccionados."
                    : edit?.extendsRange && !pastConflict && from && announcedEnd
                      ? `El cierre se aplicará ${closurePeriod(from, announcedEnd)}.`
                      : existing
                        ? "Podés editar el cierre existente o elegir otras fechas para crear uno nuevo."
                        : calendarDays > 1
                          ? rangeSummary(calendarDays, replaced)
                          : "Elegí qué días y servicios no aceptan reservas. Las fechas en rojo ya tienen un cierre."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit}>
            <fieldset disabled={busy} className="flex min-w-0 flex-col gap-6">
              <div className="flex flex-col items-center gap-3">
                <ToggleGroup
                  variant="outline"
                  size="lg"
                  spacing={0}
                  aria-label="Qué cerrar"
                  value={[mode]}
                  onValueChange={(value) => {
                    // Tapping the pressed one leaves it pressed.
                    if (value[0]) changeMode(value[0] as Mode);
                  }}
                >
                  <ToggleGroupItem value="day" className={MODE_OPTION}>
                    Un día
                  </ToggleGroupItem>
                  <ToggleGroupItem value="range" className={MODE_OPTION}>
                    Varios días
                  </ToggleGroupItem>
                </ToggleGroup>
                {mode === "range" ? (
                  <Calendar
                    {...calendarProps}
                    mode="range"
                    selected={
                      from
                        ? {
                            from: parseLocalDate(from) ?? undefined,
                            to: to
                              ? (parseLocalDate(to) ?? undefined)
                              : undefined,
                          }
                        : undefined
                    }
                    onSelect={(_, day) => tapRangeDay(day)}
                  />
                ) : (
                  <Calendar
                    {...calendarProps}
                    mode="single"
                    selected={
                      from ? (parseLocalDate(from) ?? undefined) : undefined
                    }
                    onSelect={(next) => {
                      if (next) tapDay(next);
                    }}
                  />
                )}
                {tuesdaySelected && (
                  <p className="text-center text-sm text-muted-foreground">
                    Podés incluir el martes en el aviso. Ese día sigue cerrado para reservas.
                  </p>
                )}
                {mode === "range" && !recent && !recentError && (
                  <p role="status" className="text-sm text-muted-foreground">Cargando cierres anteriores…</p>
                )}
              </div>

              {isOpen ? (
                <>
                  {widerRange ? (
                    <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100" aria-live="polite">
                      <CalendarCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                      <div>
                        <p className="font-semibold">Estás editando solo {selectedPeriod}.</p>
                        <span>El cierre completo va del {formatClosureDays(widerRange.from, widerRange.to)}.</span>{" "}
                        <Button type="button" variant="link" className="h-auto p-0 text-inherit underline" disabled={busy}
                          onClick={() => pick({ mode: "range", selection: widerRange, jump: true })}>
                          Editar cierre completo
                        </Button>
                      </div>
                    </div>
                  ) : moving ? dateEditor : from && to && existing && !edit?.extendsRange && (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-950/50">
                      <div className="flex min-w-0 flex-1 basis-80 items-start gap-2 text-blue-950 dark:text-blue-100" aria-live="polite">
                        <CalendarCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        <div>
                          <p className="font-semibold">
                            {from === to ? "Esta fecha ya tiene un cierre" : "Estas fechas ya tienen un cierre"}
                          </p>
                          <p className="text-sm">
                            {REASON_LABELS[existing.reason]} · {formatServices(existing.services)}
                          </p>
                        </div>
                      </div>
                      <Button type="button" size="sm" variant="outline" disabled={busy}
                        onClick={() => setMoving({ from, to, original: existing })}>
                        <CalendarDays aria-hidden="true" /> Cambiar fechas
                      </Button>
                    </div>
                  )}
                  <FieldSet>
                    <FieldLegend variant="label">Servicio</FieldLegend>
                    <RadioGroup
                      value={values.serviceChoice}
                      onValueChange={(value) =>
                        editValues({ serviceChoice: value as ServiceChoice })
                      }
                      className="flex flex-wrap gap-x-6 gap-y-3"
                    >
                      {(
                        Object.entries(SERVICE_CHOICES) as [
                          ServiceChoice,
                          (typeof SERVICE_CHOICES)[ServiceChoice],
                        ][]
                      ).map(([value, choice]) => (
                        <Field
                          key={value}
                          orientation="horizontal"
                          className="w-auto"
                        >
                          <RadioGroupItem value={value} id={`service-${value}`} />
                          <FieldLabel
                            htmlFor={`service-${value}`}
                            className="font-normal"
                          >
                            {choice.label}
                          </FieldLabel>
                        </Field>
                      ))}
                    </RadioGroup>
                  </FieldSet>

                  <FieldSet>
                    <FieldLegend variant="label">Motivo</FieldLegend>
                    <RadioGroup
                      value={values.reason}
                      onValueChange={(value) =>
                        editValues({ reason: value as ClosureReason })
                      }
                    >
                      {(Object.keys(REASON_LABELS) as ClosureReason[]).map(
                        (value) => (
                          <Field key={value} orientation="horizontal">
                            <RadioGroupItem
                              value={value}
                              id={`reason-${value}`}
                            />
                            <div className="flex flex-col gap-0.5">
                              <FieldLabel
                                htmlFor={`reason-${value}`}
                                className="font-normal"
                              >
                                {REASON_LABELS[value]}
                              </FieldLabel>
                              {isPrimary && (
                                <FieldDescription className="text-xs">
                                  {REASON_DESCRIPTIONS[value]}
                                </FieldDescription>
                              )}
                            </div>
                          </Field>
                        ),
                      )}
                    </RadioGroup>
                  </FieldSet>

                  <Field>
                    <FieldLabel htmlFor="closure-note">
                      Nota interna (opcional)
                    </FieldLabel>
                    <Input
                      id="closure-note"
                      value={values.note}
                      maxLength={MAX_NOTE_LENGTH}
                      placeholder="Ej.: casamiento de los Pérez"
                      onChange={(event) =>
                        editValues({ note: event.target.value })
                      }
                    />
                    <FieldDescription className="text-xs">
                      Solo la ve el equipo, no los clientes.
                    </FieldDescription>
                  </Field>

                  {widerRange && picked.length > 0 && from && to && existing && (moving ? dateEditor : (
                    <Button type="button" variant="outline" className="self-start" disabled={busy}
                      onClick={() => setMoving({ from, to, original: existing })}>
                      <CalendarDays aria-hidden="true" />
                      {from === to ? "Cambiar esta fecha por otra" : "Cambiar estas fechas por otras"}
                    </Button>
                  ))}

                  {past && (
                    <p id="closure-past" role={pastConflict ? "alert" : "status"}
                      className={cn("text-sm", pastConflict && "text-destructive")}>
                      Cierre anterior del {formatClosureDay(past.date)} · {REASON_LABELS[past.reason]} · {formatServices(past.services)}.{" "}
                      {pastConflict ?? "Se conservará al ampliar el período."}
                    </p>
                  )}

                  {!conflict && !pastConflict && previewStart && announcedEnd && previewDay && previewDay <= announcedEnd && (
                    <div className="flex flex-col gap-2">
                      <p className="text-sm font-medium">
                        Mensaje al elegir la fecha en Reservas
                      </p>
                      <p className="rounded-md border border-[#7c6344]/15 bg-[#f7f1e2]/70 p-3 text-sm leading-relaxed text-[#7c6344] [&_a]:underline [&_a]:underline-offset-4">
                        <ClosureNotice
                          closure={{
                            date: previewDay,
                            range: widerRange && !closureChanged
                              ? widerRange
                              : { from: previewStart, to: announcedEnd },
                            services,
                            reason: values.reason,
                          }}
                        />
                      </p>
                    </div>
                  )}

                  {linked.length > 0 ? (
                    <div className="space-y-2 rounded-lg border p-3">
                      <p className="flex items-center gap-2 font-medium">
                        <Megaphone aria-hidden="true" className="size-4" />
                        {linked.length === 1 ? "Aviso vinculado" : "Avisos vinculados"}
                      </p>
                      {linked.map((notice) => (
                        <p key={notice._id} className="text-sm wrap-anywhere">{notice.message}</p>
                      ))}
                      <FieldDescription>Si cambia el cierre, vas a poder revisar el aviso antes de actualizarlo.</FieldDescription>
                    </div>
                  ) : notices && (
                    <div className="flex items-start gap-3 rounded-lg border p-4">
                      <Checkbox id="inform-guests" className="mt-0.5" disabled={busy}
                        checked={inform} onCheckedChange={setInform} />
                      <div className="space-y-1">
                        <FieldLabel htmlFor="inform-guests" className="cursor-pointer">
                          Informar a los clientes en el sitio web
                        </FieldLabel>
                        <FieldDescription>
                          Primero se guarda el cierre. Después podés revisar y publicar el aviso.
                        </FieldDescription>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="submit"
                        disabled={!canSave}
                        aria-describedby={conflict ? "closure-date-conflict" : pastConflict ? "closure-past" : unchanged ? "closure-save-status" : undefined}
                      >
                        {save.isPending
                          ? "Guardando…"
                          : prepare
                            ? "Guardar y preparar aviso"
                            : existing || moving
                              ? "Guardar cambios"
                              : "Guardar cierre"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        // Closing mid-save would hide whether it worked.
                        disabled={busy}
                        onClick={closeForm}
                      >
                        Cancelar
                      </Button>
                      {picked.length > 0 && !edit?.extendsRange && !past && !checkingPast ? (
                        // Away from "Guardar", so it isn't tapped instead.
                        <Button
                          type="button"
                          variant="destructive"
                          className="ml-auto"
                          disabled={busy || datesChanged}
                          onClick={() => linked.length ? setRemoval(linked) : removeDays()}
                        >
                          {remove.isPending
                            ? "Quitando…"
                            : picked.length > 1
                              ? "Quitar cierres"
                              : "Quitar cierre"}
                        </Button>
                      ) : null}
                    </div>
                    {/* Always there, a line tall: a live region must exist
                        before its text, and the buttons don't jump when
                        "Cambios sin guardar" comes and goes while typing. */}
                    <p
                      id="closure-save-status"
                      role="status"
                      className="min-h-5 text-sm text-muted-foreground"
                    >
                      {status}
                    </p>
                    {failed ? (
                      <p role="alert" className="text-sm text-destructive">
                        {save.error instanceof ConvexError ? save.error.data
                          : remove.error instanceof ConvexError ? remove.error.data
                          : save.isError ? "No se pudo guardar. Revisá la conexión y probá de nuevo."
                          : "No se pudo quitar. Revisá la conexión y probá de nuevo."}
                      </p>
                    ) : null}
                  </div>
                </>
              ) : null}
            </fieldset>
          </form>
        </CardContent>
      </Card>

      <Tabs.Root defaultValue="upcoming" render={<Card />}>
        <CardHeader>
          <Tabs.List aria-label="Listado de cierres" className="grid grid-cols-2 border-b">
            <Tabs.Tab value="upcoming" className={LIST_TAB}>Próximos cierres</Tabs.Tab>
            <Tabs.Tab value="history" className={LIST_TAB}>Cierres anteriores</Tabs.Tab>
          </Tabs.List>
        </CardHeader>
        <Tabs.Panel value="upcoming" render={<CardContent />}>
          {isError ? null : closures === undefined ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : closures.length === 0 ? (
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>No hay cierres programados.</p>
              {!!notices?.length && <p>Los avisos del sitio no bloquean reservas. Para cerrarlas, elegí las fechas en el calendario.</p>}
            </div>
          ) : (
            <ul className="divide-y">
              {runs.map((run) => {
                const closure = run[0];
                const last = run[run.length - 1];
                const notice = notices?.find((item) => item._id === closure.noticeId);
                return (
                  <li
                    key={closure._id}
                    className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="font-medium first-letter:uppercase">
                        {formatClosureDays(closure.date, last.date)}
                      </span>
                      <ClosureBadges closure={closure} />
                      {notices && (
                        <span className={notice?.closureChangedAt !== undefined
                          ? "text-sm text-amber-700"
                          : notice ? "text-sm text-emerald-700" : "text-sm text-muted-foreground"}>
                          {!notice ? "Sin aviso" : notice.closureChangedAt !== undefined
                            ? "Aviso por revisar"
                            : notice.startDate > today ? "Aviso programado" : "Aviso publicado"}
                        </span>
                      )}
                      {closure.note ? (
                        <span className="truncate text-sm text-muted-foreground">
                          {closure.note}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          pick({
                            mode: run.length > 1 ? "range" : "day",
                            selection: { from: closure.date, to: last.date },
                            jump: true,
                            scroll: true,
                          })
                        }
                      >
                        Editar cierre
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy || !notices}
                        onClick={() => void navigate({
                          to: "/admin/avisos",
                          search: notice ? { editar: notice._id } : { desde: closure.date, hasta: last.date },
                        })}
                      >
                        <Megaphone aria-hidden="true" />
                        {notice ? "Editar aviso" : "Crear aviso"}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="history" render={<CardContent />}>
          {!isError && (
            <ClosureHistory
              key={historyBefore}
              busy={busy}
              before={isAuthenticated && closures && !isPlaceholderData ? historyBefore : undefined}
            />
          )}
        </Tabs.Panel>
      </Tabs.Root>

      {removal && (
        <Dialog open onOpenChange={(open) => { if (!open) setRemoval(undefined); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>¿Qué hacemos con {removal.length === 1 ? "el aviso vinculado" : "los avisos vinculados"}?</DialogTitle>
              <DialogDescription>
                Volverá a regir el horario habitual {selectedPeriod}.
                Si quitás un aviso, desaparece de todo el sitio, incluso si cubre otras fechas.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-48 space-y-2 overflow-auto">
              {removal.map((notice) => (
                <p key={notice._id} className="rounded-md bg-muted p-3 text-sm wrap-anywhere">
                  {notice.message}
                </p>
              ))}
            </div>
            <DialogFooter className="flex-wrap">
              <Button variant="ghost" onClick={() => setRemoval(undefined)}>Cancelar</Button>
              <Button variant="outline" disabled={busy} onClick={() => removeDays("keep")}>
                Quitar solo el cierre
              </Button>
              <Button variant="destructive" disabled={busy} onClick={() => removeDays("remove")}>
                {removal.length === 1 ? "Quitar cierre y aviso" : "Quitar cierre y avisos"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {review.length > 0 && (
        <Dialog open onOpenChange={(open) => { if (!open) setReview([]); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>¿Querés actualizar {review.length === 1 ? "el aviso" : "los avisos"}?</DialogTitle>
              <DialogDescription>
                El cambio en las reservas ya se guardó. El sitio sigue mostrando el mensaje anterior
                hasta que lo edites o lo quites en Avisos.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReview([])}>Más tarde</Button>
              <Button onClick={() => void navigate({
                to: "/admin/avisos", search: review.length === 1 ? { editar: review[0] } : {},
              })}>
                {review.length === 1 ? "Revisar aviso" : "Revisar avisos"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <Dialog
        open={askDiscard || leaving.status === "blocked"}
        onOpenChange={(open) => {
          if (!open) keepEditing();
        }}
        onOpenChangeComplete={(open) => {
          // Closed by "Descartar cambios" (the other ways out clear it).
          if (open || !pendingPick) return;
          setPendingPick(undefined);
          showPick(pendingPick);
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>¿Descartar los cambios?</DialogTitle>
            <DialogDescription>
              {isDirty && span && (existing
                ? `Cambiaste el cierre del ${span} y todavía no lo guardaste.`
                : `El cierre del ${span} todavía no está guardado.`)}

            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={keepEditing}>
              Seguir editando
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={discardChanges}
            >
              Descartar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function closurePeriod(from: string, to: string) {
  return `${from === to ? "el" : "del"} ${formatClosureDays(from, to)}`;
}

function DateChangeSummary({ from, to, next }: {
  from: string;
  to: string;
  next: { from: string; to: string };
}) {
  // Only the parts of the original selection outside the new dates revert.
  const released = [];
  if (from < next.from) {
    released.push(closurePeriod(from, to < next.from ? to : addDays(next.from, -1)));
  }
  if (to > next.to) {
    released.push(closurePeriod(from > next.to ? from : addDays(next.to, 1), to));
  }
  return (
    <>
      <p>El cierre se aplicará {closurePeriod(next.from, next.to)}.</p>
      {released.length > 0 && <p>Volverá a regir el horario habitual {released.join(" y ")}.</p>}
    </>
  );
}

/** Return the full dates only when a single saved group extends beyond the selection. */
function enclosingClosure(runs: Doc<"bookingClosures">[][], from: string, to: string) {
  for (const run of runs) {
    const start = run[0].date;
    const end = run[run.length - 1].date;
    if (start <= from && end >= to && (start < from || end > to)) {
      return { from: start, to: end };
    }
  }
}

/**
 * What saving a range does: how many days it closes, and how many of them
 * had another closure it replaces.
 */
function rangeSummary(days: number, replaced: number) {
  const closes = `Abarca ${days} días.`;
  if (replaced === 0) return closes;
  return replaced === 1
    ? `${closes} Uno ya tiene otro cierre: al guardar, queda con este.`
    : `${closes} ${replaced} ya tienen otro cierre: al guardar, quedan con este.`;
}

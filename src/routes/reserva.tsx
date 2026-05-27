import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  MessageCircle,
  NotebookPen,
  Phone,
  User,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/reserva")({
  head: () => ({
    meta: [
      { title: "Reservas - Los Sabios" },
      { name: "description", content: "Reservá tu mesa en Los Sabios" },
      { property: "og:title", content: "Reservas - Los Sabios" },
      {
        property: "og:description",
        content: "Reservá tu mesa en Los Sabios",
      },
      { property: "og:image", content: "/LOGOS6.svg" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: Reserva,
});

/* --------------------------------------------------------------------------
 * Configuration
 *
 * The WhatsApp number, name and schedule mirror the values displayed in
 * `menu.tsx` (`ContactFooter` + `PRICING`). If those change, update them here
 * too — there's currently no shared source of truth.
 * ------------------------------------------------------------------------ */
const RESTAURANT_NAME = "Los Sabios";
const RESTAURANT_WHATSAPP = "5491128845383";

// 0 = Sunday, 1 = Monday, ..., 6 = Saturday. Tuesday is closed all day in
// `PRICING` (`menu.tsx`).
const CLOSED_WEEKDAYS = new Set<number>([2]);

// Service windows (Wed–Mon): 11:30–15:00 lunch, 19:30–23:00 dinner. We offer
// 30-minute reservation slots up to a last-seating that gives the kitchen
// time to plate before service ends.
const LUNCH_SLOTS = [
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
];
const DINNER_SLOTS = [
  "19:30",
  "20:00",
  "20:30",
  "21:00",
  "21:30",
  "22:00",
  "22:30",
];

const PARTY_SIZE_PRESET_COUNT = 10;
const CUSTOM_PARTY_SIZE_VALUE = "custom";

const brandText = "text-[#5a4830]";
const brandAccent = "text-[#7c6344]";

const fieldClass =
  "w-full rounded-md border border-[#7c6344]/25 bg-white/80 px-3 py-2 text-sm text-[#5a4830] shadow-sm transition-colors placeholder:text-[#7c6344]/50 focus:border-[#7c6344]/50 focus:outline-none focus:ring-2 focus:ring-[#7c6344]/30 disabled:cursor-not-allowed disabled:opacity-50";

const labelClass = cn(
  "mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide",
  brandAccent,
);

/* --------------------------------------------------------------------------
 * Date helpers
 *
 * `<input type="date">` exchanges values as `YYYY-MM-DD` strings. We parse
 * them explicitly in **local** time to avoid the well-known pitfall where
 * `new Date("2026-05-23")` is interpreted as UTC and shifts a day in
 * negative-offset timezones.
 * ------------------------------------------------------------------------ */
function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayISO(): string {
  return toLocalISODate(new Date());
}

function maxDateISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 60);
  return toLocalISODate(d);
}

function parseLocalDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [, y, m, d] = match;
  return new Date(Number(y), Number(m) - 1, Number(d));
}

function formatDisplayDate(iso: string): string {
  const d = parseLocalDate(iso);
  if (!d) return iso;
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${d.getFullYear()}`;
}

/* --------------------------------------------------------------------------
 * Message builder
 *
 * Produces the exact text body sent to WhatsApp. Kept pure so it can also
 * be rendered in the on-page preview without duplicating logic.
 * ------------------------------------------------------------------------ */
function buildMessage(input: {
  name: string;
  phone: string;
  date: string;
  time: string;
  people: number;
  notes: string;
}): string {
  const peopleLabel =
    input.people === 1 ? "1 persona" : `${input.people} personas`;

  const lines = [
    `¡Hola! Quiero hacer una reserva en ${RESTAURANT_NAME} 🍽️`,
    "",
    `👤 Nombre: ${input.name.trim()}`,
    `📱 WhatsApp: ${input.phone.trim()}`,
    `📅 Fecha: ${formatDisplayDate(input.date)}`,
    `⏰ Hora: ${input.time}`,
    `👥 Personas: ${peopleLabel}`,
  ];

  if (input.notes.trim()) {
    lines.push(`📝 Notas: ${input.notes.trim()}`);
  }

  return lines.join("\n") + "\n";
}

function buildWhatsappUrl(message: string): string {
  return `https://api.whatsapp.com/send/?phone=${RESTAURANT_WHATSAPP}&text=${encodeURIComponent(message)}&type=phone_number&app_absent=0`;
}

/* --------------------------------------------------------------------------
 * Component
 * ------------------------------------------------------------------------ */
function Reserva() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState("");
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [time, setTime] = useState("");
  const [people, setPeople] = useState("2");
  const [isCustomPeople, setIsCustomPeople] = useState(false);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const minDate = useMemo(todayISO, []);
  const maxDate = useMemo(maxDateISO, []);
  const minBookingDate = useMemo(() => parseLocalDate(minDate), [minDate]);
  const maxBookingDate = useMemo(() => parseLocalDate(maxDate), [maxDate]);

  const selectedDate = useMemo(
    () => (date ? parseLocalDate(date) : null),
    [date],
  );
  const isClosedDay = selectedDate
    ? CLOSED_WEEKDAYS.has(selectedDate.getDay())
    : false;

  const peopleNum = Number(people);
  const isPresetPeople =
    Number.isInteger(peopleNum) &&
    peopleNum >= 1 &&
    peopleNum <= PARTY_SIZE_PRESET_COUNT;
  const peopleSelectValue = isCustomPeople
    ? CUSTOM_PARTY_SIZE_VALUE
    : isPresetPeople
      ? String(peopleNum)
      : CUSTOM_PARTY_SIZE_VALUE;
  const peopleSelectLabel = isCustomPeople
    ? "Otra cantidad"
    : peopleNum === 1
      ? "1 persona"
      : `${peopleNum} personas`;
  const hasValidPeople = Number.isInteger(peopleNum) && peopleNum >= 1;
  const canSubmit =
    name.trim().length > 0 &&
    phone.trim().length > 0 &&
    date !== "" &&
    !isClosedDay &&
    time !== "" &&
    hasValidPeople;

  const previewMessage = canSubmit
    ? buildMessage({
        name,
        phone,
        date,
        time,
        people: peopleNum,
        notes,
      })
    : null;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) return setError("Ingresá tu nombre.");
    if (!phone.trim()) return setError("Ingresá tu número de WhatsApp.");
    if (!date) return setError("Elegí una fecha.");
    if (isClosedDay)
      return setError(
        "Los martes el restaurante está cerrado. Elegí otra fecha.",
      );
    if (!time) return setError("Elegí un horario.");
    if (!hasValidPeople) {
      return setError("Ingresá una cantidad válida de personas.");
    }

    const message = buildMessage({
      name,
      phone,
      date,
      time,
      people: peopleNum,
      notes,
    });
    const url = buildWhatsappUrl(message);

    // Try to open WhatsApp in a new tab so the user can return to the site
    // afterwards. Some mobile browsers block `window.open` outside of a
    // direct user gesture — here we're inside a `submit` handler triggered
    // by a click, so this should be allowed. Fall back to navigating the
    // current tab just in case.
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.href = url;
    }
  }

  return (
    <div
      className="relative min-h-screen w-full scroll-smooth bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/FONDO.webp')" }}
    >
      {/* Decorative logo watermark — layered above FONDO.webp but behind content. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-center bg-no-repeat opacity-15 mix-blend-multiply"
        style={{
          backgroundImage: "url('/LOGOS6.svg')",
          backgroundSize: "min(70vmin, 720px)",
        }}
      />
      {/* Soft cream wash to lift content readability on top of FONDO.webp. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-linear-to-b from-[#f7f1e2]/30 via-transparent to-[#f7f1e2]/40"
      />

      <div className="relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
        {/* ----- Back link ----- */}
        <div className="mb-6">
          <Link
            to="/menu"
            className={cn(
              "inline-flex items-center gap-1.5 text-sm font-medium transition-colors hover:underline",
              brandAccent,
            )}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Volver al menú
          </Link>
        </div>

        {/* ----- Hero ----- */}
        <header className="mb-10 text-center">
          <div className="mx-auto mb-6 flex size-20 items-center justify-center rounded-full bg-[#f0eada] shadow-md ring-1 ring-[#7c6344]/20 sm:size-24">
            <img
              src="/LOGOS6.svg"
              alt="Los Sabios"
              className="size-16 sm:size-20"
            />
          </div>
          <h1
            className={cn(
              "text-4xl font-bold tracking-tight sm:text-5xl",
              brandText,
            )}
          >
            Reservá tu mesa
          </h1>
          <p
            className={cn(
              "mx-auto mt-3 max-w-lg text-sm sm:text-base",
              brandAccent,
            )}
          >
            Completá tus datos y te llevamos a WhatsApp para enviarnos el
            pedido. Confirmamos la reserva por ese mismo chat.
          </p>
        </header>

        {/* ----- Form card ----- */}
        <Card className="border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md">
          <CardHeader>
            <CardTitle className={cn("text-xl", brandText)}>
              Datos de la reserva
            </CardTitle>
            <CardDescription className={brandAccent}>
              Todos los campos son obligatorios salvo las notas.
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              {/* Name */}
              <div>
                <label htmlFor="name" className={labelClass}>
                  <User className="size-4" aria-hidden="true" />
                  Nombre
                </label>
                <input
                  id="name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej: María González"
                  className={fieldClass}
                />
              </div>

              {/* Phone */}
              <div>
                <label htmlFor="phone" className={labelClass}>
                  <Phone className="size-4" aria-hidden="true" />
                  WhatsApp
                </label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+54 9 11 1234-5678"
                  className={fieldClass}
                />
                <p className="mt-1 text-xs text-[#7c6344]/70">
                  Incluí el código de país para que te podamos contestar.
                </p>
              </div>

              {/* Date + Time */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="date" className={labelClass}>
                    <CalendarDays className="size-4" aria-hidden="true" />
                    Fecha
                  </label>
                  <input type="hidden" name="date" value={date} />
                  <Popover
                    open={isDatePickerOpen}
                    onOpenChange={setIsDatePickerOpen}
                  >
                    <PopoverTrigger
                      id="date"
                      type="button"
                      className={cn(
                        fieldClass,
                        "flex h-10 items-center justify-between text-left font-normal",
                        !date && "text-[#7c6344]/50",
                      )}
                    >
                      <span>
                        {date ? formatDisplayDate(date) : "Elegí una fecha"}
                      </span>
                      <CalendarDays
                        className="size-4 opacity-70"
                        aria-hidden="true"
                      />
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="w-auto border-[#7c6344]/15 bg-white/95 p-0 text-[#5a4830]"
                    >
                      <Calendar
                        mode="single"
                        selected={selectedDate ?? undefined}
                        onSelect={(next) => {
                          if (!next) return;
                          setDate(toLocalISODate(next));
                          setTime("");
                          setIsDatePickerOpen(false);
                        }}
                        disabled={(day) =>
                          (minBookingDate !== null && day < minBookingDate) ||
                          (maxBookingDate !== null && day > maxBookingDate) ||
                          CLOSED_WEEKDAYS.has(day.getDay())
                        }
                        className="bg-transparent text-[#5a4830]"
                        buttonVariant="ghost"
                      />
                    </PopoverContent>
                  </Popover>
                  {!date && (
                    <p className="mt-1 text-xs text-[#7c6344]/70">
                      Elegí una fecha disponible. Los martes está cerrado.
                    </p>
                  )}
                  {isClosedDay && (
                    <p className="mt-1 text-xs font-medium text-[#a13d2a]">
                      Los martes el restaurante está cerrado.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="time" className={labelClass}>
                    <Clock className="size-4" aria-hidden="true" />
                    Hora
                  </label>
                  <select
                    id="time"
                    name="time"
                    required
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    disabled={!date || isClosedDay}
                    className={fieldClass}
                  >
                    <option value="">Elegí un horario</option>
                    <optgroup label="Almuerzo">
                      {LUNCH_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Cena">
                      {DINNER_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  {!date && (
                    <p className="mt-1 text-xs text-[#7c6344]/70">
                      Primero elegí una fecha.
                    </p>
                  )}
                </div>
              </div>

              {/* People */}
              <div>
                <label htmlFor="people" className={labelClass}>
                  <Users className="size-4" aria-hidden="true" />
                  Personas
                </label>
                <Select
                  value={peopleSelectValue}
                  onValueChange={(value) => {
                    const isCustom = value === CUSTOM_PARTY_SIZE_VALUE;
                    setIsCustomPeople(isCustom);
                    setPeople(isCustom ? "" : String(value));
                  }}
                >
                  <SelectTrigger id="people" className={fieldClass}>
                    <SelectValue>{peopleSelectLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from(
                      { length: PARTY_SIZE_PRESET_COUNT },
                      (_, i) => i + 1,
                    ).map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n === 1 ? "1 persona" : `${n} personas`}
                      </SelectItem>
                    ))}
                    <SelectItem value={CUSTOM_PARTY_SIZE_VALUE}>
                      Otra cantidad
                    </SelectItem>
                  </SelectContent>
                </Select>

                {isCustomPeople && (
                  <Input
                    id="custom-people"
                    name="people"
                    type="number"
                    inputMode="numeric"
                    required
                    min={1}
                    step={1}
                    value={people}
                    onChange={(e) => setPeople(e.target.value)}
                    placeholder="Ej: 12"
                    aria-label="Cantidad de personas"
                    className={cn(fieldClass, "mt-3")}
                  />
                )}

                <p className="mt-1 text-xs text-[#7c6344]/70">
                  Elegí hasta {PARTY_SIZE_PRESET_COUNT} personas o ingresá una
                  cantidad personalizada.
                </p>
              </div>

              {/* Notes */}
              <div>
                <label htmlFor="notes" className={labelClass}>
                  <NotebookPen className="size-4" aria-hidden="true" />
                  Notas <span className="font-normal normal-case opacity-70">(opcional)</span>
                </label>
                <textarea
                  id="notes"
                  name="notes"
                  rows={3}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Restricciones alimentarias, sillas para niños, celebraciones, etc."
                  className={cn(fieldClass, "resize-none")}
                />
              </div>

              {/* Preview */}
              {previewMessage && (
                <div className="rounded-lg border border-[#7c6344]/15 bg-[#f7f1e2]/60 p-3">
                  <p
                    className={cn(
                      "mb-2 text-xs font-semibold uppercase tracking-wide",
                      brandAccent,
                    )}
                  >
                    Vista previa del mensaje
                  </p>
                  <pre
                    className={cn(
                      "whitespace-pre-wrap font-sans text-sm leading-relaxed",
                      brandText,
                    )}
                  >
                    {previewMessage}
                  </pre>
                </div>
              )}

              {/* Error */}
              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-[#a13d2a]/30 bg-[#a13d2a]/10 px-3 py-2 text-sm font-medium text-[#a13d2a]"
                >
                  {error}
                </p>
              )}

              {/* Reservation hold notice */}
              <section className="rounded-lg border border-[#7c6344]/15 bg-[#f7f1e2]/70 p-3">
                <div className={cn("flex items-start gap-2", brandText)}>
                  <Clock
                    className="mt-0.5 size-4 shrink-0 text-[#7c6344]"
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="text-sm font-semibold">Importante</h2>
                    <p className="mt-1 text-sm leading-relaxed text-[#7c6344]">
                      Guardamos tu mesa durante 15 minutos a partir del horario
                      reservado.
                    </p>
                  </div>
                </div>
              </section>

              {/* Submit */}
              <Button
                type="submit"
                disabled={!canSubmit}
                className="h-11 w-full gap-2 bg-[#25d366] px-4 text-base font-semibold text-white shadow-md transition-colors hover:bg-[#1ebe5d] focus-visible:ring-[#25d366]/40 disabled:bg-[#7c6344]/40 disabled:text-white/80"
              >
                <MessageCircle className="size-5" aria-hidden="true" />
                Enviar por WhatsApp
              </Button>

              <p className="text-center text-xs text-[#7c6344]/70">
                Al enviar, abrimos WhatsApp con el mensaje listo. La reserva
                queda confirmada cuando te respondemos por ese chat.
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

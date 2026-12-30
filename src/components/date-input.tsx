import { Suspense, useEffect, useState, type ComponentProps } from "react";
import { CalendarDays } from "lucide-react";
import { lazyControl } from "@/components/lazy-control";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { parseLocalDate, toLocalISODate } from "@/lib/booking";
import { parseDateInput } from "@/lib/date-input";
import { cn } from "@/lib/utils";
import { formatShortDate } from "../../convex/lib/reservationRules";

const { Control: Calendar, intent } = lazyControl(
  async () => (await import("./date-input-calendar")).DateInputCalendar,
);

type DateInputProps = Pick<
  ComponentProps<"input">,
  | "id"
  | "required"
  | "aria-label"
  | "aria-invalid"
  | "aria-describedby"
  | "onBlur"
  | "className"
> & {
  value: string;
  min?: string;
  max?: string;
  onValueChange: (date: string) => void;
};

// Native date inputs use the device's date order even on a Spanish page.
export function DateInput({
  value,
  min,
  max,
  onValueChange,
  onBlur,
  className,
  ...props
}: DateInputProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  // Loading another record must replace any invalid text left on blur.
  useEffect(() => {
    if (value) setDraft((text) => (text && !parseDateInput(text) ? null : text));
  }, [value]);

  const selected = parseLocalDate(value) ?? undefined;
  const earliest = min ? parseLocalDate(min) ?? undefined : undefined;
  const latest = max ? parseLocalDate(max) ?? undefined : undefined;

  return (
    <div className={cn("relative w-full", className)}>
      <Input
        {...props}
        className="pr-9 tabular-nums"
        placeholder="dd/mm/aaaa"
        inputMode="numeric"
        value={draft ?? formatShortDate(value)}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          onValueChange(parseDateInput(text));
        }}
        onBlur={(event) => {
          // The day filter keeps its current value when it rejects an edit.
          if (value || !draft) setDraft(null);
          onBlur?.(event);
        }}
        ref={(input) => {
          input?.setCustomValidity(
            draft && !parseDateInput(draft)
              ? "Ingresá una fecha válida (dd/mm/aaaa)."
              : min && value && value < min
                ? `Elegí una fecha a partir del ${formatShortDate(min)}.`
                : max && value && value > max
                  ? `Elegí una fecha hasta el ${formatShortDate(max)}.`
                  : "",
          );
        }}
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          {...intent}
          type="button"
          aria-label="Elegir fecha"
          className="absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
        >
          <CalendarDays className="size-4" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-auto p-0">
          <Suspense fallback={<p role="status" className="p-4 text-sm">Abriendo calendario…</p>}>
            <Calendar
              mode="single"
              required
              selected={selected}
              defaultMonth={selected ?? earliest}
              disabled={[
                ...(earliest ? [{ before: earliest }] : []),
                ...(latest ? [{ after: latest }] : []),
              ]}
              onSelect={(day) => {
                setDraft(null);
                onValueChange(toLocalISODate(day));
                setOpen(false);
              }}
            />
          </Suspense>
        </PopoverContent>
      </Popover>
    </div>
  );
}

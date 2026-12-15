import { ArrowRight, LockKeyhole, Moon, Sun } from "lucide-react";

import { ClosureNotice } from "@/components/closure-notice";
import { Button } from "@/components/ui/button";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import {
  SERVICE_LABELS,
  SERVICE_SLOTS,
  type BookingClosure,
} from "@/lib/booking-closures";
import { cn } from "@/lib/utils";

export function ReservationTimes({
  value,
  onChange,
  onBlur,
  closure,
  onChangeDate,
  isDisabled,
  invalid,
}: {
  value: string;
  onChange: (time: string) => void;
  onBlur: () => void;
  closure?: BookingClosure;
  onChangeDate: () => void;
  isDisabled: (time: string) => boolean;
  invalid: boolean;
}) {
  return (
    <FieldSet
      className="min-w-0 gap-5 text-[#5a4830]"
      aria-invalid={invalid}
      aria-describedby={invalid ? "time-error" : undefined}
    >
      <FieldLegend className="sr-only">Hora</FieldLegend>
      {(["lunch", "dinner"] as const).map((service) => {
        if (closure?.services.includes(service)) {
          const allDay = closure.services.length === 2;
          if (allDay && service === "dinner") return null;
          return (
            <div
              key={service}
              role="status"
              className="flex items-start gap-3 rounded-lg border border-[#ba8129]/40 bg-[#fff2db] p-4"
            >
              <LockKeyhole className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div>
                <p
                  className={cn(
                    "leading-snug [&_a]:underline [&_a]:underline-offset-2",
                    closure.reason !== "nearly_full" && "text-base font-semibold",
                  )}
                >
                  <ClosureNotice closure={closure} />
                </p>
                <Button
                  type="button"
                  variant="link"
                  className="mt-1 h-auto min-h-8 max-w-full px-0 text-left whitespace-normal text-inherit underline"
                  onClick={onChangeDate}
                >
                  {allDay
                    ? "Elegir otra fecha"
                    : service === "lunch"
                      ? "Elegir otra fecha para almorzar"
                      : "Elegir otra fecha para cenar"}
                  <ArrowRight aria-hidden="true" />
                </Button>
              </div>
            </div>
          );
        }

        const Icon = service === "lunch" ? Sun : Moon;
        return (
          <div key={service} role="group" aria-label={SERVICE_LABELS[service]}>
            <h3 className="mb-2 flex items-center gap-2 text-base font-semibold">
              <Icon className="size-5" aria-hidden="true" />
              {SERVICE_LABELS[service]}
            </h3>
            <div className="grid grid-cols-3 gap-1.5 @min-[21rem]/field-group:grid-cols-6 sm:gap-2">
              {SERVICE_SLOTS[service].map((slot) => (
                <label key={slot} className="relative">
                  <input
                    type="radio"
                    name="time"
                    value={slot}
                    checked={value === slot}
                    disabled={isDisabled(slot)}
                    required
                    onChange={() => onChange(slot)}
                    onBlur={onBlur}
                    className="peer sr-only"
                  />
                  <span className="flex h-11 cursor-pointer items-center justify-center rounded-lg border border-[#7c6344]/35 bg-white/80 font-medium tabular-nums shadow-sm transition-colors peer-checked:border-[#5a4830] peer-checked:bg-[#5a4830] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-[#7c6344] peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-45 hover:border-[#5a4830]">
                    {slot}
                  </span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </FieldSet>
  );
}

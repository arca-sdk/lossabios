import { useState } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { ChevronDown, Moon, Pencil, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SERVICE_LABELS, SERVICE_SLOTS } from "@/lib/booking-closures";
import { validateStaffTime } from "../../convex/lib/reservationRules";

export function BookingTimeInput({
  id,
  value,
  onValueChange,
  onBlur,
  errorId,
}: {
  id: string;
  value: string;
  onValueChange: (time: string) => void;
  onBlur: () => void;
  errorId?: string;
}) {
  const touch = useMediaQuery("(pointer: coarse)", {});
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const field = {
    id,
    onBlur,
    "aria-invalid": Boolean(errorId),
    "aria-describedby": errorId,
  };

  if (touch) {
    return (
      <Input
        {...field}
        type="time"
        required
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      />
    );
  }

  function choose(time: string) {
    onValueChange(time);
    setOpen(false);
  }

  function applyCustomTime() {
    const match = /^(\d{1,2}):?(\d{2})$/.exec(draft.trim());
    const time = match ? `${match[1].padStart(2, "0")}:${match[2]}` : "";
    if (validateStaffTime(time)) {
      setInvalid(true);
      return;
    }
    choose(time);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          // Discard unconfirmed edits. Only prefill a saved custom time.
          const preset = Object.values(SERVICE_SLOTS).some((slots) =>
            slots.includes(value),
          );
          setDraft(preset ? "" : value);
          setInvalid(false);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger
        {...field}
        type="button"
        aria-label={value ? `Hora, ${value}` : "Elegí la hora"}
        render={
          <Button variant="outline" className="justify-between font-normal tabular-nums" />
        }
      >
        {value || <span className="text-muted-foreground">Elegí la hora</span>}
        <ChevronDown className="text-muted-foreground in-aria-expanded:rotate-180" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        aria-label="Elegí la hora"
        className="max-h-(--available-height) w-[29rem] max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto rounded-xl p-0 tabular-nums"
      >
        <div className="min-h-24 space-y-4 overflow-y-auto p-4">
          {(["lunch", "dinner"] as const).map((service) => {
            const Icon = service === "lunch" ? Sun : Moon;
            return (
              <div key={service} role="group" aria-label={SERVICE_LABELS[service]}>
                <h3 className="mb-2 flex items-center gap-2 font-medium">
                  <Icon className="size-4 text-muted-foreground" aria-hidden />
                  {SERVICE_LABELS[service]}
                </h3>
                <div className="grid grid-cols-3 gap-1.5 min-[32rem]:grid-cols-6">
                  {SERVICE_SLOTS[service].map((time) => (
                    <Button
                      key={time}
                      type="button"
                      variant={value === time ? "default" : "outline"}
                      aria-pressed={value === time}
                      onClick={() => choose(time)}
                    >
                      {time}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="grid shrink-0 grid-cols-[1fr_auto] items-center gap-2 border-t bg-muted/60 p-4 min-[24rem]:grid-cols-[1fr_6rem_auto] min-[32rem]:grid-cols-[1fr_7.5rem_auto]">
          <FieldLabel htmlFor={`${id}-custom`} className="col-span-full min-[24rem]:col-span-1">
            <Pencil className="size-4" aria-hidden />
            Otro horario
          </FieldLabel>
          <Input
            id={`${id}-custom`}
            placeholder="Ej. 14:15"
            autoComplete="off"
            className="bg-background"
            value={draft}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-custom-error` : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              // Some browsers end composition before the IME's final keydown.
              const { isComposing, keyCode } = event.nativeEvent;
              if (isComposing || keyCode === 229) return;
              event.preventDefault();
              applyCustomTime();
            }}
          />
          <Button type="button" onClick={applyCustomTime}>
            Usar hora
          </Button>
          {invalid && (
            <FieldError id={`${id}-custom-error`} className="col-span-full">
              Ingresá una hora válida, por ejemplo 14:15.
            </FieldError>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

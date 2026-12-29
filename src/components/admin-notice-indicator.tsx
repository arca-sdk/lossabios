import { useId } from "react";
import {
  INDICATOR_LABEL_MAX_LENGTH,
  type NoticeField,
  type NoticeIndicator,
} from "../../convex/lib/notices";
import { DateInput } from "@/components/date-input";
import { IndicatorDot, NoticeIndicatorButton } from "@/components/promos/notice-indicator";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";

const colors = [
  ["red", "Rojo"],
  ["orange", "Naranja"],
  ["green", "Verde"],
  ["blue", "Azul"],
] as const;

export function IndicatorFields({
  enabled,
  onToggle,
  value,
  onChange,
  notice,
  disabled,
  fieldError,
}: {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  value: NoticeIndicator;
  onChange: (indicator: NoticeIndicator) => void;
  notice: { message: string; startDate: string; endDate: string };
  disabled: boolean;
  fieldError: (field: NoticeField) => string | undefined;
}) {
  const id = useId();
  const { startDate, endDate, message } = notice;
  const label = value.label.trim();

  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-xl border p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <FieldLabel htmlFor={`${id}-enabled`} className="cursor-pointer">
            Mantener un indicador después de cerrar el aviso
          </FieldLabel>
          <FieldDescription id={`${id}-help`}>
            Aparece debajo del título de la página. Al tocarlo, se abre el aviso completo.
          </FieldDescription>
        </div>
        <Switch
          id={`${id}-enabled`}
          aria-describedby={`${id}-help`}
          checked={enabled}
          disabled={disabled}
          onCheckedChange={onToggle}
        />
      </div>
      {enabled && (
        <>
          <Field data-invalid={!!fieldError("indicatorLabel")}>
            <FieldLabel htmlFor={`${id}-text`}>Texto del indicador</FieldLabel>
            <Input
              id={`${id}-text`}
              required
              maxLength={INDICATOR_LABEL_MAX_LENGTH}
              placeholder="Ej.: Cerrado por vacaciones"
              value={value.label}
              onChange={(event) => onChange({ ...value, label: event.target.value })}
            />
            <FieldError>{fieldError("indicatorLabel")}</FieldError>
          </Field>
          <Field>
            <span id={`${id}-color`} className="text-sm font-medium">Color del indicador</span>
            <RadioGroup
              aria-labelledby={`${id}-color`}
              value={value.color}
              disabled={disabled}
              onValueChange={(color) => {
                const option = colors.find(([key]) => key === color);
                if (option) onChange({ ...value, color: option[0] });
              }}
              className="grid-cols-2 sm:grid-cols-4"
            >
              {colors.map(([color, name]) => (
                <FieldLabel
                  key={color}
                  htmlFor={`${id}-${color}`}
                  className="w-full cursor-pointer rounded-lg border px-2.5 py-3"
                >
                  <RadioGroupItem id={`${id}-${color}`} value={color} />
                  <IndicatorDot color={color} />
                  {name}
                </FieldLabel>
              ))}
            </RadioGroup>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={!!fieldError("indicatorStart")}>
              <FieldLabel htmlFor={`${id}-start`}>Mostrar indicador desde</FieldLabel>
              <DateInput
                id={`${id}-start`}
                required
                min={startDate}
                max={endDate}
                value={value.startDate}
                onValueChange={(date) => onChange({ ...value, startDate: date })}
              />
              <FieldError>{fieldError("indicatorStart")}</FieldError>
            </Field>
            <Field data-invalid={!!fieldError("indicatorEnd")}>
              <FieldLabel htmlFor={`${id}-end`}>Mostrar indicador hasta (incluido)</FieldLabel>
              <DateInput
                id={`${id}-end`}
                required
                min={value.startDate > startDate ? value.startDate : startDate}
                max={endDate}
                value={value.endDate}
                onValueChange={(date) => onChange({ ...value, endDate: date })}
              />
              <FieldError>{fieldError("indicatorEnd")}</FieldError>
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <FieldDescription>Elegí fechas dentro del período del aviso.</FieldDescription>
            {(value.startDate !== startDate || value.endDate !== endDate) && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="px-0"
                onClick={() => onChange({ ...value, startDate, endDate })}
              >
                Usar las fechas del aviso
              </Button>
            )}
          </div>
          {label && (
            <div className="flex flex-col items-center gap-3 rounded-lg bg-[#f0eada] p-4 text-[#5a4830]">
              <p className="text-xs font-medium">Vista previa del indicador</p>
              <NoticeIndicatorButton color={value.color} label={label} message={message.trim()} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

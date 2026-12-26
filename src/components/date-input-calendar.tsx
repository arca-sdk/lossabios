import type { ComponentProps } from "react";
import { es } from "react-day-picker/locale";
import { Calendar } from "@/components/ui/calendar";

export function DateInputCalendar(props: ComponentProps<typeof Calendar>) {
  return <Calendar {...props} locale={es} />;
}

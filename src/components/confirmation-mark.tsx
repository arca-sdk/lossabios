import {
  Check,
  CheckCheck,
  CircleAlert,
  Clock,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { WhatsappStatus } from "../../convex/lib/whatsappStatus";

/**
 * How /admin shows what a WhatsApp confirmation did, for bookings and for
 * Christmas orders alike: a short label with WhatsApp's own ticks.
 */
export type ConfirmationMarkStyle = {
  label: string;
  icon: LucideIcon;
  tone: "read" | "pending" | "problem";
};

export const CONFIRMATION_MARKS: Record<WhatsappStatus, ConfirmationMarkStyle> = {
  read: { label: "Leída", icon: CheckCheck, tone: "read" },
  delivered: { label: "Entregada", icon: CheckCheck, tone: "pending" },
  sent: { label: "Enviada", icon: Check, tone: "pending" },
  accepted: { label: "Enviando", icon: Clock, tone: "pending" },
  queued: { label: "Enviando", icon: Clock, tone: "pending" },
  failed: { label: "No le llegó", icon: CircleAlert, tone: "problem" },
  not_configured: { label: "Sin enviar", icon: CircleAlert, tone: "problem" },
  // A booking added in /admin with the box unticked: the staff confirmed it
  // themselves. Orders skip for another reason and pass their own `mark`.
  skipped: { label: "Por el equipo", icon: UserRound, tone: "pending" },
};

/** WhatsApp's ticks and what they mean, or what went wrong. */
export function ConfirmationMark({
  status,
  mark = CONFIRMATION_MARKS[status],
  className,
}: {
  status: WhatsappStatus;
  /** In place of the status's usual mark. */
  mark?: ConfirmationMarkStyle;
  className?: string;
}) {
  const { label, icon: Icon, tone } = mark;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs",
        tone === "problem"
          ? "font-medium text-destructive"
          : "text-muted-foreground",
        className,
      )}
    >
      <Icon
        aria-hidden
        className={cn(
          "size-3.5 shrink-0",
          // WhatsApp's blue ticks.
          tone === "read" && "text-sky-600 dark:text-sky-400",
        )}
      />
      {label}
    </span>
  );
}

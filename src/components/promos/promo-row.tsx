import type { ReactNode } from "react";
import { X } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  label: string;
  dismissLabel: string;
  onDismiss: () => void;
  className: string;
  children: ReactNode;
};

/** Keep badges, text and close buttons aligned across announcements. */
export function PromoRow({
  label,
  dismissLabel,
  onDismiss,
  className,
  children,
}: Props) {
  return (
    <Alert
      role="region"
      aria-label={label}
      className={cn(
        "w-full rounded-none border-0 bg-linear-to-r px-3 py-1.5 text-[#fff7e6] sm:px-6 sm:py-2",
        className,
      )}
    >
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 sm:gap-3">
        {children}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onDismiss}
          aria-label={dismissLabel}
          className="shrink-0 rounded-full text-[#fff7e6]/80 hover:bg-white/15 hover:text-white focus-visible:ring-[#f5d98a]/50"
        >
          <X />
        </Button>
      </div>
    </Alert>
  );
}

export function PromoBadge({ children }: { children: ReactNode }) {
  return (
    <Badge className="min-w-18 bg-[#f5d98a] text-[10px] font-bold tracking-wide text-[#5a4830] uppercase sm:min-w-20 sm:text-[11px]">
      {children}
    </Badge>
  );
}

import { X } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  /** Full notice, shown from `sm` up. */
  message: string;
  /** Condensed notice for narrow screens. Defaults to `message`. */
  shortMessage?: string;
  onDismiss: () => void;
};

/**
 * A notice the staff saved in /admin/avisos (`convex/notices.ts`): a schedule
 * change (late opening, a service closed for a private event…) or anything
 * else the customers should know for some days. Also its preview there.
 *
 * Not an offer but an operational heads-up, so it reuses the warm brown brand
 * palette with an "Aviso" badge instead of a discount highlight.
 */
export function NoticePromo({
  message,
  shortMessage,
  onDismiss,
}: Props) {
  return (
    <Alert
      role="region"
      aria-label="Aviso"
      className={cn(
        "relative z-60 w-full rounded-none border-0 px-3 py-2 sm:px-6 sm:py-2.5",
        "bg-linear-to-r from-[#7c6344] via-[#8a6f4d] to-[#7c6344]",
        "text-[#fff7e6] shadow-md",
      )}
    >
      <div className="mx-auto flex max-w-5xl items-center justify-center gap-2 sm:gap-3">
        <AlertDescription
          className={cn(
            "text-center text-[11px] leading-snug font-medium text-[#fff7e6] sm:text-sm",
            "sm:flex sm:items-center sm:justify-center sm:gap-2",
          )}
        >
          <Badge
            className={cn(
              "mr-1.5 align-middle sm:mr-0",
              "bg-[#f5d98a] text-[10px] font-bold tracking-wide text-[#5a4830] uppercase sm:text-[11px]",
            )}
          >
            Aviso
          </Badge>
          <span className="align-middle">
            <span className="hidden sm:inline">{message}</span>
            <span className="sm:hidden">{shortMessage ?? message}</span>
          </span>
        </AlertDescription>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className={cn(
            "shrink-0 rounded-full text-[#fff7e6]/80",
            "hover:bg-white/15 hover:text-white",
            "focus-visible:ring-[#f5d98a]/50",
          )}
        >
          <X />
        </Button>
      </div>
    </Alert>
  );
}

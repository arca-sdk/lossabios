import { X } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  onDismiss: () => void;
};

/**
 * "2x1 tenedor libre" promo — evening wine palette.
 *
 * Distinct from the apertura banner (warm brown) so returning users instantly
 * recognise this is a different offer. The gradient leans into the evening /
 * dinner context of the promo ("después de las 21 hs").
 */
export function TenedorLibrePromo({ onDismiss }: Props) {
  return (
    <Alert
      role="region"
      aria-label="Promoción 2x1 tenedor libre"
      className={cn(
        "relative z-60 w-full rounded-none border-0 px-3 py-2 sm:px-6 sm:py-2.5",
        "bg-linear-to-r from-[#5a2a2a] via-[#7a3a3a] to-[#5a2a2a]",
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
              "bg-[#f5d98a] text-[10px] font-bold tracking-wide text-[#5a2a2a] uppercase sm:text-[11px]",
            )}
          >
            2x1
          </Badge>
          <span className="align-middle">
            <span className="hidden sm:inline">
              2x1 en tenedor libre de lunes a jueves después de las 21 hs
            </span>
            <span className="sm:hidden">
              2x1 en tenedor libre · Lun a Jue desde 21 hs
            </span>
            <span className="text-[#fff7e6]/75">
              <span className="hidden sm:inline">
                {" "}
                · no incluye bebidas · no acumulable con otras promos
              </span>
              <span className="sm:hidden"> (s/ bebidas · no acumulable)</span>
            </span>
          </span>
        </AlertDescription>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onDismiss}
          aria-label="Cerrar promoción"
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

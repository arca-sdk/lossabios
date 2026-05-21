import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const COOKIE_NAME = "lossabios_promo_apertura_dismissed";
const DISMISS_DAYS = 2;

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const target = `${name}=`;
  const parts = document.cookie ? document.cookie.split("; ") : [];
  for (const part of parts) {
    if (part.startsWith(target)) {
      return decodeURIComponent(part.slice(target.length));
    }
  }
  return null;
}

function writeCookie(name: string, value: string, days: number) {
  if (typeof document === "undefined") return;
  const expires = new Date();
  expires.setTime(expires.getTime() + days * 24 * 60 * 60 * 1000);
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires.toUTCString()}; path=/; SameSite=Lax`;
}

/**
 * Top-of-page promotional banner.
 *
 * - Hidden by default on the server / first paint to avoid a flash of content
 *   for users who have already dismissed it.
 * - Once mounted on the client, reads the dismissal cookie and reveals itself
 *   if not present.
 * - Dismissing sets a cookie that expires in `DISMISS_DAYS` days, so the
 *   banner stays hidden during that window.
 *
 * Composed from shadcn/ui primitives (`Alert`, `Badge`, `Button`) with brand
 * color overrides so it stays cohesive with the rest of the app.
 */
export function PromoBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (readCookie(COOKIE_NAME) !== "1") {
      setVisible(true);
    }
  }, []);

  function dismiss() {
    writeCookie(COOKIE_NAME, "1", DISMISS_DAYS);
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <Alert
      role="region"
      aria-label="Promoción"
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
            20% OFF
          </Badge>
          <span className="align-middle">
            Descuento del 20% en efectivo para el mes de apertura
            <span className="hidden sm:inline">
              {" "}
              (hasta el 17 de junio inclusive)
            </span>
            <span className="sm:hidden"> (hasta 17/06)</span>
          </span>
        </AlertDescription>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={dismiss}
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

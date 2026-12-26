import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export function Availability({
  name,
  outOfStock,
  onChange,
}: {
  name: string;
  outOfStock: boolean;
  onChange: (outOfStock: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!outOfStock}
      aria-label={`Disponible · ${name}`}
      onClick={() => onChange(!outOfStock)}
      className="grid h-11 w-14 shrink-0 place-items-center rounded-lg"
    >
      <span
        className={cn(
          "flex h-6 w-10 items-center rounded-full px-[3px] transition-colors",
          outOfStock ? "bg-foreground/25" : "bg-emerald-700 dark:bg-emerald-500",
        )}
      >
        <span
          className={cn(
            "size-[18px] rounded-full bg-white shadow-sm transition-transform",
            !outOfStock && "translate-x-4",
          )}
        />
      </span>
    </button>
  );
}

const PHOTO_THUMB = "size-18 shrink-0 rounded-md border";

export function PhotoThumb({
  value,
  name,
  uploading,
  className,
}: {
  /** The photo's URL or path, or empty for none. */
  value: string;
  /** The flavor's name, for the button's label and the dialog's title. */
  name: string;
  uploading: boolean;
  className?: string;
}) {
  const what = name || "este sabor";
  if (uploading) {
    return (
      <span className={cn(PHOTO_THUMB, "flex items-center justify-center", className)}>
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
      </span>
    );
  }
  if (!value) {
    return <span className={cn(PHOTO_THUMB, "border-dashed", className)} aria-hidden="true" />;
  }
  return (
    <Dialog>
      <DialogTrigger
        aria-label={`Ver grande la foto de ${what}`}
        className={cn(
          PHOTO_THUMB,
          "cursor-zoom-in overflow-hidden bg-white transition-colors outline-none hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          className,
        )}
      >
        <img
          src={value}
          alt=""
          loading="lazy"
          width={72}
          height={72}
          className="size-full object-contain"
        />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{name || "Sabor sin nombre"}</DialogTitle>
        </DialogHeader>
        <img
          src={value}
          alt={`Foto de ${what}`}
          width={320}
          height={320}
          // On a phone held sideways the dialog must not be taller than the
          // screen: it is fixed, so what sticks out can't be scrolled to.
          className="aspect-square max-h-[calc(100dvh-8rem)] w-full rounded-md border bg-white object-contain"
        />
      </DialogContent>
    </Dialog>
  );
}

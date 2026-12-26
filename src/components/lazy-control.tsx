import { lazy, type ComponentType } from "react";
import { reportUnexpected } from "@/lib/monitoring";

/** Start downloading on intent. An unsuccessful preload can retry on open,
 * and a failed download leaves the surrounding form and drafts in place. */
export function lazyControl<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  const warm = () => void load().catch(() => {});
  const Control = lazy(async () => {
    try {
      return { default: await load() };
    } catch (error) {
      reportUnexpected(error);
      return { default: DownloadError };
    }
  });
  return { Control, intent: { onPointerEnter: warm, onFocus: warm, onTouchStart: warm } };
}

function DownloadError() {
  return <p role="alert" className="p-3 text-sm">No se pudo abrir. Recargá la página para reintentar.</p>;
}

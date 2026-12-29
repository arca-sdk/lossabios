import { useState } from "react";
import { Info } from "lucide-react";
import type { NoticeIndicator } from "../../../convex/lib/notices";
import { useLang } from "@/lib/lang";
import { NoticePopup } from "./notice-popup";

const colors = {
  red: "bg-red-600",
  orange: "bg-orange-500",
  green: "bg-emerald-600",
  blue: "bg-blue-600",
};

export function IndicatorDot({ color }: Pick<NoticeIndicator, "color">) {
  return (
    <span
      aria-hidden="true"
      className={`size-2.5 shrink-0 rounded-full ${colors[color]}`}
    />
  );
}

/** A manual read, including in the editor, never touches the dismissal cookie. */
export function NoticeIndicatorButton({
  label,
  color,
  message,
}: Pick<NoticeIndicator, "label" | "color"> & { message: string }) {
  const [open, setOpen] = useState(false);
  const zh = useLang() === "zh";
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={!message}
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 max-w-full items-center justify-center gap-2.5 rounded-full bg-[#fffaf0] px-4 py-2 text-sm font-semibold text-[#5a4830] shadow-sm ring-1 ring-[#7c6344]/20 transition-colors hover:bg-white hover:ring-[#7c6344]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7c6344] enabled:cursor-pointer sm:text-base"
      >
        <IndicatorDot color={color} />
        <span className="min-w-0 text-balance wrap-anywhere">{label}</span>
        <Info aria-hidden="true" className="size-4 shrink-0 text-[#7c6344]" />
        <span className="sr-only">{zh ? "查看公告" : "Ver aviso"}</span>
      </button>
      {open && <NoticePopup messages={[message]} onDismiss={() => setOpen(false)} />}
    </>
  );
}

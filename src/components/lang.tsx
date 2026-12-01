import type { ReactNode } from "react";
import { Languages } from "lucide-react";

import { toggleLang } from "@/lib/lang";
import { cn } from "@/lib/utils";

type Props = { children: ReactNode; className?: string };

/**
 * Text for Spanish readers. Write it next to its `<Zh>`: both are on the
 * page, and only the visitor's language shows (see `lib/lang.ts`).
 */
export function Es({ children, className }: Props) {
  return (
    <span data-only="es" className={className}>
      {children}
    </span>
  );
}

/** Text for Chinese readers, next to its `<Es>`. */
export function Zh({ children, className }: Props) {
  return (
    <span data-only="zh" lang="zh-Hant" className={className}>
      {children}
    </span>
  );
}

/**
 * The button that changes language. It names the other one, in that
 * language: "中文" to a Spanish reader, "Español" to a Chinese one. That
 * name is also what a screen reader says and what voice control listens for.
 */
export function LangSwitch({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={toggleLang}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-[#7c6344]/30 bg-white/70 px-3 py-1 text-sm font-medium text-[#5a4830] shadow-sm transition-colors outline-none hover:bg-white focus-visible:ring-2 focus-visible:ring-[#7c6344]/40",
        className,
      )}
    >
      <Languages className="size-4" aria-hidden="true" />
      <Es>
        <span lang="zh-Hant">中文</span>
      </Es>
      <Zh>
        <span lang="es">Español</span>
      </Zh>
    </button>
  );
}

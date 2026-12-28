import { useRef } from "react";
import { BellRing } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLang } from "@/lib/lang";

/** Keep simultaneous notices in one dialog. The admin preview uses the same view. */
export function NoticePopup({
  messages,
  onDismiss,
}: {
  messages: readonly string[];
  onDismiss: () => void;
}) {
  const zh = useLang() === "zh";
  // Focusing the button first can scroll past the message on short screens.
  const titleRef = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <DialogContent
        initialFocus={titleRef}
        overlayClassName="z-70 bg-[#281c10]/55"
        className="z-70 max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-3xl bg-[#fffaf0] px-6 py-8 text-center text-[#5a4830] shadow-2xl ring-[#7c6344]/20 sm:max-w-lg sm:px-10 sm:py-10"
      >
        <div className="flex flex-col items-center gap-4">
          <div aria-hidden="true" className="flex items-center gap-4 text-[#7c6344]">
            <span className="h-px w-12 bg-[#bb9354]/50" />
            <span className="grid size-14 place-items-center rounded-full bg-[#f9e8bc] ring-1 ring-[#bb9354]/30">
              <BellRing className="size-7" strokeWidth={1.75} />
            </span>
            <span className="h-px w-12 bg-[#bb9354]/50" />
          </div>
          <DialogTitle
            ref={titleRef}
            tabIndex={-1}
            className="text-xs font-bold tracking-[0.18em] text-[#7c6344] uppercase outline-none"
          >
            {zh
              ? "重要公告"
              : messages.length === 1
                ? "Aviso importante"
                : "Avisos importantes"}
          </DialogTitle>
        </div>
        <DialogDescription className="min-w-0 divide-y divide-[#7c6344]/20 text-2xl leading-tight font-semibold tracking-tight text-balance wrap-anywhere text-[#5a4830] sm:text-[1.75rem]">
          {messages.map((message, index) => (
            <span key={index} className="block py-4 first:pt-0 last:pb-0">
              {message}
            </span>
          ))}
        </DialogDescription>
        <DialogClose
          render={
            <Button
              type="button"
              className="mt-2 h-12 w-full justify-self-center rounded-full bg-[#7c6344] text-base font-semibold text-[#fff7e6] hover:bg-[#5a4830] sm:w-56"
            />
          }
        >
          {zh ? "知道了" : "Entendido"}
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

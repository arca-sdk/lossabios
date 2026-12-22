import { Link } from "@tanstack/react-router";
import { ArrowRight, MessageCircle } from "lucide-react";
import { Es, Zh } from "@/components/lang";
import { useLang } from "@/lib/lang";
import { PromoRow } from "./promo-row";

export function FeedbackPromo({ onDismiss }: { onDismiss: () => void }) {
  const zh = useLang() === "zh";
  return (
    <PromoRow
      label={zh ? "線上訂餐問卷" : "Encuesta de pedidos"}
      dismissLabel={zh ? "關閉問卷邀請" : "Cerrar invitación a la encuesta"}
      onDismiss={onDismiss}
      className="from-[#234633] via-[#34573e] to-[#234633]"
    >
      <Link
        to="/opinion"
        search={{ origen: "menu" }}
        className="flex flex-1 items-center gap-3 py-1 text-xs font-semibold sm:text-sm"
      >
        <MessageCircle className="size-5 shrink-0 text-[#f5d98a]" />
        <Es>¿Te gustaría pedir online todo el año? Contanos cómo.</Es>
        <Zh>想全年都能線上訂餐嗎？告訴我們你的想法。</Zh>
        <ArrowRight className="ml-auto size-4 shrink-0" />
      </Link>
    </PromoRow>
  );
}

export function FeedbackLink({ source }: { source: "menu" | "navidad" | "pedido" }) {
  return (
    <div className="mt-4 text-center">
      <Link
        to="/opinion"
        search={{ origen: source }}
        className="inline-flex items-center gap-2 py-2 text-sm font-semibold text-[#5a4830] underline underline-offset-4"
      >
        <MessageCircle className="size-4 shrink-0" />
        {source === "menu" ? (
          <>
            <Es>Dejanos tu opinión o una idea</Es>
            <Zh>分享意見或建議</Zh>
          </>
        ) : (
          <>
            <Es>¿Pedirías online todo el año? Contanos</Es>
            <Zh>想全年都能線上訂餐嗎？分享你的想法</Zh>
          </>
        )}
      </Link>
    </div>
  );
}

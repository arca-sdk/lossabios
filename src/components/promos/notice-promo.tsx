import { AlertDescription } from "@/components/ui/alert";
import { PromoBadge, PromoRow } from "./promo-row";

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
    <PromoRow
      label={`Aviso: ${message}`}
      dismissLabel={`Cerrar aviso: ${message}`}
      onDismiss={onDismiss}
      className="from-[#7c6344] via-[#826849] to-[#7c6344]"
    >
      <AlertDescription className="flex min-w-0 items-center gap-2 text-[11px] leading-snug font-medium wrap-anywhere text-[#fff7e6] sm:gap-3 sm:text-sm">
        <PromoBadge>Aviso</PromoBadge>
        <span className="hidden sm:inline">{message}</span>
        <span className="sm:hidden">{shortMessage ?? message}</span>
      </AlertDescription>
    </PromoRow>
  );
}

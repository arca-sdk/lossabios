import type { ReactNode } from "react";

import { AperturaPromo } from "./apertura-promo";
import { TenedorLibrePromo } from "./tenedor-libre-promo";

/**
 * A promo entry shown in the top promo banner queue.
 *
 * The orchestrator (`PromoBanner`) picks the first promo in `PROMOS` that:
 *   - hasn't been dismissed (cookie absent),
 *   - is within its optional [startsAt, endsAt] window.
 */
type Promo = {
  /** Stable identifier. Used to derive the dismissal cookie name. */
  id: string;
  /** How long the dismissal cookie should persist. */
  dismissDays: number;
  /** Optional inclusive activation date. */
  startsAt?: Date;
  /** Optional inclusive expiration date. */
  endsAt?: Date;
  /** Renders the banner content. Must call `onDismiss` to dismiss. */
  render: (onDismiss: () => void) => ReactNode;
};

/**
 * Ordered queue of promos.
 *
 * The first eligible promo (not dismissed, within its active window) is the
 * one shown. To add a new promo, append an entry — no orchestrator changes
 * needed. To retire a promo, remove its entry or set `endsAt`.
 *
 * Priority order: most important / time-bound promo first.
 */
export const PROMOS: Promo[] = [
  {
    // NOTE: id intentionally kept as "apertura" so the existing cookie
    // `lossabios_promo_apertura_dismissed` (set by the previous implementation)
    // continues to be respected for users who already dismissed it.
    id: "apertura",
    dismissDays: 2,
    render: (onDismiss) => <AperturaPromo onDismiss={onDismiss} />,
  },
  {
    id: "tenedor_libre_2x1",
    // Longer dismissal: this promo is recurring (every Mon–Thu), so it doesn't
    // need to nag dismissed users daily.
    dismissDays: 7,
    render: (onDismiss) => <TenedorLibrePromo onDismiss={onDismiss} />,
  },
];

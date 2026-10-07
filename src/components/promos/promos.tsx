import type { ReactNode } from "react";

import { EventoPrivadoPromo } from "./evento-privado-promo";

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
    id: "evento_privado_2026_10_10",
    // Long enough that a dismissal holds until the event is over.
    dismissDays: 4,
    // Shown until lunch service ends on the day (Argentina time, UTC-3).
    endsAt: new Date("2026-10-10T15:00:00-03:00"),
    render: (onDismiss) => (
      <EventoPrivadoPromo
        message="Este sábado 10 de octubre al mediodía estamos cerrados por un evento privado"
        onDismiss={onDismiss}
      />
    ),
  },
];

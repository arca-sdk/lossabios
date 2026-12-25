/**
 * How YCloud status updates combine. Webhooks can arrive out of order (and a
 * "delivered" can follow a "failed" when the customer has several devices), so
 * a status only moves forward:
 *   queued → accepted → sent → delivered → read
 * "failed" wins over queued/accepted/sent but never over delivered/read, and
 * a later delivered/read replaces it.
 */
export type WhatsappStatus =
  | "queued"
  | "accepted"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "not_configured"
  | "skipped";

/** Only expose a reason we can explain to customers, never the provider's diagnostic. */
export function whatsappFailureReason(message?: {
  status: WhatsappStatus;
  error?: string;
}): "country_restricted" | undefined {
  if (message?.status !== "failed" || !message.error) return;
  // YCloud puts the code first in delivery updates, after the HTTP status
  // in direct rejections, or in Meta's nested "(#…)" message.
  if (
    /^(?:YCloud .* → HTTP \d{3}: )?130497\b/.test(message.error) ||
    message.error.includes("(#130497)")
  ) {
    return "country_restricted";
  }
}

const PROGRESS: Record<WhatsappStatus, number> = {
  not_configured: 0,
  skipped: 0,
  queued: 0,
  accepted: 1,
  failed: 1,
  sent: 2,
  delivered: 3,
  read: 4,
};

export function mergeWhatsappStatus(current: WhatsappStatus, next: WhatsappStatus): WhatsappStatus {
  if (next === "failed") {
    return current === "delivered" || current === "read" ? current : "failed";
  }
  if (current === "failed") {
    return next === "delivered" || next === "read" ? next : current;
  }
  return PROGRESS[next] > PROGRESS[current] ? next : current;
}

/** Maps a YCloud message status to ours; unknown values return null. */
export function parseYCloudStatus(value: unknown): WhatsappStatus | null {
  switch (value) {
    case "accepted":
    case "sent":
    case "delivered":
    case "read":
    case "failed":
      return value;
    default:
      return null;
  }
}

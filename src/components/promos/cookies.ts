/**
 * Cookie helpers for promo dismissal state.
 *
 * Each promo gets its own cookie keyed by its `id`, so dismissal state and
 * how long it lasts are independent per promo.
 */

export function cookieFor(promoId: string): string {
  return `lossabios_promo_${promoId}_dismissed`;
}

export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const target = `${name}=`;
  const parts = document.cookie ? document.cookie.split("; ") : [];
  for (const part of parts) {
    if (part.startsWith(target)) {
      return decodeURIComponent(part.slice(target.length));
    }
  }
  return null;
}

export function writeCookie(name: string, value: string, expires: Date) {
  if (typeof document === "undefined") return;
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires.toUTCString()}; path=/; SameSite=Lax`;
}

export function isDismissed(promoId: string): boolean {
  return readCookie(cookieFor(promoId)) === "1";
}

/** Hides the promo until `until`, when its cookie expires. */
export function markDismissed(promoId: string, until: Date) {
  writeCookie(cookieFor(promoId), "1", until);
}

/**
 * Cookie helpers for promo dismissal state.
 *
 * Each promo gets its own cookie keyed by its `id`, so dismissal state and
 * dismissal duration are independent per promo.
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

export function writeCookie(name: string, value: string, days: number) {
  if (typeof document === "undefined") return;
  const expires = new Date();
  expires.setTime(expires.getTime() + days * 24 * 60 * 60 * 1000);
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires.toUTCString()}; path=/; SameSite=Lax`;
}

export function isDismissed(promoId: string): boolean {
  return readCookie(cookieFor(promoId)) === "1";
}

export function markDismissed(promoId: string, days: number) {
  writeCookie(cookieFor(promoId), "1", days);
}

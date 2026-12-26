import { createContext, useContext, type ReactNode } from "react";
import { useReceiptStalled } from "@/lib/receipt";

import { PromoBanner } from "./promo-banner";
import { ChristmasDecoration } from "@/components/christmas-decoration";

/** Brand colours of the public booking pages. */
export const brandText = "text-[#5a4830]";
export const brandAccent = "text-[#7c6344]";

/**
 * Backdrop of the public booking and Christmas order pages:
 * FONDO.webp with the logo as a watermark, and a centred column on top.
 * For Christmas, the decoration goes between the two.
 *
 * `lang` is for a page shown in a language other than the document's
 * Spanish, so a screen reader pronounces its labels in the right one.
 */
export function BookingPageShell({ children, lang }: { children: ReactNode; lang?: string }) {
  return (
    <div lang={lang} className="relative min-h-screen w-full scroll-smooth">
      {/*
       * FONDO.webp is sized to the screen, not to the page. Sized to the
       * page, it rescaled every time the page grew, e.g. when a combo added
       * a line to the order summary. `h-lvh` is the tallest the screen gets,
       * so it also holds still when a phone's address bar hides. Anchored to
       * the top, a wide screen shows the image's top-right leaves; centred,
       * it would show only the plain paper in the middle.
       */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-lvh bg-cover bg-top bg-no-repeat"
        style={{ backgroundImage: "url('/FONDO.webp')" }}
      />
      {/* Decorative logo watermark — layered above FONDO.webp but behind content. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-center bg-no-repeat opacity-15 mix-blend-multiply"
        style={{
          backgroundImage: "url('/LOGOS6.svg')",
          backgroundSize: "min(70vmin, 720px)",
        }}
      />
      {/* Soft cream wash to lift content readability on top of FONDO.webp. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-linear-to-b from-[#f7f1e2]/30 via-transparent to-[#f7f1e2]/40"
      />

      <ChristmasDecoration />

      <div className="relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">{children}</div>
    </div>
  );
}

/** The round logo at the top of each booking page. */
export function BookingPageLogo() {
  return (
    <div className="mx-auto mb-6 flex size-20 items-center justify-center rounded-full bg-[#f0eada] shadow-md ring-1 ring-[#7c6344]/20 sm:size-24">
      <img src="/LOGOS6.svg" alt="Los Sabios" className="size-16 sm:size-20" />
    </div>
  );
}

type Contact = {
  domain: string | null;
  name: string;
  logo: string;
  whatsapp: string;
  slug: string | null;
  address: string;
};
const ReceiptContact = createContext<Contact | null>(null);
const ReceiptLive = createContext(false);
export function useReceiptLive() {
  return useContext(ReceiptLive);
}

export function useReceiptContact() {
  return useContext(ReceiptContact);
}

/** The opaque link resolves the owner. Stay neutral until it loads. */
export function ReceiptPage({
  restaurant,
  refreshing,
  children,
}: {
  restaurant: Contact | null | undefined;
  refreshing: boolean;
  children: ReactNode;
}) {
  // A snapshot is useful while offline, but the order may already be paid
  // or the reservation cancelled. Keep actions locked until the live read.
  const stalled = useReceiptStalled(refreshing && restaurant !== undefined);
  const content = (
    <ReceiptLive.Provider value={!refreshing}>
      {stalled && (
        <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          No pudimos actualizar los datos. Revisá tu conexión y recargá la página.
        </p>
      )}
      {children}
    </ReceiptLive.Provider>
  );
  if (restaurant === null)
    return (
      <>
        <PromoBanner />
        <BookingPageShell>{content}</BookingPageShell>
      </>
    );
  return (
    <ReceiptContact.Provider value={restaurant ?? null}>
      <div className="min-h-dvh bg-stone-50 px-4 py-12">
        <main className="mx-auto max-w-2xl">
          {restaurant && (
            <div className="mb-4 text-center">
              {restaurant.logo && (
                <img
                  src={restaurant.logo}
                  referrerPolicy="no-referrer"
                  alt=""
                  className="mx-auto mb-3 size-20 object-contain"
                />
              )}
              <p className="text-lg font-semibold">{restaurant.name}</p>
              <p className="text-sm text-stone-600">{restaurant.address}</p>
            </div>
          )}
          {content}
        </main>
      </div>
    </ReceiptContact.Provider>
  );
}

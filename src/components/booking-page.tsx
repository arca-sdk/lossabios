import type { ReactNode } from "react";

/** Brand colours of the public booking pages. */
export const brandText = "text-[#5a4830]";
export const brandAccent = "text-[#7c6344]";

/**
 * Backdrop of the public booking pages (/reserva and the cancel link's page):
 * FONDO.webp with the logo as a watermark, and a centred column on top.
 */
export function BookingPageShell({ children }: { children: ReactNode }) {
  return (
    <div
      className="relative min-h-screen w-full scroll-smooth bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/FONDO.webp')" }}
    >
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

      <div className="relative z-10 mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
        {children}
      </div>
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

import { Fragment } from "react";

import { buildWhatsappUrl } from "@/lib/booking";
import { closureNotice, type BookingClosure } from "@/lib/booking-closures";

/**
 * What the booking page says about a closed service, with its WhatsApp
 * inquiry link inline. Shared with the admin, which previews it.
 */
export function ClosureNotice({ closure }: { closure: BookingClosure }) {
  return closureNotice(closure).map((segment, index) => (
    <Fragment key={index}>
      {typeof segment === "string" ? (
        segment
      ) : (
        <a
          href={buildWhatsappUrl(segment.whatsappMessage)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold"
        >
          {segment.label}
        </a>
      )}
    </Fragment>
  ));
}

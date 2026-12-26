import { useEffect, useState, type ReactNode } from "react";

/** The cached HTML stays the same across seasons. The head script reserves
 * the lights' space before paint, even on a slow connection. */
export function ChristmasDecoration() {
  const [decoration, setDecoration] = useState<ReactNode>(null);
  useEffect(() => {
    if (!document.documentElement.hasAttribute("data-christmas")) return;
    let active = true;
    void import("./christmas-effects").then(
      ({ ChristmasEffect }) => {
        if (active) setDecoration(<ChristmasEffect />);
      },
      () => {}, // Optional decoration must never interrupt a booking.
    );
    return () => {
      active = false;
    };
  }, []);
  return <div className="navidad-decoration" aria-hidden="true">{decoration}</div>;
}

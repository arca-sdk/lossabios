import { useEffect, useState } from "react";

/** Convex keeps waiting while disconnected. Offer recovery without stopping
 * the subscription, so a late response can still replace the message. */
export function useReceiptStalled(pending: boolean) {
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (!pending) {
      setStalled(false);
      return;
    }
    const timer = setTimeout(() => setStalled(true), 15_000);
    return () => clearTimeout(timer);
  }, [pending]);
  return pending && stalled;
}

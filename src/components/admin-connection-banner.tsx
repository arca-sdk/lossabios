import { useEffect, useState, useSyncExternalStore } from "react";
import { useConvexAuth, useConvexConnectionState } from "convex/react";
import { WifiOff } from "lucide-react";

function subscribeToNetwork(notify: () => void) {
  window.addEventListener("offline", notify);
  window.addEventListener("online", notify);
  return () => {
    window.removeEventListener("offline", notify);
    window.removeEventListener("online", notify);
  };
}

// Keep scroll targets and Navidad's sticky pickup times below the warning,
// even when the text wraps on a phone.
function measureBanner(node: HTMLDivElement | null) {
  if (!node || typeof ResizeObserver === "undefined") return;
  const style = document.documentElement.style;
  const observer = new ResizeObserver(() => {
    style.setProperty("--admin-banner-height", `${node.offsetHeight}px`);
  });
  observer.observe(node);
  return () => {
    observer.disconnect();
    style.removeProperty("--admin-banner-height");
  };
}

/** Mount only in the browser. Reading Convex's connection starts its socket. */
export function AdminConnectionBanner() {
  const online = useSyncExternalStore(subscribeToNetwork, () => navigator.onLine);
  const { isWebSocketConnected, hasEverConnected, connectionRetries } = useConvexConnectionState();
  const { isLoading, isRefreshing } = useConvexAuth();
  // The socket can open before Clerk lets the live staff queries start.
  const starting = !hasEverConnected || isLoading;
  // Convex resets retries after catching up on the previous subscriptions.
  const connected = !starting && isWebSocketConnected && connectionRetries === 0 && !isRefreshing;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // A phone can report a network loss before the socket notices. Coming
    // back online alone doesn't mean the live lists have caught up.
    if (!online || connected) {
      setVisible(!online);
      return;
    }
    // Don't flash a warning during startup or a short automatic reconnect.
    const timer = setTimeout(() => setVisible(true), starting ? 8000 : 1000);
    return () => clearTimeout(timer);
  }, [online, connected, starting]);

  if (!visible) return null;
  return (
    <div
      ref={measureBanner}
      role="alert"
      className="sticky top-0 z-20 -mx-4 flex items-center justify-center gap-2.5 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
    >
      <WifiOff className="size-5 shrink-0" aria-hidden="true" />
      <p>
        <strong className="font-semibold max-sm:block">Sin conexión.</strong>{" "}
        Los datos pueden estar desactualizados.
      </p>
    </div>
  );
}

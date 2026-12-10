/**
 * Runs `task` once the browser has nothing more urgent to do, and at the
 * latest after `timeoutMs`: for scripts the page works without (Sentry,
 * PostHog), so they never compete with showing it.
 */
export function whenIdle(task: () => void, timeoutMs = 3000): void {
  if ("requestIdleCallback" in window) window.requestIdleCallback(task, { timeout: timeoutMs });
  else setTimeout(task, Math.min(timeoutMs, 1500));
}

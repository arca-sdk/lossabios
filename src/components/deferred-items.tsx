import { Children, useDeferredValue, type ReactNode } from "react";
import { useElementScrollRestoration } from "@tanstack/react-router";

/**
 * Mount the first screen of a long admin form or list before the rest of
 * its controls. Only defer the initial render, never edits or live updates.
 * Back/forward needs the full height to restore a scrolled position.
 */
export function DeferredItems({
  children,
  initial = 0,
}: {
  children: ReactNode;
  initial?: number;
}) {
  const scroll = useElementScrollRestoration({ getElement: () => window });
  const items = Children.toArray(children);
  const ready = useDeferredValue(true, !!scroll?.scrollY || items.length <= initial);
  return ready ? items : items.slice(0, initial);
}

import { lazy, useState, type ComponentType } from "react";

const waiting: (() => Promise<void>)[] = [];

/**
 * A screen whose code is not part of the first download. It is fetched in the
 * quiet moment after the first screen is up (preloadLaterViews), so opening it
 * later waits for nothing. Render it inside a RouteLoadBoundary.
 */
export function laterView<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let ready: ComponentType<P> | undefined;
  const fetchView = async () => (ready = await load());
  const Arriving = lazy(async () => ({ default: await fetchView() }));
  waiting.push(async () => { await fetchView(); });
  return function LaterView(props: P) {
    // One mounted screen keeps one component: changing it would drop its state.
    const [Screen] = useState<ComponentType<P>>(() => ready ?? Arriving);
    return <Screen {...props} />;
  };
}

/** One after another, so a slow phone keeps its line free for what is tapped. */
export async function preloadLaterViews(): Promise<void> {
  for (const fetchView of waiting.splice(0)) {
    try { await fetchView(); } catch { return; }
  }
}

/** Runs once the page is loaded and quiet; never on a saver connection. */
export function preloadLaterViewsWhenQuiet(): void {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return;
  const start = () => { window.setTimeout(() => { void preloadLaterViews(); }, 1_500); };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}

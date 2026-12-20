import { useCallback, useLayoutEffect, useRef } from "react";
import { requestAdminLeave } from "./leave";
import { useAdminBackGesture } from "./gesture";
import { copyReadOnlyPresentation, type AdminFrame } from "./history";

// List/detail tabs that already live inside one read-only URL carry no private
// keys into browser history. Reuse the same structural gesture with local frames.
export function useNestedAdminReadBack(enabled: boolean, key: string, depth: number, close: () => void) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const locateBody = useCallback(() => bodyRef.current, []);
  const pending = useRef(false);
  const frames = useRef(new Map<number, AdminFrame>());
  const restore = useRef<number | null>(null);
  const previous = useCallback(() => enabled && !pending.current ? frames.current.get(depth - 1) ?? null : null, [depth, enabled]);
  const back = useCallback(() => {
    if (depth === 0 || pending.current || !requestAdminLeave()) return false;
    if (enabled) {
      pending.current = true;
      const frame = frames.current.get(depth - 1);
      restore.current = frame?.scroll ?? 0;
      frames.current.delete(depth - 1);
    }
    close();
    return true;
  }, [close, depth, enabled]);
  const forward = () => {
    if (!enabled || pending.current) return;
    const element = locateBody();
    restore.current = 0;
    if (!element) return;
    const previous = copyReadOnlyPresentation(element);
    if (previous) {
      const top = element.getBoundingClientRect().top
        + window.scrollY - (element.closest(".shop-admin")?.querySelector(".shop-admin-top")?.getBoundingClientRect().bottom ?? 0);
      frames.current.set(depth, { scene: previous, scroll: window.scrollY, top });
    }
  };
  useAdminBackGesture({ path: key, active: enabled && depth > 0, locateBody, previous, onBack: back });
  useLayoutEffect(() => {
    pending.current = false;
    const y = restore.current;
    restore.current = null;
    if (y === null) return;
    const id = requestAnimationFrame(() => {
      window.scrollTo(0, y);
      const title = locateBody()?.querySelector<HTMLElement>("h1");
      if (title) {
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [key, locateBody]);
  return { bodyRef, forward, back };
}

import { useEffect } from "react";

const ADMIN_LEAVE = "shop:admin-before-leave";

export function requestAdminLeave(): boolean {
  return window.dispatchEvent(new Event(ADMIN_LEAVE, { cancelable: true }));
}

// Nothing is stored outside this signed-in editor. Browser reload or leaving
// the document uses the platform's own confirmation; SPA paths use one guard.
export function useAdminLeaveGuard(active: boolean, canLeave: () => boolean) {
  useEffect(() => {
    if (!active) return;
    const routeLeave = (event: Event) => { if (!canLeave()) event.preventDefault(); };
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener(ADMIN_LEAVE, routeLeave);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener(ADMIN_LEAVE, routeLeave);
      window.removeEventListener("beforeunload", unload);
    };
  }, [active, canLeave]);
}

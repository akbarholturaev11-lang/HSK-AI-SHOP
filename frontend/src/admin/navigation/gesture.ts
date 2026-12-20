import { useEffect } from "react";
import { type AdminFrame } from "./history";

const control = "button,a,input,textarea,select,label,summary,iframe,img,video,audio,canvas,[role=button],[role=slider],[contenteditable],[data-carousel],[data-nb-ignore],[data-admin-no-swipe],nav";
export function adminGestureTarget(target: EventTarget | null, body: HTMLElement): boolean {
  if (!(target instanceof HTMLElement) || !body.contains(target) || target.closest(control) || String(window.getSelection?.() ?? "").length) return false;
  for (let parent: HTMLElement | null = target; parent && body.contains(parent); parent = parent.parentElement) {
    if (parent.scrollWidth > parent.clientWidth + 4 && ["auto", "scroll"].includes(getComputedStyle(parent).overflowX)) return false;
  }
  return true;
}
export const adminBackThreshold = (width: number, startX: number) => Math.min(56, Math.max(16, width - startX - 7));
export function adminNativeEdge(ua: string, points: number, standalone: boolean): number {
  return !standalone && (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && points > 1)) ? 24 : 0;
}
type Drag = { id: number; x: number; y: number; dx: number; peak: number; speed: number; at: number; claimed: boolean };
type Layer = { root: HTMLDivElement; prior: HTMLDivElement; live: HTMLElement; shade: HTMLDivElement };

export function useAdminBackGesture({ path, active, locateBody, previous, onBack }: {
  path: string;
  active: boolean;
  locateBody: () => HTMLElement | null;
  previous: () => AdminFrame | null;
  onBack: () => boolean;
}) {
  useEffect(() => {
    if (!active) return;
    let drag: Drag | null = null, layer: Layer | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const motion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const clear = () => {
      clearTimeout(timer);
      if (layer) {
        layer.live.classList.remove("shop-admin-swipe-front");
        layer.live.style.removeProperty("--admin-swipe-x");
        layer.live.style.removeProperty("--admin-swipe-duration");
        layer.root.remove();
      }
      layer = null; drag = null;
    };
    function make(prior: AdminFrame, body: HTMLElement) {
      const shell = body.closest(".shop-admin");
      if (!shell) return null;
      const root = document.createElement("div");
      const under = document.createElement("div"), shade = document.createElement("div");
      root.className = "shop-admin-swipe-layer";
      root.dataset.adminSwipeLayer = "";
      root.inert = true;
      root.setAttribute("aria-hidden", "true");
      const geometry = body.getBoundingClientRect();
      root.style.left = `${geometry.left}px`;
      root.style.right = `${Math.max(0, window.innerWidth - geometry.right)}px`;
      const top = shell.querySelector(".shop-admin-top")?.getBoundingClientRect().bottom ?? 0;
      root.style.top = `${top}px`;
      const dock = shell.querySelector(".shop-admin-dock");
      root.style.bottom = `${dock && getComputedStyle(dock).display !== "none" ? window.innerHeight - dock.getBoundingClientRect().top : 0}px`;
      under.className = "shop-admin-swipe-page";
      body.classList.add("shop-admin-swipe-front");
      shade.className = "shop-admin-swipe-shade";
      const before = prior.scene.cloneNode(true) as HTMLElement;
      before.style.marginTop = `${(prior.top ?? 0) - prior.scroll}px`;
      under.append(before, shade);
      root.append(under);
      shell.append(root);
      return { root, prior: under, live: body, shade };
    }
    function paint(dx: number) {
      if (!layer) return;
      const x = Math.min(window.innerWidth, Math.max(0, dx));
      const ratio = x / window.innerWidth;
      layer.live.style.setProperty("--admin-swipe-x", `${x}px`);
      layer.prior.style.transform = `translate3d(${motion() ? 0 : -20 * (1 - ratio)}px,0,0)`;
      layer.shade.style.opacity = String(.23 * (1 - ratio));
    }
    function settle(commit: boolean) {
      if (!layer) return;
      const ms = motion() ? 0 : commit ? 180 : 215;
      layer.live.style.setProperty("--admin-swipe-duration", `${ms}ms`);
      layer.prior.style.transition = `transform ${ms}ms cubic-bezier(.22,.72,.23,1)`;
      layer.shade.style.transition = `opacity ${ms}ms ease`;
      paint(commit ? window.innerWidth : 0);
      timer = setTimeout(() => {
        if (commit && onBack()) timer = setTimeout(clear, 900); // Current route cleanup removes it after popstate.
        else clear();
      }, ms + 15);
    }
    function start(event: TouchEvent) {
      if (event.touches.length !== 1) { drag = null; settle(false); return; }
      if (layer || !window.matchMedia("(max-width: 63.999rem)").matches || document.querySelector("dialog[open]")) return;
      const body = locateBody(), point = event.touches[0];
      if (!body || !point || !previous() || !adminGestureTarget(event.target, body)) return;
      const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
      if (point.clientX < adminNativeEdge(navigator.userAgent, navigator.maxTouchPoints, standalone)) return;
      drag = { id: point.identifier, x: point.clientX, y: point.clientY, dx: 0, peak: 0, speed: 0, at: performance.now(), claimed: false };
    }
    function move(event: TouchEvent) {
      if (!drag) return;
      const point = event.touches[0];
      if (event.touches.length !== 1 || !point || point.identifier !== drag.id) { drag = null; settle(false); return; }
      const dx = point.clientX - drag.x, dy = Math.abs(point.clientY - drag.y), now = performance.now();
      if (!drag.claimed) {
        if (dx < -12 || dy > 12 && dy > Math.abs(dx) * .9) { drag = null; return; }
        if (dx < 12 || dx < dy * 1.25) return;
        const body = locateBody(), prior = previous();
        layer = body && prior ? make(prior, body) : null;
        if (!layer) { drag = null; return; }
        drag.claimed = true;
      }
      if (event.cancelable) event.preventDefault();
      drag.speed = (dx - drag.dx) / Math.max(8, now - drag.at);
      drag.dx = dx; drag.peak = Math.max(drag.peak, dx); drag.at = now;
      paint(dx);
    }
    function end(event: TouchEvent) {
      const d = drag; drag = null;
      if (!d?.claimed || !layer) return;
      const point = [...event.changedTouches].find((touch) => touch.identifier === d.id);
      const dx = point ? point.clientX - d.x : 0;
      const dy = point ? Math.abs(point.clientY - d.y) : Infinity;
      const recent = performance.now() - d.at < 95;
      const reversed = d.peak - dx > 32 || recent && d.speed < -.45;
      const minimum = adminBackThreshold(window.innerWidth, d.x);
      const enough = dx >= minimum || dx >= Math.max(16, minimum * .81) && recent && d.speed > .65;
      settle(!event.touches.length && !reversed && enough && dy <= Math.max(34, dx * .6));
    }
    function cancel() { drag = null; settle(false); }
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", cancel, { passive: true });
    window.addEventListener("resize", clear);
    return () => {
      clear();
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
      window.removeEventListener("resize", clear);
    };
  }, [path, active, locateBody, onBack, previous]);
}

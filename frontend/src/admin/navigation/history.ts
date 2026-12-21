import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { isKnownAdminSectionPath } from "../sections";
import { requestAdminLeave } from "./leave";
import { ownerQrProductId, ownerQueueRecordRef } from "../queue-record";

// The first release slice handles existing read-only workspaces only. Do not
// put editors, permission forms or confirmation ceremonies in this list.
const READ_ONLY_PATHS = new Set(["/admin", "/admin/overview", "/admin/queue", "/admin/payments", "/admin/quotes", "/admin/purchase", "/admin/returns", "/admin/refunds", "/admin/finance", "/admin/demand", "/admin/demand/rules"]);
const PARENT_PATHS = new Set(["/admin", "/admin/overview", "/admin/queue", "/admin/returns", "/admin/finance", "/admin/demand"]);
export function supportsAdminBack(path: string): boolean {
  const section = path.split(/[?#]/, 1)[0]?.replace(/\/$/, "") || "/";
  // Product-card → QR is a read handoff. Editor inputs and private media
  // remain excluded by the structural snapshot and the normal leave guard.
  if (section === "/admin/products" || section === "/admin/product-codes") return Boolean(ownerQrProductId(ownerQueueRecordRef(path)));
  return READ_ONLY_PATHS.has(section);
}
function backsFrom(path: string): boolean {
  const section = path.split(/[?#]/, 1)[0]?.replace(/\/$/, "") ?? path;
  if (section === "/admin/refunds" && !ownerQueueRecordRef(path)) return false;
  return supportsAdminBack(path) && !PARENT_PATHS.has(section);
}
// Structural snapshot only. Never copy customer or finance text, URLs, ids,
// input values, media, receipts, inline styles or events into the prior frame.
// The only surviving characters are exact, fixed operator chrome allowlisted
// below; order refs, quotes, descriptions and amounts become geometry.
const SAFE_FRAME_LABELS = new Set(["Асосий", "Буюртмалар", "Нарх таклифлари", "Харид", "Тўловни текшириш", "Охирги ёзувлар", "Қайтаришлар", "Пул қайтариш", "Орқага", "Шошилинч ишлар", "Нарх ва шартлар", "Банк амали билан солиштириш", "Жўнатмалар", "Карго маълумотномаси", "Йўналиш", "Қутилар", "Ҳужжатлар", "Молия", "LakLak", "Shop", "Ҳисоб ёзувлари", "Қайтариш ҳисоби", "Таҳлил", "Тавсия қоидалари", "Маркетинг", "Материаллар", "Каналлар", "Товар қабул қилиш", "Қораламалар", "Мавжуд товар"]);
const labels = new Set(["MAIN", "DIV", "SECTION", "ARTICLE", "HEADER", "FOOTER", "NAV", "P", "H1", "H2", "H3", "H4", "SPAN", "STRONG", "SMALL", "TIME", "UL", "OL", "LI", "DL", "DT", "DD", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "HR"]);
export function copyReadOnlyPresentation(container: HTMLElement): HTMLElement | null {
  const document = container.ownerDocument;
  let count = 0;
  function clone(node: Node): Node | null {
    if (++count > 1800) return null;
    if (node.nodeType === 3) {
      const text = node.textContent?.trim();
      if (!text) return null;
      if (SAFE_FRAME_LABELS.has(text)) return document.createTextNode(text);
      const block = document.createElement("span");
      block.className = "shop-admin-swipe-placeholder";
      return block;
    }
    if (!(node instanceof HTMLElement)) return null;
    if (node.closest("[hidden], [data-admin-no-snapshot], [aria-modal=true], [contenteditable], [data-private-evidence]")) return null;
    const tag = node.tagName;
    if (!labels.has(tag) && tag !== "A" && tag !== "BUTTON" && tag !== "INPUT") return null;
    const out = document.createElement(labels.has(tag) ? tag.toLowerCase() : "span");
    out.className = node.className;
    if (tag === "INPUT") {
      // Queue search geometry only; the current live filter remains in React.
      if (node instanceof HTMLInputElement && node.type === "search") out.classList.add("inline-block", "border", "border-divider");
      else return null;
    }
    for (const child of node.childNodes) {
      const next = clone(child);
      if (next) out.appendChild(next);
      if (count > 1800) return null;
    }
    return out;
  }
  const scene = clone(container);
  return scene instanceof HTMLElement ? scene : null;
}

type Entry = { serial: number; back: number | null; path: string };
type Stamp = { shopAdminScope: string; serial: number };
export type AdminFrame = { scene: HTMLElement; scroll: number; top?: number };

export function useAdminHistory(initialPath: string, locateBody: () => HTMLElement | null) {
  const [view, setView] = useState<Entry>({ serial: 0, back: null, path: initialPath });
  const current = useRef(view);
  const scope = useRef<string | null>(null);
  const next = useRef(0);
  const expiration = useRef(0);
  const entries = useRef(new Map<number, Entry>());
  const frames = useRef(new Map<number, AdminFrame>());
  const lastScroll = useRef<number | null>(null);
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef(false);
  const mountedSession = useRef(false);
  const expiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    entries.current.clear();
    frames.current.clear();
    if (backTimer.current !== null) clearTimeout(backTimer.current);
    backTimer.current = null;
    pending.current = false;
  }, []);

  const remember = useCallback(() => {
    const now = current.current;
    if (!supportsAdminBack(now.path) || !scope.current || expiration.current <= Date.now()) return;
    const element = locateBody();
    if (!element) return;
    const scene = copyReadOnlyPresentation(element);
    if (!scene) return;
    frames.current.delete(now.serial);
    frames.current.set(now.serial, { scene, scroll: Math.max(0, window.scrollY) });
    // Same mounted owner view only. No storage, persisted payload or API responses.
    while (frames.current.size > 8) {
      const oldest = frames.current.keys().next().value;
      if (oldest === undefined) break;
      frames.current.delete(oldest);
      entries.current.delete(oldest);
    }
  }, [locateBody]);

  const put = useCallback((entry: Entry, push: boolean) => {
    if (scope.current) {
      const stamp: Stamp = { shopAdminScope: scope.current, serial: entry.serial };
      if (push) window.history.pushState(stamp, "", entry.path);
      else window.history.replaceState(stamp, "", entry.path);
      entries.current.set(entry.serial, entry);
    } else window.history.replaceState(null, "", entry.path);
    current.current = entry;
    lastScroll.current = null;
    setView(entry);
  }, []);

  const setAuthorization = useCallback((expires: string | null) => {
    if (expiryTimer.current !== null) clearTimeout(expiryTimer.current);
    expiryTimer.current = null;
    expiration.current = expires === null ? 0 : Date.parse(expires);
    if (!Number.isFinite(expiration.current) || expiration.current <= Date.now()) {
      if (mountedSession.current) {
        mountedSession.current = false;
        scope.current = null;
        clear();
        put({ ...current.current, back: null }, false);
      }
      return;
    }
    const expiresAt = expiration.current;
    expiryTimer.current = setTimeout(() => {
      if (expiration.current === expiresAt && expiresAt <= Date.now()) {
        clear();
        window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      }
    }, Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now())));
    if (!mountedSession.current) {
      mountedSession.current = true;
      scope.current = window.crypto.randomUUID();
      if (isKnownAdminSectionPath(current.current.path)) put({ ...current.current, back: null }, false);
    }
  }, [clear, put]);

  const navigate = useCallback((p: string) => {
    if (!p.startsWith("/") || p.startsWith("//") || !isKnownAdminSectionPath(p) || p.includes("#")) return;
    if (p === current.current.path || !requestAdminLeave()) return;
    const canPush = Boolean(scope.current && expiration.current > Date.now() && supportsAdminBack(current.current.path) && supportsAdminBack(p));
    if (canPush) remember();
    const item = { serial: ++next.current, back: canPush ? current.current.serial : null, path: p };
    if (!canPush) clear();
    put(item, canPush);
    window.scrollTo(0, 0);
  }, [clear, put, remember]);

  const previousFrame = useCallback(() => {
    const entry = current.current;
    if (!backsFrom(entry.path) || entry.back === null || pending.current || expiration.current <= Date.now()) return null;
    return frames.current.get(entry.back) ?? null;
  }, []);

  const back = useCallback(() => {
    const entry = current.current;
    if (entry.back === null || pending.current || !scope.current || expiration.current <= Date.now() ||
        !entries.current.has(entry.back)) return false;
    pending.current = true;
    remember();
    window.history.back();
    // A browser can reject navigation (for example if host history was taken
    // over); release the gesture guard, never issue a second back.
    backTimer.current = setTimeout(() => { pending.current = false; }, 800);
    return true;
  }, [remember]);

  useEffect(() => {
    const originalScrollMode = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    const onPop = (event: PopStateEvent) => {
      const actual = window.location.pathname + window.location.search;
      const here = current.current;
      // Capture before the storefront router reacts. PopStateEvent cannot be
      // canceled, so restore this exact private URL if its own editor says stay.
      if (actual !== here.path && !requestAdminLeave()) {
        event.stopImmediatePropagation();
        const stamp = scope.current ? { shopAdminScope: scope.current, serial: here.serial } satisfies Stamp : null;
        window.history.pushState(stamp, "", here.path);
        return;
      }
      if (!isKnownAdminSectionPath(actual)) return;
      if (backTimer.current !== null) clearTimeout(backTimer.current);
      backTimer.current = null;
      pending.current = false;
      const stamp = event.state as Partial<Stamp> | null;
      const saved = stamp?.shopAdminScope === scope.current && typeof stamp.serial === "number" ? entries.current.get(stamp.serial) : undefined;
      remember();
      const entry = saved?.path === actual ? saved : { serial: ++next.current, back: null, path: actual };
      lastScroll.current = saved ? frames.current.get(saved.serial)?.scroll ?? 0 : 0;
      current.current = entry;
      setView(entry);
    };
    window.addEventListener("popstate", onPop, true);
    return () => {
      window.removeEventListener("popstate", onPop, true);
      window.history.scrollRestoration = originalScrollMode;
      if (backTimer.current !== null) clearTimeout(backTimer.current);
      if (expiryTimer.current !== null) clearTimeout(expiryTimer.current);
    };
  }, [remember]);

  useLayoutEffect(() => {
    const y = lastScroll.current;
    if (y === null) return;
    lastScroll.current = null;
    let id = 0, passes = 0;
    const start = performance.now();
    function apply() {
      if (y === null) return;
      const max = (document.scrollingElement?.scrollHeight ?? 0) - window.innerHeight;
      if (Math.abs(window.scrollY - Math.min(y, Math.max(0, max))) > 1) window.scrollTo(0, y);
      if (passes === 0) {
        const title = locateBody()?.querySelector<HTMLElement>("h1");
        if (title) {
          title.setAttribute("tabindex", "-1");
          title.focus({ preventScroll: true });
        }
      }
      if (performance.now() - start < 900 && (passes++ < 2 || max + 1 < y)) id = requestAnimationFrame(apply);
    }
    const stop = () => cancelAnimationFrame(id);
    id = requestAnimationFrame(apply);
    window.addEventListener("touchstart", stop, { passive: true, once: true });
    window.addEventListener("wheel", stop, { passive: true, once: true });
    return () => {
      stop();
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("wheel", stop);
    };
  }, [view.serial, locateBody]);

  return { view, navigate, setAuthorization, previousFrame, back,
    canGoBack: view.back !== null && backsFrom(view.path) };
}

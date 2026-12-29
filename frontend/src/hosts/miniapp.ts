// Telegram supplies signed initData in the WebApp object or tgWebAppData
// launch fragment. The server validates it; no initDataUnsafe or client
// identity is ever read. Proof is kept only in memory for a single POST.
const PENDING = "hsk-shop-miniapp-unverified";
type MiniAppWindow = Window & { Telegram?: { WebApp?: { initData?: string } } };
export type MiniAppLaunch = { kind: "browser" } | { kind: "miniapp"; proof: string | null };
export type MiniAppResult = { ok: true; destination: string; authenticated: boolean } | { ok: false; reason: "owner_conflict" | "unavailable" };
type Fetcher = typeof fetch;

function pending(host: Pick<Window, "sessionStorage">): boolean {
  try { return host.sessionStorage.getItem(PENDING) === "1"; } catch { return false; }
}
function markPending(host: Pick<Window, "sessionStorage">): boolean {
  try { host.sessionStorage.setItem(PENDING, "1"); return host.sessionStorage.getItem(PENDING) === "1"; } catch { return false; }
}
export function clearMiniAppPending(host: Pick<Window, "sessionStorage">): void {
  try { host.sessionStorage.removeItem(PENDING); } catch { /* Storage can be blocked. */ }
}
function stripLaunchFragment(host: Pick<Window,"location"|"history">): void {
  const fragment = new URLSearchParams(host.location.hash.slice(1));
  if (!fragment.has("tgWebAppData")) return;
  fragment.delete("tgWebAppData");
  const remaining = fragment.toString();
  host.history.replaceState(host.history.state, "", host.location.pathname + host.location.search + (remaining ? "#" + remaining : ""));
}
export function prepareMiniAppLaunch(host: MiniAppWindow): MiniAppLaunch {
  if (/^\/(?:ru\/)?admin(?:\/|$)/.test(host.location.pathname)) return { kind: "browser" };
  const fragment = new URLSearchParams(host.location.hash.slice(1));
  const raw = host.Telegram?.WebApp?.initData;
  const supplied = fragment.getAll("tgWebAppData");
  const hasProof = (typeof raw === "string" && raw.length > 0) || supplied.length > 0;
  if (!hasProof) return pending(host) ? { kind: "miniapp", proof: null } : { kind: "browser" };
  // An unverified launch must not mount the previous cookie's private UI on
  // reload. Remove signed data from the current URL only after installing a
  // non-secret pending marker. Storage-disabled hosts retain the original
  // launch fragment until success, so a refresh still goes through replay
  // validation instead of mounting a stale private session.
  if (markPending(host)) stripLaunchFragment(host);
  const proof = typeof raw === "string" && raw.length > 0 ? raw : supplied[0];
  if (supplied.length > 1 || (raw && supplied[0] && raw !== supplied[0]) ||
      typeof proof !== "string" || proof.length === 0 || proof.length > 8192) return { kind: "miniapp", proof: null };
  return { kind: "miniapp", proof };
}
function safeDestination(path: unknown, russian: boolean): string | null {
  if (typeof path !== "string" || !(/^(?:\/|\/order|\/orders|\/notifications|\/favorites|\/p\/[a-z0-9][a-z0-9-]{0,120})$/.test(path))) return null;
  return russian ? "/ru" + (path === "/" ? "" : path) : path;
}
export async function launchMiniApp(proof: string | null, russian: boolean, fetcher: Fetcher = fetch): Promise<MiniAppResult> {
  if (!proof || proof.length > 8192) return { ok: false, reason: "unavailable" };
  try {
    const response = await fetcher("/api/v1/auth/miniapp/launch", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" },
      // The server also enforces its own signed-out suppression cookie.
      body: JSON.stringify({ init_data: proof }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 409) return { ok: false, reason: "owner_conflict" };
    if (!response.ok) return { ok: false, reason: "unavailable" };
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || !("authenticated" in data) || typeof data.authenticated !== "boolean" ||
        !("destination" in data)) return { ok: false, reason: "unavailable" };
    const destination = safeDestination(data.destination, russian);
    return destination === null ? { ok: false, reason: "unavailable" } : { ok: true, destination, authenticated: data.authenticated };
  } catch { return { ok: false, reason: "unavailable" }; }
}
// A button in the bot names its page in the address itself; without a start
// parameter the server answers with the front page, and the buyer stays there.
const NAMED_PAGE = /^(?:\/ru)?\/(?:orders|notifications|support|settings)$/;
export function finishMiniAppLaunch(host: MiniAppWindow, destination: string): void {
  clearMiniAppPending(host);
  stripLaunchFragment(host);
  const { pathname, search } = host.location;
  const named = (destination === "/" || destination === "/ru") && NAMED_PAGE.test(pathname);
  host.history.replaceState(null, "", named ? pathname + search : destination);
}

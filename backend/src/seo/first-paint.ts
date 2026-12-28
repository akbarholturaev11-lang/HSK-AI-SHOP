// What a buyer sees before the Shop's script arrives (owner, 2026-12-28): the
// shape of the page instead of a white screen. It is part of the page itself,
// so it needs no script, no stylesheet and no second request; React replaces
// it with the real screen. The first photos are already in it. Sizes follow HomeView, ProductRouteState and the
// account frame, so nothing jumps. Only the approved colour tokens.
import { escapeHtml, isPrivatePath } from "./config";

const STYLE = `
body{margin:0}
.fp{min-height:100vh;min-height:100dvh;background:#fff;color:#211d17;font-family:Inter,"Noto Sans SC",system-ui,sans-serif;line-height:1.25}
.fp *{box-sizing:border-box}
.fp i{display:block;border-radius:8px;background:#eae0cc;opacity:.5}
.fp-w{max-width:1200px;margin:0 auto;padding:0 16px}
.fp-h{display:flex;align-items:center;justify-content:space-between;height:64px;padding:8px 24px 0 16px;margin-top:env(safe-area-inset-top)}
.fp-b{display:flex;align-items:center;gap:8px;font-size:24px;font-weight:800;white-space:nowrap}
.fp-b img{width:28px;height:28px;border-radius:8px;background:#b23530}
.fp-b b{font-weight:800;color:#b23530}
.fp-r{display:flex;gap:16px}
.fp-g{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:20px}
.fp-c{padding-bottom:14px}.fp-c i,.fp-c .fp-i{margin-top:8px}.fp-c .fp-i:first-child{margin-top:0}
.fp-i{position:relative;overflow:hidden;aspect-ratio:1;border-radius:12px}.fp-i i{height:100%;margin:0!important;border-radius:0}.fp-i img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.fp-n{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:space-around;height:calc(60px + env(safe-area-inset-bottom));padding-top:12px;border-top:1px solid #eae0cc;background:#fff}
.fp-t{position:absolute;width:1px;height:1px;overflow:hidden;color:transparent}
.fp-d,.fp-t2{display:none}
.fp-p i{margin-top:16px}
.fp-a{background:#0b1424}.fp-a i{background:#24334c}
@media (min-width:640px){.fp-w{padding:0 24px}.fp-g{grid-template-columns:repeat(3,1fr)}}
@media (min-width:1024px){.fp-w{padding:0 32px}.fp-g{grid-template-columns:repeat(4,1fr);gap:18px;margin-top:80px}.fp-g .fp-c{padding:20px 20px 14px;border:1px solid #eae0cc;border-radius:16px}.fp-t2{display:block;height:110px;padding-top:24px}.fp-h,.fp-n{display:none}.fp-d{display:flex;height:81px;align-items:center;border-bottom:1px solid #eae0cc}.fp-d .fp-b{font-size:16px;font-weight:600}.fp-p{display:grid;grid-template-columns:1fr 1fr;gap:20px}}
@media (prefers-reduced-motion:no-preference){.fp i{animation:fp 2s cubic-bezier(.4,0,.6,1) infinite}@keyframes fp{50%{opacity:.85}}}
`.replaceAll("\n", "");

/** One place for each of the first goods; null where a photo is not known. */
type Photos = readonly (string | null)[];

const block = (width: string, height: string, radius = "8px") => `<i style="width:${width};height:${height};border-radius:${radius}"></i>`;
const logo = '<img src="/icons/hsk-ai-logo.svg" alt="" width="28" height="28">';
const desktopBar = `<div class="fp-d"><div class="fp-w" style="width:100%"><div class="fp-b">${logo}<span>HSK AI SHOP</span></div></div></div>`;
const tabs = `<div class="fp-n">${block("32px", "32px").repeat(3)}</div>`;
const photo = (url: string | null, radius = "12px") =>
  `<div class="fp-i" style="border-radius:${radius}"><i></i>${url === null ? "" : `<img src="${escapeHtml(url)}" alt="">`}</div>`;
const card = (url: string | null) => `<div class="fp-c">${photo(url)}${block("80px", "20px")}${block("100%", "16px")}${block("112px", "14px")}</div>`;

const home = (photos: Photos) => `${desktopBar}
<div class="fp-h"><div class="fp-b">${logo}<span>HSK AI <b>SHOP</b></span></div><div class="fp-r">${block("36px", "24px")}${block("24px", "24px")}</div></div>
<div class="fp-w" style="padding-top:8px"><div class="fp-t2">${block("600px", "40px")}</div>${block("100%", "48px", "12px")}
<div style="display:flex;gap:6px;margin-top:16px;overflow:hidden">${["38px", "72px", "100px", "60px", "70px"].map((width) => block(width, "36px", "18px")).join("")}</div>
<div class="fp-g">${photos.map(card).join("")}</div></div>${tabs}`;

const product = (photos: Photos) => `${desktopBar}
<div class="fp-h">${block("24px", "24px")}<div class="fp-r">${block("24px", "24px")}${block("24px", "24px")}</div></div>
<div class="fp-w fp-p"><div style="width:100%;max-width:560px;margin:0 auto">${photo(photos[0] ?? null, "16px")}</div>
<div>${block("96px", "28px")}${block("66%", "24px")}${block("75%", "20px")}${block("100%", "56px")}</div></div>`;

const list = `${desktopBar}
<div class="fp-h">${block("160px", "28px")}</div>
<div class="fp-w fp-c" style="padding-top:12px">${block("100%", "56px", "12px").repeat(3)}</div>${tabs}`;

const owner = `<div class="fp-w" style="max-width:560px;padding-top:112px">${block("160px", "28px")}<br>${block("75%", "20px")}<br>${block("144px", "48px", "12px")}</div>`;

// iPhone Safari draws nothing before the script unless the page already holds
// some 200 characters (WebKit's "visually non-empty" rule; checked on iOS 26.4,
// 2026-12-28). These dots are that text: unseen, unread and meaningless.
const DRAW_NOW = `<div class="fp-t">${"·".repeat(260)}</div>`;

/** The waiting picture for a page, by its path without the language part. */
export function firstPaint(basePath: string, found: boolean, photos: Photos = [null, null]): string {
  const isOwner = basePath === "/admin" || basePath.startsWith("/admin/");
  const body = isOwner ? owner
    : found && basePath.startsWith("/p/") ? product(photos)
      : isPrivatePath(basePath) || ["/order", "/support"].includes(basePath) ? list : home(photos);
  return `<style>${STYLE}</style><div class="fp${isOwner ? " fp-a" : ""}" aria-hidden="true" data-first-paint>${DRAW_NOW}${body.replaceAll("\n", "")}</div>`;
}

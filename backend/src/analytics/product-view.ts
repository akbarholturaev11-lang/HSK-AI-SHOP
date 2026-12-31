// Verified storefront product-view writer (privacy-safe, zero-PII, non-blocking).
//
// Records deduplicated daily non-bot product detail views into existing
// `analytics_canonical_events` (`event_kind = 'product_view'`, `dedupe_scope = 'source'`)
// using a daily one-way SHA-256 hash so raw IP/UA never enters D1.
import { prefixedHexId } from "../lib/ids";

export const VERIFIED_PRODUCT_VIEW_PREFIX = "product-view:";

const BOT_OR_AUTOMATION_UA =
  /(?:bot|crawler|spider)\b|\b(?:slurp|bingpreview|facebookexternalhit|whatsapp|curl|wget|python-requests|go-http-client|headlesschrome|lighthouse|pagespeed|uptimerobot|pingdom)\b/i;

const PREFETCH_RE = /\b(?:prefetch|prerender)\b/i;

export function isBotOrPrefetch(headers: Pick<Headers, "get">): boolean {
  const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""}`;
  if (PREFETCH_RE.test(purpose)) return true;
  const ua = (headers.get("user-agent") ?? "").trim();
  if (ua.length === 0) return true;
  return BOT_OR_AUTOMATION_UA.test(ua);
}

export function productViewVisitorSeed(headers: Pick<Headers, "get">): string {
  const ip =
    headers.get("cf-connecting-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "anon";
  const ua = (headers.get("user-agent") ?? "").trim().slice(0, 120);
  const lang = (headers.get("accept-language") ?? "").trim().slice(0, 32);
  return `${ip}|${ua}|${lang}`;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function recordProductView(
  db: D1Database,
  input: {
    readonly productId: string;
    readonly surface: "web" | "telegram_miniapp" | "parent_app";
    readonly visitorSeed: string;
    readonly now?: Date;
  },
): Promise<"recorded" | "duplicate"> {
  const observedAt = (input.now ?? new Date()).toISOString();
  const day = observedAt.slice(0, 10);
  const hash = (
    await sha256Hex(`${VERIFIED_PRODUCT_VIEW_PREFIX}${input.productId}|${input.surface}|${day}|${input.visitorSeed}`)
  ).slice(0, 24);
  const dedupeKey = `${VERIFIED_PRODUCT_VIEW_PREFIX}${input.productId}:${input.surface}:${day}:${hash}`;
  const id = prefixedHexId("aev", 10);

  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO analytics_canonical_events (
        id, event_kind, cohort_domain, surface, direction, dedupe_scope, dedupe_key, product_id, observed_at
      ) VALUES (?, 'product_view', 'shop_commerce', ?, 'unknown', 'source', ?, ?, ?)`,
    )
    .bind(id, input.surface, dedupeKey, input.productId, observedAt)
    .run();

  return res.meta.changes === 1 ? "recorded" : "duplicate";
}

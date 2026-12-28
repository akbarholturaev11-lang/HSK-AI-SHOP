// The signed catalog snapshot the Shop sends to HSK AI (PLAN S12.04d, S12.04g,
// S14.02a, S14.03a).
//
//   - One request to one address, with its own Ed25519 key. HSK AI never calls
//     the Shop, and the Shop reads nothing about learners.
//   - Only public facts of published educational products leave: names, the
//     seller's own product page, learning tags, whether a channel sells now,
//     the approved video and, while it is on sale, the public price and the
//     approved photo (owner, 2026-12-28). Never a cost, supplier, stock count
//     or customer.
//   - A buyer goes straight to the seller (owner, 2026-12-28): the address of a
//     LakLak offer is its page at LakLak, that of a China preorder its page in
//     the Shop. HSK AI puts no button on an address of the other seller.
//   - HSK AI refuses a whole snapshot for one wrong field, so everything is
//     cut to its limits here before signing.
//   - Off by default: the parent.snapshot flag and both settings are needed.
//   - One try per turn and one turn per hour. A failure waits for the next
//     turn and never reaches the storefront or an order.
import type { ParentSnapshotOutcome } from "@hsk-ai-shop/shared";
import { MAX_LEARNING_TAGS, videoLanguageSchema } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { enabledChannels, isDirectLaklakProductUrl, projectSku, type LaklakLinkPolicy, type OfferRow, type PublicOffer } from "../catalog/offers";
import { PUBLIC_SKU_MEDIA_PREDICATE } from "../media";
import { learningTags, PUBLIC_VIDEO_PREDICATE } from "../media/video";
import { runUpdate } from "../operations";
import { readSnapshotState } from "./state";

export const SNAPSHOT_PATH = "/api/shop/p7/catalog-snapshot";
export const MAX_TOKEN_CHARS = 262_144;
export const MAX_SNAPSHOT_OFFERS = 500;
const MAX_TITLE = 120;
const TOKEN_SECONDS = 600;
const SEND_TIMEOUT_MS = 10_000;
// A little under the hour, so an hourly turn that starts early is not skipped.
const MIN_INTERVAL_MS = 55 * 60 * 1000;

export interface ParentSnapshotSettings {
  parentOrigin: string;
  // Ed25519 private key seed, 32 bytes. Never logged, stored or returned.
  signingKey: Uint8Array;
}

export interface SnapshotOffer {
  ref: string;
  source: "laklak" | "china_preorder";
  available: boolean;
  url: string;
  tags: string[];
  titles: { tj: string; ru: string };
  video?: { url: string; duration_seconds: number; languages: string[] };
  // Of the variant the address leads to; both only while it is on sale.
  photo_url?: string;
  price_tjs_minor?: number;
}

export interface SnapshotCatalogOptions {
  shopOrigin: string;
  flags: Readonly<Record<string, boolean>>;
  laklakLinks?: LaklakLinkPolicy | undefined;
  now: Date;
}

// Counted in characters, as the receiver counts them.
function shortTitle(title: string): string {
  const chars = Array.from(title.trim());
  return chars.length <= MAX_TITLE ? chars.join("") : `${chars.slice(0, MAX_TITLE - 1).join("").trimEnd()}…`;
}

type CatalogRow = OfferRow & {
  product_id: string; slug: string; title_tj: string; title_ru: string; tags: string;
  video_id: string | null; duration_seconds: number | null; languages: string | null; photo_id: string | null;
  new_orders_paused: number;
};

// Most useful first, so a cut at the size limit drops what HSK AI needs least:
// it uses only a product with a learning tag, and only while it is on sale.
const usefulness = (o: SnapshotOffer) =>
  (o.tags.length > 0 ? 4 : 0) + (o.available ? 2 : 0) + (o.video !== undefined ? 1 : 0);

// The page where this offer is sold now, or null when nobody can buy it there:
// a LakLak listing without LakLak's own product page counts as not on sale.
function sellerPage(offer: PublicOffer, shopPage: string): string | null {
  if (offer.action?.kind === "link_out") return isDirectLaklakProductUrl(offer.action.url) ? offer.action.url : null;
  return offer.action === null ? null : shopPage;
}

// What a buyer sees of the variant on sale: its address, price and photo.
function onSale(offer: PublicOffer, url: string, photoId: string | null, shopOrigin: string): Pick<SnapshotOffer, "available" | "url" | "photo_url" | "price_tjs_minor"> {
  return {
    available: true, url,
    ...(photoId === null ? {} : { photo_url: `${shopOrigin}/api/v1/catalog/media/${photoId}.webp` }),
    ...(offer.price_tjs_minor === null ? {} : { price_tjs_minor: offer.price_tjs_minor }),
  };
}

export async function snapshotOffers(db: D1Database, options: SnapshotCatalogOptions): Promise<SnapshotOffer[]> {
  const channels = enabledChannels(options.flags, "parent");
  if (channels.size === 0) return [];
  const { results } = await db.prepare(`
    SELECT o.id, o.sku_id, o.channel, o.status, o.price_tjs_minor, o.availability_state, o.available_qty,
           o.observed_at, o.expires_at, o.eta_min_days, o.eta_max_days, o.destination_ref,
           p.id AS product_id, p.slug, p.title_tj, p.title_ru, p.tags,
           v.id AS video_id, v.duration_seconds, v.languages,
           (SELECT id FROM sku_media WHERE sku_id = s.id AND ${PUBLIC_SKU_MEDIA_PREDICATE} ORDER BY sort_order, id LIMIT 1) AS photo_id,
           EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'new_orders' AND active = 1) AS new_orders_paused
    FROM products p
    JOIN skus s ON s.product_id = p.id AND s.status = 'ACTIVE'
    JOIN offers o ON o.sku_id = s.id AND o.status = 'PUBLISHED'
    LEFT JOIN (SELECT * FROM product_videos WHERE ${PUBLIC_VIDEO_PREDICATE}) v ON v.product_id = p.id
    WHERE p.status = 'PUBLISHED' AND p.scope = 'educational'
    ORDER BY p.id, s.id, o.id
  `).all<CatalogRow>();
  const now = options.now.toISOString();
  const bySku = new Map<string, CatalogRow[]>();
  for (const row of results) bySku.set(row.sku_id, [...(bySku.get(row.sku_id) ?? []), row]);

  // One entry per product and channel, whatever the number of variants.
  const offers = new Map<string, SnapshotOffer>();
  for (const rows of bySku.values()) {
    const p = rows[0];
    if (p === undefined) continue;
    for (const offer of projectSku(rows, channels, p.new_orders_paused === 1, now, options.laklakLinks).offers) {
      const source = offer.channel === "china" ? "china_preorder" : "laklak";
      const key = `${p.product_id}:${source}`;
      const shopPage = `${options.shopOrigin}/p/${p.slug}`;
      const url = sellerPage(offer, shopPage);
      const known = offers.get(key);
      if (known !== undefined) {
        // The address is that of a variant on sale, not of one that is sold out.
        if (!known.available && url !== null) Object.assign(known, onSale(offer, url, p.photo_id, options.shopOrigin));
        continue;
      }
      offers.set(key, {
        ref: p.product_id,
        source,
        ...(url === null ? { available: false, url: shopPage } : onSale(offer, url, p.photo_id, options.shopOrigin)),
        tags: learningTags(JSON.parse(p.tags) as string[]).slice(0, MAX_LEARNING_TAGS),
        titles: { tj: shortTitle(p.title_tj), ru: shortTitle(p.title_ru) },
        ...(p.video_id === null || p.duration_seconds === null || p.languages === null ? {} : {
          video: {
            url: `${options.shopOrigin}/api/v1/catalog/video/${p.video_id}.mp4`,
            duration_seconds: p.duration_seconds,
            languages: videoLanguageSchema.array().parse(JSON.parse(p.languages)),
          },
        }),
      });
    }
  }
  return [...offers.values()].sort((a, b) => usefulness(b) - usefulness(a));
}

// ------------------------------------------------------------------ token

const encoder = new TextEncoder();

function b64u(bytes: Uint8Array): string {
  let raw = "";
  // In pieces: one call with a large catalog overflows the stack.
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
const part = (value: unknown) => b64u(encoder.encode(JSON.stringify(value)));
const HEADER = part({ alg: "EdDSA", typ: "hskai-p7+jwt" });
// Two dots and a 64-byte signature.
const MAX_CLAIM_BYTES = Math.floor(((MAX_TOKEN_CHARS - HEADER.length - 2 - 86) * 3) / 4);

export interface SnapshotClaims {
  iss: string;
  aud: string;
  purpose: "catalog_snapshot";
  jti: string;
  iat: number;
  exp: number;
  revision: string;
  generated_at: number;
  offers: SnapshotOffer[];
}

export function snapshotClaims(offers: readonly SnapshotOffer[], shopOrigin: string, parentOrigin: string, now: Date): SnapshotClaims {
  const at = Math.floor(now.getTime() / 1000);
  const claims: SnapshotClaims = {
    iss: shopOrigin, aud: parentOrigin, purpose: "catalog_snapshot", jti: crypto.randomUUID(),
    iat: at, exp: at + TOKEN_SECONDS, revision: `s${at}`, generated_at: at, offers: [],
  };
  let room = MAX_CLAIM_BYTES - encoder.encode(JSON.stringify(claims)).length;
  for (const offer of offers) {
    if (claims.offers.length === MAX_SNAPSHOT_OFFERS) break;
    room -= encoder.encode(JSON.stringify(offer)).length + 1;
    if (room < 0) break;
    claims.offers.push(offer);
  }
  return claims;
}

// WebCrypto takes an Ed25519 private key only inside its PKCS#8 envelope.
const PKCS8_ED25519 = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

export async function signSnapshot(signingKey: Uint8Array, claims: SnapshotClaims): Promise<string> {
  const key = await crypto.subtle.importKey("pkcs8", new Uint8Array([...PKCS8_ED25519, ...signingKey]), { name: "Ed25519" }, false, ["sign"]);
  const head = `${HEADER}.${part(claims)}`;
  return `${head}.${b64u(new Uint8Array(await crypto.subtle.sign("Ed25519", key, encoder.encode(head))))}`;
}

// ------------------------------------------------------------------ send

async function send(settings: ParentSnapshotSettings, token: string, fetcher: typeof fetch): Promise<ParentSnapshotOutcome> {
  try {
    const response = await fetcher(`${settings.parentOrigin}${SNAPSHOT_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ snapshot: token }),
      redirect: "manual",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (response.status === 200) {
      const body = await response.json().catch(() => null) as { ok?: unknown; status?: unknown } | null;
      // Another page at this address is not an acceptance.
      return body?.ok === true && (body.status === "stored" || body.status === "unchanged") ? "accepted" : "unavailable";
    }
    await response.body?.cancel();
    switch (response.status) {
      case 409: return "stale";
      case 410: return "expired";
      case 400: case 413: case 415: case 422: return "rejected";
      default: return "unavailable";
    }
  } catch {
    // No answer in time, or no connection. The error may name the request, so it is not logged.
    return "unavailable";
  }
}

export type SnapshotTurn = { outcome: ParentSnapshotOutcome; offers: number } | "off" | "too_soon";

// One turn of the schedule. Sends nothing while the switch is off or a setting
// is missing or damaged.
export async function sendParentSnapshot(
  db: D1Database,
  settings: ParentSnapshotSettings | null,
  options: SnapshotCatalogOptions & { fetch?: typeof fetch },
): Promise<SnapshotTurn> {
  if (settings === null) return "off";
  const { now } = options;
  const state = await readSnapshotState(db);
  if (state.attempted_at !== null && now.getTime() - Date.parse(state.attempted_at) < MIN_INTERVAL_MS) return "too_soon";
  const claims = snapshotClaims(await snapshotOffers(db, options), options.shopOrigin, settings.parentOrigin, now);
  const outcome = await send(settings, await signSnapshot(settings.signingKey, claims), options.fetch ?? fetch);
  const attempted = now.toISOString();
  await runUpdate(db, {
    table: "parent_snapshot_state", id: "catalog", expectedRevision: state.revision,
    operation: {
      key: `parent_snapshot_${claims.jti}`, actor: "service:parent_snapshot", action: "parent.send_snapshot",
      payloadHash: await digestToken(JSON.stringify(["parent.send_snapshot", claims.revision, outcome])),
    },
    credentialId: null,
    set: {
      attempted_at: attempted, outcome, offers: claims.offers.length,
      ...(outcome === "accepted" ? { accepted_at: attempted } : {}),
    },
    resourceType: "catalog",
    audit: { outcome, offers: claims.offers.length },
  });
  return { outcome, offers: claims.offers.length };
}

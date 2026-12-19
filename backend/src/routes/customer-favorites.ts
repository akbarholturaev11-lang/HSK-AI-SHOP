// C12: bounded own read and explicit desired-state gestures only. Never use listFavorites' unverified price hint.
import { Hono } from "hono";
import { assertCustomerCanStartNewActivity, canAccessRestrictedService } from "../account/deletion";
import { enabledChannels, projectSku, type PublicOffer } from "../catalog/offers";
import { removeFavorite, saveFavorite } from "../profile/favorites";
import { fail, sameOriginWrite, type AppContext, type AppEnv } from "../http";

type OfferRow = Parameters<typeof projectSku>[0][number];
type FreshOffer = { offer: PublicOffer; skuId: string; validForMs: number };
type SavedRow = {
  favorite_id: string; product_id: string; slug: string; title_tj: string; title_ru: string;
  publishable: number;
};
type OfferWithProduct = OfferRow & { product_id: string };
type Media = { id: string; sku_id: string; alt_tj: string; alt_ru: string };
const PAGE_SIZE = 24;

export const customerFavorites = new Hono<AppEnv>();

customerFavorites.get("/", async (c) => {
  const principal = c.get("principal");
  if (!principal) return fail(c, "unauthorized");
  if (principal.kind !== "customer") return fail(c, "forbidden");
  const after = c.req.query("after") ?? null;
  if (after !== null && !/^fav_[A-Za-z0-9_-]{1,96}$/.test(after)) return fail(c, "invalid_request");

  const db = c.env.SHOP_DB;
  const account = await canAccessRestrictedService(db, principal.ref);
  if (!account.allowed || account.minimalRecoveryOnly) return fail(c, "not_found");
  const channels = enabledChannels(c.get("config").releaseFlags, "shop");
  const [page, count, pause] = await db.batch([
    db.prepare(`
      SELECT f.id AS favorite_id, f.product_id, p.slug, p.title_tj, p.title_ru,
             CASE WHEN p.status='PUBLISHED' AND p.scope='educational' THEN 1 ELSE 0 END AS publishable
      FROM customer_favorites f JOIN products p ON p.id=f.product_id
      WHERE f.customer_id=?1 AND (?2 IS NULL OR EXISTS (
        SELECT 1 FROM customer_favorites previous
        WHERE previous.customer_id=?1 AND previous.id=?2
          AND (f.created_at < previous.created_at OR (f.created_at=previous.created_at AND f.id>previous.id))
      ))
      ORDER BY f.created_at DESC, f.id ASC LIMIT ?3
    `).bind(principal.ref, after, PAGE_SIZE + 1),
    db.prepare("SELECT COUNT(*) AS total FROM customer_favorites WHERE customer_id = ?").bind(principal.ref),
    db.prepare("SELECT active FROM shop_pauses WHERE id = 'new_orders'"),
  ]);
  const allRows = (page?.results ?? []) as SavedRow[];
  const rows = allRows.slice(0, PAGE_SIZE);
  const total = (count?.results[0] as { total: number } | undefined)?.total ?? 0;
  const paused = (pause?.results[0] as { active: number } | undefined)?.active === 1;
  const productIds = rows.filter((row) => row.publishable === 1).map((row) => row.product_id);

  const offerMap = new Map<string, Map<string, OfferRow[]>>();
  const images = new Map<string, Media>();
  if (productIds.length > 0) {
    const inProducts = productIds.map(() => "?").join(",");
    const retrieved = await db.prepare(`
      SELECT s.product_id, o.id, o.sku_id, o.channel, o.status, o.price_tjs_minor, o.availability_state,
             o.available_qty, o.observed_at, o.expires_at, o.eta_min_days, o.eta_max_days, o.destination_ref
      FROM skus s JOIN offers o ON o.sku_id=s.id AND o.status='PUBLISHED'
      WHERE s.status='ACTIVE' AND s.product_id IN (${inProducts})
      ORDER BY s.pack_qty, s.variant_key, s.id
    `).bind(...productIds).all<OfferWithProduct>();
    for (const offer of retrieved.results) {
      let product = offerMap.get(offer.product_id);
      if (!product) { product = new Map(); offerMap.set(offer.product_id, product); }
      const group = product.get(offer.sku_id);
      if (group) group.push(offer);
      else product.set(offer.sku_id, [offer]);
    }
  }

  const referenceTime = new Date();
  const now = referenceTime.toISOString();
  const selected = new Map<string, { laklak?: FreshOffer; china?: FreshOffer }>();
  const imageSkus = new Set<string>();
  for (const row of rows) {
    const byChannel: { laklak?: FreshOffer; china?: FreshOffer } = {};
    for (const [skuId, offers] of offerMap.get(row.product_id) ?? []) {
      for (const offer of projectSku(offers, channels, paused, now).offers) {
        const expiry = Date.parse(offer.stale_after ?? "");
        const validForMs = expiry - referenceTime.getTime();
        if (!offer.action || !offer.fresh || offer.price_tjs_minor === null || !Number.isSafeInteger(validForMs) || validForMs <= 0) continue;
        if (!byChannel[offer.channel]) byChannel[offer.channel] = { offer, skuId, validForMs };
      }
    }
    if (byChannel.laklak) imageSkus.add(byChannel.laklak.skuId);
    if (byChannel.china) imageSkus.add(byChannel.china.skuId);
    selected.set(row.product_id, byChannel);
  }
  const skuIds = [...imageSkus].filter((id) => /^sku_[A-Za-z0-9_-]{22}$/.test(id));
  if (skuIds.length > 0) {
    const inSkus = skuIds.map(() => "?").join(",");
    // Same approval predicates as listPublicSkuMedia, batched across only
    // the selected card SKUs (at most two per favorite).
    const media = await db.prepare(`
      WITH eligible AS (
        SELECT id, sku_id, alt_tj, alt_ru,
               ROW_NUMBER() OVER (PARTITION BY sku_id ORDER BY sort_order ASC, id ASC) AS position
        FROM sku_media WHERE sku_id IN (${inSkus})
          AND status='APPROVED' AND rights_state IN ('VERIFIED_OWNED','VERIFIED_SUPPLIER_LICENSE')
          AND accuracy_state='APPROVED' AND accuracy_blocker IS NULL
          AND alt_tj IS NOT NULL AND alt_ru IS NOT NULL AND webp_object_key IS NOT NULL
          AND webp_width IS NOT NULL AND webp_height IS NOT NULL AND webp_width=webp_height AND webp_sha256 IS NOT NULL
      )
      SELECT id, sku_id, alt_tj, alt_ru FROM eligible WHERE position=1
    `).bind(...skuIds).all<Media>();
    for (const row of media.results) images.set(row.sku_id, row);
  }

  return c.json({
    total,
    next: allRows.length > PAGE_SIZE ? (rows.at(-1)?.favorite_id ?? null) : null,
    items: rows.map((row) => {
      if (row.publishable !== 1) return { id: row.favorite_id, product: null, offers: [] };
      const choices = selected.get(row.product_id) ?? {};
      return {
        id: row.favorite_id,
        product: { slug: row.slug, title_tj: row.title_tj, title_ru: row.title_ru },
        offers: [choices.laklak, choices.china].flatMap((choice) => {
          if (!choice) return [];
          const img = images.get(choice.skuId);
          return [{
            channel: choice.offer.channel, price_minor: choice.offer.price_tjs_minor,
            valid_for_ms: choice.validForMs,
            image: img ? { url: `/api/v1/catalog/media/${img.id}.webp`, alt_tj: img.alt_tj, alt_ru: img.alt_ru } : null,
          }];
        }),
      };
    }),
  }, 200, { "Cache-Control": "private, no-store" });
});


const PRODUCT_SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const FAVORITE_ID = /^fav_[A-Za-z0-9_-]{1,96}$/;
const PRIVATE = { "Cache-Control": "private, no-store" };
const MAX_MARKS = 48;

async function activeCustomer(c: AppContext, writing: boolean) {
  const principal = c.get("principal");
  if (!principal) return { failure: fail(c, "unauthorized") } as const;
  if (principal.kind !== "customer" || (writing && !sameOriginWrite(c))) {
    return { failure: fail(c, "forbidden") } as const;
  }
  const guard = await assertCustomerCanStartNewActivity(c.env.SHOP_DB, principal.ref);
  return guard.allowed ? { owner: principal.ref } as const : { failure: fail(c, "not_found") } as const;
}

customerFavorites.get("/marks", async (c) => {
  const guard = await activeCustomer(c, false);
  if ("failure" in guard) return guard.failure;
  const supplied = c.req.queries("slug") ?? [];
  if (supplied.length > MAX_MARKS || supplied.some((slug) => !PRODUCT_SLUG.test(slug))) return fail(c, "invalid_request");
  const slugs = [...new Set(supplied)];
  if (slugs.length === 0) return c.json({ saved: [] }, 200, PRIVATE);
  const slots = slugs.map(() => "?").join(",");
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT p.slug,f.id FROM products p JOIN customer_favorites f ON f.product_id=p.id
     WHERE f.customer_id=? AND p.status='PUBLISHED' AND p.scope='educational' AND p.slug IN (${slots})`,
  ).bind(guard.owner, ...slugs).all<{ slug: string; id: string }>();
  return c.json({ saved: rows.results }, 200, PRIVATE);
});

customerFavorites.put("/products/:slug", async (c) => {
  const guard = await activeCustomer(c, true);
  if ("failure" in guard) return guard.failure;
  const slug = c.req.param("slug");
  if (!PRODUCT_SLUG.test(slug)) return fail(c, "invalid_request");
  // Same visibility predicate as the public product detail, but no price/media
  // projection on a favorite gesture. Inactive stock is still a valid favorite.
  const product = await c.env.SHOP_DB.prepare(
    "SELECT id FROM products WHERE slug=? AND status='PUBLISHED' AND scope='educational'",
  ).bind(slug).first<{ id: string }>();
  if (!product) return fail(c, "not_found");
  try {
    const result = await saveFavorite(c.env.SHOP_DB, guard.owner, product.id, new Date().toISOString(), true);
    return c.json({ saved: true, id: result.favorite.id }, 200, PRIVATE);
  } catch (error) {
    if (error instanceof Error && ["favorite_unavailable", "product_not_found"].includes(error.message)) return fail(c, "not_found");
    throw error;
  }
});

customerFavorites.delete("/products/:slug", async (c) => {
  const guard = await activeCustomer(c, true);
  if ("failure" in guard) return guard.failure;
  const slug = c.req.param("slug");
  if (!PRODUCT_SLUG.test(slug)) return fail(c, "invalid_request");
  const own = await c.env.SHOP_DB.prepare(
    "SELECT p.id FROM products p JOIN customer_favorites f ON f.product_id=p.id WHERE p.slug=? AND f.customer_id=?",
  ).bind(slug, guard.owner).first<{ id: string }>();
  return c.json(own ? await removeFavorite(c.env.SHOP_DB, guard.owner, own.id, true) : { removed: false }, 200, PRIVATE);
});

customerFavorites.delete("/:favoriteId", async (c) => {
  const guard = await activeCustomer(c, true);
  if ("failure" in guard) return guard.failure;
  const id = c.req.param("favoriteId");
  if (!FAVORITE_ID.test(id)) return fail(c, "invalid_request");
  const own = await c.env.SHOP_DB.prepare(
    "SELECT product_id FROM customer_favorites WHERE id=? AND customer_id=?",
  ).bind(id, guard.owner).first<{ product_id: string }>();
  return c.json(own ? await removeFavorite(c.env.SHOP_DB, guard.owner, own.product_id, true, id) : { removed: false }, 200, PRIVATE);
});

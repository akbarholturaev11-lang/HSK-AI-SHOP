// Step 6.2: Public C01.1 Home catalog projection (S01.01, S04.01a).
// Public read with zero sign-in or IP restrictions: worldwide browsing is
// always open while actual fulfillment remains restricted to supported
// Tajikistan destinations. Uses truthful offer projection (backend/src/catalog/offers.ts)
// and approved square WebP media (backend/src/media/index.ts), never leaking
// supplier costs, private sources, evidence IDs, or custom-scope items.
import type { PublicCatalogCard, PublicCategory, PublicHomeResponse } from "@hsk-ai-shop/shared";
import { listPublicSkuMedia } from "../media";
import type { Channel } from "./index";
import { enabledChannels, projectSku, type PublicOffer, type Surface } from "./offers";

export interface HomeCatalogOptions {
  flags: Readonly<Record<string, boolean>>;
  surface?: Surface;
  category?: string | null;
  limit?: number;
  now?: Date;
}

interface ProductRow {
  id: string;
  slug: string;
  title_tj: string;
  title_ru: string;
  updated_at: string;
}

interface SkuRow {
  id: string;
  product_id: string;
  pack_qty: number;
  variant_key: string;
}

interface OfferRow {
  id: string;
  sku_id: string;
  channel: Channel;
  status: string;
  price_tjs_minor: number | null;
  availability_state: "unknown" | "in_stock" | "out_of_stock";
  available_qty: number | null;
  observed_at: string | null;
  expires_at: string | null;
  eta_min_days: number | null;
  eta_max_days: number | null;
  destination_ref: string | null;
}

interface CandidateCard {
  product: ProductRow;
  skuId: string;
  categories: string[];
  offer: PublicOffer;
  priorityTier: 1 | 2 | 3; // 1 = fresh LakLak in stock, 2 = eligible China preorder, 3 = stale/unverified LakLak
}

const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 60;

function pickBestCandidate(
  product: ProductRow,
  categories: string[],
  skus: readonly SkuRow[],
  offersBySku: ReadonlyMap<string, readonly OfferRow[]>,
  channels: ReadonlySet<Channel>,
  newOrdersPaused: boolean,
  nowIso: string,
): CandidateCard | null {
  let best: CandidateCard | null = null;

  for (const sku of skus) {
    const rows = offersBySku.get(sku.id) ?? [];
    const projected = projectSku(rows, channels, newOrdersPaused, nowIso);
    if (projected.offers.length === 0) continue;

    const laklak = projected.offers.find((o) => o.channel === "laklak");
    const china = projected.offers.find((o) => o.channel === "china");

    let chosen: { offer: PublicOffer; tier: 1 | 2 | 3 } | null = null;
    if (laklak && laklak.action !== null && laklak.availability === "in_stock") {
      chosen = { offer: laklak, tier: 1 };
    } else if (china && china.action !== null) {
      chosen = { offer: china, tier: 2 };
    } else if (laklak) {
      // Stale/unknown or out-of-stock LakLak stays honest with action: null
      // so stale stock disables its CTA only without fabricating availability.
      chosen = { offer: laklak, tier: 3 };
    }

    if (chosen === null) continue;
    if (best === null || chosen.tier < best.priorityTier) {
      best = {
        product,
        skuId: sku.id,
        categories,
        offer: chosen.offer,
        priorityTier: chosen.tier,
      };
    }
  }

  return best;
}

async function toPublicCard(db: D1Database, candidate: CandidateCard): Promise<PublicCatalogCard> {
  const media = await listPublicSkuMedia(db, candidate.skuId);
  const primaryMedia = media[0] ?? null;
  const offer = candidate.offer;

  return {
    product_id: candidate.product.id,
    sku_id: candidate.skuId,
    slug: candidate.product.slug,
    title_tj: candidate.product.title_tj,
    title_ru: candidate.product.title_ru,
    categories: candidate.categories,
    image_url: primaryMedia ? `/api/v1/catalog/media/${primaryMedia.id}.webp` : null,
    image_alt_tj: primaryMedia?.alt_tj ?? null,
    image_alt_ru: primaryMedia?.alt_ru ?? null,
    channel: offer.channel,
    sold_by: offer.sold_by,
    price_tjs_minor: offer.action !== null ? offer.price_tjs_minor : null,
    price_preliminary: offer.channel === "china",
    availability: offer.availability,
    available_qty: offer.available_qty ?? null,
    fresh: offer.fresh,
    observed_at: offer.observed_at,
    stale_after: offer.stale_after,
    eta_min_days: offer.eta_min_days ?? null,
    eta_max_days: offer.eta_max_days ?? null,
    action: offer.action,
  };
}

export async function listHomeCatalog(
  db: D1Database,
  options: HomeCatalogOptions,
): Promise<PublicHomeResponse> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const surface: Surface = options.surface ?? "shop";
  const channels = enabledChannels(options.flags, surface);
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_LIMIT, MAX_LIMIT));

  const categories = (
    await db
      .prepare("SELECT slug, label_tj, label_ru, sort_order FROM categories WHERE status = 'ACTIVE' ORDER BY sort_order, slug")
      .all<PublicCategory>()
  ).results;

  const activeCategory =
    options.category && categories.some((c) => c.slug === options.category) ? options.category : null;

  const pausedRow = await db
    .prepare("SELECT active FROM shop_pauses WHERE id = 'new_orders'")
    .first<{ active: number }>();
  const newOrdersPaused = pausedRow?.active === 1;

  const products = activeCategory
    ? (
        await db
          .prepare(
            `SELECT DISTINCT p.id, p.slug, p.title_tj, p.title_ru, p.updated_at
             FROM products p
             JOIN product_categories pc ON pc.product_id = p.id
             JOIN categories c ON c.id = pc.category_id
             WHERE p.status = 'PUBLISHED' AND p.scope = 'educational'
               AND c.status = 'ACTIVE' AND c.slug = ?
             ORDER BY p.updated_at DESC, p.slug ASC
             LIMIT ?`,
          )
          .bind(activeCategory, limit)
          .all<ProductRow>()
      ).results
    : (
        await db
          .prepare(
            `SELECT p.id, p.slug, p.title_tj, p.title_ru, p.updated_at
             FROM products p
             WHERE p.status = 'PUBLISHED' AND p.scope = 'educational'
             ORDER BY p.updated_at DESC, p.slug ASC
             LIMIT ?`,
          )
          .bind(limit)
          .all<ProductRow>()
      ).results;

  if (products.length === 0 || channels.size === 0) {
    return {
      generated_at: nowIso,
      market: { currency: "TJS", delivery_country: "TJ", public_browse: true },
      active_category: activeCategory,
      categories,
      has_verified_laklak_stock: false,
      laklak_items: [],
      recommendations: [],
    };
  }

  const laklakCandidates: CandidateCard[] = [];
  const staleLaklakCandidates: CandidateCard[] = [];
  const recommendationCandidates: CandidateCard[] = [];
  const seenProducts = new Set<string>();

  for (const product of products) {
    if (seenProducts.has(product.id)) continue;

    const productCategories = (
      await db
        .prepare(
          `SELECT c.slug FROM product_categories pc
           JOIN categories c ON c.id = pc.category_id
           WHERE pc.product_id = ? AND c.status = 'ACTIVE'
           ORDER BY c.sort_order, c.slug`,
        )
        .bind(product.id)
        .all<{ slug: string }>()
    ).results.map((r) => r.slug);

    const skus = (
      await db
        .prepare("SELECT id, product_id, pack_qty, variant_key FROM skus WHERE product_id = ? AND status = 'ACTIVE' ORDER BY pack_qty, variant_key")
        .bind(product.id)
        .all<SkuRow>()
    ).results;
    if (skus.length === 0) continue;

    const offersBySku = new Map<string, OfferRow[]>();
    for (const sku of skus) {
      const rows = (
        await db
          .prepare(
            `SELECT id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty,
                    observed_at, expires_at, eta_min_days, eta_max_days, destination_ref
             FROM offers WHERE sku_id = ?`,
          )
          .bind(sku.id)
          .all<OfferRow>()
      ).results;
      offersBySku.set(sku.id, rows);
    }

    const best = pickBestCandidate(product, productCategories, skus, offersBySku, channels, newOrdersPaused, nowIso);
    if (best === null) continue;
    seenProducts.add(product.id);

    if (best.priorityTier === 1) {
      laklakCandidates.push(best);
    } else if (best.priorityTier === 3) {
      staleLaklakCandidates.push(best);
    } else {
      recommendationCandidates.push(best);
    }
  }

  // Verified available LakLak first, followed by stale/unknown LakLak (action: null)
  // so stale stock disables its CTA only; eligible China preorders appear in
  // recommendations with zero duplicate products across sections (S04.01a).
  const laklakItems = await Promise.all(
    [...laklakCandidates, ...staleLaklakCandidates].map((c) => toPublicCard(db, c)),
  );
  const recommendations = await Promise.all(
    recommendationCandidates.map((c) => toPublicCard(db, c)),
  );

  return {
    generated_at: nowIso,
    market: { currency: "TJS", delivery_country: "TJ", public_browse: true },
    active_category: activeCategory,
    categories,
    has_verified_laklak_stock: laklakCandidates.length > 0,
    laklak_items: laklakItems,
    recommendations,
  };
}

// Step 6.2 & 6.3: Public C01.1 Home and C02.1-C02.3 Search catalog projections
// (S01.01, S04.01a, S04.01b).
// Public read with zero sign-in or IP restrictions: worldwide browsing is
// always open while actual fulfillment remains restricted to supported
// Tajikistan destinations. Uses truthful offer projection (backend/src/catalog/offers.ts)
// and approved square WebP media (backend/src/media/index.ts), never leaking
// supplier costs, private sources, evidence IDs, or custom-scope items.
import type {
  PublicCatalogCard,
  PublicCategory,
  PublicHomeResponse,
  PublicProductDetailResponse,
  PublicProductOffer,
  PublicProductSku,
  PublicSearchOutcome,
  PublicSearchResponse,
  PublicSearchSort,
} from "@hsk-ai-shop/shared";
import { listPublicSkuMedia, PUBLIC_SKU_MEDIA_PREDICATE } from "../media";
import type { Channel } from "./index";
import { enabledChannels, projectSku, publicProduct, type LaklakLinkPolicy, type PublicOffer, type Surface } from "./offers";

export interface HomeCatalogOptions {
  flags: Readonly<Record<string, boolean>>;
  surface?: Surface;
  laklakLinks?: LaklakLinkPolicy | undefined;
  category?: string | null;
  limit?: number;
  now?: Date;
}

export interface SearchCatalogOptions {
  flags: Readonly<Record<string, boolean>>;
  surface?: Surface;
  laklakLinks?: LaklakLinkPolicy | undefined;
  mode?: Channel;
  query?: string;
  category?: string | null;
  minPriceTjs?: number | null;
  maxPriceTjs?: number | null;
  inStockOnly?: boolean;
  sort?: PublicSearchSort;
  limit?: number;
  now?: Date;
}

interface ProductRow {
  id: string;
  slug: string;
  title_tj: string;
  title_ru: string;
  description_tj?: string | null;
  description_ru?: string | null;
  tags?: string;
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
const MAX_SIMILAR = 6;

function pickBestCandidate(
  product: ProductRow,
  categories: string[],
  skus: readonly SkuRow[],
  offersBySku: ReadonlyMap<string, readonly OfferRow[]>,
  channels: ReadonlySet<Channel>,
  newOrdersPaused: boolean,
  nowIso: string,
  laklakLinks?: LaklakLinkPolicy,
  requiredChannel?: Channel,
): CandidateCard | null {
  let best: CandidateCard | null = null;

  for (const sku of skus) {
    const rows = offersBySku.get(sku.id) ?? [];
    const projected = projectSku(rows, channels, newOrdersPaused, nowIso, laklakLinks);
    if (projected.offers.length === 0) continue;

    const laklak = projected.offers.find((o) => o.channel === "laklak");
    const china = projected.offers.find((o) => o.channel === "china");

    let chosen: { offer: PublicOffer; tier: 1 | 2 | 3 } | null = null;
    if (requiredChannel === "laklak") {
      if (laklak && laklak.action !== null && laklak.availability === "in_stock") {
        chosen = { offer: laklak, tier: 1 };
      } else if (laklak) {
        chosen = { offer: laklak, tier: 3 };
      }
    } else if (requiredChannel === "china") {
      if (china && china.action !== null) {
        chosen = { offer: china, tier: 2 };
      }
    } else if (laklak && laklak.action !== null && laklak.availability === "in_stock") {
      chosen = { offer: laklak, tier: 1 };
    } else if (china && china.action !== null) {
      chosen = { offer: china, tier: 2 };
    } else if (laklak) {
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

function normalizeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[#.,·/\\_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      diffs += 1;
      if (diffs > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

function scoreProductMatch(product: ProductRow, categories: readonly string[], query: string): number {
  const normQuery = normalizeText(query);
  if (normQuery === "") return 1;

  const tokens = normQuery.split(" ").filter((t) => t.length > 0);
  const titleTj = normalizeText(product.title_tj);
  const titleRu = normalizeText(product.title_ru);
  const desc = normalizeText(`${product.description_tj ?? ""} ${product.description_ru ?? ""}`);
  let parsedTags: string[] = [];
  if (product.tags) {
    try {
      parsedTags = JSON.parse(product.tags) as string[];
    } catch {
      parsedTags = [];
    }
  }
  const tagsText = normalizeText(parsedTags.join(" "));
  const catText = normalizeText(categories.join(" "));
  const haystack = `${titleTj} ${titleRu} ${tagsText} ${catText} ${desc}`;
  const hayWords = haystack.split(" ").filter((w) => w.length > 0);

  let score = 0;
  if (titleTj === normQuery || titleRu === normQuery) score += 100;
  else if (titleTj.startsWith(normQuery) || titleRu.startsWith(normQuery)) score += 60;
  else if (titleTj.includes(normQuery) || titleRu.includes(normQuery)) score += 40;

  let matchedTokens = 0;
  for (const tok of tokens) {
    if (titleTj.includes(tok) || titleRu.includes(tok)) {
      matchedTokens += 1;
      score += 20;
    } else if (tagsText.includes(tok) || catText.includes(tok)) {
      matchedTokens += 1;
      score += 12;
    } else if (desc.includes(tok)) {
      matchedTokens += 1;
      score += 6;
    } else if (tok.length >= 4 && hayWords.some((w) => w.length >= 4 && editDistanceAtMostOne(tok, w))) {
      matchedTokens += 1;
      score += 5;
    }
  }

  return matchedTokens === tokens.length ? score : 0;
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

    const best = pickBestCandidate(product, productCategories, skus, offersBySku, channels, newOrdersPaused, nowIso, options.laklakLinks);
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

export async function searchPublicCatalog(
  db: D1Database,
  options: SearchCatalogOptions,
): Promise<PublicSearchResponse> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const surface: Surface = options.surface ?? "shop";
  const channels = enabledChannels(options.flags, surface);
  const mode: Channel = options.mode ?? "laklak";
  const query = (options.query ?? "").trim();
  const category = options.category && options.category.trim() !== "" ? options.category.trim() : null;
  const minPriceTjs = options.minPriceTjs ?? null;
  const maxPriceTjs = options.maxPriceTjs ?? null;
  const inStockOnly = options.inStockOnly ?? false;
  const sort: PublicSearchSort = options.sort ?? "relevance";
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_LIMIT, MAX_LIMIT));

  const hasActiveFilters =
    category !== null || minPriceTjs !== null || maxPriceTjs !== null || inStockOnly;

  const pausedRow = await db
    .prepare("SELECT active FROM shop_pauses WHERE id = 'new_orders'")
    .first<{ active: number }>();
  const newOrdersPaused = pausedRow?.active === 1;

  const products = (
    await db
      .prepare(
        `SELECT id, slug, title_tj, title_ru, description_tj, description_ru, tags, updated_at
         FROM products
         WHERE status = 'PUBLISHED' AND scope = 'educational'
         ORDER BY updated_at DESC, slug ASC
         LIMIT 200`,
      )
      .all<ProductRow>()
  ).results;

  const modeMatches: Array<{ candidate: CandidateCard; score: number }> = [];
  const fallbackPool: CandidateCard[] = [];

  for (const product of products) {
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

    const modeCandidate = pickBestCandidate(
      product,
      productCategories,
      skus,
      offersBySku,
      channels,
      newOrdersPaused,
      nowIso,
      options.laklakLinks,
      mode,
    );

    const score = scoreProductMatch(product, productCategories, query);
    if (modeCandidate !== null && score > 0) {
      modeMatches.push({ candidate: modeCandidate, score });
    }

    // Build a pool of eligible similar items (preferring actionable offers) for verified no-match
    const anyCandidate =
      modeCandidate ??
      pickBestCandidate(product, productCategories, skus, offersBySku, channels, newOrdersPaused, nowIso, options.laklakLinks);
    if (anyCandidate !== null && anyCandidate.offer.action !== null) {
      fallbackPool.push(anyCandidate);
    }
  }

  const filtered = modeMatches.filter(({ candidate }) => {
    if (category !== null && !candidate.categories.includes(category)) return false;
    if (inStockOnly && (candidate.offer.action === null || candidate.offer.availability !== "in_stock")) {
      return false;
    }
    const priceMinor = candidate.offer.action !== null ? candidate.offer.price_tjs_minor : null;
    if (minPriceTjs !== null && (priceMinor === null || priceMinor < minPriceTjs * 100)) return false;
    if (maxPriceTjs !== null && (priceMinor === null || priceMinor > maxPriceTjs * 100)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === "price_asc" || sort === "price_desc") {
      const pa = a.candidate.offer.action !== null ? a.candidate.offer.price_tjs_minor : null;
      const pb = b.candidate.offer.action !== null ? b.candidate.offer.price_tjs_minor : null;
      if (pa === null && pb === null) return 0;
      if (pa === null) return 1;
      if (pb === null) return -1;
      return sort === "price_asc" ? pa - pb : pb - pa;
    }
    // Relevance: score desc, then actionable before stale
    if (b.score !== a.score) return b.score - a.score;
    return a.candidate.priorityTier - b.candidate.priorityTier;
  });

  const sliced = filtered.slice(0, limit);
  const items = await Promise.all(sliced.map((entry) => toPublicCard(db, entry.candidate)));

  let outcome: PublicSearchOutcome;
  if (items.length > 0) {
    outcome = "results";
  } else if (hasActiveFilters && (modeMatches.length > 0 || query === "")) {
    // Filters excluded matches — distinguish filter_empty from verified no_match!
    outcome = "filter_empty";
  } else if (query !== "") {
    outcome = "no_match";
  } else {
    outcome = "results";
  }

  const similarItems =
    outcome === "no_match"
      ? await Promise.all(fallbackPool.slice(0, MAX_SIMILAR).map((c) => toPublicCard(db, c)))
      : [];

  return {
    generated_at: nowIso,
    mode,
    query,
    applied_filters: {
      category,
      min_price_tjs: minPriceTjs,
      max_price_tjs: maxPriceTjs,
      in_stock_only: inStockOnly,
      sort,
    },
    has_active_filters: hasActiveFilters,
    total_count: filtered.length,
    outcome,
    items,
    similar_items: similarItems,
  };
}

export interface ProductDetailOptions {
  flags: Readonly<Record<string, boolean>>;
  surface?: Surface;
  laklakLinks?: LaklakLinkPolicy | undefined;
  now?: Date;
}

// Resolve the already-advertised derivative from one public-visibility snapshot.
// An approved image on a draft or a SKU with no currently visible offer is private.
export async function getPublicCatalogMedia(
  db: D1Database,
  bucket: R2Bucket,
  mediaId: string,
  options: ProductDetailOptions,
): Promise<R2ObjectBody | null> {
  const channels = enabledChannels(options.flags, options.surface ?? "shop");
  if (channels.size === 0) return null;
  const { results } = await db.prepare(`
    SELECT o.id, o.sku_id, o.channel, o.status, o.price_tjs_minor, o.availability_state, o.available_qty,
           o.observed_at, o.expires_at, o.eta_min_days, o.eta_max_days, o.destination_ref, m.webp_object_key,
           EXISTS (SELECT 1 FROM shop_pauses WHERE id='new_orders' AND active=1) AS new_orders_paused
    FROM (SELECT id, sku_id, webp_object_key FROM sku_media WHERE ${PUBLIC_SKU_MEDIA_PREDICATE}) m
    JOIN skus s ON s.id = m.sku_id AND s.status = 'ACTIVE'
    JOIN products p ON p.id = s.product_id AND p.status = 'PUBLISHED' AND p.scope = 'educational'
    JOIN offers o ON o.sku_id = s.id AND o.status = 'PUBLISHED'
    WHERE m.id = ?
  `).bind(mediaId).all<OfferRow & { webp_object_key: string; new_orders_paused: number }>();
  const row = results[0];
  if (row === undefined) return null;
  const now = (options.now ?? new Date()).toISOString();
  const visible = projectSku(results, channels, row.new_orders_paused === 1, now, options.laklakLinks);
  if (visible.offers.length === 0) return null;
  return bucket.get(row.webp_object_key);
}

function toProductOffer(offer: PublicOffer): PublicProductOffer {
  return {
    offer_id: offer.offer_id,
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

export async function getPublicProductDetail(
  db: D1Database,
  slug: string,
  options: ProductDetailOptions,
): Promise<PublicProductDetailResponse | null> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const surface: Surface = options.surface ?? "shop";
  const channels = enabledChannels(options.flags, surface);

  const projected = await publicProduct(db, slug, { channels, now, laklakLinks: options.laklakLinks });
  if (projected === null) return null;

  const skus: PublicProductSku[] = await Promise.all(
    projected.skus.map(async (sku) => {
      const mediaRows = sku.offers.length === 0 ? [] : await listPublicSkuMedia(db, sku.sku_id);
      return {
        sku_id: sku.sku_id,
        pack_qty: sku.pack_qty,
        attributes: sku.attributes,
        media: mediaRows.map((m) => ({
          id: m.id,
          url: `/api/v1/catalog/media/${m.id}.webp`,
          alt_tj: m.alt_tj,
          alt_ru: m.alt_ru,
          width: m.width,
          height: m.height,
          sort_order: m.sort_order,
        })),
        offers: sku.offers.map(toProductOffer),
        primary: sku.primary,
        route_reason: sku.route_reason ?? null,
      };
    }),
  );

  // Similar items: other published educational products with actionable offers, preferring shared categories.
  const pausedRow = await db
    .prepare("SELECT active FROM shop_pauses WHERE id = 'new_orders'")
    .first<{ active: number }>();
  const newOrdersPaused = pausedRow?.active === 1;

  const otherProducts = (
    await db
      .prepare(
        `SELECT id, slug, title_tj, title_ru, updated_at
         FROM products
         WHERE status = 'PUBLISHED' AND scope = 'educational' AND id != ?
         ORDER BY updated_at DESC, slug ASC
         LIMIT 30`,
      )
      .bind(projected.product_id)
      .all<ProductRow>()
  ).results;

  const currentCats = new Set(projected.categories);
  const sameCategoryPool: CandidateCard[] = [];
  const otherPool: CandidateCard[] = [];

  for (const prod of otherProducts) {
    if (sameCategoryPool.length >= MAX_SIMILAR) break;
    const prodCats = (
      await db
        .prepare(
          `SELECT c.slug FROM product_categories pc
           JOIN categories c ON c.id = pc.category_id
           WHERE pc.product_id = ? AND c.status = 'ACTIVE'
           ORDER BY c.sort_order, c.slug`,
        )
        .bind(prod.id)
        .all<{ slug: string }>()
    ).results.map((r) => r.slug);

    const prodSkus = (
      await db
        .prepare("SELECT id, product_id, pack_qty, variant_key FROM skus WHERE product_id = ? AND status = 'ACTIVE' ORDER BY pack_qty, variant_key")
        .bind(prod.id)
        .all<SkuRow>()
    ).results;
    if (prodSkus.length === 0) continue;

    const offersBySku = new Map<string, OfferRow[]>();
    for (const s of prodSkus) {
      const rows = (
        await db
          .prepare(
            `SELECT id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty,
                    observed_at, expires_at, eta_min_days, eta_max_days, destination_ref
             FROM offers WHERE sku_id = ?`,
          )
          .bind(s.id)
          .all<OfferRow>()
      ).results;
      offersBySku.set(s.id, rows);
    }

    const best = pickBestCandidate(prod, prodCats, prodSkus, offersBySku, channels, newOrdersPaused, nowIso, options.laklakLinks);
    if (best === null || best.offer.action === null) continue;

    if (prodCats.some((c) => currentCats.has(c))) {
      sameCategoryPool.push(best);
    } else if (otherPool.length < MAX_SIMILAR) {
      otherPool.push(best);
    }
  }

  const similarCandidates = [...sameCategoryPool, ...otherPool].slice(0, MAX_SIMILAR);
  const similarItems = await Promise.all(similarCandidates.map((c) => toPublicCard(db, c)));

  return {
    generated_at: nowIso,
    market: { currency: "TJS", delivery_country: "TJ", public_browse: true },
    product_id: projected.product_id,
    slug: projected.slug,
    title_tj: projected.title_tj,
    title_ru: projected.title_ru,
    description_tj: projected.description_tj,
    description_ru: projected.description_ru,
    categories: projected.categories,
    skus,
    similar_items: similarItems,
  };
}

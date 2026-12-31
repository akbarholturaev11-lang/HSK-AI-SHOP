// Step 6.2 & 6.3: Public C01.1 Home and C02.1-C02.3 Search catalog projections
// (S01.01, S04.01a, S04.01b).
// Public read with zero sign-in or IP restrictions: worldwide browsing is
// always open while actual fulfillment remains restricted to supported
// Tajikistan destinations. Uses truthful offer projection (backend/src/catalog/offers.ts)
// and approved square WebP media (backend/src/media/index.ts), never leaking
// supplier costs, private sources, evidence IDs, or custom-scope items.
import type {
  PublicCatalogCard,
  PublicHomeResponse,
  PublicProductDetailResponse,
  PublicProductOffer,
  PublicProductSku,
  PublicSearchOutcome,
  PublicSearchResponse,
  PublicSearchSort,
} from "@hsk-ai-shop/shared";
import { PUBLIC_SKU_MEDIA_PREDICATE } from "../media";
import { RELATION_PRIORITY } from "../recommendations/ranking";
import type { Channel } from "./index";
import { enabledChannels, projectProduct, projectSku, type LaklakLinkPolicy, type OfferRow, type PublicOffer, type Surface } from "./offers";
import { readCatalog, type CatalogMediaRow, type CatalogProductRow, type CatalogRows } from "./read";

export interface HomeCatalogOptions {
  flags: Readonly<Record<string, boolean>>;
  surface?: Surface;
  laklakLinks?: LaklakLinkPolicy | undefined;
  gallery?: boolean;
  category?: string | null;
  limit?: number;
  now?: Date;
}

export interface SearchCatalogOptions {
  flags: Readonly<Record<string, boolean>>;
  surface?: Surface;
  laklakLinks?: LaklakLinkPolicy | undefined;
  gallery?: boolean;
  /** The source the buyer picked. Without one it is LakLak, or China when only China has what can be ordered. */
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

interface CandidateCard {
  product: CatalogProductRow;
  skuId: string;
  categories: string[];
  offer: PublicOffer;
  photos?: CatalogMediaRow[];
  lowestPrice?: NonNullable<PublicCatalogCard["lowest_price"]>;
  priorityTier: 1 | 2 | 3; // 1 = fresh LakLak in stock, 2 = eligible China preorder, 3 = stale/unverified LakLak
}

const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 60;
const MAX_SIMILAR = 6;

function pickBestCandidate(
  catalog: CatalogRows,
  product: CatalogProductRow,
  channels: ReadonlySet<Channel>,
  nowIso: string,
  laklakLinks?: LaklakLinkPolicy,
  requiredChannel?: Channel,
  gallery = false,
): CandidateCard | null {
  let best: CandidateCard | null = null;
  const withPublicPhotos: string[] = [];
  const prices: PublicOffer[] = [];

  for (const sku of catalog.skusOf(product.id)) {
    const projected = projectSku(catalog.offersOf(sku.id), channels, catalog.newOrdersPaused, nowIso, laklakLinks);
    if (projected.offers.length === 0) continue;
    if (gallery) {
      withPublicPhotos.push(sku.id);
      for (const offer of projected.offers) if (offer.action !== null && offer.price_tjs_minor !== null) prices.push(offer);
    }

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
        categories: catalog.categoriesOf(product.id),
        offer: chosen.offer,
        priorityTier: chosen.tier,
      };
    }
  }

  if (gallery && best !== null) {
    // Preserve the representative variant and prioritize its photo. Other
    // photos must belong to a SKU with a currently public offer.
    const byBytes = new Map<string, CatalogMediaRow>();
    for (const skuId of [best.skuId, ...withPublicPhotos.filter((id) => id !== best.skuId)]) {
      for (const photo of catalog.mediaOf(skuId)) {
        if (!byBytes.has(photo.webp_sha256)) byBytes.set(photo.webp_sha256, photo);
      }
    }
    best.photos = [...byBytes.values()];
    // Never show a China price under a LakLak label (or the reverse).
    // A range is useful even when the representative is already cheapest.
    let lowest: CandidateCard["lowestPrice"];
    let highest = 0;
    for (const { channel, price_tjs_minor, stale_after } of prices) {
      if (channel !== best.offer.channel || price_tjs_minor === null || stale_after === null) continue;
      highest = Math.max(highest, price_tjs_minor);
      if (!lowest || price_tjs_minor < lowest.price_tjs_minor ||
          (price_tjs_minor === lowest.price_tjs_minor && stale_after > lowest.expires_at)) {
        lowest = { price_tjs_minor, expires_at: stale_after };
      }
    }
    if (best.offer.action !== null && lowest && highest > lowest.price_tjs_minor) best.lowestPrice = lowest;
  }
  return best;
}

function cardPrice(candidate: CandidateCard): number | null {
  return candidate.lowestPrice?.price_tjs_minor ?? (candidate.offer.action !== null ? candidate.offer.price_tjs_minor : null);
}

function toPublicCard(catalog: CatalogRows, candidate: CandidateCard): PublicCatalogCard {
  const primaryMedia = candidate.photos?.[0] ?? catalog.mediaOf(candidate.skuId)[0] ?? null;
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
    ...(candidate.photos !== undefined ? { gallery: candidate.photos.map((m) => ({
      url: `/api/v1/catalog/media/${m.id}.webp`, alt_tj: m.alt_tj, alt_ru: m.alt_ru,
    })) } : {}),
    ...(candidate.lowestPrice !== undefined ? { lowest_price: candidate.lowestPrice } : {}),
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

function scoreProductMatch(product: CatalogProductRow, categories: readonly string[], query: string): number {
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

  // An unknown or closed category shows the whole shelf, as before.
  const wanted = options.category ?? null;
  const catalog = await readCatalog(db, wanted === null ? { limit } : {
    where: `NOT EXISTS (SELECT 1 FROM categories WHERE status = 'ACTIVE' AND slug = ?)
      OR p.id IN (SELECT pc.product_id FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                  WHERE c.status = 'ACTIVE' AND c.slug = ?)`,
    binds: [wanted, wanted],
    limit,
  });
  const { categories, products } = catalog;
  const activeCategory = wanted !== null && categories.some((c) => c.slug === wanted) ? wanted : null;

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

  for (const product of products) {
    const best = pickBestCandidate(catalog, product, channels, nowIso, options.laklakLinks, undefined, options.gallery);
    if (best === null) continue;

    if (best.priorityTier === 1) {
      laklakCandidates.push(best);
    } else if (best.priorityTier === 3) {
      staleLaklakCandidates.push(best);
    } else {
      recommendationCandidates.push(best);
    }
  }

  const laklakItems = [...laklakCandidates, ...staleLaklakCandidates].map((c) => toPublicCard(catalog, c));
  const recommendations = recommendationCandidates.map((c) => toPublicCard(catalog, c));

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
  const catalog = await readCatalog(db, { limit: 200 });
  const answer = searchSource(catalog, options, options.mode ?? "laklak");
  if (options.mode !== undefined || answer.items.some((item) => item.action !== null)) return answer;
  const fromChina = searchSource(catalog, options, "china");
  return fromChina.items.length > 0 ? fromChina : answer;
}

function searchSource(catalog: CatalogRows, options: SearchCatalogOptions, mode: Channel): PublicSearchResponse {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const surface: Surface = options.surface ?? "shop";
  const channels = enabledChannels(options.flags, surface);
  const query = (options.query ?? "").trim();
  const category = options.category && options.category.trim() !== "" ? options.category.trim() : null;
  const minPriceTjs = options.minPriceTjs ?? null;
  const maxPriceTjs = options.maxPriceTjs ?? null;
  const inStockOnly = options.inStockOnly ?? false;
  const sort: PublicSearchSort = options.sort ?? "relevance";
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_LIMIT, MAX_LIMIT));

  const hasActiveFilters =
    category !== null || minPriceTjs !== null || maxPriceTjs !== null || inStockOnly;

  const modeMatches: Array<{ candidate: CandidateCard; score: number }> = [];
  const fallbackPool: Array<{ candidate: CandidateCard; score: number }> = [];

  for (const product of catalog.products) {
    const modeCandidate = pickBestCandidate(catalog, product, channels, nowIso, options.laklakLinks, mode, options.gallery);

    const score = scoreProductMatch(product, catalog.categoriesOf(product.id), query);
    if (modeCandidate !== null && score > 0) {
      modeMatches.push({ candidate: modeCandidate, score });
    }

    // Build a pool of eligible similar items (preferring actionable offers) for verified no-match
    const anyCandidate = modeCandidate ?? pickBestCandidate(catalog, product, channels, nowIso, options.laklakLinks, undefined, options.gallery);
    if (anyCandidate !== null && anyCandidate.offer.action !== null) {
      fallbackPool.push({ candidate: anyCandidate, score });
    }
  }

  const filtered = modeMatches.filter(({ candidate }) => {
    if (category !== null && !candidate.categories.includes(category)) return false;
    if (inStockOnly && (candidate.offer.action === null || candidate.offer.availability !== "in_stock")) {
      return false;
    }
    const priceMinor = cardPrice(candidate);
    if (minPriceTjs !== null && (priceMinor === null || priceMinor < minPriceTjs * 100)) return false;
    if (maxPriceTjs !== null && (priceMinor === null || priceMinor > maxPriceTjs * 100)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === "price_asc" || sort === "price_desc") {
      const pa = cardPrice(a.candidate);
      const pb = cardPrice(b.candidate);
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
  const items = sliced.map((entry) => toPublicCard(catalog, entry.candidate));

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
      // What the words fit comes first: it is on sale, only from the other source.
      ? fallbackPool.sort((a, b) => b.score - a.score).slice(0, MAX_SIMILAR).map((entry) => toPublicCard(catalog, entry.candidate))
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
  gallery?: boolean;
  now?: Date;
}

// Resolve the already-advertised derivative from one public-visibility snapshot.
// An approved image on a draft or a SKU with no currently visible offer is private.
// The answer is where the picture is kept, or null when nobody may see it now.
export async function publicMediaKey(
  db: D1Database,
  mediaId: string,
  options: ProductDetailOptions,
): Promise<string | null> {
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
  return row.webp_object_key;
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

  // The product and its neighbours, side by side: one wait for both.
  const [own, others] = await Promise.all([
    readCatalog(db, { where: "p.slug = ?", binds: [slug], limit: 1 }),
    readCatalog(db, { where: "p.slug != ?", binds: [slug], limit: 30 }),
  ]);
  const projected = projectProduct(own, { channels, now, laklakLinks: options.laklakLinks });
  if (projected === null) return null;

  const galleryIds = new Map<string, string>();
  const defaultSku = options.gallery && own.products[0]
    ? pickBestCandidate(own, own.products[0], channels, nowIso, options.laklakLinks)?.skuId
    : undefined;
  const skus: PublicProductSku[] = projected.skus.map((sku) => ({
    sku_id: sku.sku_id,
    pack_qty: sku.pack_qty,
    attributes: sku.attributes,
    ...(sku.names === undefined ? {} : { names: sku.names }),
    media: (sku.offers.length === 0 ? [] : own.mediaOf(sku.sku_id)).map((m) => {
      const galleryId = galleryIds.get(m.webp_sha256) ?? m.id;
      if (options.gallery) galleryIds.set(m.webp_sha256, galleryId);
      return {
        id: m.id,
        url: `/api/v1/catalog/media/${m.id}.webp`,
        alt_tj: m.alt_tj,
        alt_ru: m.alt_ru,
        width: m.webp_width,
        height: m.webp_height,
        sort_order: m.sort_order,
        ...(options.gallery ? { gallery_id: galleryId } : {}),
      };
    }),
    offers: sku.offers.map(toProductOffer),
    primary: sku.primary,
    route_reason: sku.route_reason ?? null,
  }));

  // Similar items: other published educational products with actionable offers, preferring shared categories.
  const currentCats = new Set(projected.categories);
  const sameCategoryPool: CandidateCard[] = [];
  const otherPool: CandidateCard[] = [];

  for (const prod of others.products) {
    if (sameCategoryPool.length >= MAX_SIMILAR) break;
    const best = pickBestCandidate(others, prod, channels, nowIso, options.laklakLinks, undefined, options.gallery);
    if (best === null || best.offer.action === null) continue;

    if (best.categories.some((c) => currentCats.has(c))) {
      sameCategoryPool.push(best);
    } else if (otherPool.length < MAX_SIMILAR) {
      otherPool.push(best);
    }
  }

  const similarItems = [...sameCategoryPool, ...otherPool].slice(0, MAX_SIMILAR).map((c) => toPublicCard(others, c));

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
    ...(defaultSku ? { default_sku_id: defaultSku } : {}),
    similar_items: similarItems,
  };
}

export interface PublicComplementaryResult {
  readonly status: "SHOW" | "NO_SHOW";
  readonly items: PublicCatalogCard[];
}

// Step 16.6 (S12.04b): Owner-reviewed complementary products for C03.1 product
// detail only. Never shown in checkout; excludes stale, out-of-stock,
// unreviewed, unpublished, or disabled-channel offers; reads in at most two
// flat D1 queries (no per-product loop).
export async function listPublicComplementaryProducts(
  db: D1Database,
  slug: string,
  options: ProductDetailOptions,
): Promise<PublicComplementaryResult> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const surface: Surface = options.surface ?? "shop";
  const channels = enabledChannels(options.flags, surface);
  if (channels.size === 0) return { status: "NO_SHOW", items: [] };

  const links = await db
    .prepare(
      `SELECT c.complementary_product_id, c.relation_kind
       FROM complementary_product_links c
       JOIN currently_reviewed_complementary_links v ON v.id = c.id
       JOIN products src ON src.id = c.source_product_id
       WHERE src.slug = ?
         AND src.status = 'PUBLISHED'
         AND src.scope = 'educational'
         AND c.active = 1
       LIMIT 12`,
    )
    .bind(slug)
    .all<{ complementary_product_id: string; relation_kind: string }>();

  if (links.results.length === 0) return { status: "NO_SHOW", items: [] };

  const rankOf = (kind: string) => {
    const idx = (RELATION_PRIORITY as readonly string[]).indexOf(kind);
    return idx === -1 ? RELATION_PRIORITY.length : idx;
  };
  const orderedLinks = [...links.results].sort(
    (a, b) => rankOf(a.relation_kind) - rankOf(b.relation_kind),
  );
  const compIds = [...new Set(orderedLinks.map((row) => row.complementary_product_id))];
  const placeholders = compIds.map(() => "?").join(", ");
  const catalog = await readCatalog(db, {
    where: `p.id IN (${placeholders})`,
    binds: compIds,
    limit: compIds.length,
  });

  const byId = new Map(catalog.products.map((prod) => [prod.id, prod]));
  const items: PublicCatalogCard[] = [];
  for (const id of compIds) {
    if (items.length >= 4) break;
    const prod = byId.get(id);
    if (prod === undefined) continue;
    const best = pickBestCandidate(catalog, prod, channels, nowIso, options.laklakLinks);
    if (best === null || best.offer.action === null || !best.offer.fresh || best.offer.availability === "out_of_stock") {
      continue;
    }
    items.push(toPublicCard(catalog, best));
  }

  return { status: items.length > 0 ? "SHOW" : "NO_SHOW", items };
}

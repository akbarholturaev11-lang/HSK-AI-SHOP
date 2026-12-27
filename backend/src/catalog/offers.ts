// Step 4.4. Public offer projection (PLAN S01.03, S11.02a, S13.02 public
// catalog row; migration 0012_offer_destination.sql).
//
// One canonical SKU carries independent LakLak and China offers. The public
// projection shows, per offer, the price, verified availability, who sells
// it and how fresh the facts are. It never shows private cost, supplier
// sources, evidence, actors or internal states.
//
//   - Fresh, verified local (LakLak) stock wins: it is the primary action.
//   - Verified local zero disables the LakLak action and routes the same SKU
//     to its own eligible China offer, never to another SKU.
//   - Unknown or stale is not zero: the LakLak card shows "unknown" with its
//     action disabled, and nothing is routed because of it. An eligible China
//     offer stays available on its own terms.
//   - A China offer appears only when eligible: published, channel enabled,
//     new orders not paused, fresh verified supplier availability, a price
//     and a delivery estimate. Otherwise it is left out, not shown disabled.
// Channel switches come from release flags (all off until an authorized
// release), so nothing is purchasable by default.
import type { Channel } from "./index";

export const CATALOG_FLAGS = {
  laklak: "catalog.laklak",
  china: "catalog.china",
  // The parent HSK AI app gates China recommendations separately (S01.03).
  parentChina: "parent.china",
} as const;

export type Surface = "shop" | "parent";
export type LaklakLinkPolicy = "direct_product_only";

// Only the official marketplace's canonical product routes, not seller,
// search or redirect endpoints. Match the raw string, so URL normalization
// cannot admit credentials, ports, fragments, queries or encoded segments.
export const isDirectLaklakProductUrl = (url: string | null): url is string =>
  url !== null && /^https:\/\/laklak\.tj\/(?:tg|ru|en)\/products\/[1-9][0-9]{0,11}(?![\s\S])/.test(url);

// Channels a surface may show, from release flags. Unknown or false is off.
export function enabledChannels(flags: Readonly<Record<string, boolean>>, surface: Surface): ReadonlySet<Channel> {
  const on = new Set<Channel>();
  if (flags[CATALOG_FLAGS.laklak] === true) on.add("laklak");
  if (flags[CATALOG_FLAGS.china] === true && (surface === "shop" || flags[CATALOG_FLAGS.parentChina] === true)) on.add("china");
  return on;
}

// The channels open to a guest outside the ambient flags: production opens
// LakLak alone, and only as a direct link to the official product page.
export interface PublicChannels {
  flags: Readonly<Record<string, boolean>>;
  laklakLinks?: LaklakLinkPolicy;
}

export function publicChannels(config: { releaseFlags: Readonly<Record<string, boolean>>; guestShopLaklak: boolean }): PublicChannels {
  return config.guestShopLaklak
    ? { flags: { [CATALOG_FLAGS.laklak]: true }, laklakLinks: "direct_product_only" }
    : { flags: config.releaseFlags };
}

export type PublicAvailability = "in_stock" | "out_of_stock" | "unknown";

export type OfferAction = { kind: "link_out"; url: string } | { kind: "preorder" };

export interface PublicOffer {
  offer_id: string;
  channel: Channel;
  // Who sells and fulfils: LakLak for its listing, the Shop for China preorder.
  sold_by: "laklak" | "hsk_ai_shop";
  price_tjs_minor: number | null;
  availability: PublicAvailability;
  // Only with fresh verified stock.
  available_qty?: number;
  observed_at: string | null;
  stale_after: string | null;
  fresh: boolean;
  eta_min_days?: number;
  eta_max_days?: number;
  // null when the action is disabled (stale, unknown, zero, missing link).
  action: OfferAction | null;
}

export interface PublicSku {
  sku_id: string;
  pack_qty: number;
  attributes: Record<string, string>;
  offers: PublicOffer[];
  primary: Channel | null;
  // Why China is primary: the local listing is verifiably out of stock.
  route_reason?: "local_stockout";
}

export interface PublicProduct {
  product_id: string;
  slug: string;
  title_tj: string;
  title_ru: string;
  description_tj: string | null;
  description_ru: string | null;
  categories: string[];
  tags: string[];
  skus: PublicSku[];
}

export interface ProjectionOptions {
  now?: Date;
  channels: ReadonlySet<Channel>;
  laklakLinks?: LaklakLinkPolicy | undefined;
}

export interface OfferRow {
  id: string;
  sku_id: string;
  channel: Channel;
  status: string;
  price_tjs_minor: number | null;
  availability_state: PublicAvailability;
  available_qty: number | null;
  observed_at: string | null;
  expires_at: string | null;
  eta_min_days: number | null;
  eta_max_days: number | null;
  destination_ref: string | null;
}

export const hasFreshOfferObservation = (observedAt: string | null, expiresAt: string | null, now: string) =>
  observedAt !== null && expiresAt !== null && observedAt <= now && expiresAt > now;
const fresh = (r: OfferRow, now: string) => hasFreshOfferObservation(r.observed_at, r.expires_at, now);
const verifiedZero = (r: OfferRow, now: string) => fresh(r, now) && (r.availability_state === "out_of_stock" || (r.availability_state === "in_stock" && r.available_qty === 0));
const verifiedStock = (r: OfferRow, now: string) => fresh(r, now) && r.availability_state === "in_stock" && r.available_qty !== 0;

function laklakOffer(r: OfferRow, now: string, linkPolicy?: LaklakLinkPolicy): PublicOffer {
  // Stock belongs to an eligible listing, not just to a stored offer row.
  const acceptedDestination = linkPolicy !== "direct_product_only" || isDirectLaklakProductUrl(r.destination_ref);
  const isFresh = acceptedDestination && fresh(r, now);
  const availability: PublicAvailability = isFresh ? (verifiedZero(r, now) ? "out_of_stock" : r.availability_state) : "unknown";
  const destination = acceptedDestination ? r.destination_ref : null;
  const linkable = availability === "in_stock" && destination !== null && r.price_tjs_minor !== null && r.price_tjs_minor > 0;
  return {
    offer_id: r.id,
    channel: "laklak",
    sold_by: "laklak",
    price_tjs_minor: acceptedDestination ? r.price_tjs_minor : null,
    availability,
    ...(availability === "in_stock" && r.available_qty !== null ? { available_qty: r.available_qty } : {}),
    observed_at: acceptedDestination ? r.observed_at : null,
    stale_after: acceptedDestination ? r.expires_at : null,
    fresh: isFresh,
    action: linkable ? { kind: "link_out", url: destination } : null,
  };
}

function chinaEligible(r: OfferRow, now: string): boolean {
  return (
    verifiedStock(r, now) &&
    r.price_tjs_minor !== null &&
    r.price_tjs_minor > 0 &&
    r.eta_min_days !== null &&
    r.eta_max_days !== null
  );
}

function chinaOffer(r: OfferRow): PublicOffer {
  return {
    offer_id: r.id,
    channel: "china",
    sold_by: "hsk_ai_shop",
    price_tjs_minor: r.price_tjs_minor,
    availability: "in_stock",
    observed_at: r.observed_at,
    stale_after: r.expires_at,
    fresh: true,
    eta_min_days: r.eta_min_days as number,
    eta_max_days: r.eta_max_days as number,
    action: { kind: "preorder" },
  };
}

// The public view of one SKU's offers, with the primary action.
export function projectSku(rows: readonly OfferRow[], channels: ReadonlySet<Channel>, newOrdersPaused: boolean, now: string, laklakLinks?: LaklakLinkPolicy): Pick<PublicSku, "offers" | "primary" | "route_reason"> {
  const local = rows.find((r) => r.channel === "laklak" && r.status === "PUBLISHED" && channels.has("laklak"));
  const china = rows.find(
    (r) => r.channel === "china" && r.status === "PUBLISHED" && channels.has("china") && !newOrdersPaused && chinaEligible(r, now),
  );
  const offers: PublicOffer[] = [];
  const l = local === undefined ? null : laklakOffer(local, now, laklakLinks);
  if (l !== null) offers.push(l);
  if (china !== undefined) offers.push(chinaOffer(china));
  if (l?.action) return { offers, primary: "laklak" };
  if (l?.availability === "out_of_stock") {
    return china === undefined ? { offers, primary: null } : { offers, primary: "china", route_reason: "local_stockout" };
  }
  return { offers, primary: china === undefined ? null : "china" };
}

// The public product card: published educational product, active SKUs and
// their eligible offers. null when the product is not public.
export async function publicProduct(db: D1Database, slug: string, options: ProjectionOptions): Promise<PublicProduct | null> {
  const now = (options.now ?? new Date()).toISOString();
  const product = await db
    .prepare("SELECT id, slug, title_tj, title_ru, description_tj, description_ru, tags FROM products WHERE slug = ? AND status = 'PUBLISHED' AND scope = 'educational'")
    .bind(slug)
    .first<{ id: string; slug: string; title_tj: string; title_ru: string; description_tj: string | null; description_ru: string | null; tags: string }>();
  if (product === null) return null;
  const categories = (
    await db
      .prepare("SELECT c.slug FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ? AND c.status = 'ACTIVE' ORDER BY c.sort_order, c.slug")
      .bind(product.id)
      .all<{ slug: string }>()
  ).results.map((r) => r.slug);
  const skus = (
    await db
      .prepare("SELECT id, pack_qty, variant_attributes FROM skus WHERE product_id = ? AND status = 'ACTIVE' ORDER BY pack_qty, variant_key")
      .bind(product.id)
      .all<{ id: string; pack_qty: number; variant_attributes: string }>()
  ).results;
  const paused = (await db.prepare("SELECT active FROM shop_pauses WHERE id = 'new_orders'").first<{ active: number }>())?.active === 1;
  const out: PublicSku[] = [];
  for (const s of skus) {
    const rows = (
      await db
        .prepare(
          "SELECT id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, observed_at, expires_at, eta_min_days, eta_max_days, destination_ref FROM offers WHERE sku_id = ?",
        )
        .bind(s.id)
        .all<OfferRow>()
    ).results;
    // Preparing a variant must not show it: its name and attributes become
    // public only with an offer that was published through the offer gate.
    if (!rows.some((r) => r.status !== "DRAFT")) continue;
    out.push({ sku_id: s.id, pack_qty: s.pack_qty, attributes: JSON.parse(s.variant_attributes) as Record<string, string>, ...projectSku(rows, options.channels, paused, now, options.laklakLinks) });
  }
  return {
    product_id: product.id,
    slug: product.slug,
    title_tj: product.title_tj,
    title_ru: product.title_ru,
    description_tj: product.description_tj,
    description_ru: product.description_ru,
    categories,
    tags: JSON.parse(product.tags) as string[],
    skus: out,
  };
}

// Everything a public page shows about its goods, read in one trip to the
// database. The database is far from the buyer's edge (about 160 ms a trip),
// so the number of trips must never grow with the number of goods. One batch is
// also one transaction: a page never mixes two states of the catalog.
import type { PublicCategory } from "@hsk-ai-shop/shared";
import { PUBLIC_SKU_MEDIA_PREDICATE } from "../media";
import type { OfferRow } from "./offers";

export interface CatalogProductRow {
  id: string;
  slug: string;
  title_tj: string;
  title_ru: string;
  description_tj: string | null;
  description_ru: string | null;
  tags: string;
  updated_at: string;
}

export interface CatalogSkuRow {
  id: string;
  product_id: string;
  pack_qty: number;
  variant_key: string;
  variant_attributes: string;
  variant_names: string | null;
}

export interface CatalogMediaRow {
  id: string;
  sku_id: string;
  alt_tj: string;
  alt_ru: string;
  webp_width: number;
  webp_height: number;
  webp_sha256: string;
  sort_order: number;
}

export interface CatalogRows {
  categories: PublicCategory[];
  newOrdersPaused: boolean;
  products: CatalogProductRow[];
  /** Active category slugs of a product, in shelf order. */
  categoriesOf(productId: string): string[];
  skusOf(productId: string): CatalogSkuRow[];
  offersOf(skuId: string): OfferRow[];
  /** Approved photos only, in their order. */
  mediaOf(skuId: string): CatalogMediaRow[];
}

/** Which published goods to read: a condition on `p`, an order and a limit. */
export interface CatalogPick {
  where?: string;
  binds?: readonly (string | number)[];
  limit: number;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): (id: string) => T[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return (id) => groups.get(id) ?? [];
}

export async function readCatalog(db: D1Database, pick: CatalogPick): Promise<CatalogRows> {
  const binds = [...(pick.binds ?? []), pick.limit];
  const picked = (columns: string) => `
    SELECT ${columns} FROM products p
    WHERE p.status = 'PUBLISHED' AND p.scope = 'educational'${pick.where ? ` AND (${pick.where})` : ""}
    ORDER BY p.updated_at DESC, p.slug ASC LIMIT ?`;
  const ids = picked("p.id");
  const activeSkus = `SELECT s.id FROM skus s WHERE s.status = 'ACTIVE' AND s.product_id IN (${ids})`;

  const [categories, paused, products, shelves, skus, offers, media] = await db.batch([
    db.prepare("SELECT slug, label_tj, label_ru, sort_order FROM categories WHERE status = 'ACTIVE' ORDER BY sort_order, slug"),
    db.prepare("SELECT active FROM shop_pauses WHERE id = 'new_orders'"),
    db.prepare(picked("p.id, p.slug, p.title_tj, p.title_ru, p.description_tj, p.description_ru, p.tags, p.updated_at")).bind(...binds),
    db.prepare(`
      SELECT pc.product_id, c.slug FROM product_categories pc
      JOIN categories c ON c.id = pc.category_id
      WHERE c.status = 'ACTIVE' AND pc.product_id IN (${ids})
      ORDER BY c.sort_order, c.slug`).bind(...binds),
    db.prepare(`
      SELECT id, product_id, pack_qty, variant_key, variant_attributes, variant_names FROM skus
      WHERE status = 'ACTIVE' AND product_id IN (${ids})
      ORDER BY pack_qty, variant_key`).bind(...binds),
    db.prepare(`
      SELECT id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty,
             observed_at, expires_at, eta_min_days, eta_max_days, destination_ref
      FROM offers WHERE sku_id IN (${activeSkus})`).bind(...binds),
    db.prepare(`
      SELECT id, sku_id, alt_tj, alt_ru, webp_width, webp_height, webp_sha256, sort_order FROM sku_media
      WHERE sku_id IN (${activeSkus}) AND ${PUBLIC_SKU_MEDIA_PREDICATE}
      ORDER BY sort_order ASC, id ASC`).bind(...binds),
  ]) as [
    D1Result<PublicCategory>, D1Result<{ active: number }>, D1Result<CatalogProductRow>,
    D1Result<{ product_id: string; slug: string }>, D1Result<CatalogSkuRow>, D1Result<OfferRow>, D1Result<CatalogMediaRow>,
  ];

  const shelvesOf = groupBy(shelves.results, (row) => row.product_id);
  return {
    categories: categories.results,
    newOrdersPaused: paused.results[0]?.active === 1,
    products: products.results,
    categoriesOf: (productId) => shelvesOf(productId).map((row) => row.slug),
    skusOf: groupBy(skus.results, (row) => row.product_id),
    offersOf: groupBy(offers.results, (row) => row.sku_id),
    mediaOf: groupBy(media.results, (row) => row.sku_id),
  };
}

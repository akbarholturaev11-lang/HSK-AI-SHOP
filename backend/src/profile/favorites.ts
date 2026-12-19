// Step 8.1: Owner-scoped product-level favorites (PLAN S04.01h, C12.1).
// Double save creates exactly one favorite per (customer_id, product_id).
// Out-of-stock saved items are preserved truthfully without auto-removal.

export type FavoriteSourceFilter = "all" | "in_stock" | "china";

export type FavoriteAvailability = "in_stock" | "china_order" | "out_of_stock";

export interface FavoriteRow {
  id: string;
  customerId: string;
  productId: string;
  createdAt: string;
}

export interface SaveFavoriteResult {
  favorite: FavoriteRow;
  created: boolean;
}

export interface FavoriteProductItem {
  id: string;
  productId: string;
  slug: string;
  titleTj: string;
  titleRu: string;
  productStatus: string;
  hasInStock: boolean;
  hasChina: boolean;
  availability: FavoriteAvailability;
  minPriceTjsMinor: number | null;
  savedAt: string;
}

export interface ListFavoritesResult {
  customerId: string;
  filter: FavoriteSourceFilter;
  totalCount: number;
  items: FavoriteProductItem[];
}

function makeFavoriteId(): string {
  return `fav_${crypto.randomUUID().replace(/-/g, "")}`;
}

export async function saveFavorite(
  db: D1Database,
  customerId: string,
  productId: string,
  now = new Date().toISOString(),
  publicActiveAccount = false,
): Promise<SaveFavoriteResult> {
  const trimmedCustomer = customerId.trim();
  const trimmedProduct = productId.trim();
  if (!trimmedCustomer || !trimmedProduct) {
    throw new Error("customer_id_and_product_id_required");
  }

  if (!publicActiveAccount) {
    const product = await db
      .prepare("SELECT id FROM products WHERE id = ?")
      .bind(trimmedProduct)
      .first<{ id: string }>();
    if (!product) {
      throw new Error("product_not_found");
    }
  }

  const candidateId = makeFavoriteId();
  // The mounted web route revalidates authorization and publication in
  // the same write, so a disappearing account/product cannot gain a favorite.
  const insertResult = publicActiveAccount ? await db.prepare(
    `INSERT OR IGNORE INTO customer_favorites (id,customer_id,product_id,created_at)
     SELECT ?1,c.id,p.id,?4 FROM customers c JOIN products p ON p.id=?3
     WHERE c.id=?2 AND c.status='active' AND p.status='PUBLISHED' AND p.scope='educational'`,
  ).bind(candidateId, trimmedCustomer, trimmedProduct, now).run()
    : await db.prepare(`INSERT OR IGNORE INTO customer_favorites (id,customer_id,product_id,created_at) VALUES (?,?,?,?)`)
      .bind(candidateId, trimmedCustomer, trimmedProduct, now).run();

  const row = await db.prepare(
    `SELECT f.id,f.customer_id,f.product_id,f.created_at
     FROM customer_favorites f JOIN customers c ON c.id=f.customer_id JOIN products p ON p.id=f.product_id
     WHERE f.customer_id=?1 AND f.product_id=?2
       AND (?3=0 OR (c.status='active' AND p.status='PUBLISHED' AND p.scope='educational'))`,
  ).bind(trimmedCustomer, trimmedProduct, publicActiveAccount ? 1 : 0).first<{
    id: string; customer_id: string; product_id: string; created_at: string;
  }>();

  if (!row) {
    throw new Error(publicActiveAccount ? "favorite_unavailable" : "favorite_persist_failed");
  }

  return {
    favorite: {
      id: row.id,
      customerId: row.customer_id,
      productId: row.product_id,
      createdAt: row.created_at,
    },
    created: (insertResult.meta.changes ?? 0) > 0,
  };
}

export async function removeFavorite(
  db: D1Database,
  customerId: string,
  productId: string,
  activeAccountOnly = false,
  expectedFavoriteId: string | null = null,
): Promise<{ removed: boolean }> {
  const res = await db
    .prepare(
      `DELETE FROM customer_favorites
       WHERE customer_id=?1 AND product_id=?2 AND (?4 IS NULL OR id=?4)
         AND (?3=0 OR EXISTS (SELECT 1 FROM customers c WHERE c.id=?1 AND c.status='active'))`,
    )
    .bind(customerId.trim(), productId.trim(), activeAccountOnly ? 1 : 0, expectedFavoriteId)
    .run();

  return { removed: (res.meta.changes ?? 0) > 0 };
}

interface RawFavoriteJoinRow {
  id: string;
  product_id: string;
  slug: string;
  title_tj: string;
  title_ru: string;
  product_status: string;
  created_at: string;
  has_in_stock: number;
  has_china: number;
  min_price_tjs_minor: number | null;
}

export async function listFavorites(
  db: D1Database,
  customerId: string,
  filter: FavoriteSourceFilter = "all",
): Promise<ListFavoritesResult> {
  const trimmedCustomer = customerId.trim();

  const res = await db
    .prepare(
      `SELECT
         f.id AS id,
         f.product_id AS product_id,
         p.slug AS slug,
         p.title_tj AS title_tj,
         p.title_ru AS title_ru,
         p.status AS product_status,
         f.created_at AS created_at,
         COALESCE(MAX(CASE
           WHEN o.channel = 'laklak' AND o.status = 'PUBLISHED' AND o.availability_state = 'in_stock'
           THEN 1 ELSE 0 END), 0) AS has_in_stock,
         COALESCE(MAX(CASE
           WHEN o.channel = 'china' AND o.status = 'PUBLISHED'
           THEN 1 ELSE 0 END), 0) AS has_china,
         MIN(CASE
           WHEN o.status = 'PUBLISHED' AND o.price_tjs_minor IS NOT NULL
           THEN o.price_tjs_minor END) AS min_price_tjs_minor
       FROM customer_favorites f
       JOIN products p ON p.id = f.product_id
       LEFT JOIN skus s ON s.product_id = p.id AND s.status = 'ACTIVE'
       LEFT JOIN offers o ON o.sku_id = s.id
       WHERE f.customer_id = ?
       GROUP BY f.id, f.product_id, p.slug, p.title_tj, p.title_ru, p.status, f.created_at
       ORDER BY f.created_at DESC, f.id ASC`,
    )
    .bind(trimmedCustomer)
    .all<RawFavoriteJoinRow>();

  const allItems: FavoriteProductItem[] = (res.results ?? []).map((row) => {
    const hasInStock = row.has_in_stock === 1;
    const hasChina = row.has_china === 1;
    const availability: FavoriteAvailability = hasInStock
      ? "in_stock"
      : hasChina
        ? "china_order"
        : "out_of_stock";

    return {
      id: row.id,
      productId: row.product_id,
      slug: row.slug,
      titleTj: row.title_tj,
      titleRu: row.title_ru,
      productStatus: row.product_status,
      hasInStock,
      hasChina,
      availability,
      minPriceTjsMinor: row.min_price_tjs_minor,
      savedAt: row.created_at,
    };
  });

  const filteredItems =
    filter === "in_stock"
      ? allItems.filter((item) => item.hasInStock)
      : filter === "china"
        ? allItems.filter((item) => item.hasChina)
        : allItems;

  return {
    customerId: trimmedCustomer,
    filter,
    totalCount: allItems.length,
    items: filteredItems,
  };
}

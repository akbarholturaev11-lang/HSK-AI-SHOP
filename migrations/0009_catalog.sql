-- Step 4.1. Canonical catalog: Product, exact SKU and independent channel
-- Offer (PLAN S01.02, S06.01a, S06.01e; data dictionary 01 "Catalog").
--
-- categories   the authorized public taxonomy. Only goods for learning
--              Chinese are listed publicly; the four approved starting
--              categories are seeded here and more can be added later.
-- products     stable localized identity. scope 'custom' marks a Custom
--              order exception item: it is never listed publicly.
--              category_ids is the authoritative list, written under the
--              revision guard; each change also appends to
--              product_category_sets, whose trigger keeps the
--              product_categories join table in step with the row.
-- skus         one exact variant and pack of a product. variant_key is the
--              normalized identity (pack quantity plus sorted attributes),
--              unique per product, so two sources for the same exact pack
--              resolve to one SKU and a different pack stays distinct.
-- offers       one independent offer per SKU and sales channel. Price and
--              availability are channel facts; unknown is not zero.
-- Supplier sources (4.2), bundle components (4.3) and the public projection
-- (4.4) build on these tables in their own steps.

CREATE TABLE categories (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'cat_*' AND length(id) BETWEEN 5 AND 64),
  slug TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z]*' AND slug NOT GLOB '*[^a-z0-9-]*' AND length(slug) BETWEEN 2 AND 48),
  label_tj TEXT NOT NULL CHECK (length(label_tj) BETWEEN 1 AND 48),
  label_ru TEXT NOT NULL CHECK (length(label_ru) BETWEEN 1 AND 48),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'HIDDEN')),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 1000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL
);

-- Labels follow the approved TJ/RU copy (copy-tj-ru.md).
INSERT INTO categories (id, slug, label_tj, label_ru, sort_order, last_operation_key) VALUES
  ('cat_writing', 'writing', 'Хат', 'Письмо', 10, 'seed:0009_catalog'),
  ('cat_memorization', 'memorization', 'Ҳифз', 'Запоминание', 20, 'seed:0009_catalog'),
  ('cat_books', 'books', 'Китобҳо', 'Книги', 30, 'seed:0009_catalog'),
  ('cat_sets', 'sets', 'Маҷмуаҳо', 'Наборы', 40, 'seed:0009_catalog');

CREATE TABLE products (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'prd_*' AND length(id) BETWEEN 10 AND 64),
  slug TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*' AND slug NOT GLOB '*--*' AND slug NOT GLOB '*-' AND length(slug) BETWEEN 2 AND 80),
  title_tj TEXT NOT NULL CHECK (length(title_tj) BETWEEN 1 AND 160),
  title_ru TEXT NOT NULL CHECK (length(title_ru) BETWEEN 1 AND 160),
  description_tj TEXT CHECK (description_tj IS NULL OR length(description_tj) BETWEEN 1 AND 4000),
  description_ru TEXT CHECK (description_ru IS NULL OR length(description_ru) BETWEEN 1 AND 4000),
  scope TEXT NOT NULL CHECK (scope IN ('educational', 'custom')),
  category_ids TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(category_ids) AND json_type(category_ids) = 'array' AND length(category_ids) <= 512),
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array' AND length(tags) <= 1024),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'UNPUBLISHED')),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  -- A Custom exception item is never listed publicly (S01.02).
  CHECK (status <> 'PUBLISHED' OR scope = 'educational')
);

CREATE TABLE product_categories (
  product_id TEXT NOT NULL REFERENCES products (id),
  category_id TEXT NOT NULL REFERENCES categories (id),
  PRIMARY KEY (product_id, category_id)
);
CREATE INDEX product_categories_by_category ON product_categories (category_id, product_id);

-- Every change of a product's categories appends one row here, written in
-- the same guarded batch as the product revision it belongs to. The trigger
-- below rebuilds product_categories from it, so the join table always
-- matches products.category_ids and the history of category changes stays.
CREATE TABLE product_category_sets (
  product_id TEXT NOT NULL REFERENCES products (id),
  product_revision INTEGER NOT NULL CHECK (product_revision >= 1),
  category_ids TEXT NOT NULL CHECK (json_valid(category_ids) AND json_type(category_ids) = 'array' AND length(category_ids) <= 512),
  set_by TEXT NOT NULL CHECK (length(set_by) BETWEEN 1 AND 160),
  set_at TEXT NOT NULL,
  PRIMARY KEY (product_id, product_revision)
);

CREATE TRIGGER product_category_sets_apply AFTER INSERT ON product_category_sets
BEGIN
  DELETE FROM product_categories WHERE product_id = NEW.product_id;
  INSERT INTO product_categories (product_id, category_id)
    SELECT DISTINCT NEW.product_id, value FROM json_each(NEW.category_ids);
END;

CREATE TRIGGER product_category_sets_no_change BEFORE UPDATE ON product_category_sets
BEGIN
  SELECT RAISE(ABORT, 'category history is append-only');
END;

CREATE TRIGGER product_category_sets_no_delete BEFORE DELETE ON product_category_sets
BEGIN
  SELECT RAISE(ABORT, 'category history is append-only');
END;

-- Backstop for the publish rule checked in code: a published product is
-- educational and sits in at least one active public category.
CREATE TRIGGER products_publish_needs_category BEFORE UPDATE OF status ON products
WHEN NEW.status = 'PUBLISHED' AND NOT EXISTS (
  SELECT 1 FROM json_each(NEW.category_ids) j JOIN categories c ON c.id = j.value WHERE c.status = 'ACTIVE'
)
BEGIN
  SELECT RAISE(ABORT, 'publish_needs_category');
END;

CREATE TRIGGER products_no_delete BEFORE DELETE ON products
BEGIN
  SELECT RAISE(ABORT, 'products are unpublished, never deleted');
END;

CREATE TABLE skus (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'sku_*' AND length(id) BETWEEN 10 AND 64),
  product_id TEXT NOT NULL REFERENCES products (id),
  variant_key TEXT NOT NULL CHECK (variant_key GLOB 'pack=[1-9]*' AND length(variant_key) <= 512),
  variant_attributes TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(variant_attributes) AND json_type(variant_attributes) = 'object' AND length(variant_attributes) <= 512),
  pack_qty INTEGER NOT NULL CHECK (pack_qty BETWEEN 1 AND 10000),
  barcode TEXT CHECK (barcode IS NULL OR (barcode NOT GLOB '*[^0-9]*' AND length(barcode) BETWEEN 8 AND 14)),
  weight_g INTEGER CHECK (weight_g IS NULL OR weight_g BETWEEN 1 AND 100000),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  UNIQUE (product_id, variant_key)
);
CREATE UNIQUE INDEX skus_barcode ON skus (barcode) WHERE barcode IS NOT NULL;

CREATE TRIGGER skus_no_delete BEFORE DELETE ON skus
BEGIN
  SELECT RAISE(ABORT, 'skus are retired, never deleted');
END;

CREATE TABLE offers (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'ofr_*' AND length(id) BETWEEN 10 AND 64),
  sku_id TEXT NOT NULL REFERENCES skus (id),
  channel TEXT NOT NULL CHECK (channel IN ('laklak', 'china')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'UNPUBLISHED')),
  price_tjs_minor INTEGER CHECK (price_tjs_minor IS NULL OR price_tjs_minor BETWEEN 0 AND 100000000),
  availability_state TEXT NOT NULL DEFAULT 'unknown' CHECK (availability_state IN ('unknown', 'in_stock', 'out_of_stock')),
  available_qty INTEGER CHECK (available_qty IS NULL OR available_qty >= 0),
  observed_at TEXT,
  expires_at TEXT,
  eta_min_days INTEGER CHECK (eta_min_days IS NULL OR eta_min_days BETWEEN 0 AND 365),
  eta_max_days INTEGER CHECK (eta_max_days IS NULL OR eta_max_days BETWEEN 0 AND 365),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  UNIQUE (sku_id, channel),
  CHECK (eta_min_days IS NULL OR eta_max_days IS NULL OR eta_min_days <= eta_max_days),
  -- Unknown is not zero: a count is only stored with a known state.
  CHECK (availability_state <> 'unknown' OR available_qty IS NULL),
  CHECK (availability_state <> 'out_of_stock' OR available_qty IS NULL OR available_qty = 0)
);

CREATE TRIGGER offers_no_delete BEFORE DELETE ON offers
BEGIN
  SELECT RAISE(ABORT, 'offers are unpublished, never deleted');
END;

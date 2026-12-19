-- Step 4.2. Supplier sources on exact variants and material catalog
-- revisions (PLAN S06.01b, S06.01d; catalog row "supplier_sources" of the
-- S13.01 data dictionary).
--
-- supplier_sources: one SKU may have several independent supplier listings.
-- Each keeps its own identity, link, origin, verified terms and evidence
-- time. The listing's exact variant must equal the SKU's variant_key, so a
-- different pack is never attached silently. Identity columns never change;
-- a source is retired, never deleted.
--
-- Two counters on a source:
--   revision           technical, advanced by every guarded write
--                      (including a freshness poll), used for concurrency;
--   material_revision  advanced only when a material term changes, and keyed
--                      to an immutable catalog_revisions row.
-- A poll that finds the same terms refreshes observed_at, expires_at and the
-- evidence reference and writes no material revision.
CREATE TABLE supplier_sources (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'src_*' AND length(id) = 26),
  sku_id TEXT NOT NULL REFERENCES skus (id),
  provider TEXT NOT NULL CHECK (length(provider) BETWEEN 2 AND 32 AND provider NOT GLOB '*[^a-z0-9-]*'),
  listing_ref TEXT NOT NULL CHECK (length(listing_ref) BETWEEN 1 AND 128),
  exact_variant_ref TEXT NOT NULL CHECK (length(exact_variant_ref) BETWEEN 1 AND 128),
  variant_key TEXT NOT NULL CHECK (variant_key GLOB 'pack=[1-9]*'),
  verified_url TEXT NOT NULL CHECK (verified_url GLOB 'https://?*' AND length(verified_url) <= 2048),
  origin_country TEXT NOT NULL CHECK (length(origin_country) = 2 AND origin_country NOT GLOB '*[^A-Z]*'),
  origin_region TEXT CHECK (origin_region IS NULL OR length(origin_region) BETWEEN 1 AND 64),
  verification_state TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_state IN ('UNVERIFIED', 'VERIFIED')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RETIRED')),
  source_price_minor INTEGER CHECK (source_price_minor IS NULL OR source_price_minor > 0),
  currency TEXT CHECK (currency IS NULL OR (length(currency) = 3 AND currency NOT GLOB '*[^A-Z]*')),
  moq INTEGER CHECK (moq IS NULL OR moq >= 1),
  availability_state TEXT NOT NULL DEFAULT 'unknown' CHECK (availability_state IN ('unknown', 'in_stock', 'out_of_stock')),
  source_qty INTEGER CHECK (source_qty IS NULL OR source_qty >= 0),
  weight_g INTEGER CHECK (weight_g IS NULL OR weight_g > 0),
  dimensions TEXT CHECK (dimensions IS NULL OR (json_valid(dimensions) AND json_type(dimensions) = 'object')),
  quality_notes TEXT CHECK (quality_notes IS NULL OR length(quality_notes) BETWEEN 1 AND 500),
  evidence_ref TEXT REFERENCES evidence_objects (id),
  observed_at TEXT,
  expires_at TEXT,
  material_revision INTEGER NOT NULL DEFAULT 1 CHECK (material_revision >= 1),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  UNIQUE (provider, listing_ref, exact_variant_ref),
  -- No price without its currency.
  CHECK (source_price_minor IS NULL OR currency IS NOT NULL),
  -- Unknown is not zero.
  CHECK (availability_state <> 'unknown' OR source_qty IS NULL),
  CHECK (availability_state <> 'out_of_stock' OR source_qty IS NULL OR source_qty = 0),
  -- A verified source names its evidence and when it was seen and expires.
  CHECK (
    verification_state <> 'VERIFIED'
    OR (evidence_ref IS NOT NULL AND observed_at IS NOT NULL AND expires_at IS NOT NULL AND expires_at > observed_at)
  )
);

CREATE INDEX supplier_sources_by_sku ON supplier_sources (sku_id, status);

CREATE TRIGGER supplier_sources_identity_fixed
BEFORE UPDATE OF sku_id, provider, listing_ref, exact_variant_ref, variant_key ON supplier_sources
WHEN NEW.sku_id IS NOT OLD.sku_id
  OR NEW.provider IS NOT OLD.provider
  OR NEW.listing_ref IS NOT OLD.listing_ref
  OR NEW.exact_variant_ref IS NOT OLD.exact_variant_ref
  OR NEW.variant_key IS NOT OLD.variant_key
BEGIN
  SELECT RAISE(ABORT, 'source_identity_fixed');
END;

CREATE TRIGGER supplier_sources_no_delete
BEFORE DELETE ON supplier_sources
BEGIN
  SELECT RAISE(ABORT, 'supplier_sources_no_delete');
END;

-- Immutable material revisions of catalog entities. One row per material
-- revision, keyed by entity and number. A restore is a new row that names the
-- revision it copied; older rows never change, so accepted order snapshots and
-- history taken from them stay intact.
CREATE TABLE catalog_revisions (
  entity_type TEXT NOT NULL CHECK (entity_type IN ('product', 'sku', 'offer', 'source')),
  entity_id TEXT NOT NULL CHECK (length(entity_id) BETWEEN 4 AND 64),
  material_revision INTEGER NOT NULL CHECK (material_revision >= 1),
  row_revision INTEGER NOT NULL CHECK (row_revision >= 1),
  kind TEXT NOT NULL CHECK (kind IN ('create', 'change', 'restore', 'retire')),
  changed_fields TEXT NOT NULL CHECK (json_valid(changed_fields) AND json_type(changed_fields) = 'array'),
  before_values TEXT CHECK (before_values IS NULL OR (json_valid(before_values) AND json_type(before_values) = 'object')),
  after_values TEXT NOT NULL CHECK (json_valid(after_values) AND json_type(after_values) = 'object'),
  restored_from INTEGER CHECK (restored_from IS NULL OR restored_from >= 1),
  reason TEXT CHECK (reason IS NULL OR length(reason) BETWEEN 1 AND 200),
  evidence_ref TEXT,
  actor TEXT NOT NULL,
  operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id, material_revision),
  CHECK ((kind = 'create') = (before_values IS NULL)),
  CHECK ((kind = 'restore') = (restored_from IS NOT NULL)),
  CHECK (restored_from IS NULL OR restored_from < material_revision),
  CHECK (kind NOT IN ('restore', 'retire') OR reason IS NOT NULL)
);

CREATE TRIGGER catalog_revisions_no_update
BEFORE UPDATE ON catalog_revisions
BEGIN
  SELECT RAISE(ABORT, 'catalog_revisions_append_only');
END;

CREATE TRIGGER catalog_revisions_no_delete
BEFORE DELETE ON catalog_revisions
BEGIN
  SELECT RAISE(ABORT, 'catalog_revisions_append_only');
END;

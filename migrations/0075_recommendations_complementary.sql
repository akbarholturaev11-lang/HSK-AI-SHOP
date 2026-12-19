-- Step 16.6. Complementary product links & privacy-safe recommendation exclusions
-- (PLAN L543-555, L804; spec marketing-recommendations S12.04b, S12.04e, S12.04f;
-- spec admin-workflows S11.05a).
--
-- Curates compatible complementary pairs without any secondary personalization
-- control or speculative numeric scoring tables.

CREATE TABLE complementary_product_links (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'cpl_*' AND length(id) BETWEEN 10 AND 64),
  source_product_id TEXT NOT NULL REFERENCES products (id),
  complementary_product_id TEXT NOT NULL REFERENCES products (id),
  relation_kind TEXT NOT NULL CHECK (
    relation_kind IN (
      'workbook_pair',
      'writing_practice',
      'flashcards_pair',
      'audio_companion',
      'study_bundle_addon'
    )
  ),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source_product_id, complementary_product_id),
  CHECK (source_product_id <> complementary_product_id)
);

CREATE INDEX complementary_links_source_idx
  ON complementary_product_links (source_product_id, active);

CREATE TABLE recommendation_exclusions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rex_*' AND length(id) BETWEEN 10 AND 64),
  actor_hash TEXT NOT NULL CHECK (length(actor_hash) BETWEEN 8 AND 64),
  product_id TEXT REFERENCES products (id),
  exclusion_kind TEXT NOT NULL CHECK (
    exclusion_kind IN ('dismissed', 'privacy_opt_out', 'already_purchased', 'replenishment_cooldown')
  ),
  expires_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (actor_hash, product_id, exclusion_kind)
);

CREATE INDEX recommendation_exclusions_actor_idx
  ON recommendation_exclusions (actor_hash, exclusion_kind);

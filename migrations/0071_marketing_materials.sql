-- Step 16.2 (P5): Bilingual marketing materials (TJ/RU), reusable product media links,
-- and extensible authorized organic social destinations (Instagram @hskai.shop, Telegram @hskaishop)
-- strictly separated from transactional bot identity.
-- Sources: PLAN data dictionary 08; S12.01a, S12.01b, S12.02b, S17.03g.

CREATE TABLE social_destinations (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'dst_*' AND length(id) BETWEEN 6 AND 64),
  platform TEXT NOT NULL CHECK (platform IN ('instagram', 'telegram', 'future_approved')),
  provider TEXT NOT NULL CHECK (provider IN ('zernio', 'telegram_channel', 'instagram_graph')),
  handle TEXT NOT NULL CHECK (length(handle) BETWEEN 2 AND 80),
  external_account_ref TEXT NOT NULL CHECK (length(external_account_ref) BETWEEN 2 AND 128),
  channel_role TEXT NOT NULL DEFAULT 'organic_marketing' CHECK (channel_role = 'organic_marketing'),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  capability_state TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (
    capability_state IN ('UNVERIFIED', 'VERIFIED', 'PAUSED', 'REVOKED')
  ),
  format_contract TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(format_contract)),
  verified_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (provider, external_account_ref)
);

CREATE INDEX idx_social_destinations_platform_state ON social_destinations(platform, capability_state, enabled);

CREATE TABLE marketing_materials (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'mat_*' AND length(id) BETWEEN 6 AND 64),
  creative_key TEXT NOT NULL CHECK (
    creative_key GLOB '[a-z0-9]*'
    AND creative_key NOT GLOB '*[^a-z0-9_-]*'
    AND length(creative_key) BETWEEN 3 AND 64
  ),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  locale TEXT NOT NULL CHECK (locale IN ('tg', 'ru')),
  headline TEXT NOT NULL CHECK (length(headline) BETWEEN 1 AND 160),
  body_copy TEXT NOT NULL CHECK (length(body_copy) BETWEEN 1 AND 4000),
  media_refs TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(media_refs) AND json_type(media_refs) = 'array'),
  public_link_id TEXT REFERENCES public_links(id),
  destination_id TEXT REFERENCES social_destinations(id),
  is_voluntary_share INTEGER NOT NULL DEFAULT 0 CHECK (is_voluntary_share IN (0, 1)),
  includes_customer_story INTEGER NOT NULL DEFAULT 0 CHECK (includes_customer_story IN (0, 1)),
  share_consent_evidence_ref TEXT CHECK (
    share_consent_evidence_ref IS NULL OR length(share_consent_evidence_ref) BETWEEN 1 AND 128
  ),
  rights_evidence_ref TEXT CHECK (
    rights_evidence_ref IS NULL OR length(rights_evidence_ref) BETWEEN 1 AND 128
  ),
  state TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    state IN ('DRAFT', 'READY', 'BLOCKED', 'PUBLISHED', 'ARCHIVED')
  ),
  blocker_code TEXT CHECK (
    blocker_code IS NULL OR blocker_code IN (
      'missing_media_rights',
      'unapproved_destination',
      'missing_share_consent',
      'personalized_share_identifier',
      'invalid_public_link'
    )
  ),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (creative_key, version, locale)
);

CREATE INDEX idx_marketing_materials_state ON marketing_materials(state, updated_at DESC);
CREATE INDEX idx_marketing_materials_dest ON marketing_materials(destination_id) WHERE destination_id IS NOT NULL;

CREATE TABLE material_products (
  material_id TEXT NOT NULL REFERENCES marketing_materials(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  sku_id TEXT REFERENCES skus(id),
  offer_id TEXT REFERENCES offers(id),
  PRIMARY KEY (material_id, product_id)
);

CREATE INDEX idx_material_products_product ON material_products(product_id, material_id);

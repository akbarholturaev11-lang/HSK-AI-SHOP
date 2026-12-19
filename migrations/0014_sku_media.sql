-- Step 5.2. SKU media provenance, rights and approved square 1:1 WebP
-- derivatives (PLAN S06.05a).
--
-- Every SKU media record binds an immutable original evidence_objects row
-- (never deleted, never lost) and optionally a versioned supplier_sources
-- association. Public rendering and optimized square WebP generation happen
-- ONLY after rights are verified AND accuracy is approved with localized
-- TJ/RU alt text. A mismatched or unlicensed image is blocked without losing
-- the original evidence binding.
CREATE TABLE sku_media (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'med_*' AND length(id) = 26),
  sku_id TEXT NOT NULL REFERENCES skus (id),
  evidence_id TEXT NOT NULL REFERENCES evidence_objects (id),
  source_id TEXT REFERENCES supplier_sources (id),
  source_material_revision INTEGER CHECK (source_material_revision IS NULL OR source_material_revision >= 1),
  rights_state TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (rights_state IN ('UNKNOWN', 'VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE', 'DENIED')),
  rights_note TEXT CHECK (rights_note IS NULL OR length(rights_note) BETWEEN 1 AND 300),
  accuracy_state TEXT NOT NULL DEFAULT 'PENDING' CHECK (accuracy_state IN ('PENDING', 'APPROVED', 'MISMATCHED')),
  accuracy_blocker TEXT CHECK (accuracy_blocker IS NULL OR accuracy_blocker IN ('color_mismatch', 'accessory_added', 'qty_mismatch', 'spec_mismatch', 'ai_altered_content')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'BLOCKED', 'RETIRED')),
  exact_color TEXT CHECK (exact_color IS NULL OR length(exact_color) BETWEEN 1 AND 32),
  alt_tj TEXT CHECK (alt_tj IS NULL OR length(alt_tj) BETWEEN 1 AND 240),
  alt_ru TEXT CHECK (alt_ru IS NULL OR length(alt_ru) BETWEEN 1 AND 240),
  webp_object_key TEXT CHECK (webp_object_key IS NULL OR (webp_object_key GLOB 'media/*.webp' AND length(webp_object_key) <= 128)),
  webp_width INTEGER CHECK (webp_width IS NULL OR (webp_width > 0 AND webp_width = webp_height)),
  webp_height INTEGER CHECK (webp_height IS NULL OR (webp_height > 0 AND webp_width = webp_height)),
  webp_byte_size INTEGER CHECK (webp_byte_size IS NULL OR webp_byte_size > 0),
  webp_sha256 TEXT CHECK (webp_sha256 IS NULL OR length(webp_sha256) = 64),
  preserved_rgb TEXT CHECK (preserved_rgb IS NULL OR preserved_rgb GLOB '#[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]'),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  UNIQUE (sku_id, evidence_id),
  CHECK ((source_id IS NULL) = (source_material_revision IS NULL)),
  -- Backstop: only rights-verified, accuracy-approved, square 1:1 WebP assets
  -- with localized TJ/RU alt text may be APPROVED for public rendering.
  CHECK (
    status <> 'APPROVED' OR (
      rights_state IN ('VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE')
      AND accuracy_state = 'APPROVED'
      AND accuracy_blocker IS NULL
      AND alt_tj IS NOT NULL
      AND alt_ru IS NOT NULL
      AND webp_object_key IS NOT NULL
      AND webp_width IS NOT NULL
      AND webp_height IS NOT NULL
      AND webp_width = webp_height
      AND webp_byte_size IS NOT NULL
      AND webp_sha256 IS NOT NULL
    )
  )
);

CREATE INDEX sku_media_by_sku ON sku_media (sku_id, status, sort_order, id);

CREATE TRIGGER sku_media_no_delete
BEFORE DELETE ON sku_media
BEGIN
  SELECT RAISE(ABORT, 'sku_media is blocked or retired, never deleted');
END;

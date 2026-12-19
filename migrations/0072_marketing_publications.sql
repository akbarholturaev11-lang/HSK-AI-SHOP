-- Step 16.3. Automatic gated publishing & Zernio receipt tracking
-- (PLAN L709-714, L760; spec marketing-recommendations S12.02a).
--
-- Links approved marketing_materials and social_destinations to existing
-- agent_jobs, outbox_events, and dispatch_deliveries. Enforces one durable
-- publication record per (material_id, destination_id) so a confirmed or
-- unknown channel never causes duplicate publication.

CREATE TABLE marketing_publications (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'mpub_*' AND length(id) BETWEEN 10 AND 64),
  material_id TEXT NOT NULL REFERENCES marketing_materials (id),
  destination_id TEXT NOT NULL REFERENCES social_destinations (id),
  job_id TEXT REFERENCES agent_jobs (id),
  outbox_event_id INTEGER REFERENCES outbox_events (id),
  delivery_id TEXT REFERENCES dispatch_deliveries (id),
  channel TEXT NOT NULL CHECK (channel IN ('instagram', 'telegram')),
  provider TEXT NOT NULL DEFAULT 'zernio' CHECK (provider IN ('zernio', 'telegram_channel')),
  state TEXT NOT NULL DEFAULT 'QUEUED' CHECK (
    state IN ('QUEUED', 'DISPATCHING', 'PUBLISHED', 'UNKNOWN', 'BLOCKED', 'HELD', 'CANCELLED')
  ),
  active_offer_id TEXT REFERENCES offers (id),
  blocker_code TEXT CHECK (blocker_code IS NULL OR length(blocker_code) <= 80),
  zernio_receipt_ref TEXT CHECK (zernio_receipt_ref IS NULL OR length(zernio_receipt_ref) <= 128),
  external_post_id TEXT CHECK (external_post_id IS NULL OR length(external_post_id) <= 128),
  external_post_url TEXT CHECK (external_post_url IS NULL OR length(external_post_url) <= 256),
  scheduled_for TEXT,
  published_at TEXT,
  last_revalidated_at TEXT,
  reconciled_at TEXT,
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  UNIQUE (material_id, destination_id),
  CHECK (state <> 'PUBLISHED' OR (zernio_receipt_ref IS NOT NULL AND published_at IS NOT NULL))
);

CREATE INDEX marketing_publications_material_idx
  ON marketing_publications (material_id, state, updated_at);

CREATE INDEX marketing_publications_active_idx
  ON marketing_publications (state, updated_at)
  WHERE state IN ('QUEUED', 'DISPATCHING', 'UNKNOWN', 'HELD');

CREATE TRIGGER marketing_publications_no_delete BEFORE DELETE ON marketing_publications
BEGIN
  SELECT RAISE(ABORT, 'marketing_publications are cancelled or held, never deleted');
END;

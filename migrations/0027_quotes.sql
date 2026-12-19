-- Step 9.3 (and 9.4 foundation): A03.2 Quote drafts and immutable quote versions
-- (PLAN S01.03, S01.04, S07.02c, S07.02d, S07.02e).
--
-- - quote_drafts   partial or complete proposal workspace per order; allows an
--                  agent to record partial supplier evidence and the owner to
--                  resume and complete the exact same draft after runner loss.
-- - quote_versions immutable issued quote revisions per order with explicit
--                  channel, contract_model, verified cost evidence, SKU,
--                  quantity, expiry deadline and auto-renew policy.

CREATE TABLE quote_drafts (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'qdr_*' AND length(id) BETWEEN 10 AND 64),
  order_id TEXT NOT NULL REFERENCES orders (id),
  job_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('china_catalog', 'custom_inquiry')),
  contract_model TEXT NOT NULL CHECK (contract_model IN ('salam_forward', 'wakalah_agency')),
  sku_id TEXT REFERENCES skus (id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  source_id TEXT,
  source_evidence_ref TEXT CHECK (source_evidence_ref IS NULL OR length(source_evidence_ref) BETWEEN 1 AND 160),
  source_unit_cost_minor INTEGER CHECK (source_unit_cost_minor IS NULL OR source_unit_cost_minor >= 0),
  source_currency TEXT CHECK (source_currency IS NULL OR length(source_currency) = 3),
  cost_verified INTEGER NOT NULL DEFAULT 0 CHECK (cost_verified IN (0, 1)),
  halal_eligible INTEGER NOT NULL DEFAULT 1 CHECK (halal_eligible IN (0, 1)),
  shipping_estimate_tjs_minor INTEGER CHECK (shipping_estimate_tjs_minor IS NULL OR shipping_estimate_tjs_minor >= 0),
  service_fee_tjs_minor INTEGER CHECK (service_fee_tjs_minor IS NULL OR service_fee_tjs_minor >= 0),
  quoted_total_tjs_minor INTEGER CHECK (quoted_total_tjs_minor IS NULL OR quoted_total_tjs_minor >= 0),
  expiry_hours INTEGER NOT NULL DEFAULT 24 CHECK (expiry_hours BETWEEN 1 AND 720),
  auto_renew INTEGER NOT NULL DEFAULT 1 CHECK (auto_renew IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_evidence', 'issued', 'discarded')),
  pending_reasons_json TEXT NOT NULL DEFAULT '[]' CHECK (
    json_valid(pending_reasons_json) AND
    json_type(pending_reasons_json) = 'array'
  ),
  owner_notes TEXT CHECK (owner_notes IS NULL OR length(owner_notes) <= 1000),
  updated_by_actor_type TEXT NOT NULL CHECK (updated_by_actor_type IN ('owner', 'agent', 'system')),
  updated_by_actor_id TEXT NOT NULL CHECK (length(updated_by_actor_id) BETWEEN 1 AND 160),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (channel = 'china_catalog' AND contract_model = 'salam_forward') OR
    (channel = 'custom_inquiry' AND contract_model = 'wakalah_agency')
  )
);

CREATE INDEX idx_quote_drafts_order ON quote_drafts (order_id, updated_at DESC, id DESC);

CREATE TABLE quote_versions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'qtv_*' AND length(id) BETWEEN 10 AND 64),
  order_id TEXT NOT NULL REFERENCES orders (id),
  draft_id TEXT REFERENCES quote_drafts (id),
  quote_revision INTEGER NOT NULL CHECK (quote_revision >= 1),
  supersedes_quote_id TEXT REFERENCES quote_versions (id),
  channel TEXT NOT NULL CHECK (channel IN ('china_catalog', 'custom_inquiry')),
  contract_model TEXT NOT NULL CHECK (contract_model IN ('salam_forward', 'wakalah_agency')),
  sku_id TEXT REFERENCES skus (id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  source_id TEXT,
  source_evidence_ref TEXT NOT NULL CHECK (length(source_evidence_ref) BETWEEN 1 AND 160),
  source_unit_cost_minor INTEGER NOT NULL CHECK (source_unit_cost_minor >= 0),
  source_currency TEXT NOT NULL CHECK (length(source_currency) = 3),
  shipping_estimate_tjs_minor INTEGER NOT NULL DEFAULT 0 CHECK (shipping_estimate_tjs_minor >= 0),
  service_fee_tjs_minor INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_tjs_minor >= 0),
  quoted_total_tjs_minor INTEGER NOT NULL CHECK (quoted_total_tjs_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'TJS' CHECK (currency = 'TJS'),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (
    status IN ('issued', 'accepted', 'expired', 'superseded', 'held_unresolved_funds')
  ),
  expiry_hours INTEGER NOT NULL DEFAULT 24 CHECK (expiry_hours BETWEEN 1 AND 720),
  auto_renew INTEGER NOT NULL DEFAULT 1 CHECK (auto_renew IN (0, 1)),
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  issued_by_actor_type TEXT NOT NULL CHECK (issued_by_actor_type IN ('owner', 'system')),
  issued_by_actor_id TEXT NOT NULL CHECK (length(issued_by_actor_id) BETWEEN 1 AND 160),
  material_change_reason TEXT CHECK (material_change_reason IS NULL OR length(material_change_reason) BETWEEN 1 AND 256),
  operation_key TEXT NOT NULL CHECK (length(operation_key) BETWEEN 8 AND 128),
  UNIQUE (order_id, quote_revision),
  UNIQUE (order_id, operation_key),
  CHECK (
    (channel = 'china_catalog' AND contract_model = 'salam_forward') OR
    (channel = 'custom_inquiry' AND contract_model = 'wakalah_agency')
  )
);

CREATE INDEX idx_quote_versions_order ON quote_versions (order_id, quote_revision DESC);
CREATE INDEX idx_quote_versions_expiry ON quote_versions (status, expires_at ASC);

CREATE TRIGGER quote_versions_no_delete BEFORE DELETE ON quote_versions
BEGIN
  SELECT RAISE(ABORT, 'quote_versions cannot be hard-deleted');
END;

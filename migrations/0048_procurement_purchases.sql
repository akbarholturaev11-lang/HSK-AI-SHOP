-- Step 11.1. A03.3 exact source comparison/revalidation, owner-only manual
-- purchase with actual external facts, timeout-unknown guard (no second buy),
-- cancellation race safety, and agency fee / unused principal reconciliation
-- (PLAN S09.01a, S09.02a, S01.04, S07.03a).

CREATE TABLE IF NOT EXISTS procurement_sources (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'pcs_*' AND length(id) BETWEEN 10 AND 64),
  task_id TEXT NOT NULL REFERENCES procurement_preparation_tasks(id),
  supplier_platform TEXT NOT NULL CHECK (length(trim(supplier_platform)) BETWEEN 2 AND 40),
  source_url TEXT NOT NULL CHECK (length(trim(source_url)) BETWEEN 8 AND 500),
  exact_variant_spec TEXT NOT NULL CHECK (length(trim(exact_variant_spec)) BETWEEN 1 AND 240),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor > 0),
  currency TEXT NOT NULL CHECK (currency IN ('CNY', 'TJS', 'USD')),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'verified_exact' CHECK (
    status IN ('verified_exact', 'unavailable_or_changed')
  ),
  evidence_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  prepared_by TEXT NOT NULL CHECK (length(prepared_by) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE INDEX IF NOT EXISTS idx_procurement_sources_task
  ON procurement_sources(task_id, is_primary DESC);

CREATE TABLE IF NOT EXISTS procurement_purchase_attempts (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'ppa_*' AND length(id) BETWEEN 10 AND 64),
  task_id TEXT NOT NULL REFERENCES procurement_preparation_tasks(id),
  source_id TEXT NOT NULL REFERENCES procurement_sources(id),
  status TEXT NOT NULL CHECK (
    status IN (
      'in_progress',
      'outcome_unknown',
      'confirmed_purchased',
      'failed_not_purchased',
      'cancelled_before_purchase'
    )
  ),
  approved_ceiling_minor INTEGER NOT NULL CHECK (approved_ceiling_minor > 0),
  approved_currency TEXT NOT NULL CHECK (approved_currency IN ('CNY', 'TJS', 'USD')),
  cargo_instructions TEXT NOT NULL CHECK (length(trim(cargo_instructions)) >= 3),
  -- Actual external facts recorded once supplier confirms (even on discrepancy).
  external_order_id TEXT,
  actual_cost_minor INTEGER CHECK (actual_cost_minor IS NULL OR actual_cost_minor > 0),
  actual_currency TEXT CHECK (actual_currency IS NULL OR actual_currency IN ('CNY', 'TJS', 'USD')),
  actual_quantity INTEGER CHECK (actual_quantity IS NULL OR actual_quantity > 0),
  purchased_at TEXT,
  evidence_ref TEXT REFERENCES evidence_objects(id),
  price_discrepancy_minor INTEGER NOT NULL DEFAULT 0,
  -- Agency fee & unused principal accounting (S01.04).
  total_customer_paid_minor INTEGER NOT NULL DEFAULT 0 CHECK (total_customer_paid_minor >= 0),
  agreed_fee_minor INTEGER NOT NULL DEFAULT 0 CHECK (agreed_fee_minor >= 0),
  authorized_principal_minor INTEGER NOT NULL DEFAULT 0 CHECK (authorized_principal_minor >= 0),
  fee_earned_minor INTEGER NOT NULL DEFAULT 0 CHECK (fee_earned_minor >= 0),
  unused_principal_owed_minor INTEGER NOT NULL DEFAULT 0 CHECK (unused_principal_owed_minor >= 0),
  owner_ref TEXT NOT NULL CHECK (length(owner_ref) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  -- Agency fee is NEVER earned before confirmed_purchased.
  CHECK (status = 'confirmed_purchased' OR fee_earned_minor = 0)
);

-- Guarantees no second purchase while an attempt is in_progress, outcome_unknown, or confirmed_purchased.
CREATE UNIQUE INDEX IF NOT EXISTS idx_procurement_one_live_attempt
  ON procurement_purchase_attempts(task_id)
  WHERE status IN ('in_progress', 'outcome_unknown', 'confirmed_purchased');

CREATE TRIGGER IF NOT EXISTS trg_procurement_attempts_no_delete
BEFORE DELETE ON procurement_purchase_attempts
BEGIN
  SELECT RAISE(ABORT, 'procurement_purchase_attempts cannot be deleted');
END;

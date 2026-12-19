-- Step 10.5. Single-transaction conditional reserve, single-use order capital,
-- payable intention lifecycle, stock-funded work guard, and safe expiry
-- (PLAN S08.05a).

CREATE TABLE IF NOT EXISTS payable_intentions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'int_*' AND length(id) BETWEEN 10 AND 64),
  intention_kind TEXT NOT NULL CHECK (
    intention_kind IN (
      'salam_order_instruction',
      'custom_agency_instruction',
      'stock_funded_work',
      'buyout_instruction'
    )
  ),
  reference_id TEXT NOT NULL CHECK (length(reference_id) BETWEEN 1 AND 80),
  total_exposure_tjs_minor INTEGER NOT NULL CHECK (total_exposure_tjs_minor > 0),
  order_capital_applied_minor INTEGER NOT NULL DEFAULT 0 CHECK (order_capital_applied_minor >= 0),
  residual_owner_reserve_minor INTEGER NOT NULL DEFAULT 0 CHECK (residual_owner_reserve_minor >= 0),
  reservation_id TEXT REFERENCES capacity_reservations(id),
  funds_certainty TEXT NOT NULL DEFAULT 'none' CHECK (funds_certainty IN ('none', 'uncertain', 'actual_received')),
  state TEXT NOT NULL DEFAULT 'active' CHECK (
    state IN ('active', 'committed', 'released', 'expired_released', 'held_uncertain_funds')
  ),
  expires_at TEXT NOT NULL,
  disposition_ref TEXT CHECK (disposition_ref IS NULL OR length(trim(disposition_ref)) > 0),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payable_intentions_active_ref
  ON payable_intentions (intention_kind, reference_id)
  WHERE state IN ('active', 'held_uncertain_funds');

CREATE INDEX IF NOT EXISTS idx_payable_intentions_expiry
  ON payable_intentions (state, expires_at);

CREATE TABLE IF NOT EXISTS order_capital_applications (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'oca_*' AND length(id) BETWEEN 10 AND 64),
  order_ref TEXT NOT NULL UNIQUE CHECK (length(order_ref) BETWEEN 1 AND 80),
  source_order_ref TEXT NOT NULL CHECK (source_order_ref = order_ref),
  capital_source TEXT NOT NULL CHECK (capital_source IN ('salam_order_deposit', 'custom_agency_principal')),
  applied_amount_tjs_minor INTEGER NOT NULL CHECK (applied_amount_tjs_minor > 0),
  intention_id TEXT NOT NULL REFERENCES payable_intentions(id),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision = 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

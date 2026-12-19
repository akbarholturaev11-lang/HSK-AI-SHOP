-- Step 10.2. Owner-only versioned finance settings (budget, protected reserve,
-- margin thresholds) and atomic discretionary capacity reservations
-- (PLAN S08.05a, A06.5).

CREATE TABLE finance_settings_versions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'fsv_*' AND length(id) BETWEEN 10 AND 64),
  version INTEGER NOT NULL UNIQUE CHECK (version >= 1),
  budget_tjs_minor INTEGER CHECK (budget_tjs_minor IS NULL OR budget_tjs_minor >= 0),
  protected_reserve_tjs_minor INTEGER CHECK (protected_reserve_tjs_minor IS NULL OR protected_reserve_tjs_minor >= 0),
  min_margin_bps INTEGER NOT NULL DEFAULT 2000 CHECK (min_margin_bps >= 0 AND min_margin_bps < 10000),
  target_margin_bps INTEGER NOT NULL DEFAULT 3000 CHECK (target_margin_bps >= min_margin_bps AND target_margin_bps < 10000),
  note TEXT CHECK (note IS NULL OR length(trim(note)) <= 240),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  effective_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision = 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TRIGGER trg_finance_settings_no_update
BEFORE UPDATE ON finance_settings_versions
BEGIN
  SELECT RAISE(ABORT, 'finance_settings_versions is append-only');
END;

CREATE TRIGGER trg_finance_settings_no_delete
BEFORE DELETE ON finance_settings_versions
BEGIN
  SELECT RAISE(ABORT, 'finance_settings_versions is append-only');
END;

CREATE TABLE finance_capacity_pools (
  id TEXT PRIMARY KEY NOT NULL CHECK (id IN ('owner_tjs')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL DEFAULT 'seed_owner_tjs'
);

INSERT INTO finance_capacity_pools (id, revision, last_operation_key)
VALUES ('owner_tjs', 1, 'seed_owner_tjs');

CREATE TABLE capacity_reservations (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'cap_*' AND length(id) BETWEEN 10 AND 64),
  pool_id TEXT NOT NULL DEFAULT 'owner_tjs' REFERENCES finance_capacity_pools(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('china_catalog_exposure', 'owner_procurement', 'buyout_exposure', 'agency_funded_expense')),
  funding_source TEXT NOT NULL CHECK (funding_source IN ('owner_discretionary', 'customer_agency_principal')),
  reference_id TEXT NOT NULL CHECK (length(reference_id) BETWEEN 1 AND 80),
  amount_tjs_minor INTEGER NOT NULL CHECK (amount_tjs_minor > 0),
  settings_version INTEGER NOT NULL CHECK (settings_version >= 0),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'released', 'consumed')),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE UNIQUE INDEX idx_capacity_active_ref
  ON capacity_reservations (purpose, reference_id)
  WHERE state = 'active';

CREATE INDEX idx_capacity_pool_state
  ON capacity_reservations (pool_id, funding_source, state);

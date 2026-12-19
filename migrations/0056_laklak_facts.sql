-- Step 13.3. Verified manual LakLak marketplace facts under stable external keys
-- and effective-dated commission profiles (PLAN L686-691, L755; S07.04a).

CREATE TABLE IF NOT EXISTS laklak_commission_profiles (
  id TEXT PRIMARY KEY,
  profile_code TEXT NOT NULL,
  category_key TEXT NOT NULL,
  rate_bps INTEGER CHECK (rate_bps IS NULL OR (rate_bps >= 0 AND rate_bps <= 10000)),
  basis TEXT NOT NULL CHECK (basis IN ('gross_sale', 'net_after_returns', 'fixed_per_unit')),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  evidence_ref TEXT NOT NULL,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_laklak_commission_effective
  ON laklak_commission_profiles(category_key, effective_from DESC);

CREATE TABLE IF NOT EXISTS laklak_facts (
  id TEXT PRIMARY KEY,
  fact_kind TEXT NOT NULL CHECK (
    fact_kind IN ('intake', 'listing', 'stock', 'sale', 'return', 'fee', 'settlement')
  ),
  external_key TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'laklak_manual',
  sku TEXT,
  lot_id TEXT,
  qty INTEGER CHECK (qty IS NULL OR qty >= 0),
  gross_amount_minor INTEGER CHECK (gross_amount_minor IS NULL OR gross_amount_minor >= 0),
  fee_amount_minor INTEGER CHECK (fee_amount_minor IS NULL OR fee_amount_minor >= 0),
  net_amount_minor INTEGER,
  currency TEXT NOT NULL DEFAULT 'TJS',
  listing_url TEXT,
  event_at TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(fact_kind, external_key)
);

CREATE INDEX IF NOT EXISTS idx_laklak_facts_kind_time ON laklak_facts(fact_kind, event_at DESC);
CREATE INDEX IF NOT EXISTS idx_laklak_facts_sku ON laklak_facts(sku, fact_kind, event_at DESC);

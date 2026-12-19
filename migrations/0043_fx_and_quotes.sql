-- Step 10.4. Verified timestamped FX rates and immutable concluded Salam quotes
-- (PLAN S01.04, S09.02b; pre-contract margin guard & post-formation exposure).
--
-- Invariants:
--   - fx_rates is append-only; prospective pricing uses only verified,
--     unexpired, timestamped FX rates.
--   - concluded_salam_quotes is append-only and immutable: once a Salam order
--     is concluded, its fixed_delivered_total_tjs_minor can NEVER be repriced
--     or mutated, and post-formation FX/freight/supplier rises change seller
--     exposure only (never issuing revised debt to the customer).

CREATE TABLE IF NOT EXISTS fx_rates (
  id TEXT PRIMARY KEY,
  base_currency TEXT NOT NULL CHECK (base_currency IN ('CNY', 'USD')),
  quote_currency TEXT NOT NULL DEFAULT 'TJS' CHECK (quote_currency = 'TJS'),
  rate_micros INTEGER NOT NULL CHECK (rate_micros > 0),
  source_name TEXT NOT NULL CHECK (length(trim(source_name)) > 0),
  evidence_ref TEXT NOT NULL CHECK (length(trim(evidence_ref)) > 0),
  observed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (expires_at > observed_at)
);

CREATE INDEX IF NOT EXISTS idx_fx_rates_lookup
  ON fx_rates (base_currency, quote_currency, observed_at DESC, id DESC);

CREATE TRIGGER IF NOT EXISTS trg_fx_rates_no_update
BEFORE UPDATE ON fx_rates
BEGIN
  SELECT RAISE(ABORT, 'fx_rates is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_fx_rates_no_delete
BEFORE DELETE ON fx_rates
BEGIN
  SELECT RAISE(ABORT, 'fx_rates is append-only');
END;

CREATE TABLE IF NOT EXISTS concluded_salam_quotes (
  id TEXT PRIMARY KEY,
  order_ref TEXT NOT NULL UNIQUE CHECK (length(trim(order_ref)) > 0),
  sku_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  locality_id TEXT NOT NULL,
  carrier_service_id TEXT NOT NULL,
  carrier_version INTEGER NOT NULL CHECK (carrier_version >= 1),
  fixed_delivered_total_tjs_minor INTEGER NOT NULL CHECK (fixed_delivered_total_tjs_minor > 0),
  quoted_source_cost_tjs_minor INTEGER NOT NULL CHECK (quoted_source_cost_tjs_minor > 0),
  quoted_freight_tjs_minor INTEGER NOT NULL CHECK (quoted_freight_tjs_minor >= 0),
  quoted_packaging_tjs_minor INTEGER NOT NULL CHECK (quoted_packaging_tjs_minor >= 0),
  quoted_fees_tjs_minor INTEGER NOT NULL CHECK (quoted_fees_tjs_minor >= 0),
  quoted_total_cost_tjs_minor INTEGER NOT NULL CHECK (quoted_total_cost_tjs_minor > 0),
  quoted_margin_bps INTEGER NOT NULL,
  fx_rate_id TEXT,
  fx_rate_micros INTEGER CHECK (fx_rate_micros IS NULL OR fx_rate_micros > 0),
  source_cost_currency TEXT NOT NULL CHECK (source_cost_currency IN ('TJS', 'CNY', 'USD')),
  source_cost_original_minor INTEGER NOT NULL CHECK (source_cost_original_minor > 0),
  concluded_at TEXT NOT NULL,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_concluded_salam_quotes_no_update
BEFORE UPDATE ON concluded_salam_quotes
BEGIN
  SELECT RAISE(ABORT, 'concluded_salam_quotes is immutable: never reprice a concluded Salam order');
END;

CREATE TRIGGER IF NOT EXISTS trg_concluded_salam_quotes_no_delete
BEFORE DELETE ON concluded_salam_quotes
BEGIN
  SELECT RAISE(ABORT, 'concluded_salam_quotes is immutable');
END;

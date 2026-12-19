-- Step 16.4. Canonical analytics facts & idempotent derived period aggregates
-- (PLAN L543-555, L762; spec analytics-operations S16.01a, S16.01b, S16.01c).
--
-- Keeps Shop commerce facts strictly isolated from parent learning cohorts,
-- deduplicates campaign, source, first_entry, and actual_sale separately,
-- separates external clicks from verified sales and login from enrollment,
-- and stores unsupported metrics as explicit unknown (NULL), never zero.

CREATE TABLE analytics_canonical_events (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'aev_*' AND length(id) BETWEEN 10 AND 64),
  event_kind TEXT NOT NULL CHECK (
    event_kind IN (
      'visit',
      'product_view',
      'qr_scan',
      'external_click',
      'request_created',
      'quote_issued',
      'checkout_started',
      'funds_received',
      'valid_contract_sale',
      'fulfilled',
      'refunded',
      'channel_ready',
      'shop_account_login',
      'parent_enrollment_verified',
      'learner_first_lesson',
      'learner_d1_retained',
      'learner_d7_retained',
      'learner_d30_retained',
      'parent_pro_converted'
    )
  ),
  cohort_domain TEXT NOT NULL CHECK (cohort_domain IN ('shop_commerce', 'parent_learning')),
  surface TEXT NOT NULL CHECK (
    surface IN (
      'web',
      'telegram_miniapp',
      'telegram_bot',
      'qr_print',
      'instagram',
      'telegram_channel',
      'laklak_external',
      'parent_app',
      'unknown'
    )
  ),
  direction TEXT NOT NULL DEFAULT 'unknown' CHECK (
    direction IN ('laklak_local', 'china_agency', 'educational_books', 'parent_bridge', 'unknown')
  ),
  dedupe_scope TEXT NOT NULL CHECK (
    dedupe_scope IN ('campaign', 'source', 'first_entry', 'actual_sale', 'cohort_milestone', 'channel_readiness')
  ),
  dedupe_key TEXT NOT NULL CHECK (length(dedupe_key) BETWEEN 8 AND 160),
  actor_hash TEXT CHECK (actor_hash IS NULL OR length(actor_hash) BETWEEN 8 AND 64),
  campaign_ref TEXT CHECK (campaign_ref IS NULL OR length(campaign_ref) <= 80),
  source_ref TEXT CHECK (source_ref IS NULL OR length(source_ref) <= 80),
  public_link_id TEXT REFERENCES public_links (id),
  material_id TEXT REFERENCES marketing_materials (id),
  publication_id TEXT REFERENCES marketing_publications (id),
  product_id TEXT REFERENCES products (id),
  order_ref TEXT CHECK (order_ref IS NULL OR length(order_ref) <= 80),
  amount_tjs_minor INTEGER CHECK (amount_tjs_minor IS NULL OR amount_tjs_minor >= 0),
  agency_fee_tjs_minor INTEGER CHECK (agency_fee_tjs_minor IS NULL OR agency_fee_tjs_minor >= 0),
  cohort_group TEXT CHECK (cohort_group IS NULL OR length(cohort_group) <= 64),
  exposure_mode TEXT CHECK (exposure_mode IS NULL OR exposure_mode IN ('assigned', 'exposed', 'observational')),
  observed_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (event_kind, dedupe_scope, dedupe_key)
);

CREATE INDEX analytics_events_domain_time_idx
  ON analytics_canonical_events (cohort_domain, observed_at, event_kind);

CREATE INDEX analytics_events_product_time_idx
  ON analytics_canonical_events (product_id, observed_at)
  WHERE product_id IS NOT NULL;

CREATE TRIGGER analytics_canonical_events_no_delete BEFORE DELETE ON analytics_canonical_events
BEGIN
  SELECT RAISE(ABORT, 'analytics_canonical_events are append-only, never deleted');
END;

CREATE TABLE analytics_period_aggregates (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'agg_*' AND length(id) BETWEEN 10 AND 64),
  metric_version INTEGER NOT NULL DEFAULT 1 CHECK (metric_version >= 1),
  grain TEXT NOT NULL CHECK (grain IN ('daily', 'weekly', 'monthly')),
  period_key TEXT NOT NULL CHECK (length(period_key) BETWEEN 7 AND 16),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dushanbe' CHECK (length(timezone) BETWEEN 3 AND 64),
  cohort_domain TEXT NOT NULL CHECK (cohort_domain IN ('shop_commerce', 'parent_learning')),
  completeness TEXT NOT NULL CHECK (completeness IN ('complete', 'partial', 'unknown')),
  missing_sources TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(missing_sources)),
  metrics_json TEXT NOT NULL CHECK (json_valid(metrics_json)),
  rebuilt_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  UNIQUE (metric_version, grain, period_key, timezone, cohort_domain)
);

CREATE INDEX analytics_period_aggregates_lookup_idx
  ON analytics_period_aggregates (cohort_domain, grain, period_key DESC);

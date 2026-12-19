-- Step 16.7. A07.4 deterministic daily/weekly/monthly reports, resource/quota
-- checks, and owner Telegram-only alerts with dedupe, cooldown, quiet hours,
-- distinct unknown delivery state, and acknowledged != resolved semantics
-- (PLAN L762, L804; spec analytics-operations S16.02a, S16.03a, S16.04a).

CREATE TABLE owner_alert_channels (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'oac_*' AND length(id) BETWEEN 10 AND 64),
  owner_ref TEXT NOT NULL UNIQUE CHECK (length(owner_ref) BETWEEN 3 AND 160),
  channel TEXT NOT NULL CHECK (channel = 'telegram'),
  telegram_chat_id TEXT NOT NULL CHECK (length(telegram_chat_id) BETWEEN 3 AND 64),
  verified INTEGER NOT NULL DEFAULT 1 CHECK (verified IN (0, 1)),
  quiet_start_hour_local INTEGER NOT NULL DEFAULT 22 CHECK (quiet_start_hour_local BETWEEN 0 AND 23),
  quiet_end_hour_local INTEGER NOT NULL DEFAULT 9 CHECK (quiet_end_hour_local BETWEEN 0 AND 23),
  timezone TEXT NOT NULL DEFAULT 'Asia/Dushanbe' CHECK (length(timezone) BETWEEN 3 AND 64),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE owner_alerts (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'alt_*' AND length(id) BETWEEN 10 AND 64),
  dedupe_key TEXT NOT NULL CHECK (length(dedupe_key) BETWEEN 6 AND 160),
  category TEXT NOT NULL CHECK (
    category IN (
      'payment_exception',
      'stock_reorder',
      'quota_limit',
      'job_failure',
      'agent_health',
      'source_degraded',
      'backup_health',
      'report_digest'
    )
  ),
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'material', 'routine')),
  channel TEXT NOT NULL CHECK (channel = 'telegram'),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  summary TEXT NOT NULL CHECK (length(summary) BETWEEN 5 AND 1000),
  canonical_action_path TEXT NOT NULL CHECK (canonical_action_path GLOB '/admin/*'),
  evidence_ref TEXT CHECK (evidence_ref IS NULL OR length(evidence_ref) <= 128),
  state TEXT NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  acknowledged_by TEXT,
  acknowledged_at TEXT,
  resolved_by TEXT,
  resolved_at TEXT,
  cooldown_until TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    delivery_status IN ('PENDING', 'SENT', 'FAILED', 'UNKNOWN', 'DEFERRED_QUIET_HOURS', 'SUPPRESSED_COOLDOWN')
  ),
  delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts BETWEEN 0 AND 3),
  provider_message_id TEXT CHECK (provider_message_id IS NULL OR length(provider_message_id) <= 128),
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 300),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1)
);

CREATE INDEX owner_alerts_dedupe_idx
  ON owner_alerts (dedupe_key, created_at DESC);

CREATE INDEX owner_alerts_state_idx
  ON owner_alerts (state, severity, created_at DESC);

CREATE TRIGGER owner_alerts_no_delete BEFORE DELETE ON owner_alerts
BEGIN
  SELECT RAISE(ABORT, 'owner_alerts are resolved for audit, never deleted');
END;

CREATE TABLE deterministic_report_snapshots (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rpt_*' AND length(id) BETWEEN 10 AND 64),
  grain TEXT NOT NULL CHECK (grain IN ('daily', 'weekly', 'monthly')),
  period_key TEXT NOT NULL CHECK (length(period_key) BETWEEN 7 AND 16),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dushanbe' CHECK (length(timezone) BETWEEN 3 AND 64),
  completeness TEXT NOT NULL CHECK (completeness IN ('complete', 'partial', 'unknown')),
  missing_sources TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(missing_sources)),
  ai_summary_status TEXT NOT NULL CHECK (ai_summary_status IN ('unavailable', 'omitted', 'attached')),
  ai_summary_text TEXT CHECK (ai_summary_text IS NULL OR length(ai_summary_text) <= 2000),
  facts_json TEXT NOT NULL CHECK (json_valid(facts_json)),
  telegram_delivery_status TEXT NOT NULL DEFAULT 'NOT_SCHEDULED' CHECK (
    telegram_delivery_status IN ('NOT_SCHEDULED', 'PENDING', 'SENT', 'FAILED', 'UNKNOWN')
  ),
  generated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  UNIQUE (grain, period_key, timezone)
);

CREATE TABLE resource_quota_snapshots (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rqs_*' AND length(id) BETWEEN 10 AND 64),
  resource_kind TEXT NOT NULL CHECK (
    resource_kind IN (
      'worker_requests',
      'd1_storage',
      'd1_reads',
      'r2_storage',
      'job_queue',
      'agent_health',
      'backup_freshness'
    )
  ),
  measured_value REAL,
  limit_value REAL,
  unit TEXT NOT NULL CHECK (length(unit) BETWEEN 1 AND 32),
  utilization_pct REAL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'warning', 'critical', 'unknown')),
  proposed_remedy TEXT CHECK (proposed_remedy IS NULL OR length(proposed_remedy) <= 400),
  estimated_upgrade_cost_usd REAL CHECK (estimated_upgrade_cost_usd IS NULL OR estimated_upgrade_cost_usd >= 0),
  owner_approval_required INTEGER NOT NULL DEFAULT 1 CHECK (owner_approval_required = 1),
  measured_at TEXT NOT NULL
);

CREATE INDEX resource_quota_snapshots_kind_idx
  ON resource_quota_snapshots (resource_kind, measured_at DESC);

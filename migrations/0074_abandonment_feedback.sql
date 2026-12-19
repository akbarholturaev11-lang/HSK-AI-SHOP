-- Step 16.5. Bounded neutral abandonment feedback episodes & evidence-based customer needs
-- (PLAN L218, L760; spec marketing-recommendations S12.03b, S12.03c).
--
-- Defaults strictly OFF (`enabled = 0`) until explicitly approved by the owner.
-- Tracks 3 bounded windows (5-10 min, 2-3 h, 24 h) within a hard 48 h cap,
-- never resets on retry or sends catch-up bursts on missed windows, and suppresses
-- all remaining attempts on reply, completion, payment pending/uncertain, opt-out,
-- channel block, or account deletion.

CREATE TABLE feedback_feature_config (
  id TEXT PRIMARY KEY NOT NULL CHECK (id = 'abandonment_research'),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  quiet_start_hour_local INTEGER NOT NULL DEFAULT 22 CHECK (quiet_start_hour_local BETWEEN 0 AND 23),
  quiet_end_hour_local INTEGER NOT NULL DEFAULT 9 CHECK (quiet_end_hour_local BETWEEN 0 AND 23),
  timezone TEXT NOT NULL DEFAULT 'Asia/Dushanbe' CHECK (length(timezone) BETWEEN 3 AND 64),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1)
);

INSERT INTO feedback_feature_config (id, enabled) VALUES ('abandonment_research', 0);

CREATE TABLE abandonment_feedback_episodes (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'fep_*' AND length(id) BETWEEN 10 AND 64),
  abandonment_ref TEXT NOT NULL UNIQUE CHECK (length(abandonment_ref) BETWEEN 6 AND 128),
  customer_id TEXT NOT NULL CHECK (length(customer_id) BETWEEN 4 AND 128),
  purchase_kind TEXT NOT NULL CHECK (purchase_kind IN ('direct_purchase')),
  channel TEXT NOT NULL CHECK (channel IN ('telegram', 'web_inbox', 'web_push')),
  locale TEXT NOT NULL DEFAULT 'tg' CHECK (locale IN ('tg', 'ru')),
  abandoned_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE', 'SUPPRESSED', 'COMPLETED', 'EXPIRED')),
  stop_reason TEXT CHECK (
    stop_reason IS NULL OR stop_reason IN (
      'replied',
      'completed_purchase',
      'payment_pending_or_uncertain',
      'opted_out',
      'account_deleted',
      'channel_blocked',
      'feature_disabled',
      'expired_48h',
      'max_attempts_reached'
    )
  ),
  attempts_sent INTEGER NOT NULL DEFAULT 0 CHECK (attempts_sent BETWEEN 0 AND 3),
  replied_at TEXT,
  reply_category TEXT CHECK (
    reply_category IS NULL OR reply_category IN (
      'price_unclear',
      'delivery_time',
      'stock_or_variant',
      'payment_method',
      'changed_mind',
      'other'
    )
  ),
  reply_note TEXT CHECK (reply_note IS NULL OR length(reply_note) <= 500),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1)
);

CREATE INDEX abandonment_feedback_episodes_active_idx
  ON abandonment_feedback_episodes (state, expires_at)
  WHERE state = 'ACTIVE';

CREATE TRIGGER abandonment_feedback_episodes_no_delete BEFORE DELETE ON abandonment_feedback_episodes
BEGIN
  SELECT RAISE(ABORT, 'abandonment_feedback_episodes are suppressed or expired, never deleted');
END;

CREATE TABLE abandonment_feedback_attempts (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'fat_*' AND length(id) BETWEEN 10 AND 64),
  episode_id TEXT NOT NULL REFERENCES abandonment_feedback_episodes (id),
  window_slot INTEGER NOT NULL CHECK (window_slot IN (1, 2, 3)),
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (
    state IN ('SCHEDULED', 'SENT', 'MISSED_EXPIRED', 'SUPPRESSED', 'UNKNOWN')
  ),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 12 AND 160),
  provider_receipt_ref TEXT CHECK (provider_receipt_ref IS NULL OR length(provider_receipt_ref) <= 128),
  sent_at TEXT,
  suppressed_reason TEXT CHECK (suppressed_reason IS NULL OR length(suppressed_reason) <= 64),
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  UNIQUE (episode_id, window_slot),
  CHECK (state <> 'SENT' OR sent_at IS NOT NULL)
);

CREATE INDEX abandonment_feedback_attempts_due_idx
  ON abandonment_feedback_attempts (state, window_start, window_end)
  WHERE state = 'SCHEDULED';

CREATE TABLE customer_need_insights (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'cni_*' AND length(id) BETWEEN 10 AND 64),
  evidence_kind TEXT NOT NULL CHECK (evidence_kind IN ('observed_behavior', 'voluntary_motivation', 'hypothesis')),
  topic TEXT NOT NULL CHECK (length(topic) BETWEEN 3 AND 120),
  summary TEXT NOT NULL CHECK (length(summary) BETWEEN 5 AND 1000),
  sample_size INTEGER NOT NULL CHECK (sample_size >= 0),
  is_small_sample INTEGER NOT NULL CHECK (is_small_sample IN (0, 1)),
  contradictory_signals INTEGER NOT NULL DEFAULT 0 CHECK (contradictory_signals IN (0, 1)),
  limitations_note TEXT CHECK (limitations_note IS NULL OR length(limitations_note) <= 500),
  proposed_action TEXT CHECK (proposed_action IS NULL OR length(proposed_action) <= 400),
  auto_change_applied INTEGER NOT NULL DEFAULT 0 CHECK (auto_change_applied = 0),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL
);

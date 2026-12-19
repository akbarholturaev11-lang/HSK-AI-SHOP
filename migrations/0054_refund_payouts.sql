-- Step 12.4. A06.3 Protected customer-supplied refund destination versions,
-- refund payout intents (approval != payout), duplicate transfer evidence guard,
-- and independent undisputed payout tracking (PLAN L669-685, L759; S08.03a).

CREATE TABLE IF NOT EXISTS refund_destinations (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  bank_name TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  masked_destination TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    review_status IN ('pending_review', 'approved', 'rejected')
  ),
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(case_id, version)
);

CREATE INDEX IF NOT EXISTS idx_refund_destinations_case ON refund_destinations(case_id, version DESC);

CREATE TABLE IF NOT EXISTS refund_intents (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  contract_kind TEXT NOT NULL CHECK (contract_kind IN ('salam', 'custom_agency')),
  entitlement_source TEXT NOT NULL CHECK (entitlement_source IN ('salam_12_2', 'agency_12_3')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  disputed_held_minor INTEGER NOT NULL DEFAULT 0 CHECK (disputed_held_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'TJS',
  destination_version INTEGER NOT NULL CHECK (destination_version > 0),
  status TEXT NOT NULL DEFAULT 'approved_pending' CHECK (
    status IN ('approved_pending', 'transfer_in_progress', 'unknown_reconciling', 'verified_refund', 'failed')
  ),
  transfer_evidence_ref TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  verified_at TEXT,
  obligations_ended INTEGER NOT NULL DEFAULT 0 CHECK (obligations_ended IN (0, 1)),
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_refund_intents_case ON refund_intents(case_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_refund_intents_unique_transfer_evidence
  ON refund_intents(transfer_evidence_ref)
  WHERE transfer_evidence_ref IS NOT NULL;

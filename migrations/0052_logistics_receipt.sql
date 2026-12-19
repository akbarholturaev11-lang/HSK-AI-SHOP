-- Step 11.5. C09.3 Common per-unit receipt authority, 24h/72h/storage notices
-- against actual triggering facts, and direct-to-carrier storage responsibility
-- (PLAN S07.01d, S07.01i, S08.03a).

CREATE TABLE IF NOT EXISTS handover_receipts (
  id TEXT PRIMARY KEY,
  release_id TEXT NOT NULL UNIQUE REFERENCES warehouse_releases(id),
  authorized_customer_ref TEXT NOT NULL,
  total_units INTEGER NOT NULL CHECK (total_units > 0),
  received_units INTEGER NOT NULL DEFAULT 0 CHECK (received_units >= 0 AND received_units <= total_units),
  disputed_units INTEGER NOT NULL DEFAULT 0 CHECK (disputed_units >= 0 AND disputed_units <= total_units),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_received', 'received')),
  milestone_at TEXT NOT NULL,
  paid_storage_start_at TEXT,
  reminder_24h_sent_at TEXT,
  attention_72h_sent_at TEXT,
  storage_notice_sent_at TEXT,
  storage_exception_open INTEGER NOT NULL DEFAULT 0 CHECK (storage_exception_open IN (0, 1)),
  storage_direct_to_carrier INTEGER NOT NULL DEFAULT 1 CHECK (storage_direct_to_carrier = 1),
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS handover_receipt_events (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES handover_receipts(id),
  source TEXT NOT NULL CHECK (source IN ('carrier_handover', 'customer_receipt')),
  quantity_received INTEGER NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
  quantity_disputed INTEGER NOT NULL DEFAULT 0 CHECK (quantity_disputed >= 0),
  evidence_ref TEXT NOT NULL,
  actor_ref TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(receipt_id, evidence_ref)
);

CREATE INDEX IF NOT EXISTS idx_handover_receipts_status ON handover_receipts(status, storage_exception_open);

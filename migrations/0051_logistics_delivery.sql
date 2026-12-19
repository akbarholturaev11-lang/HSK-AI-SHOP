-- Step 11.4. C09.2 Single handover intent (pickup vs optional same-carrier local delivery),
-- verified direct-to-carrier TJS fee (informational, never Shop revenue), renewed consent on
-- fee change, and unknown-dispatch / withdrawal safeguards (PLAN S07.01e, S07.01f, S07.01g).

CREATE TABLE IF NOT EXISTS handover_intents (
  id TEXT PRIMARY KEY,
  release_id TEXT NOT NULL UNIQUE REFERENCES warehouse_releases(id),
  carrier_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('self_pickup', 'carrier_delivery')),
  state TEXT NOT NULL CHECK (
    state IN (
      'pickup_active',
      'delivery_quote_pending_consent',
      'delivery_consented',
      'delivery_dispatched',
      'dispatch_outcome_unknown',
      'carrier_withdrawn_needs_resolution',
      'completed',
      'cancelled_verified'
    )
  ),
  carrier_covers_destination INTEGER NOT NULL DEFAULT 0 CHECK (carrier_covers_destination IN (0, 1)),
  quoted_fee_tjs_minor INTEGER CHECK (quoted_fee_tjs_minor IS NULL OR quoted_fee_tjs_minor >= 0),
  consented_fee_tjs_minor INTEGER CHECK (consented_fee_tjs_minor IS NULL OR consented_fee_tjs_minor >= 0),
  fee_consented_at TEXT,
  direct_to_carrier_only INTEGER NOT NULL DEFAULT 1 CHECK (direct_to_carrier_only = 1),
  dispatch_evidence_ref TEXT,
  cancellation_verified_at TEXT,
  customer_notified_at TEXT,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_handover_intents_state ON handover_intents(state);

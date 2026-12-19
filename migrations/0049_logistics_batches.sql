-- Step 11.2. A04.2 Actual cargo batch & parcel custody/quantity evidence,
-- distinct milestone timestamps (booking != acceptance, arrival != release),
-- kit completeness, and verified tracking vs schematic ETA (PLAN S09.03a, S09.03b, S07.01a).

CREATE TABLE IF NOT EXISTS cargo_batches (
  id TEXT PRIMARY KEY,
  carrier_id TEXT NOT NULL REFERENCES carrier_services(id),
  batch_code TEXT NOT NULL UNIQUE,
  destination_locality_id TEXT NOT NULL,
  transport_mode TEXT NOT NULL CHECK (transport_mode IN ('land', 'air')),
  tracking_code TEXT,
  status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'accepted', 'dispatched', 'arrived', 'released')),
  booked_at TEXT NOT NULL,
  accepted_at TEXT,
  dispatched_at TEXT,
  arrived_at TEXT,
  released_at TEXT,
  tracking_updated_at TEXT,
  eta_at TEXT,
  estimate_frozen INTEGER NOT NULL DEFAULT 0 CHECK (estimate_frozen IN (0, 1)),
  billable_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (billable_cost_minor >= 0),
  billable_currency TEXT NOT NULL DEFAULT 'TJS',
  evidence_ref TEXT,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_cargo_batches_carrier ON cargo_batches(carrier_id, status);

CREATE TABLE IF NOT EXISTS order_kit_requirements (
  id TEXT PRIMARY KEY,
  order_ref TEXT NOT NULL,
  item_ref TEXT NOT NULL,
  component_code TEXT NOT NULL,
  required_qty INTEGER NOT NULL CHECK (required_qty > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(order_ref, item_ref, component_code)
);

CREATE TABLE IF NOT EXISTS cargo_parcels (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES cargo_batches(id),
  order_ref TEXT NOT NULL,
  item_ref TEXT NOT NULL,
  component_code TEXT NOT NULL DEFAULT 'main',
  required_qty INTEGER NOT NULL CHECK (required_qty > 0),
  affected_qty INTEGER NOT NULL CHECK (affected_qty > 0),
  parcel_code TEXT NOT NULL,
  tracking_code TEXT,
  custody_state TEXT NOT NULL DEFAULT 'booked' CHECK (
    custody_state IN (
      'booked',
      'carrier_accepted',
      'in_transit',
      'arrived_unreleased',
      'released_to_warehouse',
      'held_disputed'
    )
  ),
  booked_at TEXT NOT NULL,
  accepted_at TEXT,
  dispatched_at TEXT,
  arrived_at TEXT,
  released_at TEXT,
  tracking_updated_at TEXT,
  eta_at TEXT,
  estimate_frozen INTEGER NOT NULL DEFAULT 0 CHECK (estimate_frozen IN (0, 1)),
  attributable_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (attributable_cost_minor >= 0),
  cost_currency TEXT NOT NULL DEFAULT 'TJS',
  evidence_ref TEXT,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(batch_id, parcel_code, order_ref, item_ref, component_code)
);

CREATE INDEX IF NOT EXISTS idx_cargo_parcels_order_item ON cargo_parcels(order_ref, item_ref, component_code);
CREATE INDEX IF NOT EXISTS idx_cargo_parcels_batch ON cargo_parcels(batch_id);

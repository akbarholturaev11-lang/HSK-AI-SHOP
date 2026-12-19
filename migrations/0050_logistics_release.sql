-- Step 11.3. C09.1 & A04.3 Warehouse release readiness, genuine carrier-required
-- identification (authorized recipient only, no Shop substitute QR), Salam seller-paid
-- freight preservation, and single handover intent (PLAN S07.01b, S07.01c).

CREATE TABLE IF NOT EXISTS warehouse_releases (
  id TEXT PRIMARY KEY,
  order_ref TEXT NOT NULL,
  item_ref TEXT NOT NULL,
  contract_kind TEXT NOT NULL CHECK (contract_kind IN ('salam', 'custom_agency')),
  authorized_customer_ref TEXT NOT NULL,
  handover_mode TEXT NOT NULL DEFAULT 'self_pickup' CHECK (handover_mode IN ('self_pickup', 'carrier_delivery')),
  warehouse_name TEXT NOT NULL,
  warehouse_address TEXT NOT NULL,
  warehouse_contact TEXT NOT NULL,
  required_id_mode TEXT NOT NULL CHECK (required_id_mode IN ('phone_only', 'name_and_phone', 'carrier_qr')),
  recipient_name TEXT,
  recipient_phone TEXT,
  carrier_qr_ref TEXT,
  salam_freight_paid_by_seller INTEGER NOT NULL DEFAULT 0 CHECK (salam_freight_paid_by_seller IN (0, 1)),
  optional_last_mile_fee_minor INTEGER NOT NULL DEFAULT 0 CHECK (optional_last_mile_fee_minor >= 0),
  optional_last_mile_currency TEXT NOT NULL DEFAULT 'TJS',
  status TEXT NOT NULL DEFAULT 'pending_readiness' CHECK (
    status IN (
      'pending_readiness',
      'held_missing_carrier_id',
      'ready_for_pickup',
      'delivery_requested',
      'delivery_outcome_unknown',
      'handed_over'
    )
  ),
  handover_evidence_ref TEXT,
  handed_over_at TEXT,
  last_reminder_at TEXT,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(order_ref, item_ref)
);

CREATE INDEX IF NOT EXISTS idx_warehouse_releases_customer ON warehouse_releases(authorized_customer_ref, status);

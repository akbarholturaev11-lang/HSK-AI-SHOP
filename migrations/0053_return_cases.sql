-- Step 12.1. C10.1–C10.4 & A05.1 One case per eligible issue, contract/custody routing,
-- support-assisted fallback when evidence unavailable, actual transfer evidence for refunds,
-- and private destination protection (PLAN S04.01i, S08.03a).

CREATE TABLE IF NOT EXISTS return_cases (
  id TEXT PRIMARY KEY,
  order_ref TEXT NOT NULL,
  item_ref TEXT NOT NULL,
  issue_key TEXT NOT NULL,
  authorized_customer_ref TEXT NOT NULL,
  contract_kind TEXT NOT NULL CHECK (contract_kind IN ('salam', 'custom_agency')),
  formed INTEGER NOT NULL CHECK (formed IN (0, 1)),
  purchased INTEGER NOT NULL CHECK (purchased IN (0, 1)),
  custody_state TEXT NOT NULL CHECK (custody_state IN ('pre_purchase', 'in_transit', 'at_warehouse', 'received')),
  route TEXT NOT NULL CHECK (
    route IN (
      'pre_purchase_cancellation',
      'pre_receipt_remedy_review',
      'in_flight_remedy_review',
      'post_receipt_return_review'
    )
  ),
  reason_code TEXT NOT NULL CHECK (
    reason_code IN (
      'cancel_before_purchase',
      'delay_or_non_delivery',
      'defect_or_damaged',
      'wrong_or_missing_item',
      'other_lawful_remedy'
    )
  ),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  eligible_amount_minor INTEGER NOT NULL CHECK (eligible_amount_minor >= 0),
  refunded_minor INTEGER NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0 AND refunded_minor <= eligible_amount_minor),
  currency TEXT NOT NULL DEFAULT 'TJS',
  evidence_status TEXT NOT NULL CHECK (evidence_status IN ('provided', 'unavailable_support_fallback')),
  evidence_ref TEXT,
  support_assisted INTEGER NOT NULL DEFAULT 0 CHECK (support_assisted IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'refunded', 'closed')),
  refund_transfer_evidence_ref TEXT,
  refunded_at TEXT,
  private_destination_ref TEXT,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(order_ref, item_ref, issue_key)
);

CREATE INDEX IF NOT EXISTS idx_return_cases_customer ON return_cases(authorized_customer_ref, status);

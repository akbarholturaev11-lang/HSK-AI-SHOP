-- Step 10.1. Append-only financial ledger with evidence, currency, direction,
-- and linked reversal/correction entries (PLAN S08.04a, S08.04e, L495).
--
-- Posted rows cannot be updated or deleted; mistakes are fixed only by
-- inserting a linked reversal or correction row referencing correction_of_id.

CREATE TABLE ledger_entries (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'led_*' AND length(id) BETWEEN 10 AND 64),
  posting_key TEXT NOT NULL UNIQUE CHECK (length(posting_key) BETWEEN 8 AND 128),
  journal_group TEXT CHECK (journal_group IS NULL OR (length(journal_group) BETWEEN 4 AND 80)),
  direction TEXT NOT NULL CHECK (direction IN ('laklak', 'china_catalog', 'custom_agency', 'shared_unallocated')),
  source_kind TEXT NOT NULL CHECK (source_kind IN (
    'bank_receipt',
    'customer_advance',
    'salam_sale',
    'agency_principal',
    'agency_fee',
    'supplier_purchase',
    'salam_freight',
    'cargo_expense',
    'packaging_expense',
    'marketplace_fee',
    'operating_expense',
    'laklak_sale',
    'laklak_settlement',
    'refund_transfer',
    'buyout_acquisition',
    'supplier_recovery',
    'carrier_direct_info',
    'adjustment'
  )),
  source_ref TEXT NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 128),
  category TEXT NOT NULL CHECK (category IN (
    'cash',
    'customer_advance_liability',
    'agency_principal_liability',
    'agency_principal_expense',
    'inventory',
    'receivable',
    'recognized_revenue',
    'agency_fee_revenue',
    'cogs',
    'seller_freight_expense',
    'operating_expense',
    'refund_liability',
    'supplier_recovery',
    'informational'
  )),
  accounting_effect TEXT NOT NULL CHECK (accounting_effect IN ('increase', 'decrease', 'informational')),
  signed_amount_minor INTEGER NOT NULL CHECK (signed_amount_minor <> 0),
  currency TEXT NOT NULL CHECK (currency IN ('TJS', 'CNY', 'USD')),
  entry_kind TEXT NOT NULL DEFAULT 'original' CHECK (entry_kind IN ('original', 'reversal', 'correction')),
  is_cash_movement INTEGER NOT NULL DEFAULT 0 CHECK (is_cash_movement IN (0, 1)),
  correction_of_id TEXT REFERENCES ledger_entries(id),
  correction_reason TEXT CHECK (correction_reason IS NULL OR length(trim(correction_reason)) BETWEEN 3 AND 240),
  order_id TEXT CHECK (order_id IS NULL OR length(order_id) BETWEEN 1 AND 64),
  sku_id TEXT REFERENCES skus(id),
  evidence_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  effective_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision = 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  CHECK (
    (entry_kind = 'original' AND correction_of_id IS NULL AND correction_reason IS NULL)
    OR (entry_kind IN ('reversal', 'correction') AND correction_of_id IS NOT NULL AND correction_reason IS NOT NULL AND is_cash_movement = 0)
  )
);

CREATE INDEX idx_ledger_entries_currency_effective
  ON ledger_entries (currency, effective_at);

CREATE INDEX idx_ledger_entries_direction_category
  ON ledger_entries (direction, category, currency);

CREATE INDEX idx_ledger_entries_correction_of
  ON ledger_entries (correction_of_id)
  WHERE correction_of_id IS NOT NULL;

CREATE INDEX idx_ledger_entries_journal_group
  ON ledger_entries (journal_group)
  WHERE journal_group IS NOT NULL;

CREATE UNIQUE INDEX idx_ledger_entries_single_reversal
  ON ledger_entries (correction_of_id)
  WHERE entry_kind = 'reversal';

CREATE TRIGGER trg_ledger_entries_no_update
BEFORE UPDATE ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'ledger_entries is append-only');
END;

CREATE TRIGGER trg_ledger_entries_no_delete
BEFORE DELETE ON ledger_entries
BEGIN
  SELECT RAISE(ABORT, 'ledger_entries is append-only');
END;

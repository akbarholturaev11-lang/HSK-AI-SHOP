-- Step 10.7. Owner-only A06.2 actual bank evidence reconciliation:
-- unique bank reference matching (one transaction never settles two intents),
-- partial shortfall preservation, separate excess refund liability (not revenue/wallet),
-- late receipt preservation, receipt rejection without cancellation/proof-of-no-funds,
-- and ambiguous-claim hold without demanding repeat payment (PLAN S08.02a, S08.02b).

CREATE TABLE IF NOT EXISTS bank_reconciliation_transactions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'brt_*' AND length(id) BETWEEN 10 AND 64),
  bank_reference TEXT NOT NULL UNIQUE CHECK (length(trim(bank_reference)) BETWEEN 4 AND 120),
  instruction_id TEXT NOT NULL REFERENCES payment_instructions(id),
  receipt_submission_id TEXT REFERENCES payment_instruction_receipts(id),
  currency TEXT NOT NULL CHECK (currency IN ('TJS', 'CNY', 'USD')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  applied_to_intent_minor INTEGER NOT NULL CHECK (applied_to_intent_minor >= 0),
  shortfall_minor INTEGER NOT NULL CHECK (shortfall_minor >= 0),
  excess_minor INTEGER NOT NULL CHECK (excess_minor >= 0),
  is_late INTEGER NOT NULL DEFAULT 0 CHECK (is_late IN (0, 1)),
  supplemental_approved INTEGER NOT NULL DEFAULT 0 CHECK (supplemental_approved IN (0, 1)),
  reconciliation_status TEXT NOT NULL CHECK (
    reconciliation_status IN ('exact', 'partial_shortfall', 'excess_overpaid', 'late_preserved')
  ),
  received_at TEXT NOT NULL,
  verified_by TEXT NOT NULL CHECK (length(verified_by) BETWEEN 1 AND 80),
  verified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE INDEX IF NOT EXISTS idx_bank_reconcile_instruction
  ON bank_reconciliation_transactions(instruction_id, verified_at);

CREATE TRIGGER IF NOT EXISTS trg_bank_reconcile_no_update
BEFORE UPDATE ON bank_reconciliation_transactions
BEGIN
  SELECT RAISE(ABORT, 'bank_reconciliation_transactions is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_bank_reconcile_no_delete
BEFORE DELETE ON bank_reconciliation_transactions
BEGIN
  SELECT RAISE(ABORT, 'bank_reconciliation_transactions is append-only');
END;

CREATE TABLE IF NOT EXISTS excess_refund_liabilities (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'erl_*' AND length(id) BETWEEN 10 AND 64),
  bank_tx_id TEXT NOT NULL UNIQUE REFERENCES bank_reconciliation_transactions(id),
  instruction_id TEXT NOT NULL REFERENCES payment_instructions(id),
  currency TEXT NOT NULL DEFAULT 'TJS' CHECK (currency = 'TJS'),
  excess_minor INTEGER NOT NULL CHECK (excess_minor > 0),
  status TEXT NOT NULL DEFAULT 'pending_manual_refund' CHECK (
    status IN ('pending_manual_refund', 'refunded_manually')
  ),
  refund_evidence_ref TEXT CHECK (refund_evidence_ref IS NULL OR length(trim(refund_evidence_ref)) > 0),
  settled_by TEXT,
  settled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TRIGGER IF NOT EXISTS trg_excess_refund_liabilities_no_delete
BEFORE DELETE ON excess_refund_liabilities
BEGIN
  SELECT RAISE(ABORT, 'excess_refund_liabilities cannot be deleted');
END;

CREATE TABLE IF NOT EXISTS receipt_rejections (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rrj_*' AND length(id) BETWEEN 10 AND 64),
  receipt_submission_id TEXT NOT NULL REFERENCES payment_instruction_receipts(id),
  instruction_id TEXT NOT NULL REFERENCES payment_instructions(id),
  reason_code TEXT NOT NULL CHECK (
    reason_code IN (
      'unreadable_image',
      'amount_mismatch',
      'wrong_account',
      'missing_reference',
      'duplicate_screenshot',
      'not_found_in_bank_yet'
    )
  ),
  resubmission_guidance_tj TEXT NOT NULL CHECK (length(trim(resubmission_guidance_tj)) >= 5),
  resubmission_guidance_ru TEXT NOT NULL CHECK (length(trim(resubmission_guidance_ru)) >= 5),
  rejected_by TEXT NOT NULL CHECK (length(rejected_by) BETWEEN 1 AND 80),
  rejected_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TRIGGER IF NOT EXISTS trg_receipt_rejections_no_update
BEFORE UPDATE ON receipt_rejections
BEGIN
  SELECT RAISE(ABORT, 'receipt_rejections is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_receipt_rejections_no_delete
BEFORE DELETE ON receipt_rejections
BEGIN
  SELECT RAISE(ABORT, 'receipt_rejections is append-only');
END;

CREATE TABLE IF NOT EXISTS reconciliation_ambiguities (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'ram_*' AND length(id) BETWEEN 10 AND 64),
  bank_reference TEXT NOT NULL UNIQUE CHECK (length(trim(bank_reference)) BETWEEN 4 AND 120),
  currency TEXT NOT NULL CHECK (currency IN ('TJS', 'CNY', 'USD')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  claiming_instruction_ids_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'held_ambiguous' CHECK (
    status IN ('held_ambiguous', 'resolved_to_single_intent', 'refunded_unmatched')
  ),
  repeat_payment_demanded INTEGER NOT NULL DEFAULT 0 CHECK (repeat_payment_demanded = 0),
  flagged_by TEXT NOT NULL CHECK (length(flagged_by) BETWEEN 1 AND 80),
  flagged_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_instruction_id TEXT REFERENCES payment_instructions(id),
  resolved_by TEXT,
  resolved_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TRIGGER IF NOT EXISTS trg_reconciliation_ambiguities_no_delete
BEFORE DELETE ON reconciliation_ambiguities
BEGIN
  SELECT RAISE(ABORT, 'reconciliation_ambiguities cannot be deleted');
END;

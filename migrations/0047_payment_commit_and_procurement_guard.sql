-- Step 10.8. Atomic receipt commit to append-only ledger + outbox, and
-- single-task procurement preparation guard (PLAN S08.02a, S01.03).
--
-- Invariants:
-- - One unique bank_tx_id commits AT MOST ONCE (UNIQUE constraint prevents
--   concurrent double-confirmations from duplicating ledger/outbox/tasks).
-- - Verified funds lacking valid Salam formation or Custom agency authority
--   or item eligibility remain protected (ledger + outbox recorded, NO task).
-- - Exactly ONE durable procurement_preparation_tasks row per instruction_id.
-- - ready_to_purchase requires source_verified + spend_check + cancellation_check.
-- - automated_spend_executed / automated_spend_allowed is ALWAYS 0.

CREATE TABLE IF NOT EXISTS payment_receipt_commits (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'prc_*' AND length(id) BETWEEN 10 AND 64),
  bank_tx_id TEXT NOT NULL UNIQUE REFERENCES bank_reconciliation_transactions(id),
  instruction_id TEXT NOT NULL REFERENCES payment_instructions(id),
  contract_kind TEXT NOT NULL CHECK (contract_kind IN ('salam', 'custom_agency')),
  ledger_cash_entry_id TEXT NOT NULL CHECK (ledger_cash_entry_id GLOB 'led_*'),
  ledger_liability_entry_id TEXT NOT NULL CHECK (ledger_liability_entry_id GLOB 'led_*'),
  ledger_excess_entry_id TEXT CHECK (ledger_excess_entry_id IS NULL OR ledger_excess_entry_id GLOB 'led_*'),
  funds_protected INTEGER NOT NULL DEFAULT 1 CHECK (funds_protected = 1),
  formation_or_authority_valid INTEGER NOT NULL CHECK (formation_or_authority_valid IN (0, 1)),
  item_eligibility_valid INTEGER NOT NULL CHECK (item_eligibility_valid IN (0, 1)),
  procurement_task_id TEXT CHECK (procurement_task_id IS NULL OR procurement_task_id GLOB 'ppt_*'),
  block_reason TEXT,
  automated_spend_executed INTEGER NOT NULL DEFAULT 0 CHECK (automated_spend_executed = 0),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  committed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TRIGGER IF NOT EXISTS trg_payment_receipt_commits_no_update
BEFORE UPDATE ON payment_receipt_commits
BEGIN
  SELECT RAISE(ABORT, 'payment_receipt_commits is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_payment_receipt_commits_no_delete
BEFORE DELETE ON payment_receipt_commits
BEGIN
  SELECT RAISE(ABORT, 'payment_receipt_commits is append-only');
END;

CREATE TABLE IF NOT EXISTS procurement_preparation_tasks (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'ppt_*' AND length(id) BETWEEN 10 AND 64),
  commit_id TEXT NOT NULL REFERENCES payment_receipt_commits(id),
  instruction_id TEXT NOT NULL UNIQUE REFERENCES payment_instructions(id),
  order_ref TEXT NOT NULL UNIQUE,
  bank_tx_id TEXT NOT NULL REFERENCES bank_reconciliation_transactions(id),
  contract_kind TEXT NOT NULL CHECK (contract_kind IN ('salam', 'custom_agency')),
  status TEXT NOT NULL CHECK (status IN ('prepared_pending_checks', 'ready_to_purchase')),
  verified_funds_minor INTEGER NOT NULL CHECK (verified_funds_minor > 0),
  currency TEXT NOT NULL DEFAULT 'TJS' CHECK (currency = 'TJS'),
  source_verified INTEGER NOT NULL CHECK (source_verified IN (0, 1)),
  spend_check_passed INTEGER NOT NULL CHECK (spend_check_passed IN (0, 1)),
  cancellation_check_passed INTEGER NOT NULL CHECK (cancellation_check_passed IN (0, 1)),
  automated_spend_allowed INTEGER NOT NULL DEFAULT 0 CHECK (automated_spend_allowed = 0),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  CHECK (
    status != 'ready_to_purchase'
    OR (source_verified = 1 AND spend_check_passed = 1 AND cancellation_check_passed = 1)
  )
);

CREATE TRIGGER IF NOT EXISTS trg_procurement_tasks_no_delete
BEFORE DELETE ON procurement_preparation_tasks
BEGIN
  SELECT RAISE(ABORT, 'procurement_preparation_tasks cannot be deleted');
END;

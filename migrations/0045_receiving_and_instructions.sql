-- Step 10.6. Versioned lawful receiving methods under Finance settings,
-- immutable C06/C07 manual payment instructions, and idempotent private
-- customer receipt submissions pending owner verification
-- (PLAN S08.01a, S08.01b, S01.03; no bank API, no PIN/CVV/password).

CREATE TABLE IF NOT EXISTS receiving_methods (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rm_*' AND length(id) BETWEEN 10 AND 64),
  bank_name TEXT NOT NULL CHECK (length(trim(bank_name)) BETWEEN 2 AND 120),
  bank_logo_ref TEXT CHECK (bank_logo_ref IS NULL OR length(trim(bank_logo_ref)) > 0),
  recipient_name TEXT NOT NULL CHECK (length(trim(recipient_name)) BETWEEN 2 AND 160),
  account_or_card TEXT NOT NULL CHECK (length(trim(account_or_card)) BETWEEN 4 AND 80),
  qr_evidence_ref TEXT CHECK (qr_evidence_ref IS NULL OR length(trim(qr_evidence_ref)) > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  verified INTEGER NOT NULL DEFAULT 1 CHECK (verified IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TABLE IF NOT EXISTS receiving_method_versions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rmv_*' AND length(id) BETWEEN 10 AND 64),
  receiving_method_id TEXT NOT NULL REFERENCES receiving_methods(id),
  version INTEGER NOT NULL CHECK (version >= 1),
  bank_name TEXT NOT NULL,
  bank_logo_ref TEXT,
  recipient_name TEXT NOT NULL,
  account_or_card TEXT NOT NULL,
  qr_evidence_ref TEXT,
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  verified INTEGER NOT NULL CHECK (verified IN (0, 1)),
  actor_ref TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (receiving_method_id, version)
);

CREATE TRIGGER IF NOT EXISTS trg_receiving_method_versions_no_update
BEFORE UPDATE ON receiving_method_versions
BEGIN
  SELECT RAISE(ABORT, 'receiving_method_versions is append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_receiving_method_versions_no_delete
BEFORE DELETE ON receiving_method_versions
BEGIN
  SELECT RAISE(ABORT, 'receiving_method_versions is append-only');
END;

CREATE TABLE IF NOT EXISTS payment_instructions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'pin_*' AND length(id) BETWEEN 10 AND 64),
  screen_code TEXT NOT NULL CHECK (screen_code IN ('C06', 'C07')),
  order_ref TEXT NOT NULL UNIQUE CHECK (length(trim(order_ref)) BETWEEN 1 AND 80),
  intention_id TEXT NOT NULL REFERENCES payable_intentions(id),
  receiving_method_id TEXT NOT NULL REFERENCES receiving_methods(id),
  receiving_method_version INTEGER NOT NULL CHECK (receiving_method_version >= 1),
  -- Immutable receiving snapshot so rotating/deactivating the account leaves
  -- historical instructions 100% traceable and reconcilable.
  snap_bank_name TEXT NOT NULL,
  snap_bank_logo_ref TEXT,
  snap_recipient_name TEXT NOT NULL,
  snap_account_or_card TEXT NOT NULL,
  snap_qr_evidence_ref TEXT,
  exact_amount_tjs_minor INTEGER NOT NULL CHECK (exact_amount_tjs_minor > 0),
  currency TEXT NOT NULL DEFAULT 'TJS' CHECK (currency = 'TJS'),
  destination_locality_id TEXT NOT NULL,
  delivery_deadline_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  payment_state TEXT NOT NULL DEFAULT 'awaiting_transfer' CHECK (
    payment_state IN ('awaiting_transfer', 'receipt_submitted_pending_owner', 'verified_paid', 'expired_unpaid')
  ),
  salam_formed INTEGER NOT NULL DEFAULT 0 CHECK (salam_formed IN (0, 1)),
  procurement_authorized INTEGER NOT NULL DEFAULT 0 CHECK (procurement_authorized IN (0, 1)),
  actor_ref TEXT NOT NULL,
  issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TRIGGER IF NOT EXISTS trg_payment_instructions_immutable_terms
BEFORE UPDATE ON payment_instructions
WHEN NEW.order_ref != OLD.order_ref
  OR NEW.receiving_method_id != OLD.receiving_method_id
  OR NEW.receiving_method_version != OLD.receiving_method_version
  OR NEW.snap_bank_name != OLD.snap_bank_name
  OR NEW.snap_recipient_name != OLD.snap_recipient_name
  OR NEW.snap_account_or_card != OLD.snap_account_or_card
  OR NEW.exact_amount_tjs_minor != OLD.exact_amount_tjs_minor
  OR NEW.destination_locality_id != OLD.destination_locality_id
  OR NEW.delivery_deadline_at != OLD.delivery_deadline_at
BEGIN
  SELECT RAISE(ABORT, 'payment_instructions commercial and receiving snapshot fields are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_payment_instructions_no_delete
BEFORE DELETE ON payment_instructions
BEGIN
  SELECT RAISE(ABORT, 'payment_instructions cannot be deleted');
END;

CREATE TABLE IF NOT EXISTS payment_instruction_receipts (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'prs_*' AND length(id) BETWEEN 10 AND 64),
  instruction_id TEXT NOT NULL REFERENCES payment_instructions(id),
  evidence_ref TEXT NOT NULL CHECK (length(trim(evidence_ref)) > 0),
  receipt_fingerprint TEXT NOT NULL CHECK (length(trim(receipt_fingerprint)) >= 8),
  submitted_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_owner_verification' CHECK (
    status IN ('pending_owner_verification', 'verified_credited', 'rejected')
  ),
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  UNIQUE (instruction_id, receipt_fingerprint)
);

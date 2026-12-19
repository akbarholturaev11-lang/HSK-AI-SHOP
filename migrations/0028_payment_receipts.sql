-- Step 9.7: C07.1-C07.3 & C15.1-C15.4 Private payment receipt submissions
-- (PLAN S04.01j, S08.01a).
--
-- - Binds each uploaded private receipt to an existing order intent,
--   customer-owned evidence_objects row, and P4 receiving method revision.
-- - UNIQUE(order_id, evidence_id) and UNIQUE(order_id, operation_key) ensure
--   uploading the same receipt twice yields at most one pending_review row.
-- - Never recognizes payment on upload (owner bank reconciliation happens in P4).

CREATE TABLE payment_receipt_submissions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'prc_*' AND length(id) BETWEEN 10 AND 64),
  order_id TEXT NOT NULL REFERENCES orders (id),
  customer_id TEXT NOT NULL REFERENCES customers (id),
  evidence_id TEXT NOT NULL REFERENCES evidence_objects (id),
  receiving_method_id TEXT NOT NULL CHECK (length(receiving_method_id) BETWEEN 1 AND 128),
  receiving_revision INTEGER NOT NULL CHECK (receiving_revision >= 1),
  claimed_amount_tjs_minor INTEGER CHECK (claimed_amount_tjs_minor IS NULL OR claimed_amount_tjs_minor >= 0),
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    status IN ('pending_review', 'matched', 'rejected', 'superseded')
  ),
  operation_key TEXT NOT NULL CHECK (length(operation_key) BETWEEN 8 AND 128),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (order_id, evidence_id),
  UNIQUE (order_id, operation_key)
);

CREATE INDEX idx_payment_receipts_customer ON payment_receipt_submissions (customer_id, created_at DESC, id DESC);
CREATE INDEX idx_payment_receipts_order ON payment_receipt_submissions (order_id, created_at DESC);

CREATE TRIGGER payment_receipt_submissions_no_delete BEFORE DELETE ON payment_receipt_submissions
BEGIN
  SELECT RAISE(ABORT, 'payment_receipt_submissions cannot be hard-deleted');
END;

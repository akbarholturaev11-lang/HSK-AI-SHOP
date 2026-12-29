-- Panel plan, task 3.4 (PLAN S08.02b, S08.03a). Money that came in parts, above
-- the sum or late, and money that is left after a purchase, goes back to the
-- buyer. No existing row changes.

-- What the owner paid back beside a cancelled order: an extra payment, or what
-- was left of the buyer's money after the purchase. One row settles one debt.
CREATE TABLE buyer_paybacks (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'bpb_*' AND length(id) BETWEEN 10 AND 64),
  kind TEXT NOT NULL CHECK (kind IN ('extra_payment', 'unused_principal')),
  source_ref TEXT NOT NULL UNIQUE,
  order_ref TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'TJS' CHECK (currency = 'TJS'),
  account_suffix TEXT NOT NULL CHECK (length(account_suffix) = 4),
  bank_reference TEXT NOT NULL CHECK (length(trim(bank_reference)) BETWEEN 4 AND 120),
  evidence_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  paid_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL REFERENCES operators(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision = 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);
CREATE INDEX idx_buyer_paybacks_order ON buyer_paybacks(order_ref);

-- Only a debt that is open, for its exact sum, with the owner's own bank proof.
-- One transfer may settle two debts of one order, never those of two orders.
CREATE TRIGGER buyer_payback_exact BEFORE INSERT ON buyer_paybacks
WHEN NOT (
  CASE NEW.kind WHEN 'extra_payment' THEN EXISTS (
    SELECT 1 FROM excess_refund_liabilities e JOIN payment_instructions p ON p.id = e.instruction_id
    JOIN bank_reconciliation_transactions b ON b.id = e.bank_tx_id
    WHERE e.id = NEW.source_ref AND e.status = 'pending_manual_refund' AND e.excess_minor = NEW.amount_minor
      AND e.currency = NEW.currency AND p.order_ref = NEW.order_ref AND julianday(NEW.paid_at) >= julianday(b.received_at))
  ELSE EXISTS (
    SELECT 1 FROM procurement_purchase_attempts a JOIN procurement_preparation_tasks t ON t.id = a.task_id
    WHERE a.id = NEW.source_ref AND a.status = 'confirmed_purchased' AND a.unused_principal_owed_minor = NEW.amount_minor
      AND t.contract_kind = 'custom_agency' AND t.order_ref = NEW.order_ref AND julianday(NEW.paid_at) >= julianday(a.purchased_at))
  END
  AND julianday(NEW.paid_at) <= julianday('now')
  AND EXISTS (SELECT 1 FROM evidence_objects ev WHERE ev.id = NEW.evidence_ref AND ev.kind = 'payment_receipt'
    AND ev.owner_kind = 'owner' AND ev.owner_ref = NEW.recorded_by
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state = 'OPEN' AND q.ref_type = 'evidence' AND q.ref_id = ev.id))
  AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_transactions b WHERE b.bank_reference = NEW.bank_reference OR b.bank_evidence_ref = NEW.evidence_ref)
  AND NOT EXISTS (SELECT 1 FROM buyer_paybacks other WHERE other.bank_reference = NEW.bank_reference AND other.order_ref <> NEW.order_ref)
  AND NOT EXISTS (SELECT 1 FROM owner_actual_refund_transfers r JOIN owner_reviewed_refund_bindings b ON b.intent_id = r.intent_id
    JOIN orders o ON o.id = b.order_id WHERE r.bank_reference = NEW.bank_reference AND o.order_ref <> NEW.order_ref)
) BEGIN SELECT RAISE(ABORT, 'buyer_payback_exact'); END;
CREATE TRIGGER buyer_payback_settles_extra AFTER INSERT ON buyer_paybacks WHEN NEW.kind = 'extra_payment'
BEGIN
  UPDATE excess_refund_liabilities SET status = 'refunded_manually', refund_evidence_ref = NEW.evidence_ref, settled_by = NEW.recorded_by,
    settled_at = NEW.paid_at, revision = revision + 1, last_operation_key = NEW.last_operation_key WHERE id = NEW.source_ref;
END;
CREATE TRIGGER buyer_paybacks_no_update BEFORE UPDATE ON buyer_paybacks
BEGIN SELECT RAISE(ABORT, 'buyer_paybacks is append-only'); END;
CREATE TRIGGER buyer_paybacks_no_delete BEFORE DELETE ON buyer_paybacks
BEGIN SELECT RAISE(ABORT, 'buyer_paybacks is append-only'); END;

CREATE TRIGGER incoming_bank_reference_not_payback BEFORE INSERT ON bank_reconciliation_transactions
WHEN EXISTS (SELECT 1 FROM buyer_paybacks b WHERE b.bank_reference = NEW.bank_reference)
BEGIN SELECT RAISE(ABORT, 'incoming_bank_reference_already_recorded_outgoing'); END;

-- After a refund is approved its sum is fixed: whatever still comes is an extra
-- payment, never a part of the order.
CREATE TRIGGER money_after_refund_approval BEFORE INSERT ON bank_reconciliation_transactions
WHEN (NEW.applied_to_intent_minor > 0 OR NEW.is_late = 1) AND EXISTS (
  SELECT 1 FROM payment_instructions p JOIN orders o ON o.order_ref = p.order_ref
  JOIN owner_reviewed_refund_bindings b ON b.order_id = o.id WHERE p.id = NEW.instruction_id)
BEGIN SELECT RAISE(ABORT, 'money_after_refund_approval'); END;

-- A buyer who cancels before the purchase gets back all that came for the
-- order: in one payment, in parts, or late. What came above the sum is a debt of
-- its own (excess_refund_liabilities) and is not counted here.
DROP VIEW owner_pre_purchase_return_refund_basis;
CREATE VIEW owner_pre_purchase_return_refund_basis AS
SELECT k.id AS case_id, k.revision AS case_revision, o.id AS order_id, o.order_ref, o.customer_id,
       pay.id AS payable_id,pay.revision AS payable_revision,o.revision AS order_revision,
       tx.id AS bank_tx_id,
       (SELECT SUM(CASE WHEN t.is_late=1 THEN t.amount_minor ELSE t.applied_to_intent_minor END)
         FROM bank_reconciliation_transactions t WHERE t.instruction_id=p.id) AS amount_minor,
       tx.bank_evidence_ref AS payment_evidence_ref, c.ledger_liability_entry_id,
       d.id AS destination_id, d.version AS destination_version, d.revision AS destination_revision,
       substr(d.masked_destination,-4) AS account_suffix, d.review_status AS destination_status, a.account_tag, a.key_tag
FROM return_cases k JOIN orders o ON o.order_ref=k.order_ref AND o.customer_id=k.authorized_customer_ref
JOIN order_items i ON i.id=k.item_ref AND i.order_id=o.id AND i.customer_id=o.customer_id
JOIN payment_instructions p ON p.order_ref=o.order_ref AND p.screen_code='C07' AND p.procurement_authorized=0 AND p.salam_formed=0
JOIN payable_intentions pay ON pay.id=p.intention_id AND pay.reference_id=o.order_ref AND pay.funds_certainty='actual_received'
  AND pay.order_capital_applied_minor=0 AND pay.reservation_id IS NULL AND pay.state IN ('active','held_uncertain_funds')
JOIN bank_reconciliation_transactions tx ON tx.id=(SELECT t.id FROM bank_reconciliation_transactions t
  WHERE t.instruction_id=p.id AND (t.is_late=1 OR t.applied_to_intent_minor>0) ORDER BY t.verified_at, t.id LIMIT 1)
JOIN payment_receipt_commits c ON c.bank_tx_id=tx.id AND c.funds_protected=1
JOIN refund_destinations d ON d.case_id=k.id AND d.customer_id=o.customer_id AND d.actor_ref=o.customer_id AND length(d.masked_destination)>=4
  AND NOT EXISTS (SELECT 1 FROM refund_destinations newer WHERE newer.case_id=k.id AND newer.version>d.version)
JOIN exact_customer_refund_destinations a ON a.destination_id=d.id AND a.case_id=k.id AND a.customer_id=o.customer_id
WHERE k.status='active' AND k.contract_kind='custom_agency' AND k.route='pre_purchase_cancellation'
  AND k.reason_code='cancel_before_purchase' AND k.purchased=0 AND k.custody_state='pre_purchase' AND k.refunded_minor=0 AND k.quantity=i.quantity
  AND k.currency='TJS' AND o.order_kind='custom_inquiry'
  AND o.order_status='awaiting_payment' AND o.procurement_state IN ('not_started','sourcing','quote_ready','quote_expired')
  AND o.logistics_state='not_started'
  -- The ledger owes the buyer exactly this sum: nothing was corrected, spent or returned.
  AND (SELECT SUM(l.signed_amount_minor) FROM ledger_entries l WHERE l.order_id=o.order_ref AND l.category='agency_principal_liability')
    =(SELECT SUM(CASE WHEN t.is_late=1 THEN t.amount_minor ELSE t.applied_to_intent_minor END)
      FROM bank_reconciliation_transactions t WHERE t.instruction_id=p.id)
  AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_transactions t LEFT JOIN payment_receipt_commits x ON x.bank_tx_id=t.id
    WHERE t.instruction_id=p.id AND (t.currency<>'TJS' OR x.funds_protected IS NOT 1 OR EXISTS (SELECT 1 FROM recovery_quarantine q
      WHERE q.state='OPEN' AND q.ref_type='evidence' AND q.ref_id=t.bank_evidence_ref)))
  AND NOT EXISTS (SELECT 1 FROM order_items other WHERE other.order_id=o.id AND other.id<>i.id)
  AND NOT EXISTS (SELECT 1 FROM order_capital_applications prior WHERE prior.order_ref=o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM procurement_preparation_tasks t JOIN procurement_purchase_attempts a ON a.task_id=t.id
    AND a.status IN ('in_progress','outcome_unknown','confirmed_purchased') WHERE t.order_ref=o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM cargo_parcels cp WHERE cp.order_ref=o.order_ref);

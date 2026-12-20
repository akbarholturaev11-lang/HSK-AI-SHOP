-- No bank account stored: HMAC over normalized account/bank and own case.
-- Existing masked-only versions are not treated as authorized.
CREATE TABLE exact_customer_refund_destinations (
  destination_id TEXT PRIMARY KEY REFERENCES refund_destinations(id),
  account_tag TEXT NOT NULL CHECK(length(account_tag)=64 AND account_tag NOT GLOB '*[^0-9a-f]*'),
  key_tag TEXT NOT NULL CHECK(length(key_tag)=64 AND key_tag NOT GLOB '*[^0-9a-f]*'),
  case_id TEXT NOT NULL REFERENCES return_cases(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER exact_customer_refund_destination_gate BEFORE INSERT ON exact_customer_refund_destinations
WHEN NOT EXISTS (SELECT 1 FROM refund_destinations r JOIN return_cases k ON k.id=r.case_id AND k.authorized_customer_ref=r.customer_id
  WHERE r.id=NEW.destination_id AND r.case_id=NEW.case_id AND r.customer_id=NEW.customer_id
    AND r.actor_ref=NEW.customer_id AND r.review_status='pending_review' AND k.status='active'
    AND NOT EXISTS (SELECT 1 FROM owner_reviewed_refund_bindings b WHERE b.case_id=NEW.case_id))
BEGIN SELECT RAISE(ABORT,'exact_customer_refund_destination_gate'); END;
CREATE TRIGGER exact_customer_refund_destination_immutable BEFORE UPDATE ON exact_customer_refund_destinations
BEGIN SELECT RAISE(ABORT,'exact_customer_refund_destination immutable'); END;
CREATE TRIGGER exact_customer_refund_destination_no_delete BEFORE DELETE ON exact_customer_refund_destinations
BEGIN SELECT RAISE(ABORT,'exact_customer_refund_destination immutable'); END;

-- A05.1 private review disposition, separate from refund intent and bank
-- evidence. Keeping a case open does not waive statutory remedies or funds.
CREATE TABLE owner_return_decisions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES return_cases(id),
  case_revision INTEGER NOT NULL CHECK (case_revision >= 2),
  disposition TEXT NOT NULL CHECK (disposition IN ('needs_evidence','remedy_reviewed','prepurchase_refund_approved')),
  evidence_ref TEXT REFERENCES evidence_objects(id),
  reason_code TEXT NOT NULL CHECK (reason_code IN ('still_needed','evidence_verified','cancel_before_purchase')),
  reviewed_by TEXT NOT NULL REFERENCES operators(id),
  reviewed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (case_id,case_revision)
);
CREATE TRIGGER owner_return_decisions_gate BEFORE INSERT ON owner_return_decisions
WHEN NOT EXISTS (
  SELECT 1 FROM return_cases k JOIN orders o ON o.order_ref = k.order_ref AND o.customer_id = k.authorized_customer_ref
  JOIN order_items i ON i.id = k.item_ref AND i.order_id = o.id AND i.customer_id = o.customer_id
  WHERE k.id = NEW.case_id AND k.revision = NEW.case_revision AND k.status = 'active'
    AND ((NEW.disposition = 'needs_evidence' AND NEW.reason_code = 'still_needed' AND NEW.evidence_ref IS NULL)
      OR (NEW.disposition = 'remedy_reviewed' AND NEW.reason_code = 'evidence_verified' AND EXISTS (
        SELECT 1 FROM evidence_objects ev WHERE ev.id = NEW.evidence_ref AND ev.kind IN ('delivery_proof','supplier_document')
          AND ev.owner_kind = 'owner' AND ev.owner_ref = NEW.reviewed_by
          AND NOT EXISTS (SELECT 1 FROM recovery_quarantine ex WHERE ex.state = 'OPEN' AND ex.ref_type = 'evidence' AND ex.ref_id = ev.id)))
      OR (NEW.disposition = 'prepurchase_refund_approved' AND NEW.reason_code = 'cancel_before_purchase'
        AND k.route = 'pre_purchase_cancellation' AND k.purchased = 0 AND k.custody_state = 'pre_purchase'
        AND k.contract_kind = 'custom_agency' AND k.reason_code = 'cancel_before_purchase' AND NEW.evidence_ref IS NULL))
) BEGIN SELECT RAISE(ABORT, 'owner_return_decision_exact'); END;
CREATE TRIGGER owner_return_decisions_no_update BEFORE UPDATE ON owner_return_decisions
BEGIN SELECT RAISE(ABORT, 'owner_return_decisions is append-only'); END;
CREATE TRIGGER owner_return_decisions_no_delete BEFORE DELETE ON owner_return_decisions
BEGIN SELECT RAISE(ABORT, 'owner_return_decisions is append-only'); END;

-- Conservative, independently testable refund lane. This does not model a
-- supplier return, partially applied funds, a purchase, or transfer authority.
CREATE VIEW owner_pre_purchase_return_refund_basis AS
SELECT k.id AS case_id, k.revision AS case_revision, o.id AS order_id, o.order_ref, o.customer_id,
       pay.id AS payable_id,pay.revision AS payable_revision,o.revision AS order_revision,
       tx.id AS bank_tx_id, tx.amount_minor, tx.bank_evidence_ref AS payment_evidence_ref, c.ledger_liability_entry_id,
       d.id AS destination_id, d.version AS destination_version, d.revision AS destination_revision,
       substr(d.masked_destination,-4) AS account_suffix, d.review_status AS destination_status, a.account_tag, a.key_tag
FROM return_cases k JOIN orders o ON o.order_ref=k.order_ref AND o.customer_id=k.authorized_customer_ref
JOIN order_items i ON i.id=k.item_ref AND i.order_id=o.id AND i.customer_id=o.customer_id
JOIN payment_instructions p ON p.order_ref=o.order_ref AND p.screen_code='C07' AND p.payment_state='verified_paid'
  AND p.procurement_authorized=0 AND p.salam_formed=0
JOIN payable_intentions pay ON pay.id=p.intention_id AND pay.reference_id=o.order_ref AND pay.funds_certainty='actual_received'
  AND pay.order_capital_applied_minor=0 AND pay.reservation_id IS NULL AND pay.state IN ('active','held_uncertain_funds')
JOIN bank_reconciliation_transactions tx ON tx.instruction_id=p.id AND tx.reconciliation_status='exact' AND tx.currency='TJS'
  AND tx.is_late=0 AND tx.excess_minor=0 AND tx.applied_to_intent_minor=tx.amount_minor AND tx.amount_minor=p.exact_amount_tjs_minor
JOIN payment_receipt_commits c ON c.bank_tx_id=tx.id AND c.funds_protected=1 AND c.procurement_task_id IS NULL
JOIN ledger_entries liab ON liab.id=c.ledger_liability_entry_id AND liab.category='agency_principal_liability'
  AND liab.entry_kind='original' AND liab.accounting_effect='increase' AND liab.signed_amount_minor=tx.amount_minor
  AND liab.source_ref=tx.id AND liab.order_id=o.order_ref
JOIN refund_destinations d ON d.case_id=k.id AND d.customer_id=o.customer_id AND d.actor_ref=o.customer_id AND length(d.masked_destination)>=4
  AND NOT EXISTS (SELECT 1 FROM refund_destinations newer WHERE newer.case_id=k.id AND newer.version>d.version)
JOIN exact_customer_refund_destinations a ON a.destination_id=d.id AND a.case_id=k.id AND a.customer_id=o.customer_id
WHERE k.status='active' AND k.contract_kind='custom_agency' AND k.route='pre_purchase_cancellation'
  AND k.reason_code='cancel_before_purchase' AND k.purchased=0 AND k.custody_state='pre_purchase' AND k.refunded_minor=0 AND k.quantity=i.quantity
  AND k.currency='TJS' AND o.order_kind='custom_inquiry'
  AND o.order_status='awaiting_payment' AND o.procurement_state IN ('not_started','sourcing','quote_ready','quote_expired')
  AND o.logistics_state='not_started'
  AND NOT EXISTS (SELECT 1 FROM order_items other WHERE other.order_id=o.id AND other.id<>i.id)
  AND NOT EXISTS (SELECT 1 FROM order_capital_applications prior WHERE prior.order_ref=o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM procurement_preparation_tasks t WHERE t.order_ref=o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM cargo_parcels cp WHERE cp.order_ref=o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_transactions other WHERE other.instruction_id=p.id AND other.id<>tx.id)
  AND NOT EXISTS (SELECT 1 FROM ledger_entries prior WHERE prior.correction_of_id=liab.id
    OR (prior.order_id=o.order_ref AND prior.source_kind='refund_transfer'));

CREATE TABLE owner_reviewed_refund_bindings (
  intent_id TEXT PRIMARY KEY REFERENCES refund_intents(id),
  case_id TEXT NOT NULL UNIQUE REFERENCES return_cases(id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  bank_tx_id TEXT NOT NULL UNIQUE REFERENCES bank_reconciliation_transactions(id),
  destination_id TEXT NOT NULL REFERENCES refund_destinations(id),
  destination_revision INTEGER NOT NULL,
  destination_evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  approved_by TEXT NOT NULL REFERENCES operators(id)
);
CREATE TRIGGER owner_reviewed_refund_binding_exact BEFORE INSERT ON owner_reviewed_refund_bindings
WHEN NOT EXISTS (
  SELECT 1 FROM owner_pre_purchase_return_refund_basis x
  JOIN refund_intents r ON r.id=NEW.intent_id AND r.case_id=x.case_id AND r.customer_id=x.customer_id
    AND r.status='approved_pending' AND r.currency='TJS' AND r.amount_minor=x.amount_minor AND r.destination_version=x.destination_version
  JOIN evidence_objects ev ON ev.id=NEW.destination_evidence_ref AND ev.kind='payment_receipt'
    AND ev.owner_kind='owner' AND ev.id<>x.payment_evidence_ref
  WHERE x.case_id=NEW.case_id AND x.order_id=NEW.order_id AND x.bank_tx_id=NEW.bank_tx_id
    AND x.destination_id=NEW.destination_id AND x.destination_revision=NEW.destination_revision AND x.destination_status='approved'
    AND EXISTS(SELECT 1 FROM owner_refund_destination_checks dc WHERE dc.destination_id=x.destination_id
      AND dc.checked_revision=x.destination_revision AND dc.evidence_ref=NEW.destination_evidence_ref)
    AND NOT EXISTS (SELECT 1 FROM return_cases other_case JOIN refund_intents other ON other.case_id=other_case.id
      WHERE other_case.order_ref=x.order_ref AND other.id<>NEW.intent_id)
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state='OPEN' AND q.ref_type='evidence' AND q.ref_id IN(ev.id,x.payment_evidence_ref))
) BEGIN SELECT RAISE(ABORT,'owner_reviewed_refund_binding_exact'); END;
CREATE TRIGGER owner_reviewed_refund_binding_no_update BEFORE UPDATE ON owner_reviewed_refund_bindings
BEGIN SELECT RAISE(ABORT,'owner_reviewed_refund_bindings is append-only'); END;
CREATE TRIGGER owner_reviewed_refund_binding_no_delete BEFORE DELETE ON owner_reviewed_refund_bindings
BEGIN SELECT RAISE(ABORT,'owner_reviewed_refund_bindings is append-only'); END;

CREATE TABLE owner_actual_refund_transfers (
  intent_id TEXT PRIMARY KEY REFERENCES refund_intents(id),
  bank_reference TEXT NOT NULL UNIQUE,
  bank_document_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor>0),
  case_revision INTEGER NOT NULL,
  order_revision INTEGER NOT NULL,
  payable_revision INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL REFERENCES operators(id)
);
CREATE TRIGGER owner_actual_refund_transfer_exact BEFORE INSERT ON owner_actual_refund_transfers
WHEN NOT EXISTS (
  SELECT 1 FROM owner_reviewed_refund_bindings b JOIN owner_pre_purchase_return_refund_basis x
    ON x.case_id=b.case_id AND x.order_id=b.order_id AND x.bank_tx_id=b.bank_tx_id
    AND x.destination_id=b.destination_id AND x.destination_revision=b.destination_revision AND x.destination_status='approved'
  JOIN refund_intents i ON i.id=b.intent_id AND i.status='verified_refund' AND i.amount_minor=NEW.amount_minor
    AND i.transfer_evidence_ref=NEW.bank_document_ref AND i.verified_at=NEW.occurred_at
  JOIN evidence_objects ev ON ev.id=NEW.bank_document_ref AND ev.kind='payment_receipt'
    AND ev.owner_kind='owner' AND ev.owner_ref=NEW.recorded_by
  WHERE b.intent_id=NEW.intent_id AND ev.id<>x.payment_evidence_ref AND ev.id<>b.destination_evidence_ref
    AND x.amount_minor=NEW.amount_minor AND x.case_revision=NEW.case_revision AND x.order_revision=NEW.order_revision
    AND x.payable_revision=NEW.payable_revision AND julianday(NEW.occurred_at)>=julianday(i.created_at) AND julianday(NEW.occurred_at)<=julianday('now')
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state='OPEN' AND q.ref_type='evidence'
      AND q.ref_id IN(ev.id,x.payment_evidence_ref,b.destination_evidence_ref))
    AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_transactions incoming WHERE incoming.bank_reference=NEW.bank_reference)
    AND NOT EXISTS (SELECT 1 FROM return_cases other_case JOIN refund_intents other ON other.case_id=other_case.id
      WHERE other_case.order_ref=x.order_ref AND other.id<>NEW.intent_id)
) BEGIN SELECT RAISE(ABORT,'owner_actual_refund_transfer_exact'); END;
CREATE TRIGGER owner_actual_refund_transfer_no_update BEFORE UPDATE ON owner_actual_refund_transfers
BEGIN SELECT RAISE(ABORT,'owner_actual_refund_transfers is append-only'); END;
CREATE TRIGGER owner_actual_refund_transfer_no_delete BEFORE DELETE ON owner_actual_refund_transfers
BEGIN SELECT RAISE(ABORT,'owner_actual_refund_transfers is append-only'); END;


CREATE TABLE owner_refund_destination_checks (
  id TEXT PRIMARY KEY,
  destination_id TEXT NOT NULL REFERENCES refund_destinations(id),
  checked_revision INTEGER NOT NULL,
  evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  verified_by TEXT NOT NULL REFERENCES operators(id),
  UNIQUE (destination_id,checked_revision)
);
CREATE TRIGGER owner_refund_destination_checks_exact BEFORE INSERT ON owner_refund_destination_checks
WHEN NOT EXISTS (
  SELECT 1 FROM owner_pre_purchase_return_refund_basis b
  JOIN refund_destinations d ON d.id=b.destination_id AND d.review_status='approved' AND d.revision=NEW.checked_revision
  JOIN evidence_objects e ON e.id=NEW.evidence_ref AND e.kind='payment_receipt' AND e.owner_kind='owner'
    AND e.owner_ref=NEW.verified_by AND e.id<>b.payment_evidence_ref
  WHERE d.id=NEW.destination_id AND NOT EXISTS (
    SELECT 1 FROM recovery_quarantine q WHERE q.state='OPEN' AND q.ref_type='evidence' AND q.ref_id=e.id)
) BEGIN SELECT RAISE(ABORT,'owner_refund_destination_checks_exact'); END;
CREATE TRIGGER owner_refund_destination_checks_no_update BEFORE UPDATE ON owner_refund_destination_checks
BEGIN SELECT RAISE(ABORT,'owner_refund_destination_checks is append-only'); END;
CREATE TRIGGER owner_refund_destination_checks_no_delete BEFORE DELETE ON owner_refund_destination_checks
BEGIN SELECT RAISE(ABORT,'owner_refund_destination_checks is append-only'); END;

CREATE TRIGGER incoming_bank_reference_not_outgoing BEFORE INSERT ON bank_reconciliation_transactions
WHEN EXISTS (SELECT 1 FROM owner_actual_refund_transfers r WHERE r.bank_reference=NEW.bank_reference)
BEGIN SELECT RAISE(ABORT,'incoming_bank_reference_already_recorded_outgoing'); END;

-- Check actual order facts again at customer cancellation intake. The
-- message requests a review, not a cancellation or refund itself.
CREATE TRIGGER customer_prepurchase_case_exact BEFORE INSERT ON return_cases
WHEN NEW.issue_key='buyer_pre_purchase_cancel' AND NOT EXISTS (
  SELECT 1 FROM orders o JOIN order_items i ON i.order_id=o.id AND i.customer_id=o.customer_id
  JOIN payment_instructions p ON p.order_ref=o.order_ref AND p.screen_code='C07'
  WHERE o.order_ref=NEW.order_ref AND o.customer_id=NEW.authorized_customer_ref AND i.id=NEW.item_ref AND i.quantity=NEW.quantity
    AND o.order_kind='custom_inquiry' AND o.order_status='awaiting_payment' AND o.logistics_state='not_started'
    AND o.procurement_state IN ('not_started','sourcing','quote_ready','quote_expired')
    AND NEW.purchased=0 AND NEW.eligible_amount_minor=0 AND NEW.reason_code='cancel_before_purchase'
    AND NOT EXISTS(SELECT 1 FROM order_capital_applications x WHERE x.order_ref=o.order_ref)
    AND NOT EXISTS(SELECT 1 FROM procurement_preparation_tasks t WHERE t.order_ref=o.order_ref)
    AND NOT EXISTS(SELECT 1 FROM cargo_parcels p WHERE p.order_ref=o.order_ref)
) BEGIN SELECT RAISE(ABORT,'customer_prepurchase_case_exact'); END;

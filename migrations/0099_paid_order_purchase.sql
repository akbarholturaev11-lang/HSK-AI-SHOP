-- Panel plan, task 4.1. A paid order from China can be bought and shipped.
--
-- Until now a confirmed payment opened no purchase, so nobody could record what
-- was bought or put it into a shipment (found 2026-12-29). A confirmed payment
-- now prepares the purchase at once, and the rules that read "a purchase task
-- exists" as "it is being bought" read the purchase itself instead.

-- The exact goods the owner approved for the quote: the link the purchase opens.
ALTER TABLE custom_checkout_source_reviews ADD COLUMN source_url TEXT
  CHECK (source_url IS NULL OR length(source_url) BETWEEN 8 AND 500);
ALTER TABLE custom_checkout_source_reviews ADD COLUMN exact_variant_spec TEXT
  CHECK (exact_variant_spec IS NULL OR length(trim(exact_variant_spec)) BETWEEN 1 AND 240);
-- Set when an agent looked the goods up for the owner in approved_by. The price
-- still goes to the buyer only with that owner's passkey.
ALTER TABLE custom_checkout_source_reviews ADD COLUMN prepared_by TEXT
  CHECK (prepared_by IS NULL OR length(prepared_by) BETWEEN 1 AND 128);

-- S08.03a. The buyer may cancel, and be paid back in full, until the goods are bought.
DROP VIEW owner_pre_purchase_return_refund_basis;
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
JOIN payment_receipt_commits c ON c.bank_tx_id=tx.id AND c.funds_protected=1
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
  AND NOT EXISTS (SELECT 1 FROM procurement_preparation_tasks t JOIN procurement_purchase_attempts a ON a.task_id=t.id
    AND a.status IN ('in_progress','outcome_unknown','confirmed_purchased') WHERE t.order_ref=o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM cargo_parcels cp WHERE cp.order_ref=o.order_ref)
  AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_transactions other WHERE other.instruction_id=p.id AND other.id<>tx.id)
  AND NOT EXISTS (SELECT 1 FROM ledger_entries prior WHERE prior.correction_of_id=liab.id
    OR (prior.order_id=o.order_ref AND prior.source_kind='refund_transfer'));

DROP TRIGGER customer_prepurchase_case_exact;
CREATE TRIGGER customer_prepurchase_case_exact BEFORE INSERT ON return_cases
WHEN NEW.issue_key='buyer_pre_purchase_cancel' AND NOT EXISTS (
  SELECT 1 FROM orders o JOIN order_items i ON i.order_id=o.id AND i.customer_id=o.customer_id
  JOIN payment_instructions p ON p.order_ref=o.order_ref AND p.screen_code='C07'
  WHERE o.order_ref=NEW.order_ref AND o.customer_id=NEW.authorized_customer_ref AND i.id=NEW.item_ref AND i.quantity=NEW.quantity
    AND o.order_kind='custom_inquiry' AND o.order_status='awaiting_payment' AND o.logistics_state='not_started'
    AND o.procurement_state IN ('not_started','sourcing','quote_ready','quote_expired')
    AND NEW.purchased=0 AND NEW.eligible_amount_minor=0 AND NEW.reason_code='cancel_before_purchase'
    AND NOT EXISTS(SELECT 1 FROM order_capital_applications x WHERE x.order_ref=o.order_ref)
    AND NOT EXISTS (SELECT 1 FROM procurement_preparation_tasks t JOIN procurement_purchase_attempts a ON a.task_id=t.id
    AND a.status IN ('in_progress','outcome_unknown','confirmed_purchased') WHERE t.order_ref=o.order_ref)
    AND NOT EXISTS(SELECT 1 FROM cargo_parcels p WHERE p.order_ref=o.order_ref)
) BEGIN SELECT RAISE(ABORT,'customer_prepurchase_case_exact'); END;

-- One order is either paid back or bought, never both.
CREATE TRIGGER purchase_not_after_refund_approval BEFORE INSERT ON procurement_purchase_attempts
WHEN EXISTS (SELECT 1 FROM procurement_preparation_tasks t JOIN orders o ON o.order_ref=t.order_ref
  JOIN owner_reviewed_refund_bindings b ON b.order_id=o.id WHERE t.id=NEW.task_id)
BEGIN SELECT RAISE(ABORT,'purchase_not_after_refund_approval'); END;
CREATE TRIGGER refund_not_after_purchase BEFORE INSERT ON owner_reviewed_refund_bindings
WHEN EXISTS (SELECT 1 FROM orders o JOIN procurement_preparation_tasks t ON t.order_ref=o.order_ref
  JOIN procurement_purchase_attempts a ON a.task_id=t.id AND a.status IN ('in_progress','outcome_unknown','confirmed_purchased')
  WHERE o.id=NEW.order_id)
BEGIN SELECT RAISE(ABORT,'refund_not_after_purchase'); END;

-- An agent records the shipment with the carrier's proof. Handing the goods over
-- still needs the owner's own proof and confirmation.
DROP VIEW current_reviewed_pickup_basis;
CREATE VIEW current_reviewed_pickup_basis AS
SELECT p.id AS parcel_id,p.revision AS parcel_revision,p.evidence_ref AS parcel_proof,p.batch_id,
  b.evidence_ref AS batch_proof,o.id AS order_id,o.revision AS order_revision,o.order_ref,
  o.logistics_state,o.customer_id,i.id AS item_id,
  q.pickup_point_name AS warehouse_name,q.pickup_point_address AS warehouse_address,
  s.pickup_contact AS warehouse_contact,a.recipient_name,a.contact_phone AS recipient_phone
FROM cargo_parcels p JOIN cargo_batches b ON b.id=p.batch_id AND b.status='released'
JOIN orders o ON o.order_ref=p.order_ref AND o.order_kind='custom_inquiry' AND o.contract_model='wakalah_agency'
  AND o.order_status='active' AND o.payment_state='verified_paid' AND o.procurement_state='purchased'
  AND o.logistics_state IN ('arrived_tj','ready_for_collection')
JOIN order_items i ON i.id=p.item_ref AND i.order_id=o.id AND i.customer_id=o.customer_id AND i.line_no=1 AND i.quantity=p.affected_qty
JOIN custom_quote_checkout_bindings q ON q.order_id=o.id AND q.quote_revision=o.active_quote_revision
  AND q.carrier_id=b.carrier_id AND q.carrier_locality_id=b.destination_locality_id AND q.freight_mode='carrier_direct'
JOIN custom_quote_checkout_acceptances c ON c.quote_id=q.quote_id AND c.order_id=o.id AND c.customer_id=o.customer_id
JOIN accepted_order_address_snapshots a ON a.order_id=c.order_snapshot_id AND a.customer_id=o.customer_id
  AND a.locality_id=q.delivery_locality_id
JOIN current_carrier_coverage_authority covered ON covered.coverage_id=q.coverage_id AND covered.carrier_id=q.carrier_id
  AND covered.carrier_version=q.carrier_version AND covered.delivery_locality_id=q.delivery_locality_id
JOIN carrier_locality_coverage v ON v.id=covered.coverage_id AND v.revision=q.coverage_revision
JOIN carrier_services s ON s.id=covered.carrier_id AND s.version=covered.carrier_version
JOIN evidence_objects warehouse ON warehouse.id=p.evidence_ref AND warehouse.kind='delivery_proof' AND warehouse.owner_kind IN ('owner','agent')
WHERE p.custody_state='released_to_warehouse' AND p.component_code='main' AND p.required_qty=i.quantity
  AND julianday(p.released_at)<=julianday('now') AND julianday(b.released_at)<=julianday('now')
  AND length(trim(a.contact_phone))>=5 AND length(trim(s.pickup_contact))>=3
  AND NOT EXISTS(SELECT 1 FROM cargo_parcels other WHERE other.order_ref=p.order_ref AND other.item_ref=p.item_ref AND other.id<>p.id)
  AND NOT EXISTS(SELECT 1 FROM order_kit_requirements k WHERE k.order_ref=p.order_ref AND k.item_ref=p.item_ref
    AND (k.component_code<>p.component_code OR k.required_qty<>p.affected_qty))
  AND NOT EXISTS(SELECT 1 FROM recovery_quarantine bad WHERE bad.state='OPEN' AND bad.ref_type='evidence' AND bad.ref_id=warehouse.id);

DROP VIEW reviewed_last_mile_parcel_basis;
CREATE VIEW reviewed_last_mile_parcel_basis AS
SELECT w.id AS release_id,w.revision AS release_revision,w.status AS release_status,
  p.id AS parcel_id,p.revision AS parcel_revision,p.evidence_ref AS parcel_proof,p.batch_id,
  b.evidence_ref AS batch_proof,b.carrier_id,o.id AS order_id,o.revision AS order_revision,
  o.order_ref,o.customer_id,o.logistics_state,cs.version AS carrier_version,cs.provider_name AS carrier_name
FROM reviewed_warehouse_pickup h
JOIN warehouse_releases w ON w.id=h.release_id AND w.contract_kind='custom_agency'
JOIN cargo_parcels p ON p.id=h.parcel_id AND p.order_ref=w.order_ref AND p.item_ref=w.item_ref
  AND p.custody_state='released_to_warehouse' AND p.revision=h.parcel_revision
JOIN cargo_batches b ON b.id=p.batch_id AND b.status='released'
JOIN orders o ON o.order_ref=w.order_ref AND o.customer_id=w.authorized_customer_ref
  AND o.order_status='active' AND o.order_kind='custom_inquiry' AND o.contract_model='wakalah_agency'
  AND o.payment_state='verified_paid' AND o.procurement_state='purchased'
  AND o.logistics_state IN ('ready_for_collection','delivery_requested','out_for_delivery')
JOIN order_items i ON i.id=w.item_ref AND i.order_id=o.id AND i.customer_id=o.customer_id
  AND i.line_no=1 AND i.quantity=p.affected_qty AND p.required_qty=i.quantity
JOIN custom_quote_checkout_bindings q ON q.order_id=o.id AND q.quote_revision=o.active_quote_revision
  AND q.carrier_id=b.carrier_id AND q.carrier_locality_id=b.destination_locality_id AND q.freight_mode='carrier_direct'
JOIN custom_quote_checkout_acceptances a ON a.quote_id=q.quote_id AND a.order_id=o.id AND a.customer_id=o.customer_id
JOIN carrier_services cs ON cs.id=b.carrier_id AND cs.version=q.carrier_version AND cs.status='active'
  AND cs.supports_last_mile=1
JOIN evidence_objects pe ON pe.id=p.evidence_ref AND pe.owner_kind IN ('owner','agent') AND pe.kind='delivery_proof'
JOIN evidence_objects he ON he.id=h.evidence_ref AND he.owner_kind='owner' AND he.kind='delivery_proof'
WHERE NOT EXISTS(SELECT 1 FROM cargo_parcels other WHERE other.order_ref=p.order_ref AND other.item_ref=p.item_ref AND other.id<>p.id)
  AND NOT EXISTS(SELECT 1 FROM handover_receipts r WHERE r.release_id=w.id AND (r.disputed_units>0 OR r.storage_exception_open=1))
  AND NOT EXISTS(SELECT 1 FROM recovery_quarantine bad WHERE bad.state='OPEN' AND bad.ref_type='evidence'
    AND bad.ref_id IN (pe.id,he.id));

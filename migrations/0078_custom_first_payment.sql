-- C07 uses the existing payment intention, receipt, reserve and ledger.
-- The reviewed terms/route are immutable bindings, not new funding rules.
ALTER TABLE payment_instructions ADD COLUMN custom_quote_id TEXT REFERENCES quote_versions(id);
ALTER TABLE payment_instructions ADD COLUMN custom_carrier_id TEXT REFERENCES carrier_services(id);
ALTER TABLE payment_instructions ADD COLUMN custom_carrier_version INTEGER;
ALTER TABLE payment_instructions ADD COLUMN custom_terms_evidence_ref TEXT REFERENCES evidence_objects(id);
ALTER TABLE bank_reconciliation_transactions ADD COLUMN bank_evidence_ref TEXT REFERENCES evidence_objects(id);

CREATE TRIGGER custom_payment_terms_immutable
BEFORE UPDATE ON payment_instructions
WHEN OLD.screen_code = 'C07' AND (
  NEW.screen_code IS NOT OLD.screen_code OR NEW.intention_id IS NOT OLD.intention_id OR
  NEW.expires_at IS NOT OLD.expires_at OR NEW.custom_quote_id IS NOT OLD.custom_quote_id OR
  NEW.custom_carrier_id IS NOT OLD.custom_carrier_id OR NEW.custom_carrier_version IS NOT OLD.custom_carrier_version OR
  NEW.custom_terms_evidence_ref IS NOT OLD.custom_terms_evidence_ref OR NEW.snap_qr_evidence_ref IS NOT OLD.snap_qr_evidence_ref
)
BEGIN
  SELECT RAISE(ABORT, 'custom_payment_terms_immutable');
END;

-- Recheck related records at the same write as the immutable instruction. A
-- quote/account/route changed after the preliminary read must not leak details.
CREATE TRIGGER custom_payment_issue_guard
BEFORE INSERT ON payment_instructions
WHEN NEW.screen_code = 'C07' AND NOT EXISTS (
  SELECT 1 FROM orders o
  JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
  JOIN customers c ON c.id = o.customer_id AND c.status = 'active'
  JOIN customer_notification_guard g ON g.customer_id = c.id
  JOIN customer_notification_bindings b ON b.id = g.active_binding_id AND b.customer_id = c.id
    AND b.binding_revision = g.binding_revision AND b.status = 'active' AND b.verified_at IS NOT NULL
  JOIN receiving_methods r ON r.id = NEW.receiving_method_id AND r.version = NEW.receiving_method_version
    AND r.active = 1 AND r.verified = 1
  JOIN carrier_services s ON s.id = NEW.custom_carrier_id AND s.version = NEW.custom_carrier_version
    AND s.status = 'active' AND s.evidence_ref IS NOT NULL
  JOIN carrier_locality_coverage cv ON cv.carrier_service_id = s.id AND cv.locality_id = NEW.destination_locality_id AND cv.active = 1
  JOIN localities l ON l.id = cv.locality_id AND l.active = 1
  JOIN evidence_objects e ON e.id = NEW.custom_terms_evidence_ref AND e.owner_kind = 'owner'
    AND e.kind = 'supplier_document'
  JOIN payable_intentions p ON p.id = NEW.intention_id AND p.reference_id = o.order_ref
    AND p.intention_kind = 'custom_agency_instruction' AND p.funds_certainty = 'none'
    AND p.reservation_id IS NULL AND p.order_capital_applied_minor = 0
    AND p.residual_owner_reserve_minor = 0 AND p.total_exposure_tjs_minor = q.quoted_total_tjs_minor - q.service_fee_tjs_minor
  WHERE o.order_ref = NEW.order_ref AND o.order_kind = 'custom_inquiry' AND o.contract_model = 'wakalah_agency'
    AND o.order_status = 'awaiting_payment' AND o.payment_state = 'awaiting_payment' AND o.consent_revision > 0
    AND q.id = NEW.custom_quote_id AND q.channel = 'custom_inquiry' AND q.contract_model = 'wakalah_agency'
    AND q.status = 'accepted' AND q.accepted_at IS NOT NULL AND q.currency = 'TJS'
    AND q.quoted_total_tjs_minor = NEW.exact_amount_tjs_minor AND q.expires_at = NEW.expires_at
    AND q.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AND p.expires_at = q.expires_at
    AND NEW.delivery_deadline_at > q.expires_at
    AND EXISTS (SELECT 1 FROM finance_settings_versions fm
      WHERE fm.version = (SELECT MAX(version) FROM finance_settings_versions)
        AND fm.budget_tjs_minor IS NOT NULL AND fm.protected_reserve_tjs_minor IS NOT NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'custom_payment_issue_guard');
END;

-- If the route/order changes between read and commit, the transaction rolls
-- back. The caller then records the verified liability without allocation.
CREATE TRIGGER custom_payment_allocation_guard
BEFORE INSERT ON order_capital_applications
WHEN NEW.capital_source = 'custom_agency_principal'
  AND EXISTS (SELECT 1 FROM payment_instructions WHERE intention_id = NEW.intention_id AND custom_quote_id IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM payment_instructions i
    JOIN orders o ON o.order_ref = i.order_ref AND o.order_status = 'awaiting_payment'
      AND o.procurement_state IN ('not_started', 'sourcing', 'quote_ready')
    JOIN quote_versions q ON q.id = i.custom_quote_id AND q.order_id = o.id
      AND q.quote_revision = o.active_quote_revision AND q.status = 'accepted'
    JOIN carrier_services s ON s.id = i.custom_carrier_id AND s.status = 'active'
      AND s.version = i.custom_carrier_version AND s.evidence_ref IS NOT NULL
    JOIN carrier_locality_coverage cv ON cv.carrier_service_id = s.id AND cv.locality_id = i.destination_locality_id AND cv.active = 1
    JOIN localities l ON l.id = cv.locality_id AND l.active = 1
    JOIN payment_receipt_commits pc ON pc.instruction_id = i.id AND pc.last_operation_key = NEW.last_operation_key
      AND pc.contract_kind = 'custom_agency' AND pc.formation_or_authority_valid = 1 AND pc.item_eligibility_valid = 1
    JOIN bank_reconciliation_transactions b ON b.id = pc.bank_tx_id AND b.instruction_id = i.id
      AND b.currency = i.currency AND b.amount_minor = i.exact_amount_tjs_minor
      AND b.applied_to_intent_minor = i.exact_amount_tjs_minor AND b.reconciliation_status = 'exact' AND b.is_late = 0
    JOIN capacity_reservations cr ON cr.reference_id = i.order_ref
      AND cr.funding_source = 'customer_agency_principal' AND cr.state = 'active'
      AND cr.last_operation_key = NEW.last_operation_key AND cr.amount_tjs_minor = NEW.applied_amount_tjs_minor
    JOIN finance_settings_versions fm ON fm.version = cr.settings_version
      AND fm.version = (SELECT MAX(version) FROM finance_settings_versions)
      AND fm.budget_tjs_minor IS NOT NULL AND fm.protected_reserve_tjs_minor IS NOT NULL
    JOIN ledger_entries le ON le.id = pc.ledger_liability_entry_id AND le.order_id = o.order_ref
      AND le.evidence_ref = b.bank_evidence_ref AND le.category = 'agency_principal_liability'
      AND le.currency = i.currency AND le.signed_amount_minor = i.exact_amount_tjs_minor
    WHERE i.intention_id = NEW.intention_id AND i.order_ref = NEW.order_ref AND i.payment_state = 'verified_paid'
      AND NEW.applied_amount_tjs_minor = q.quoted_total_tjs_minor - q.service_fee_tjs_minor
      AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'new_orders' AND active = 1)
  )
BEGIN
  SELECT RAISE(ABORT, 'custom_payment_allocation_guard');
END;

-- Receipt/expiry races cannot claim a C07 request is safely unpaid after
-- customer evidence or verified funds entered the canonical intention.
CREATE TRIGGER custom_quote_funds_hold
BEFORE UPDATE OF status ON quote_versions
WHEN NEW.status IN ('expired', 'superseded') AND NEW.status IS NOT OLD.status AND EXISTS (
  SELECT 1 FROM payment_instructions i
  JOIN payable_intentions p ON p.id = i.intention_id
  WHERE i.custom_quote_id = OLD.id AND p.funds_certainty IN ('uncertain', 'actual_received')
)
BEGIN
  SELECT RAISE(ABORT, 'custom_quote_funds_hold');
END;

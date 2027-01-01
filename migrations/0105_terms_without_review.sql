-- Owner decision 2027-01-01 (PLAN S01.03): the owner may put the terms of a China
-- order to use before a scholar and a lawyer have reviewed them, and open an
-- account without a paper from the bank. The record then says so: nothing here
-- lets a missing review or document pass for one that exists.
--
-- `reviewed_by_scholar_and_lawyer` has no default on purpose: whoever writes a
-- version has to say which it is. Every version written before this migration
-- went through a route that accepted reviewed terms only, so those keep 1.
--
-- SQLite cannot loosen a column, so both tables are copied, made again under the
-- same name and filled back in one transaction; rows that point at them are
-- checked at its end.
PRAGMA defer_foreign_keys = true;

DROP TRIGGER receiving_approval_exact_gate;
DROP TRIGGER reviewed_custom_payment_instruction_exact;

CREATE TABLE migration_0105_terms AS SELECT * FROM custom_checkout_policy_versions;
DROP TABLE custom_checkout_policy_versions;
CREATE TABLE custom_checkout_policy_versions (
  version INTEGER PRIMARY KEY NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  seller_legal_name TEXT NOT NULL CHECK (length(trim(seller_legal_name)) BETWEEN 2 AND 160),
  terms_tj TEXT NOT NULL CHECK (length(trim(terms_tj)) BETWEEN 1 AND 10000),
  terms_ru TEXT NOT NULL CHECK (length(trim(terms_ru)) BETWEEN 1 AND 10000),
  -- 1: the reviewers' conclusion is terms_evidence_ref. 0: nobody has reviewed
  -- them, approved_by decided to use them, and terms_evidence_ref is the document
  -- the text rests on.
  reviewed_by_scholar_and_lawyer INTEGER NOT NULL CHECK (reviewed_by_scholar_and_lawyer IN (0,1)),
  terms_evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  -- NULL: the seller has given no document.
  seller_evidence_ref TEXT REFERENCES evidence_objects(id),
  approved_by TEXT NOT NULL REFERENCES operators(id),
  entrusted_freight_approved INTEGER NOT NULL DEFAULT 0 CHECK (entrusted_freight_approved IN (0,1)),
  payment_collection_approved INTEGER NOT NULL DEFAULT 0 CHECK (payment_collection_approved IN (0,1)),
  effective_at TEXT NOT NULL CHECK (julianday(effective_at) IS NOT NULL),
  valid_until TEXT NOT NULL CHECK (julianday(valid_until) > julianday(effective_at)),
  revoked_at TEXT CHECK (revoked_at IS NULL OR julianday(revoked_at) IS NOT NULL),
  CHECK (seller_evidence_ref IS NULL OR terms_evidence_ref <> seller_evidence_ref)
);
INSERT INTO custom_checkout_policy_versions (version, seller_legal_name, terms_tj, terms_ru, reviewed_by_scholar_and_lawyer, terms_evidence_ref,
  seller_evidence_ref, approved_by, entrusted_freight_approved, payment_collection_approved, effective_at, valid_until, revoked_at)
  SELECT version, seller_legal_name, terms_tj, terms_ru, 1, terms_evidence_ref,
    seller_evidence_ref, approved_by, entrusted_freight_approved, payment_collection_approved, effective_at, valid_until, revoked_at
  FROM migration_0105_terms;
DROP TABLE migration_0105_terms;
CREATE TRIGGER custom_checkout_policy_immutable
BEFORE UPDATE ON custom_checkout_policy_versions WHEN
  NEW.version IS NOT OLD.version OR NEW.seller_legal_name IS NOT OLD.seller_legal_name OR
  NEW.terms_tj IS NOT OLD.terms_tj OR NEW.terms_ru IS NOT OLD.terms_ru OR
  NEW.reviewed_by_scholar_and_lawyer IS NOT OLD.reviewed_by_scholar_and_lawyer OR
  NEW.terms_evidence_ref IS NOT OLD.terms_evidence_ref OR NEW.seller_evidence_ref IS NOT OLD.seller_evidence_ref OR
  NEW.approved_by IS NOT OLD.approved_by OR NEW.entrusted_freight_approved IS NOT OLD.entrusted_freight_approved OR NEW.payment_collection_approved IS NOT OLD.payment_collection_approved OR NEW.effective_at IS NOT OLD.effective_at OR NEW.valid_until IS NOT OLD.valid_until OR
  OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
BEGIN SELECT RAISE(ABORT, 'custom_checkout_policy_immutable'); END;
CREATE TRIGGER custom_checkout_policy_no_delete BEFORE DELETE ON custom_checkout_policy_versions
BEGIN SELECT RAISE(ABORT, 'custom_checkout_policy_immutable'); END;

CREATE TABLE migration_0105_approvals AS SELECT * FROM receiving_method_approvals;
DROP TABLE receiving_method_approvals;
CREATE TABLE receiving_method_approvals (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rma_*' AND length(id) BETWEEN 10 AND 64),
  receiving_method_id TEXT NOT NULL REFERENCES receiving_methods(id),
  version INTEGER NOT NULL CHECK (version >= 2),
  policy_version INTEGER NOT NULL REFERENCES custom_checkout_policy_versions(version),
  -- NULL: opened by the owner without a document from the bank.
  bank_authorization_ref TEXT UNIQUE REFERENCES evidence_objects(id),
  verified_by TEXT NOT NULL REFERENCES operators(id),
  valid_until TEXT NOT NULL CHECK (julianday(valid_until) IS NOT NULL),
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (receiving_method_id, version),
  FOREIGN KEY (receiving_method_id, version) REFERENCES receiving_method_versions(receiving_method_id, version)
);
INSERT INTO receiving_method_approvals (id, receiving_method_id, version, policy_version, bank_authorization_ref, verified_by, valid_until, recorded_at)
  SELECT id, receiving_method_id, version, policy_version, bank_authorization_ref, verified_by, valid_until, recorded_at FROM migration_0105_approvals;
DROP TABLE migration_0105_approvals;
CREATE TRIGGER receiving_approval_immutable BEFORE UPDATE ON receiving_method_approvals
BEGIN SELECT RAISE(ABORT,'receiving_approval_immutable'); END;
CREATE TRIGGER receiving_approval_no_delete BEFORE DELETE ON receiving_method_approvals
BEGIN SELECT RAISE(ABORT,'receiving_approval_immutable'); END;

-- As in 0081, except that a paper that was not given is not looked for. One that
-- was given still has to be the owner's own, separate and usable.
CREATE TRIGGER receiving_approval_exact_gate BEFORE INSERT ON receiving_method_approvals
WHEN NOT EXISTS (
  SELECT 1 FROM receiving_methods r JOIN custom_checkout_policy_versions p ON p.version = NEW.policy_version
    JOIN receiving_method_versions history ON history.receiving_method_id = r.id AND history.version = r.version
    LEFT JOIN evidence_objects d ON d.id = NEW.bank_authorization_ref AND d.kind = 'supplier_document'
      AND d.owner_kind = 'owner' AND d.owner_ref = NEW.verified_by
    JOIN evidence_objects terms ON terms.id = p.terms_evidence_ref AND terms.owner_kind = 'owner' AND terms.owner_ref = p.approved_by
      AND terms.kind = 'supplier_document'
    LEFT JOIN evidence_objects seller ON seller.id = p.seller_evidence_ref AND seller.owner_kind = 'owner' AND seller.owner_ref = p.approved_by
      AND seller.kind = 'supplier_document'
  WHERE r.id = NEW.receiving_method_id AND r.version = NEW.version AND r.active = 1 AND r.verified = 1
    AND history.active = 1 AND history.verified = 1 AND trim(r.recipient_name) = trim(p.seller_legal_name)
    AND (NEW.bank_authorization_ref IS NULL OR (d.id IS NOT NULL AND d.id <> terms.id AND d.id IS NOT seller.id))
    AND (p.seller_evidence_ref IS NULL OR seller.id IS NOT NULL) AND p.revoked_at IS NULL
    AND p.version = (SELECT max(v.version) FROM custom_checkout_policy_versions v WHERE julianday(v.effective_at) <= julianday('now'))
    AND julianday(NEW.valid_until) > julianday('now') AND julianday(NEW.valid_until) <= julianday(p.valid_until)
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state = 'OPEN' AND q.ref_type = 'evidence'
      AND q.ref_id IN (d.id,terms.id,seller.id))
)
BEGIN SELECT RAISE(ABORT,'receiving_approval_exact_gate'); END;

-- Unchanged from 0081; it only had to step aside while its tables were made again.
CREATE TRIGGER reviewed_custom_payment_instruction_exact BEFORE INSERT ON payment_instructions
WHEN NEW.screen_code = 'C07' AND EXISTS (SELECT 1 FROM custom_quote_checkout_bindings b WHERE b.quote_id = NEW.custom_quote_id)
AND NOT EXISTS (
  SELECT 1 FROM orders o
  JOIN quote_versions q ON q.id = NEW.custom_quote_id AND q.order_id = o.id AND q.quote_revision = o.active_quote_revision AND q.status = 'accepted'
  JOIN custom_quote_checkout_bindings b ON b.quote_id = q.id AND b.order_id = o.id AND b.quote_revision = q.quote_revision
  JOIN custom_quote_checkout_acceptances a ON a.quote_id = q.id AND a.order_id = o.id AND a.customer_id = o.customer_id AND a.policy_version = b.policy_version
  JOIN accepted_order_address_snapshots snap ON snap.order_id = a.order_snapshot_id AND snap.customer_id = a.customer_id AND snap.locality_id = b.delivery_locality_id
  JOIN custom_checkout_policy_versions term ON term.version = b.policy_version AND term.terms_evidence_ref = NEW.custom_terms_evidence_ref
  JOIN custom_checkout_source_reviews src ON src.id = b.source_review_id AND src.order_id = o.id AND src.supplier_evidence_ref = q.source_evidence_ref
  JOIN receiving_method_approvals rma ON rma.receiving_method_id = NEW.receiving_method_id AND rma.version = NEW.receiving_method_version
    AND rma.policy_version = a.policy_version AND julianday(rma.valid_until) >= julianday(NEW.expires_at)
  JOIN carrier_services cs ON cs.id = b.carrier_id AND cs.version = b.carrier_version AND cs.status = 'active'
  JOIN carrier_locality_coverage cov ON cov.id = b.coverage_id AND cov.revision = b.coverage_revision AND cov.active = 1 AND cov.carrier_service_id = cs.id
  JOIN localities loc ON loc.id = b.carrier_locality_id AND loc.id = cov.locality_id AND loc.revision = b.carrier_locality_revision AND loc.active = 1
  JOIN custom_checkout_locality_links bridge ON bridge.delivery_locality_id = b.delivery_locality_id AND bridge.carrier_locality_id = loc.id
    AND bridge.revision = b.locality_link_revision AND bridge.enabled = 1
  JOIN delivery_localities dl ON dl.id = bridge.delivery_locality_id AND dl.status = 'ACTIVE'
  WHERE o.order_ref = NEW.order_ref AND o.customer_id = NEW.actor_ref AND b.carrier_id = NEW.custom_carrier_id
    AND b.carrier_version = NEW.custom_carrier_version AND b.carrier_locality_id = NEW.destination_locality_id
    AND b.delivery_deadline_at = NEW.delivery_deadline_at
    AND (NOT EXISTS (SELECT 1 FROM carrier_service_reviews old WHERE old.carrier_id=cs.id)
      OR EXISTS (SELECT 1 FROM current_carrier_coverage_authority e WHERE e.coverage_id=cov.id AND e.carrier_id=cs.id
        AND e.carrier_version=cs.version AND e.delivery_locality_id=dl.id))
    AND julianday(src.valid_until) >= julianday(NEW.expires_at)
    AND term.version = (SELECT max(p.version) FROM custom_checkout_policy_versions p WHERE julianday(p.effective_at) <= julianday('now'))
    AND term.payment_collection_approved = 1 AND term.revoked_at IS NULL AND julianday(term.valid_until) >= julianday(NEW.expires_at)
    AND NEW.exact_amount_tjs_minor = b.supplier_tjs_minor + q.shipping_estimate_tjs_minor + q.service_fee_tjs_minor
    AND NOT EXISTS (SELECT 1 FROM account_deletion_requests dr WHERE dr.customer_id = o.customer_id)
    AND NOT EXISTS (SELECT 1 FROM recovery_runs r WHERE r.state = 'LOCKED')
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine rq WHERE rq.state = 'OPEN' AND rq.ref_type = 'evidence'
      AND rq.ref_id IN (cs.evidence_ref, bridge.evidence_ref, term.terms_evidence_ref, term.seller_evidence_ref, src.supplier_evidence_ref,
        rma.bank_authorization_ref, (SELECT sf.evidence_ref FROM fx_rates sf WHERE sf.id = b.supplier_fx_id),
        (SELECT ff.evidence_ref FROM fx_rates ff WHERE ff.id = b.freight_fx_id)))
)
BEGIN SELECT RAISE(ABORT,'reviewed_custom_payment_instruction_exact'); END;

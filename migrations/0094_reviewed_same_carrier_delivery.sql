-- S07.01e-g. Extend the single canonical handover intent; retain exact,
-- immutable carrier quote revisions separately from current consent.
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_parcel_id TEXT REFERENCES cargo_parcels(id);
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_address_id TEXT;
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_address_revision INTEGER;
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_destination TEXT CHECK (reviewed_delivery_destination IS NULL OR json_valid(reviewed_delivery_destination));
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_attempted_at TEXT;
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_not_dispatched_proof TEXT REFERENCES evidence_objects(id);
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_request_proof TEXT REFERENCES evidence_objects(id);
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_quote_revision INTEGER;
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_consent_revision INTEGER;

CREATE TABLE reviewed_carrier_delivery_quotes (
  intent_id TEXT NOT NULL REFERENCES handover_intents(id),
  quote_revision INTEGER NOT NULL CHECK (quote_revision >= 1),
  coverage_id TEXT NOT NULL REFERENCES carrier_locality_coverage(id),
  coverage_revision INTEGER NOT NULL CHECK (coverage_revision >= 1),
  carrier_version INTEGER NOT NULL CHECK (carrier_version >= 1),
  request_proof TEXT NOT NULL REFERENCES evidence_objects(id),
  quote_proof TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  fee_tjs_minor INTEGER NOT NULL CHECK (fee_tjs_minor >= 0),
  terms_tj TEXT NOT NULL CHECK (length(trim(terms_tj)) BETWEEN 1 AND 1000),
  terms_ru TEXT NOT NULL CHECK (length(trim(terms_ru)) BETWEEN 1 AND 1000),
  expires_at TEXT NOT NULL CHECK (julianday(expires_at) IS NOT NULL),
  reviewed_by TEXT NOT NULL REFERENCES operators(id),
  recorded_at TEXT NOT NULL CHECK (julianday(recorded_at) IS NOT NULL),
  PRIMARY KEY (intent_id, quote_revision),
  CHECK (request_proof <> quote_proof AND julianday(expires_at) > julianday(recorded_at))
);
CREATE UNIQUE INDEX uq_reviewed_carrier_workflow_proof ON order_material_events(evidence_ref)
WHERE evidence_ref IS NOT NULL AND event_type IN ('carrier_request_sent','carrier_quote','carrier_dispatch_unknown','carrier_dispatch_confirmed','carrier_dispatch_not_sent');
CREATE TRIGGER reviewed_carrier_quote_no_update BEFORE UPDATE ON reviewed_carrier_delivery_quotes
BEGIN SELECT RAISE(ABORT,'reviewed_carrier_quote_immutable'); END;
CREATE TRIGGER reviewed_carrier_quote_no_delete BEFORE DELETE ON reviewed_carrier_delivery_quotes
BEGIN SELECT RAISE(ABORT,'reviewed_carrier_quote_immutable'); END;

-- Start from the same reviewed pickup parcel and immutable accepted checkout.
-- Recipient rows are re-read for the selected exact revision; an address edit
-- causes a hold, not a silent carrier destination or consent change.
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
JOIN evidence_objects pe ON pe.id=p.evidence_ref AND pe.owner_kind='owner' AND pe.kind='delivery_proof'
JOIN evidence_objects he ON he.id=h.evidence_ref AND he.owner_kind='owner' AND he.kind='delivery_proof'
WHERE NOT EXISTS(SELECT 1 FROM cargo_parcels other WHERE other.order_ref=p.order_ref AND other.item_ref=p.item_ref AND other.id<>p.id)
  AND NOT EXISTS(SELECT 1 FROM handover_receipts r WHERE r.release_id=w.id AND (r.disputed_units>0 OR r.storage_exception_open=1))
  AND NOT EXISTS(SELECT 1 FROM recovery_quarantine bad WHERE bad.state='OPEN' AND bad.ref_type='evidence'
    AND bad.ref_id IN (pe.id,he.id));

CREATE VIEW reviewed_last_mile_customer_addresses AS
SELECT b.release_id,a.id AS address_id,a.revision AS address_revision,a.label,a.recipient_name,a.contact_phone,
  a.street_details,a.locality_id,locality.label_tj,locality.label_ru,
  coverage.coverage_id,cv.revision AS coverage_revision,
  json_object('name',a.recipient_name,'phone',a.contact_phone,'street',a.street_details,
    'locality',locality.label_ru,'locality_id',a.locality_id) AS destination_snapshot
FROM reviewed_last_mile_parcel_basis b
JOIN customer_addresses a ON a.customer_id=b.customer_id AND length(trim(a.street_details)) >= 3
JOIN delivery_localities locality ON locality.id=a.locality_id AND locality.status='ACTIVE'
JOIN current_carrier_coverage_authority coverage ON coverage.carrier_id=b.carrier_id
  AND coverage.carrier_version=b.carrier_version AND coverage.delivery_locality_id=a.locality_id
JOIN carrier_locality_coverage cv ON cv.id=coverage.coverage_id AND cv.supports_last_mile=1
WHERE length(trim(a.recipient_name))>=2 AND length(trim(a.contact_phone))>=5;

-- An exact successful carrier dispatch remains a physical fact even when
-- its original coverage later changes. It can complete only the same parcel.
CREATE VIEW reviewed_carrier_dispatch_handover AS
SELECT d.release_id,d.reviewed_delivery_parcel_id AS parcel_id,p.batch_id,q.quote_proof,q.request_proof,
  d.dispatch_evidence_ref,q.fee_tjs_minor
FROM handover_intents d
JOIN cargo_parcels p ON p.id=d.reviewed_delivery_parcel_id
JOIN reviewed_warehouse_pickup h ON h.release_id=d.release_id AND h.parcel_id=p.id AND h.parcel_revision=p.revision
JOIN reviewed_carrier_delivery_quotes q ON q.intent_id=d.id AND q.quote_revision=d.reviewed_delivery_quote_revision
JOIN evidence_objects proof ON proof.id=d.dispatch_evidence_ref AND proof.owner_kind='owner' AND proof.kind='delivery_proof'
JOIN evidence_objects req ON req.id=q.request_proof AND req.owner_kind='owner' AND req.kind='delivery_proof'
JOIN evidence_objects ev ON ev.id=q.quote_proof AND ev.owner_kind='owner' AND ev.kind='delivery_proof' AND ev.owner_ref=q.reviewed_by
WHERE d.mode='carrier_delivery' AND d.state IN ('delivery_dispatched','completed')
  AND d.reviewed_delivery_consent_revision=q.quote_revision AND d.quoted_fee_tjs_minor=q.fee_tjs_minor
  AND d.consented_fee_tjs_minor=q.fee_tjs_minor AND d.cancellation_verified_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM recovery_quarantine bad WHERE bad.state='OPEN' AND bad.ref_type='evidence'
    AND bad.ref_id IN (proof.id,req.id,ev.id));

CREATE VIEW reviewed_carrier_no_dispatch_evidence AS
SELECT d.release_id
FROM handover_intents d
JOIN evidence_objects e ON e.id=d.reviewed_delivery_not_dispatched_proof AND e.kind='delivery_proof' AND e.owner_kind='owner'
WHERE d.reviewed_delivery_parcel_id IS NOT NULL AND d.state='cancelled_verified'
  AND julianday(d.cancellation_verified_at) IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM recovery_quarantine q WHERE q.ref_type='evidence' AND q.ref_id=e.id AND q.state='OPEN');

DROP TRIGGER reviewed_pickup_handover_guard;
CREATE TRIGGER reviewed_pickup_handover_guard BEFORE UPDATE OF status ON warehouse_releases
WHEN NEW.status='handed_over' AND OLD.status<>'handed_over'
  AND EXISTS(SELECT 1 FROM reviewed_warehouse_pickup m WHERE m.release_id=OLD.id)
  AND NOT (
    (OLD.handover_mode='self_pickup' AND EXISTS(SELECT 1 FROM supported_reviewed_pickup_releases v WHERE v.release_id=OLD.id)
      AND (NOT EXISTS(SELECT 1 FROM handover_intents d WHERE d.release_id=OLD.id AND d.reviewed_delivery_parcel_id IS NOT NULL)
        OR EXISTS(SELECT 1 FROM reviewed_carrier_no_dispatch_evidence e WHERE e.release_id=OLD.id)))
    OR (OLD.handover_mode='carrier_delivery' AND EXISTS(SELECT 1 FROM reviewed_carrier_dispatch_handover d WHERE d.release_id=OLD.id))
  )
BEGIN SELECT RAISE(ABORT,'reviewed_pickup_handover_guard'); END;

DROP TRIGGER reviewed_pickup_handover_exact_parcel;
CREATE TRIGGER reviewed_pickup_handover_exact_parcel BEFORE INSERT ON verified_warehouse_handovers
WHEN EXISTS(SELECT 1 FROM reviewed_warehouse_pickup m WHERE m.release_id=NEW.release_id)
  AND NOT EXISTS (
    SELECT 1 FROM warehouse_releases w WHERE w.id=NEW.release_id
    -- A prior request, quote, uncertain attempt or verified cancellation
    -- explains the workflow; none proves actual physical receipt.
    AND NOT EXISTS (
      SELECT 1 FROM handover_intents d JOIN orders o ON o.order_ref=w.order_ref AND o.customer_id=w.authorized_customer_ref
      JOIN order_material_events e ON e.order_id=o.id AND e.evidence_ref=NEW.evidence_ref
        AND e.event_type IN ('carrier_request_sent','carrier_quote','carrier_dispatch_unknown','carrier_dispatch_confirmed','carrier_dispatch_not_sent')
      WHERE d.release_id=w.id AND d.reviewed_delivery_parcel_id=NEW.parcel_id
    ) AND (
      (w.handover_mode='self_pickup' AND EXISTS(SELECT 1 FROM supported_reviewed_pickup_releases v WHERE v.release_id=NEW.release_id
        AND v.parcel_id=NEW.parcel_id AND v.batch_id=NEW.batch_id AND v.evidence_ref<>NEW.evidence_ref)
        AND (NOT EXISTS(SELECT 1 FROM handover_intents d WHERE d.release_id=NEW.release_id AND d.reviewed_delivery_parcel_id IS NOT NULL)
          OR EXISTS(SELECT 1 FROM reviewed_carrier_no_dispatch_evidence e WHERE e.release_id=NEW.release_id)))
      OR (w.handover_mode='carrier_delivery' AND EXISTS(SELECT 1 FROM reviewed_carrier_dispatch_handover d WHERE d.release_id=NEW.release_id
        AND d.parcel_id=NEW.parcel_id AND d.batch_id=NEW.batch_id AND NEW.evidence_ref NOT IN (d.quote_proof,d.request_proof,d.dispatch_evidence_ref)))
    )
  )
BEGIN SELECT RAISE(ABORT,'reviewed_pickup_handover_guard'); END;

ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_base_order_revision INTEGER;
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_base_release_revision INTEGER;
ALTER TABLE handover_intents ADD COLUMN reviewed_delivery_base_parcel_revision INTEGER;
-- The one canonical request atomically takes the ready release out of the
-- pickup path. A stale customer click leaves no intent, audit or counter.
CREATE TRIGGER reviewed_carrier_request_guard BEFORE INSERT ON handover_intents
WHEN NEW.reviewed_delivery_parcel_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM reviewed_last_mile_parcel_basis b
  JOIN reviewed_last_mile_customer_addresses a ON a.release_id=b.release_id
    AND a.address_id=NEW.reviewed_delivery_address_id AND a.address_revision=NEW.reviewed_delivery_address_revision
  JOIN customers c ON c.id=b.customer_id AND c.status='active' AND c.acknowledged_at IS NOT NULL
  WHERE b.release_id=NEW.release_id AND b.carrier_id=NEW.carrier_id AND b.parcel_id=NEW.reviewed_delivery_parcel_id
    AND b.release_revision=NEW.reviewed_delivery_base_release_revision
    AND b.order_revision=NEW.reviewed_delivery_base_order_revision
    AND b.parcel_revision=NEW.reviewed_delivery_base_parcel_revision
    AND NEW.reviewed_delivery_destination=a.destination_snapshot
    AND b.release_status='ready_for_pickup' AND b.logistics_state='ready_for_collection'
    AND NEW.mode='carrier_delivery' AND NEW.state='delivery_quote_pending_consent'
    AND NEW.carrier_covers_destination=0 AND NEW.quoted_fee_tjs_minor IS NULL AND NEW.dispatch_evidence_ref IS NULL
)
BEGIN SELECT RAISE(ABORT,'reviewed_carrier_request_guard'); END;
CREATE TRIGGER reviewed_carrier_request_advance AFTER INSERT ON handover_intents
WHEN NEW.reviewed_delivery_parcel_id IS NOT NULL
BEGIN
  UPDATE warehouse_releases SET handover_mode='carrier_delivery',status='delivery_requested',revision=revision+1,
    last_operation_key=NEW.last_operation_key,updated_at=NEW.created_at
  WHERE id=NEW.release_id AND revision=NEW.reviewed_delivery_base_release_revision AND status='ready_for_pickup';
  SELECT RAISE(ABORT,'reviewed_carrier_request_release') WHERE changes()<>1;
  UPDATE orders SET logistics_state='delivery_requested',revision=revision+1,last_operation_key=NEW.last_operation_key,updated_at=NEW.created_at
  WHERE order_ref=(SELECT w.order_ref FROM warehouse_releases w WHERE w.id=NEW.release_id)
    AND revision=NEW.reviewed_delivery_base_order_revision AND logistics_state='ready_for_collection';
  SELECT RAISE(ABORT,'reviewed_carrier_request_order') WHERE changes()<>1;
END;


-- Advance the same paid order and delivery intent only when the existing
-- exact physical handover proof has passed both insertion authority guards.
CREATE TRIGGER reviewed_carrier_handover_advance AFTER INSERT ON verified_warehouse_handovers
WHEN EXISTS (SELECT 1 FROM reviewed_carrier_dispatch_handover d WHERE d.release_id=NEW.release_id)
BEGIN
  UPDATE handover_intents SET state='completed',revision=revision+1,
    last_operation_key=(SELECT last_operation_key FROM warehouse_releases WHERE id=NEW.release_id),
    updated_at=NEW.occurred_at
  WHERE release_id=NEW.release_id AND reviewed_delivery_parcel_id=NEW.parcel_id AND state='delivery_dispatched';
  SELECT RAISE(ABORT,'reviewed_pickup_handover_guard') WHERE changes()<>1;
  UPDATE orders SET logistics_state='received',revision=revision+1,
    last_operation_key=(SELECT last_operation_key FROM warehouse_releases WHERE id=NEW.release_id),
    updated_at=NEW.occurred_at
  WHERE order_ref=(SELECT order_ref FROM warehouse_releases WHERE id=NEW.release_id)
    AND logistics_state='out_for_delivery';
  SELECT RAISE(ABORT,'reviewed_pickup_handover_guard') WHERE changes()<>1;
END;


-- This customer-authorized minimum destination is immutable. Never use a
-- mutable profile address to re-interpret a request already sent to a carrier.
CREATE TRIGGER reviewed_carrier_destination_immutable BEFORE UPDATE ON handover_intents
WHEN OLD.reviewed_delivery_parcel_id IS NOT NULL AND
  (NEW.reviewed_delivery_destination IS NOT OLD.reviewed_delivery_destination
    OR NEW.reviewed_delivery_address_id IS NOT OLD.reviewed_delivery_address_id
    OR NEW.reviewed_delivery_address_revision IS NOT OLD.reviewed_delivery_address_revision
    OR NEW.reviewed_delivery_parcel_id IS NOT OLD.reviewed_delivery_parcel_id
    OR NEW.carrier_id IS NOT OLD.carrier_id
    OR (OLD.reviewed_delivery_attempted_at IS NOT NULL AND NEW.reviewed_delivery_attempted_at IS NOT OLD.reviewed_delivery_attempted_at)
    OR (OLD.reviewed_delivery_not_dispatched_proof IS NOT NULL AND NEW.reviewed_delivery_not_dispatched_proof IS NOT OLD.reviewed_delivery_not_dispatched_proof))
BEGIN SELECT RAISE(ABORT,'reviewed_carrier_destination_immutable'); END;

-- Reconciliation is not a new dispatch. Work against the exact recorded
-- historical attempt, not the currently edited/expired commercial offer.
CREATE VIEW reviewed_carrier_attempt_basis AS
SELECT d.id AS intent_id,d.revision AS intent_revision,d.release_id,w.revision AS release_revision,
  d.state AS intent_state,d.dispatch_evidence_ref AS attempt_proof,d.carrier_id,d.reviewed_delivery_destination,
  d.reviewed_delivery_not_dispatched_proof AS no_dispatch_proof,
  w.status AS release_status,w.handover_mode AS release_mode,p.id AS parcel_id,p.revision AS parcel_revision,
  b.id AS batch_id,p.evidence_ref AS parcel_proof,b.evidence_ref AS batch_proof,
  h.evidence_ref AS readiness_proof,
  o.id AS order_id,o.logistics_state,o.order_ref,o.customer_id,o.revision AS order_revision,
  q.quote_revision,q.fee_tjs_minor,q.request_proof,q.quote_proof
FROM handover_intents d
JOIN warehouse_releases w ON w.id=d.release_id AND w.status='delivery_outcome_unknown' AND w.handover_mode='carrier_delivery'
JOIN reviewed_warehouse_pickup h ON h.release_id=w.id AND h.parcel_id=d.reviewed_delivery_parcel_id
JOIN cargo_parcels p ON p.id=h.parcel_id AND p.order_ref=w.order_ref AND p.item_ref=w.item_ref AND p.revision=h.parcel_revision
  AND p.custody_state='released_to_warehouse'
JOIN cargo_batches b ON b.id=p.batch_id AND b.carrier_id=d.carrier_id AND b.status='released'
JOIN orders o ON o.order_ref=w.order_ref AND o.customer_id=w.authorized_customer_ref AND o.logistics_state='delivery_requested'
JOIN reviewed_carrier_delivery_quotes q ON q.intent_id=d.id AND q.quote_revision=d.reviewed_delivery_quote_revision
  AND q.quote_revision=d.reviewed_delivery_consent_revision AND q.fee_tjs_minor=d.consented_fee_tjs_minor
  AND q.fee_tjs_minor=d.quoted_fee_tjs_minor AND q.request_proof=d.reviewed_delivery_request_proof
JOIN evidence_objects sent ON sent.id=q.request_proof AND sent.kind='delivery_proof' AND sent.owner_kind='owner'
JOIN evidence_objects quoted ON quoted.id=q.quote_proof AND quoted.kind='delivery_proof' AND quoted.owner_kind='owner'
JOIN evidence_objects attempted ON attempted.id=d.dispatch_evidence_ref AND attempted.kind='delivery_proof' AND attempted.owner_kind='owner'
WHERE d.mode='carrier_delivery' AND d.reviewed_delivery_destination IS NOT NULL
  AND d.state IN ('dispatch_outcome_unknown','cancelled_verified')
  AND julianday(q.recorded_at)<=julianday(d.fee_consented_at)
  AND julianday(d.fee_consented_at)<=julianday(d.reviewed_delivery_attempted_at)
  AND julianday(d.reviewed_delivery_attempted_at)<julianday(q.expires_at)
  AND NOT EXISTS(SELECT 1 FROM recovery_quarantine held WHERE held.state='OPEN' AND held.ref_type='evidence'
    AND held.ref_id IN (sent.id,quoted.id,attempted.id));

-- Negative proof resolves uncertainty but only an explicit buyer choice can
-- restore the old warehouse option, and only while original pickup is valid.
CREATE VIEW reviewed_delivery_pickup_return_basis AS
SELECT a.* FROM reviewed_carrier_attempt_basis a
JOIN evidence_objects cancelled ON cancelled.id=a.no_dispatch_proof AND cancelled.kind='delivery_proof' AND cancelled.owner_kind='owner'
JOIN custom_quote_checkout_bindings original ON original.order_id=a.order_id AND original.carrier_id=a.carrier_id
JOIN custom_quote_checkout_acceptances accepted ON accepted.order_id=a.order_id AND accepted.quote_id=original.quote_id
JOIN current_carrier_coverage_authority coverage ON coverage.coverage_id=original.coverage_id
  AND coverage.carrier_version=original.carrier_version AND coverage.delivery_locality_id=original.delivery_locality_id
JOIN carrier_locality_coverage verified ON verified.id=coverage.coverage_id AND verified.revision=original.coverage_revision
JOIN evidence_objects pickup ON pickup.id=a.readiness_proof AND pickup.kind='delivery_proof' AND pickup.owner_kind='owner'
JOIN orders o ON o.id=a.order_id AND o.active_quote_revision=original.quote_revision AND o.order_status='active'
  AND o.payment_state='verified_paid' AND o.procurement_state='purchased'
JOIN cargo_parcels p ON p.id=a.parcel_id
JOIN order_items i ON i.id=p.item_ref AND i.order_id=o.id AND i.customer_id=o.customer_id AND i.quantity=p.affected_qty
WHERE a.intent_state='cancelled_verified'
  AND NOT EXISTS(SELECT 1 FROM cargo_parcels other WHERE other.order_ref=p.order_ref AND other.item_ref=p.item_ref AND other.id<>p.id)
  AND NOT EXISTS(SELECT 1 FROM handover_receipts r WHERE r.release_id=a.release_id AND (r.disputed_units>0 OR r.storage_exception_open=1))
  AND NOT EXISTS(SELECT 1 FROM recovery_quarantine held WHERE held.state='OPEN' AND held.ref_type='evidence'
    AND held.ref_id IN (cancelled.id,pickup.id,p.evidence_ref));

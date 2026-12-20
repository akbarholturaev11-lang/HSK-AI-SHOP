-- A04.3/C09.1. The versioned carrier policy and the actual parcel are
-- independently proven. This is self-pickup only, not dispatch or receipt.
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
JOIN evidence_objects warehouse ON warehouse.id=p.evidence_ref AND warehouse.kind='delivery_proof' AND warehouse.owner_kind='owner'
WHERE p.custody_state='released_to_warehouse' AND p.component_code='main' AND p.required_qty=i.quantity
  AND julianday(p.released_at)<=julianday('now') AND julianday(b.released_at)<=julianday('now')
  AND length(trim(a.contact_phone))>=5 AND length(trim(s.pickup_contact))>=3
  AND NOT EXISTS(SELECT 1 FROM cargo_parcels other WHERE other.order_ref=p.order_ref AND other.item_ref=p.item_ref AND other.id<>p.id)
  AND NOT EXISTS(SELECT 1 FROM order_kit_requirements k WHERE k.order_ref=p.order_ref AND k.item_ref=p.item_ref
    AND (k.component_code<>p.component_code OR k.required_qty<>p.affected_qty))
  AND NOT EXISTS(SELECT 1 FROM recovery_quarantine bad WHERE bad.state='OPEN' AND bad.ref_type='evidence' AND bad.ref_id=warehouse.id);

CREATE TABLE reviewed_warehouse_pickup (
  release_id TEXT PRIMARY KEY REFERENCES warehouse_releases(id),
  parcel_id TEXT NOT NULL UNIQUE REFERENCES cargo_parcels(id),
  parcel_revision INTEGER NOT NULL CHECK(parcel_revision>=1),
  order_revision INTEGER NOT NULL CHECK(order_revision>=1),
  evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  actor_ref TEXT NOT NULL REFERENCES operators(id)
);
CREATE TRIGGER reviewed_pickup_exact BEFORE INSERT ON reviewed_warehouse_pickup
WHEN NOT EXISTS(
  SELECT 1 FROM current_reviewed_pickup_basis b JOIN warehouse_releases r ON r.id=NEW.release_id
  JOIN evidence_objects e ON e.id=NEW.evidence_ref AND e.kind='delivery_proof' AND e.owner_kind='owner' AND e.owner_ref=NEW.actor_ref
  WHERE b.parcel_id=NEW.parcel_id AND b.parcel_revision=NEW.parcel_revision AND b.order_revision=NEW.order_revision
    AND b.logistics_state='arrived_tj'
    AND e.id<>b.parcel_proof AND e.id<>COALESCE(b.batch_proof,'')
    AND NOT EXISTS(SELECT 1 FROM recovery_quarantine bad WHERE bad.state='OPEN' AND bad.ref_type='evidence' AND bad.ref_id=e.id)
    AND r.order_ref=b.order_ref AND r.item_ref=b.item_id AND r.authorized_customer_ref=b.customer_id
    AND r.warehouse_name=b.warehouse_name AND r.warehouse_address=b.warehouse_address AND r.warehouse_contact=b.warehouse_contact
    AND r.handover_mode='self_pickup' AND r.contract_kind='custom_agency' AND r.status='ready_for_pickup'
    AND r.actor_ref=NEW.actor_ref AND r.carrier_qr_ref IS NULL AND r.handed_over_at IS NULL
    AND r.handover_evidence_ref IS NULL AND r.optional_last_mile_fee_minor=0 AND r.recipient_phone=b.recipient_phone
    AND ((r.required_id_mode='phone_only' AND r.recipient_name IS NULL)
      OR(r.required_id_mode='name_and_phone' AND length(trim(b.recipient_name))>=2 AND r.recipient_name=b.recipient_name))
)
BEGIN SELECT RAISE(ABORT,'reviewed_pickup_exact'); END;
CREATE TRIGGER reviewed_pickup_advance_order AFTER INSERT ON reviewed_warehouse_pickup
BEGIN
  UPDATE orders SET logistics_state='ready_for_collection',revision=revision+1,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    last_operation_key=(SELECT r.last_operation_key FROM warehouse_releases r WHERE r.id=NEW.release_id)
  WHERE id=(SELECT b.order_id FROM current_reviewed_pickup_basis b WHERE b.parcel_id=NEW.parcel_id)
    AND revision=NEW.order_revision AND logistics_state='arrived_tj';
  SELECT RAISE(ABORT,'reviewed_pickup_order_changed') WHERE changes()<>1;
END;
CREATE TRIGGER reviewed_pickup_no_update BEFORE UPDATE ON reviewed_warehouse_pickup
BEGIN SELECT RAISE(ABORT,'reviewed pickup is append-only'); END;
CREATE TRIGGER reviewed_pickup_no_delete BEFORE DELETE ON reviewed_warehouse_pickup
BEGIN SELECT RAISE(ABORT,'reviewed pickup is append-only'); END;

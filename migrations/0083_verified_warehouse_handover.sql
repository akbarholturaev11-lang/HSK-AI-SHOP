-- A04.3 actual handover: the existing warehouse release remains canonical.
-- The physical confirmation binds one exact, full single-parcel release to
-- genuine fresh evidence. Split/damaged parcels stay on existing unit-lane.
CREATE TABLE verified_warehouse_handovers (
  release_id TEXT PRIMARY KEY REFERENCES warehouse_releases(id),
  release_revision INTEGER NOT NULL,
  parcel_id TEXT NOT NULL REFERENCES cargo_parcels(id),
  parcel_revision INTEGER NOT NULL,
  batch_id TEXT NOT NULL REFERENCES cargo_batches(id),
  evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  recorded_by TEXT NOT NULL REFERENCES operators(id),
  occurred_at TEXT NOT NULL
);
CREATE TRIGGER verified_warehouse_handover_gate BEFORE INSERT ON verified_warehouse_handovers
WHEN NOT EXISTS (
  SELECT 1 FROM warehouse_releases w
  JOIN orders o ON o.order_ref = w.order_ref AND o.customer_id = w.authorized_customer_ref AND o.order_status = 'active'
    AND o.payment_state = 'verified_paid' AND o.procurement_state = 'purchased'
  JOIN order_items i ON i.id = w.item_ref AND i.order_id = o.id AND i.customer_id = o.customer_id
  JOIN cargo_parcels p ON p.id = NEW.parcel_id AND p.batch_id = NEW.batch_id AND p.order_ref = o.order_ref AND p.item_ref = i.id
    AND p.revision = NEW.parcel_revision AND p.custody_state = 'released_to_warehouse' AND p.affected_qty = i.quantity
  JOIN cargo_batches b ON b.id = p.batch_id AND b.status = 'released'
  JOIN evidence_objects e ON e.id = NEW.evidence_ref AND e.owner_kind = 'owner' AND e.owner_ref = NEW.recorded_by
    AND e.kind = 'delivery_proof' AND e.id <> COALESCE(p.evidence_ref,'') AND e.id <> COALESCE(b.evidence_ref,'')
  LEFT JOIN handover_intents d ON d.release_id = w.id
  WHERE w.id = NEW.release_id AND w.revision = NEW.release_revision AND w.status = 'handed_over'
    AND w.handover_evidence_ref = NEW.evidence_ref AND w.handed_over_at = NEW.occurred_at
    AND julianday(p.released_at) <= julianday(NEW.occurred_at) AND julianday(NEW.occurred_at) <= julianday('now')
    AND NOT EXISTS (SELECT 1 FROM cargo_parcels other WHERE other.order_ref = p.order_ref AND other.item_ref = p.item_ref AND other.id <> p.id)
    AND NOT EXISTS (SELECT 1 FROM handover_receipts r WHERE r.release_id = w.id
      AND (r.disputed_units > 0 OR r.storage_exception_open = 1))
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state = 'OPEN' AND q.ref_type = 'evidence' AND q.ref_id = e.id)
    AND ((w.handover_mode = 'self_pickup' AND o.logistics_state = 'ready_for_collection' AND (d.id IS NULL OR (d.state = 'pickup_active' AND d.mode = 'self_pickup' AND d.dispatch_evidence_ref IS NULL)
        OR (d.state = 'cancelled_verified' AND julianday(d.cancellation_verified_at) <= julianday(NEW.occurred_at))))
      OR (w.handover_mode = 'carrier_delivery' AND o.logistics_state = 'out_for_delivery'
        AND d.carrier_id = b.carrier_id AND d.mode = 'carrier_delivery' AND d.state = 'delivery_dispatched'
        AND d.carrier_covers_destination = 1 AND d.direct_to_carrier_only = 1
        AND d.fee_consented_at IS NOT NULL AND julianday(d.fee_consented_at) <= julianday(d.updated_at)
        AND julianday(d.updated_at) <= julianday(NEW.occurred_at) AND d.cancellation_verified_at IS NULL
        AND d.quoted_fee_tjs_minor = d.consented_fee_tjs_minor AND d.dispatch_evidence_ref IS NOT NULL
        AND d.dispatch_evidence_ref <> e.id
        AND EXISTS (SELECT 1 FROM evidence_objects dispatch WHERE dispatch.id = d.dispatch_evidence_ref
          AND dispatch.kind = 'delivery_proof' AND dispatch.owner_kind = 'owner'
          AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state = 'OPEN' AND q.ref_type = 'evidence' AND q.ref_id = dispatch.id))))
) BEGIN SELECT RAISE(ABORT, 'verified_warehouse_handover_gate'); END;
CREATE TRIGGER verified_warehouse_handover_no_update BEFORE UPDATE ON verified_warehouse_handovers
BEGIN SELECT RAISE(ABORT, 'verified_warehouse_handovers is append-only'); END;
CREATE TRIGGER verified_warehouse_handover_no_delete BEFORE DELETE ON verified_warehouse_handovers
BEGIN SELECT RAISE(ABORT, 'verified_warehouse_handovers is append-only'); END;

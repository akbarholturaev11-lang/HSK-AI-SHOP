-- A04.1 reviewed service coverage. Carrier and pickup facts do not prove
-- dispatch or physical handover. The existing carrier / locality / route
-- records stay canonical; this is their immutable proof binding.
CREATE TABLE carrier_route_reviews (
  id TEXT PRIMARY KEY,
  coverage_id TEXT NOT NULL REFERENCES carrier_locality_coverage(id),
  coverage_revision INTEGER NOT NULL CHECK (coverage_revision >= 1),
  carrier_service_id TEXT NOT NULL REFERENCES carrier_services(id),
  carrier_version INTEGER NOT NULL CHECK (carrier_version >= 1),
  delivery_locality_id TEXT NOT NULL REFERENCES delivery_localities(id),
  proof_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  verified_by TEXT NOT NULL REFERENCES operators(id),
  verified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (coverage_id, coverage_revision)
);
CREATE TRIGGER reviewed_carrier_coverage_gate BEFORE INSERT ON carrier_route_reviews
WHEN NOT EXISTS (
  SELECT 1 FROM carrier_locality_coverage v
  JOIN carrier_services s ON s.id = v.carrier_service_id AND s.id = NEW.carrier_service_id
    AND s.status = 'active' AND s.version = NEW.carrier_version
  JOIN carrier_service_versions sv ON sv.carrier_service_id = s.id AND sv.version = s.version
    AND sv.status = 'active' AND sv.evidence_ref = s.evidence_ref
  JOIN evidence_objects service_proof ON service_proof.id = s.evidence_ref AND service_proof.kind = 'delivery_proof'
    AND service_proof.owner_kind = 'owner'
  JOIN localities l ON l.id = v.locality_id AND l.active = 1
  JOIN custom_checkout_locality_links link ON link.carrier_locality_id = l.id AND link.delivery_locality_id = NEW.delivery_locality_id
    AND link.enabled = 1
  JOIN delivery_localities d ON d.id = link.delivery_locality_id AND d.status = 'ACTIVE'
  JOIN evidence_objects locality_proof ON locality_proof.id = link.evidence_ref AND locality_proof.kind = 'delivery_proof'
    AND locality_proof.owner_kind = 'owner' AND locality_proof.owner_ref = link.approved_by
  JOIN evidence_objects e ON e.id = NEW.proof_ref AND e.kind = 'delivery_proof'
    AND e.owner_kind = 'owner' AND e.owner_ref = NEW.verified_by AND e.id <> service_proof.id
  WHERE v.id = NEW.coverage_id AND v.active = 1 AND v.revision = NEW.coverage_revision
    AND (v.supports_last_mile = 0 OR s.supports_last_mile = 1)
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state = 'OPEN' AND q.ref_type = 'evidence'
      AND q.ref_id IN (service_proof.id, locality_proof.id, e.id))
) BEGIN SELECT RAISE(ABORT, 'reviewed_carrier_coverage_gate'); END;
CREATE TRIGGER reviewed_carrier_coverage_no_update BEFORE UPDATE ON carrier_route_reviews
BEGIN SELECT RAISE(ABORT, 'carrier_route_reviews is append-only'); END;
CREATE TRIGGER reviewed_carrier_coverage_no_delete BEFORE DELETE ON carrier_route_reviews
BEGIN SELECT RAISE(ABORT, 'carrier_route_reviews is append-only'); END;

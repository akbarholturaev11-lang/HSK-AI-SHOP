-- A04.1 reviewed service coverage. Carrier and pickup facts do not prove
-- dispatch or physical handover. The existing carrier / locality / route
-- records stay canonical; this is their immutable proof binding.
CREATE TABLE carrier_service_reviews (
  id TEXT PRIMARY KEY,
  carrier_id TEXT NOT NULL REFERENCES carrier_services(id),
  version INTEGER NOT NULL,
  proof_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  verified_by TEXT NOT NULL REFERENCES operators(id),
  effective_at TEXT NOT NULL CHECK(julianday(effective_at) IS NOT NULL),
  valid_until TEXT CHECK(valid_until IS NULL OR julianday(valid_until) > julianday(effective_at)),
  UNIQUE(carrier_id,version)
);
CREATE TRIGGER carrier_service_review_exact BEFORE INSERT ON carrier_service_reviews
WHEN NOT EXISTS (SELECT 1 FROM carrier_services cs JOIN carrier_service_versions history
  ON history.carrier_service_id=cs.id AND history.version=cs.version AND history.status='active' AND history.evidence_ref=cs.evidence_ref
  JOIN evidence_objects e ON e.id=NEW.proof_ref AND e.id=cs.evidence_ref AND e.kind='delivery_proof'
    AND e.owner_kind='owner' AND e.owner_ref=NEW.verified_by
  WHERE cs.id=NEW.carrier_id AND cs.version=NEW.version AND cs.status='active'
    AND julianday(NEW.effective_at)<=julianday('now') AND (NEW.valid_until IS NULL OR julianday(NEW.valid_until)>julianday('now'))
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.ref_type='evidence' AND q.state='OPEN' AND q.ref_id=e.id))
BEGIN SELECT RAISE(ABORT,'carrier_service_review_exact'); END;
CREATE TRIGGER carrier_service_reviews_no_update BEFORE UPDATE ON carrier_service_reviews
BEGIN SELECT RAISE(ABORT,'carrier_service_reviews is append-only'); END;
CREATE TRIGGER carrier_service_reviews_no_delete BEFORE DELETE ON carrier_service_reviews
BEGIN SELECT RAISE(ABORT,'carrier_service_reviews is append-only'); END;

CREATE TABLE carrier_route_reviews (
  id TEXT PRIMARY KEY,
  coverage_id TEXT NOT NULL REFERENCES carrier_locality_coverage(id),
  coverage_revision INTEGER NOT NULL CHECK (coverage_revision >= 1),
  carrier_service_id TEXT NOT NULL REFERENCES carrier_services(id),
  carrier_version INTEGER NOT NULL CHECK (carrier_version >= 1),
  delivery_locality_id TEXT NOT NULL REFERENCES delivery_localities(id),
  carrier_locality_revision INTEGER NOT NULL CHECK(carrier_locality_revision >= 1),
  location_link_revision INTEGER NOT NULL CHECK(location_link_revision >= 1),
  location_link_proof TEXT NOT NULL REFERENCES evidence_objects(id),
  proof_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  verified_by TEXT NOT NULL REFERENCES operators(id),
  effective_at TEXT NOT NULL CHECK(julianday(effective_at) IS NOT NULL),
  valid_until TEXT CHECK(valid_until IS NULL OR julianday(valid_until)>julianday(effective_at)),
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
  JOIN localities l ON l.id = v.locality_id AND l.active = 1 AND l.revision = NEW.carrier_locality_revision
  JOIN custom_checkout_locality_links link ON link.carrier_locality_id = l.id AND link.delivery_locality_id = NEW.delivery_locality_id
    AND link.enabled = 1 AND link.revision = NEW.location_link_revision AND link.evidence_ref = NEW.location_link_proof
  JOIN delivery_localities d ON d.id = link.delivery_locality_id AND d.status = 'ACTIVE'
  JOIN evidence_objects locality_proof ON locality_proof.id = link.evidence_ref AND locality_proof.kind = 'delivery_proof'
    AND locality_proof.owner_kind = 'owner' AND locality_proof.owner_ref = link.approved_by
  JOIN evidence_objects e ON e.id = NEW.proof_ref AND e.kind = 'delivery_proof'
    AND e.owner_kind = 'owner' AND e.owner_ref = NEW.verified_by AND e.id <> service_proof.id
  WHERE v.id = NEW.coverage_id AND v.active = 1 AND v.revision = NEW.coverage_revision
    AND (v.supports_last_mile = 0 OR s.supports_last_mile = 1)
    AND julianday(NEW.effective_at)<=julianday('now') AND (NEW.valid_until IS NULL OR julianday(NEW.valid_until)>julianday('now'))
    AND EXISTS(SELECT 1 FROM carrier_service_reviews reviewed WHERE reviewed.carrier_id=s.id AND reviewed.version=s.version
      AND reviewed.proof_ref=s.evidence_ref AND julianday(reviewed.effective_at)<=julianday('now')
      AND (reviewed.valid_until IS NULL OR julianday(reviewed.valid_until)>julianday('now')))
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state = 'OPEN' AND q.ref_type = 'evidence'
      AND q.ref_id IN (service_proof.id, locality_proof.id, e.id))
) BEGIN SELECT RAISE(ABORT, 'reviewed_carrier_coverage_gate'); END;
CREATE TRIGGER reviewed_carrier_coverage_no_update BEFORE UPDATE ON carrier_route_reviews
BEGIN SELECT RAISE(ABORT, 'carrier_route_reviews is append-only'); END;
CREATE TRIGGER reviewed_carrier_coverage_no_delete BEFORE DELETE ON carrier_route_reviews
BEGIN SELECT RAISE(ABORT, 'carrier_route_reviews is append-only'); END;


-- Single authority projection used by owner directory, price, Custom quote,
-- customer payment read AND the D1 insert guard. Legacy existing records
-- remain coherent; once a service is reviewed, missing coverage proof no
-- longer qualifies. Review-covered route proof is not a map inferred by names.
CREATE VIEW current_carrier_coverage_authority AS
SELECT cv.id AS coverage_id, cs.id AS carrier_id, cs.version AS carrier_version, dl.id AS delivery_locality_id
FROM carrier_locality_coverage cv JOIN carrier_services cs ON cs.id=cv.carrier_service_id AND cs.status='active'
JOIN carrier_service_reviews sr ON sr.carrier_id=cs.id AND sr.version=cs.version AND sr.proof_ref=cs.evidence_ref
JOIN carrier_service_versions sv ON sv.carrier_service_id=cs.id AND sv.version=cs.version AND sv.status='active' AND sv.evidence_ref=cs.evidence_ref
JOIN carrier_route_reviews rr ON rr.coverage_id=cv.id AND rr.coverage_revision=cv.revision AND rr.carrier_service_id=cs.id AND rr.carrier_version=cs.version
JOIN localities loc ON loc.id=cv.locality_id AND loc.active=1 AND loc.revision=rr.carrier_locality_revision
JOIN custom_checkout_locality_links link ON link.carrier_locality_id=loc.id AND link.delivery_locality_id=rr.delivery_locality_id AND link.enabled=1
  AND link.revision=rr.location_link_revision AND link.evidence_ref=rr.location_link_proof
JOIN delivery_localities dl ON dl.id=link.delivery_locality_id AND dl.status='ACTIVE'
JOIN evidence_objects s ON s.id=sr.proof_ref AND s.kind='delivery_proof' AND s.owner_kind='owner' AND s.owner_ref=sr.verified_by
JOIN evidence_objects r ON r.id=rr.proof_ref AND r.kind='delivery_proof' AND r.owner_kind='owner' AND r.owner_ref=rr.verified_by
JOIN evidence_objects l ON l.id=link.evidence_ref AND l.kind='delivery_proof' AND l.owner_kind='owner' AND l.owner_ref=link.approved_by
WHERE cv.active=1 AND (cv.supports_last_mile=0 OR cs.supports_last_mile=1)
  AND julianday(sr.effective_at)<=julianday('now') AND (sr.valid_until IS NULL OR julianday(sr.valid_until)>julianday('now'))
  AND julianday(rr.effective_at)<=julianday('now') AND (rr.valid_until IS NULL OR julianday(rr.valid_until)>julianday('now'))
  AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.ref_type='evidence' AND q.state='OPEN' AND q.ref_id IN(s.id,r.id,l.id));

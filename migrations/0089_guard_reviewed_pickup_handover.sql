-- A04.3: do not permit a reviewed release to advance through a stale
-- hidden pickup instruction. Historical successful handovers and legacy
-- unreviewed records are unchanged; genuine exceptions require review.
CREATE VIEW supported_reviewed_pickup_releases AS
SELECT m.release_id,b.parcel_id,b.batch_id,m.evidence_ref
FROM reviewed_warehouse_pickup m
JOIN current_reviewed_pickup_basis b ON b.parcel_id=m.parcel_id
JOIN evidence_objects e ON e.id=m.evidence_ref AND e.kind='delivery_proof' AND e.owner_kind='owner' AND e.owner_ref=m.actor_ref
WHERE NOT EXISTS (SELECT 1 FROM recovery_quarantine bad WHERE bad.ref_type='evidence' AND bad.state='OPEN' AND bad.ref_id=e.id);

CREATE TRIGGER reviewed_pickup_handover_guard BEFORE UPDATE OF status ON warehouse_releases
WHEN NEW.status='handed_over' AND OLD.status<>'handed_over'
  AND EXISTS(SELECT 1 FROM reviewed_warehouse_pickup m WHERE m.release_id=OLD.id)
  AND NOT EXISTS(SELECT 1 FROM supported_reviewed_pickup_releases v WHERE v.release_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'reviewed_pickup_handover_guard'); END;

CREATE TRIGGER reviewed_pickup_handover_exact_parcel BEFORE INSERT ON verified_warehouse_handovers
WHEN EXISTS(SELECT 1 FROM reviewed_warehouse_pickup m WHERE m.release_id=NEW.release_id)
  AND NOT EXISTS(SELECT 1 FROM supported_reviewed_pickup_releases v WHERE v.release_id=NEW.release_id
    AND v.parcel_id=NEW.parcel_id AND v.batch_id=NEW.batch_id AND v.evidence_ref<>NEW.evidence_ref)
BEGIN SELECT RAISE(ABORT,'reviewed_pickup_handover_guard'); END;

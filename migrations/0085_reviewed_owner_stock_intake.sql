-- A02.4 owner-confirmed physical inventory, not LakLak/source availability.
CREATE TABLE reviewed_owner_stock_intakes (
  lot_id TEXT PRIMARY KEY REFERENCES stock_lots(id),
  movement_key TEXT NOT NULL UNIQUE REFERENCES stock_movements(movement_key),
  title_evidence_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  custody_evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  recorded_by TEXT NOT NULL REFERENCES operators(id),
  CHECK (title_evidence_ref<>custody_evidence_ref)
);
CREATE TRIGGER reviewed_owner_stock_intake_exact BEFORE INSERT ON reviewed_owner_stock_intakes
WHEN NOT EXISTS (
  SELECT 1 FROM stock_lots l JOIN skus sku ON sku.id=l.sku
  JOIN stock_movements m ON m.movement_key=NEW.movement_key AND m.lot_id=l.id AND m.sku=l.sku AND m.kind='intake'
    AND m.qty=l.qty_initial AND m.unit_cost_minor=l.unit_cost_minor AND m.occurred_at=l.intake_at
  JOIN evidence_objects title ON title.id=NEW.title_evidence_ref AND title.id=l.evidence_ref AND title.kind='supplier_document'
    AND title.owner_kind='owner' AND title.owner_ref=NEW.recorded_by
  JOIN evidence_objects delivery ON delivery.id=NEW.custody_evidence_ref AND delivery.kind='delivery_proof'
    AND delivery.owner_kind='owner' AND delivery.owner_ref=NEW.recorded_by
  WHERE l.id=NEW.lot_id AND l.title_verified=1 AND l.buyout_confirmed=1 AND l.ownership_kind='shop_owned'
    AND l.location='dushanbe_warehouse' AND l.custody_state='sellable' AND julianday(l.intake_at)<=julianday('now')
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.ref_type='evidence' AND q.state='OPEN' AND q.ref_id IN(title.id,delivery.id))
) BEGIN SELECT RAISE(ABORT,'reviewed_owner_stock_intake_exact'); END;
CREATE TRIGGER reviewed_owner_stock_intake_no_update BEFORE UPDATE ON reviewed_owner_stock_intakes
BEGIN SELECT RAISE(ABORT,'reviewed_owner_stock_intakes is append-only'); END;
CREATE TRIGGER reviewed_owner_stock_intake_no_delete BEFORE DELETE ON reviewed_owner_stock_intakes
BEGIN SELECT RAISE(ABORT,'reviewed_owner_stock_intakes is append-only'); END;
CREATE VIEW trusted_reviewed_stock_lots AS
SELECT s.lot_id
FROM reviewed_owner_stock_intakes s
JOIN evidence_objects title ON title.id=s.title_evidence_ref AND title.kind='supplier_document' AND title.owner_kind='owner' AND title.owner_ref=s.recorded_by
JOIN evidence_objects custody ON custody.id=s.custody_evidence_ref AND custody.kind='delivery_proof' AND custody.owner_kind='owner' AND custody.owner_ref=s.recorded_by
WHERE NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state='OPEN' AND q.ref_type='evidence' AND q.ref_id IN(title.id,custody.id));

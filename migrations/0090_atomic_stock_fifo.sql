-- A02.4: one D1 transaction for every FIFO/packing slice and journal,
-- with an in-transaction revision+evidence guard before each allocation.
ALTER TABLE stock_movements ADD COLUMN expected_fifo_revision INTEGER CHECK(expected_fifo_revision>=1);
CREATE TABLE stock_fifo_operations (
  id TEXT PRIMARY KEY,
  movement_key TEXT NOT NULL UNIQUE,
  sku TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('reserve','consume')),
  qty INTEGER NOT NULL CHECK(qty>0),
  ref TEXT NOT NULL,
  location TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL
);
CREATE TABLE stock_exact_pack_provenance (
  kit_lot_id TEXT PRIMARY KEY REFERENCES stock_lots(id),
  evidence_ref TEXT NOT NULL UNIQUE REFERENCES stock_lots(evidence_ref),
  input_fingerprint TEXT NOT NULL CHECK(length(input_fingerprint)>=20),
  provenance_json TEXT NOT NULL CHECK(json_valid(provenance_json)),
  CHECK(json_type(provenance_json)='object')
);
CREATE TRIGGER stock_fifo_slice_guard BEFORE INSERT ON stock_movements
WHEN NEW.expected_fifo_revision IS NOT NULL
BEGIN
  SELECT RAISE(ABORT,'stock_fifo_slice_conflict') WHERE NOT EXISTS(
    SELECT 1 FROM stock_lots l WHERE l.id=NEW.lot_id AND l.sku=NEW.sku AND l.revision=NEW.expected_fifo_revision
      AND NEW.kind IN ('reserve','consume') AND l.qty_available>=NEW.qty AND l.custody_state='sellable'
      AND l.ownership_kind='shop_owned' AND l.title_verified=1 AND l.buyout_confirmed=1
      AND l.intake_at<=NEW.occurred_at AND NEW.unit_cost_minor=l.unit_cost_minor AND NEW.total_cost_minor=NEW.qty*l.unit_cost_minor
      AND (NOT EXISTS(SELECT 1 FROM reviewed_owner_stock_intakes m WHERE m.lot_id=l.id)
        OR EXISTS(SELECT 1 FROM trusted_reviewed_stock_lots trusted WHERE trusted.lot_id=l.id))
  );
  UPDATE stock_lots SET qty_available=qty_available-NEW.qty,revision=revision+1,
    qty_reserved=qty_reserved+CASE WHEN NEW.kind='reserve' THEN NEW.qty ELSE 0 END,
    qty_consumed=qty_consumed+CASE WHEN NEW.kind='consume' THEN NEW.qty ELSE 0 END,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
  WHERE id=NEW.lot_id AND revision=NEW.expected_fifo_revision;
  SELECT RAISE(ABORT,'stock_fifo_slice_conflict') WHERE changes()<>1;
END;
CREATE TRIGGER stock_exact_pack_provenance_no_update BEFORE UPDATE ON stock_exact_pack_provenance
BEGIN SELECT RAISE(ABORT,'stock pack provenance is append-only'); END;
CREATE TRIGGER stock_exact_pack_provenance_no_delete BEFORE DELETE ON stock_exact_pack_provenance
BEGIN SELECT RAISE(ABORT,'stock pack provenance is append-only'); END;

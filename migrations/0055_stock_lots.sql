-- Step 13.1. Shop-owned stock lots by SKU, location and custody, atomic FIFO reserve/consume,
-- and shared idempotent movement ledger (PLAN L501-512, L686-691; S09.04a, S09.04b).

CREATE TABLE IF NOT EXISTS stock_lots (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL,
  location TEXT NOT NULL CHECK (
    location IN ('dushanbe_warehouse', 'china_warehouse', 'in_transit', 'laklak_warehouse')
  ),
  ownership_kind TEXT NOT NULL CHECK (ownership_kind IN ('shop_owned', 'principal_owned')),
  custody_state TEXT NOT NULL CHECK (
    custody_state IN ('sellable', 'reserved', 'inbound', 'damaged', 'disputed_frozen')
  ),
  title_verified INTEGER NOT NULL CHECK (title_verified IN (0, 1)),
  buyout_confirmed INTEGER NOT NULL DEFAULT 1 CHECK (buyout_confirmed IN (0, 1)),
  qty_initial INTEGER NOT NULL CHECK (qty_initial > 0),
  qty_available INTEGER NOT NULL CHECK (qty_available >= 0),
  qty_reserved INTEGER NOT NULL DEFAULT 0 CHECK (qty_reserved >= 0),
  qty_consumed INTEGER NOT NULL DEFAULT 0 CHECK (qty_consumed >= 0),
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'TJS',
  intake_at TEXT NOT NULL,
  evidence_ref TEXT NOT NULL UNIQUE,
  actor_ref TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  last_operation_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (qty_available + qty_reserved + qty_consumed <= qty_initial)
);

CREATE INDEX IF NOT EXISTS idx_stock_lots_fifo
  ON stock_lots(sku, ownership_kind, custody_state, intake_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  movement_key TEXT NOT NULL UNIQUE,
  lot_id TEXT NOT NULL REFERENCES stock_lots(id),
  sku TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('intake', 'reserve', 'release_reserve', 'consume', 'return_restore', 'freeze')),
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
  total_cost_minor INTEGER NOT NULL CHECK (total_cost_minor >= 0),
  source_path TEXT NOT NULL CHECK (source_path IN ('automatic', 'manual_owner', 'a02_4')),
  reference_id TEXT NOT NULL,
  actor_ref TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_lot ON stock_movements(lot_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_stock_movements_sku ON stock_movements(sku, occurred_at);

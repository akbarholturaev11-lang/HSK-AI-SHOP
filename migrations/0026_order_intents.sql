-- Step 9.1. Guarded single-item order/inquiry intent foundation
-- (PLAN S04.01e, S04.02a, S07.01h, S07.02a, S07.02b, S07.02c).
--
-- - orders        canonical order/inquiry header with independent payment,
--                 procurement and logistics lifecycle dimensions, stable
--                 customer ownership, and UNIQUE(customer_id, intent_key) so
--                 concurrent browser + Mini App submissions yield one intent.
-- - order_items   future-compatible one-to-many relational line foundation
--                 (v1 command enforces exactly one line per order; no cart).
--                 Custom inquiries keep sku_id NULL (never invent a SKU).
-- - order_material_events
--                 append-only audit timeline for material changes, deduped
--                 by (order_id, operation_key).

CREATE TABLE orders (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'ord_*' AND length(id) BETWEEN 10 AND 64),
  order_ref TEXT NOT NULL UNIQUE CHECK (order_ref GLOB 'HSK-*' AND length(order_ref) BETWEEN 8 AND 32),
  customer_id TEXT NOT NULL REFERENCES customers (id),
  intent_key TEXT NOT NULL CHECK (length(intent_key) BETWEEN 8 AND 128 AND intent_key NOT GLOB '*[^A-Za-z0-9_.:-]*'),
  intent_payload_hash TEXT NOT NULL CHECK (length(intent_payload_hash) = 64),
  order_kind TEXT NOT NULL CHECK (order_kind IN ('china_catalog', 'custom_inquiry')),
  contract_model TEXT NOT NULL CHECK (contract_model IN ('salam_forward', 'wakalah_agency')),
  origin_host TEXT NOT NULL CHECK (origin_host IN ('browser', 'miniapp')),
  notification_binding_id TEXT NOT NULL REFERENCES customer_notification_bindings (id),
  notification_binding_revision INTEGER NOT NULL CHECK (notification_binding_revision >= 1),
  order_status TEXT NOT NULL DEFAULT 'inquiry_submitted' CHECK (
    order_status IN (
      'inquiry_submitted',
      'quote_pending',
      'quote_ready',
      'awaiting_payment',
      'active',
      'completed',
      'cancelled',
      'expired',
      'exception'
    )
  ),
  payment_state TEXT NOT NULL DEFAULT 'not_started' CHECK (
    payment_state IN (
      'not_started',
      'awaiting_payment',
      'pending_verification',
      'partially_paid',
      'verified_paid',
      'refund_pending',
      'refunded',
      'exception'
    )
  ),
  procurement_state TEXT NOT NULL DEFAULT 'not_started' CHECK (
    procurement_state IN (
      'not_started',
      'sourcing',
      'quote_ready',
      'quote_expired',
      'ready_to_purchase',
      'purchasing',
      'purchased',
      'exception'
    )
  ),
  logistics_state TEXT NOT NULL DEFAULT 'not_started' CHECK (
    logistics_state IN (
      'not_started',
      'cargo_accepted',
      'in_transit',
      'arrived_tj',
      'ready_for_collection',
      'delivery_requested',
      'out_for_delivery',
      'received',
      'exception'
    )
  ),
  currency TEXT NOT NULL DEFAULT 'TJS' CHECK (currency = 'TJS'),
  quoted_total_tjs_minor INTEGER CHECK (quoted_total_tjs_minor IS NULL OR quoted_total_tjs_minor >= 0),
  active_quote_revision INTEGER NOT NULL DEFAULT 0 CHECK (active_quote_revision >= 0),
  consent_revision INTEGER NOT NULL DEFAULT 0 CHECK (consent_revision >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  UNIQUE (customer_id, intent_key),
  CHECK (
    (order_kind = 'china_catalog' AND contract_model = 'salam_forward') OR
    (order_kind = 'custom_inquiry' AND contract_model = 'wakalah_agency')
  )
);

CREATE INDEX idx_orders_customer_created ON orders (customer_id, created_at DESC, id DESC);
CREATE INDEX idx_orders_customer_status ON orders (customer_id, order_status, created_at DESC);

CREATE TRIGGER orders_no_delete BEFORE DELETE ON orders
BEGIN
  SELECT RAISE(ABORT, 'orders cannot be hard-deleted');
END;

CREATE TABLE order_items (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'oi_*' AND length(id) BETWEEN 10 AND 64),
  order_id TEXT NOT NULL REFERENCES orders (id),
  customer_id TEXT NOT NULL REFERENCES customers (id),
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  item_kind TEXT NOT NULL CHECK (item_kind IN ('china_catalog', 'custom_inquiry')),
  product_id TEXT REFERENCES products (id),
  sku_id TEXT REFERENCES skus (id),
  offer_id TEXT REFERENCES offers (id),
  bundle_version INTEGER CHECK (bundle_version IS NULL OR bundle_version >= 1),
  variant_key_snapshot TEXT,
  title_tj_snapshot TEXT,
  title_ru_snapshot TEXT,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  unit_price_tjs_minor INTEGER CHECK (unit_price_tjs_minor IS NULL OR unit_price_tjs_minor >= 0),
  line_total_tjs_minor INTEGER CHECK (line_total_tjs_minor IS NULL OR line_total_tjs_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'TJS' CHECK (currency = 'TJS'),
  inquiry_description TEXT CHECK (inquiry_description IS NULL OR length(inquiry_description) BETWEEN 1 AND 2000),
  inquiry_source_url TEXT CHECK (inquiry_source_url IS NULL OR length(inquiry_source_url) BETWEEN 1 AND 1000),
  inquiry_preferences TEXT CHECK (inquiry_preferences IS NULL OR length(inquiry_preferences) BETWEEN 1 AND 1000),
  attachment_evidence_ids TEXT NOT NULL DEFAULT '[]' CHECK (
    json_valid(attachment_evidence_ids) AND
    json_type(attachment_evidence_ids) = 'array' AND
    length(attachment_evidence_ids) <= 2048
  ),
  created_at TEXT NOT NULL,
  UNIQUE (order_id, line_no),
  CHECK (
    (item_kind = 'china_catalog' AND product_id IS NOT NULL AND sku_id IS NOT NULL AND offer_id IS NOT NULL) OR
    (item_kind = 'custom_inquiry' AND sku_id IS NULL AND inquiry_description IS NOT NULL)
  )
);

CREATE INDEX idx_order_items_order ON order_items (order_id, line_no ASC);
CREATE INDEX idx_order_items_customer ON order_items (customer_id, created_at DESC);

CREATE TRIGGER order_items_no_delete BEFORE DELETE ON order_items
BEGIN
  SELECT RAISE(ABORT, 'order_items cannot be hard-deleted');
END;

CREATE TABLE order_material_events (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'ome_*' AND length(id) BETWEEN 10 AND 64),
  order_id TEXT NOT NULL REFERENCES orders (id),
  order_item_id TEXT REFERENCES order_items (id),
  event_type TEXT NOT NULL CHECK (length(event_type) BETWEEN 3 AND 64),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer', 'owner', 'agent', 'system')),
  actor_id TEXT NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 160),
  reason TEXT CHECK (reason IS NULL OR length(reason) BETWEEN 1 AND 256),
  before_json TEXT CHECK (before_json IS NULL OR json_valid(before_json)),
  after_json TEXT CHECK (after_json IS NULL OR json_valid(after_json)),
  evidence_ref TEXT CHECK (evidence_ref IS NULL OR length(evidence_ref) BETWEEN 1 AND 160),
  operation_key TEXT NOT NULL CHECK (length(operation_key) BETWEEN 8 AND 128),
  created_at TEXT NOT NULL,
  UNIQUE (order_id, operation_key)
);

CREATE INDEX idx_order_material_events_order ON order_material_events (order_id, created_at ASC, id ASC);

CREATE TRIGGER order_material_events_no_update BEFORE UPDATE ON order_material_events
BEGIN
  SELECT RAISE(ABORT, 'order_material_events is append-only');
END;

CREATE TRIGGER order_material_events_no_delete BEFORE DELETE ON order_material_events
BEGIN
  SELECT RAISE(ABORT, 'order_material_events is append-only');
END;

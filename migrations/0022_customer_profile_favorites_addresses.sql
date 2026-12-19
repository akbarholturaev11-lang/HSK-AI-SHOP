-- Step 8.1. Customer profile preferences, product-level favorites,
-- structured Tajikistan saved addresses, and immutable accepted-order
-- address snapshots (PLAN S04.01f, S04.01h, S04.01l).

-- Owner-managed structured locality list for Tajikistan delivery and
-- warehouse pickup preferences (never a free-text routing key).
CREATE TABLE delivery_localities (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'loc_*' AND length(id) BETWEEN 5 AND 64),
  label_tj TEXT NOT NULL CHECK (length(label_tj) BETWEEN 1 AND 80),
  label_ru TEXT NOT NULL CHECK (length(label_ru) BETWEEN 1 AND 80),
  region_tj TEXT NOT NULL CHECK (length(region_tj) BETWEEN 1 AND 80),
  region_ru TEXT NOT NULL CHECK (length(region_ru) BETWEEN 1 AND 80),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 1000)
);

INSERT INTO delivery_localities (id, label_tj, label_ru, region_tj, region_ru, sort_order) VALUES
  ('loc_dushanbe', 'Душанбе', 'Душанбе', 'Душанбе', 'Душанбе', 10),
  ('loc_khujand', 'Хуҷанд', 'Худжанд', 'Суғд', 'Согдийская область', 20),
  ('loc_bokhtar', 'Бохтар', 'Бохтар', 'Хатлон', 'Хатлонская область', 30),
  ('loc_kulob', 'Кӯлоб', 'Куляб', 'Хатлон', 'Хатлонская область', 40),
  ('loc_istaravshan', 'Истаравшан', 'Истаравшан', 'Суғд', 'Согдийская область', 50),
  ('loc_tursunzoda', 'Турсунзода', 'Турсунзаде', 'НТҶ', 'РРП', 60),
  ('loc_vahdat', 'Ваҳдат', 'Вахдат', 'НТҶ', 'РРП', 70),
  ('loc_khorog', 'Хоруғ', 'Хорог', 'ВМКБ', 'ГБАО', 80);

-- Product-level favorites (C12.1). UNIQUE(customer_id, product_id) guarantees
-- double-save creates exactly one favorite row per customer and product.
CREATE TABLE customer_favorites (
  id TEXT PRIMARY KEY NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (customer_id, product_id)
);

CREATE INDEX idx_customer_favorites_owner
  ON customer_favorites (customer_id, created_at DESC);

-- Owner-scoped saved delivery addresses (C13.1 / C13.2).
-- street_details is nullable so a customer can save a locality-oriented
-- record without forcing a residential street address for warehouse pickup.
CREATE TABLE customer_addresses (
  id TEXT PRIMARY KEY NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 64),
  recipient_name TEXT NOT NULL CHECK (length(recipient_name) BETWEEN 1 AND 120),
  contact_phone TEXT NOT NULL CHECK (length(contact_phone) BETWEEN 5 AND 32),
  locality_id TEXT NOT NULL REFERENCES delivery_localities(id),
  street_details TEXT CHECK (street_details IS NULL OR length(street_details) <= 240),
  delivery_note TEXT CHECK (delivery_note IS NULL OR length(delivery_note) <= 240),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_customer_addresses_single_default
  ON customer_addresses (customer_id)
  WHERE is_default = 1;

CREATE INDEX idx_customer_addresses_owner
  ON customer_addresses (customer_id, updated_at DESC);

-- Single default locality / address preference per customer with a monotonic
-- default_revision guard so competing default edits leave exactly one winner.
CREATE TABLE customer_profile_preferences (
  customer_id TEXT PRIMARY KEY NOT NULL REFERENCES customers(id),
  default_locality_id TEXT REFERENCES delivery_localities(id),
  default_address_id TEXT REFERENCES customer_addresses(id) ON DELETE SET NULL,
  default_revision INTEGER NOT NULL DEFAULT 0 CHECK (default_revision >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Immutable address snapshot captured when an order is accepted.
-- Editing or deleting a saved address in customer_addresses can never mutate
-- any row in this table.
CREATE TABLE accepted_order_address_snapshots (
  order_id TEXT PRIMARY KEY NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  source_address_id TEXT,
  label TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  locality_id TEXT NOT NULL,
  locality_label_tj TEXT NOT NULL,
  locality_label_ru TEXT NOT NULL,
  street_details TEXT,
  delivery_note TEXT,
  captured_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_accepted_order_address_snapshots_owner
  ON accepted_order_address_snapshots (customer_id, captured_at DESC);

CREATE TRIGGER accepted_order_address_snapshots_no_update
BEFORE UPDATE ON accepted_order_address_snapshots
BEGIN
  SELECT RAISE(ABORT, 'accepted_order_address_snapshot_immutable');
END;

CREATE TRIGGER accepted_order_address_snapshots_no_delete
BEFORE DELETE ON accepted_order_address_snapshots
BEGIN
  SELECT RAISE(ABORT, 'accepted_order_address_snapshot_immutable');
END;

-- Step 10.3. Carrier services, shared localities, locality coverage and
-- append-only carrier version snapshots (PLAN S09.03a, A04.1).
--
-- Storage config stores ONLY free_storage_days and paid_storage_days (no
-- storage tariff, payee or calculator). Disabling/archiving stops new offers
-- only; historical versions and in-flight obligations stay intact.

CREATE TABLE localities (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'loc_*' AND length(id) BETWEEN 8 AND 64),
  code TEXT NOT NULL UNIQUE CHECK (length(code) BETWEEN 2 AND 48),
  name_tj TEXT NOT NULL CHECK (length(trim(name_tj)) BETWEEN 1 AND 120),
  name_ru TEXT NOT NULL CHECK (length(trim(name_ru)) BETWEEN 1 AND 120),
  region_type TEXT NOT NULL CHECK (region_type IN ('city', 'district')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128)
);

CREATE TABLE carrier_services (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'csv_*' AND length(id) BETWEEN 8 AND 64),
  provider_code TEXT NOT NULL CHECK (length(provider_code) BETWEEN 2 AND 48),
  provider_name TEXT NOT NULL CHECK (length(trim(provider_name)) BETWEEN 1 AND 120),
  service_mode TEXT NOT NULL CHECK (service_mode IN ('ordinary', 'air')),
  priority INTEGER NOT NULL DEFAULT 100 CHECK (priority >= 1 AND priority <= 10000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'disabled', 'archived')),
  billing_basis TEXT NOT NULL CHECK (billing_basis IN ('weight_kg', 'volume_m3', 'max_weight_or_volume', 'flat_parcel')),
  tariff_rate_minor INTEGER NOT NULL CHECK (tariff_rate_minor > 0),
  tariff_currency TEXT NOT NULL CHECK (tariff_currency IN ('TJS', 'CNY', 'USD')),
  min_charge_minor INTEGER NOT NULL DEFAULT 0 CHECK (min_charge_minor >= 0),
  eta_min_days INTEGER NOT NULL CHECK (eta_min_days >= 1),
  eta_max_days INTEGER NOT NULL CHECK (eta_max_days >= eta_min_days),
  pickup_warehouse_address TEXT NOT NULL CHECK (length(trim(pickup_warehouse_address)) BETWEEN 3 AND 240),
  pickup_contact TEXT NOT NULL CHECK (length(trim(pickup_contact)) BETWEEN 3 AND 120),
  supports_last_mile INTEGER NOT NULL DEFAULT 0 CHECK (supports_last_mile IN (0, 1)),
  restrictions_note TEXT CHECK (restrictions_note IS NULL OR length(trim(restrictions_note)) <= 240),
  free_storage_days INTEGER CHECK (free_storage_days IS NULL OR free_storage_days >= 0),
  paid_storage_days INTEGER CHECK (paid_storage_days IS NULL OR paid_storage_days >= 0),
  evidence_ref TEXT REFERENCES evidence_objects(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  CHECK (status <> 'active' OR evidence_ref IS NOT NULL)
);

CREATE TABLE carrier_service_versions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'cvr_*' AND length(id) BETWEEN 8 AND 64),
  carrier_service_id TEXT NOT NULL REFERENCES carrier_services(id),
  version INTEGER NOT NULL CHECK (version >= 1),
  status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'disabled', 'archived')),
  billing_basis TEXT NOT NULL,
  tariff_rate_minor INTEGER NOT NULL CHECK (tariff_rate_minor > 0),
  tariff_currency TEXT NOT NULL CHECK (tariff_currency IN ('TJS', 'CNY', 'USD')),
  min_charge_minor INTEGER NOT NULL CHECK (min_charge_minor >= 0),
  eta_min_days INTEGER NOT NULL,
  eta_max_days INTEGER NOT NULL,
  pickup_warehouse_address TEXT NOT NULL,
  free_storage_days INTEGER,
  paid_storage_days INTEGER,
  evidence_ref TEXT REFERENCES evidence_objects(id),
  actor_ref TEXT NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (carrier_service_id, version)
);

CREATE TRIGGER trg_carrier_versions_no_update
BEFORE UPDATE ON carrier_service_versions
BEGIN
  SELECT RAISE(ABORT, 'carrier_service_versions is append-only');
END;

CREATE TRIGGER trg_carrier_versions_no_delete
BEFORE DELETE ON carrier_service_versions
BEGIN
  SELECT RAISE(ABORT, 'carrier_service_versions is append-only');
END;

CREATE TABLE carrier_locality_coverage (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'clc_*' AND length(id) BETWEEN 8 AND 64),
  carrier_service_id TEXT NOT NULL REFERENCES carrier_services(id),
  locality_id TEXT NOT NULL REFERENCES localities(id),
  pickup_point_name TEXT NOT NULL CHECK (length(trim(pickup_point_name)) BETWEEN 2 AND 120),
  pickup_point_address TEXT NOT NULL CHECK (length(trim(pickup_point_address)) BETWEEN 3 AND 240),
  supports_last_mile INTEGER NOT NULL DEFAULT 0 CHECK (supports_last_mile IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  actor_ref TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL CHECK (length(last_operation_key) BETWEEN 8 AND 128),
  UNIQUE (carrier_service_id, locality_id)
);

CREATE INDEX idx_carrier_coverage_locality
  ON carrier_locality_coverage (locality_id, active);

CREATE INDEX idx_carrier_services_status_priority
  ON carrier_services (status, service_mode, priority);

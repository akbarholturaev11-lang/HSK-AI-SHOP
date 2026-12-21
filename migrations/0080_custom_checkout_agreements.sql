-- A03.2 / C05.3 / C06: no implicit acceptance, approved policy or mapped route.
-- Existing sign-in legal documents and both locality catalogs remain distinct.
CREATE TABLE custom_checkout_policy_versions (
  version INTEGER PRIMARY KEY NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
  seller_legal_name TEXT NOT NULL CHECK (length(trim(seller_legal_name)) BETWEEN 2 AND 160),
  terms_tj TEXT NOT NULL CHECK (length(trim(terms_tj)) BETWEEN 1 AND 10000),
  terms_ru TEXT NOT NULL CHECK (length(trim(terms_ru)) BETWEEN 1 AND 10000),
  terms_evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  seller_evidence_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  approved_by TEXT NOT NULL REFERENCES operators(id),
  entrusted_freight_approved INTEGER NOT NULL DEFAULT 0 CHECK (entrusted_freight_approved IN (0,1)),
  payment_collection_approved INTEGER NOT NULL DEFAULT 0 CHECK (payment_collection_approved IN (0,1)),
  effective_at TEXT NOT NULL CHECK (julianday(effective_at) IS NOT NULL),
  valid_until TEXT NOT NULL CHECK (julianday(valid_until) > julianday(effective_at)),
  revoked_at TEXT CHECK (revoked_at IS NULL OR julianday(revoked_at) IS NOT NULL),
  CHECK (terms_evidence_ref <> seller_evidence_ref)
);
CREATE TRIGGER custom_checkout_policy_immutable
BEFORE UPDATE ON custom_checkout_policy_versions WHEN
  NEW.version IS NOT OLD.version OR NEW.seller_legal_name IS NOT OLD.seller_legal_name OR
  NEW.terms_tj IS NOT OLD.terms_tj OR NEW.terms_ru IS NOT OLD.terms_ru OR
  NEW.terms_evidence_ref IS NOT OLD.terms_evidence_ref OR NEW.seller_evidence_ref IS NOT OLD.seller_evidence_ref OR
  NEW.approved_by IS NOT OLD.approved_by OR NEW.entrusted_freight_approved IS NOT OLD.entrusted_freight_approved OR NEW.payment_collection_approved IS NOT OLD.payment_collection_approved OR NEW.effective_at IS NOT OLD.effective_at OR NEW.valid_until IS NOT OLD.valid_until OR
  OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
BEGIN SELECT RAISE(ABORT, 'custom_checkout_policy_immutable'); END;
CREATE TRIGGER custom_checkout_policy_no_delete BEFORE DELETE ON custom_checkout_policy_versions
BEGIN SELECT RAISE(ABORT, 'custom_checkout_policy_immutable'); END;

-- Two locality systems already exist. This explicit verified bridge is not a
-- third locality list and must never be inferred from equal translated labels.
CREATE TABLE custom_checkout_locality_links (
  delivery_locality_id TEXT PRIMARY KEY REFERENCES delivery_localities(id),
  carrier_locality_id TEXT NOT NULL REFERENCES localities(id),
  evidence_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  approved_by TEXT NOT NULL REFERENCES operators(id),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  revision INTEGER NOT NULL CHECK (revision >= 1)
);

-- Supplier review is scoped to one exact order and draft, not a free-form
-- price/eligibility flag. When any material draft detail changes a new review
-- is required. Record timing so an old observation is not a usable review.
CREATE TABLE custom_checkout_source_reviews (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'csr_*' AND length(id) BETWEEN 10 AND 64),
  draft_id TEXT NOT NULL REFERENCES quote_drafts(id),
  draft_revision INTEGER NOT NULL CHECK (draft_revision >= 1),
  order_id TEXT NOT NULL REFERENCES orders(id),
  supplier_evidence_ref TEXT NOT NULL UNIQUE REFERENCES evidence_objects(id),
  source_unit_cost_minor INTEGER NOT NULL CHECK (source_unit_cost_minor > 0),
  source_currency TEXT NOT NULL CHECK (source_currency IN ('CNY','TJS','USD')),
  verified_quantity INTEGER NOT NULL CHECK (verified_quantity BETWEEN 1 AND 1000),
  verified_parcel_grams INTEGER CHECK (verified_parcel_grams IS NULL OR verified_parcel_grams > 0),
  verified_parcel_cm3 INTEGER CHECK (verified_parcel_cm3 IS NULL OR verified_parcel_cm3 > 0),
  approved_by TEXT NOT NULL REFERENCES operators(id),
  observed_at TEXT NOT NULL CHECK (julianday(observed_at) IS NOT NULL),
  valid_until TEXT NOT NULL CHECK (julianday(valid_until) > julianday(observed_at)),
  operation_key TEXT NOT NULL UNIQUE CHECK (length(operation_key) BETWEEN 8 AND 128),
  UNIQUE (draft_id, draft_revision)
);
CREATE TRIGGER custom_checkout_source_review_immutable BEFORE UPDATE ON custom_checkout_source_reviews
BEGIN SELECT RAISE(ABORT, 'custom_checkout_source_review_immutable'); END;
CREATE TRIGGER custom_checkout_source_review_no_delete BEFORE DELETE ON custom_checkout_source_reviews
BEGIN SELECT RAISE(ABORT, 'custom_checkout_source_review_immutable'); END;

-- All mutable prerequisites are pinned when issuing the same canonical
-- quote revision. No customer contacts or bank records live in this row.
CREATE TABLE custom_quote_checkout_bindings (
  quote_id TEXT PRIMARY KEY REFERENCES quote_versions(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  quote_revision INTEGER NOT NULL CHECK (quote_revision >= 1),
  source_review_id TEXT NOT NULL REFERENCES custom_checkout_source_reviews(id),
  policy_version INTEGER NOT NULL REFERENCES custom_checkout_policy_versions(version),
  delivery_locality_id TEXT NOT NULL REFERENCES delivery_localities(id),
  locality_link_revision INTEGER NOT NULL CHECK (locality_link_revision >= 1),
  carrier_locality_id TEXT NOT NULL REFERENCES localities(id),
  carrier_locality_revision INTEGER NOT NULL CHECK (carrier_locality_revision >= 1),
  carrier_id TEXT NOT NULL REFERENCES carrier_services(id),
  carrier_version INTEGER NOT NULL CHECK (carrier_version >= 1),
  coverage_id TEXT NOT NULL REFERENCES carrier_locality_coverage(id),
  coverage_revision INTEGER NOT NULL CHECK (coverage_revision >= 1),
  pickup_city_label_tj TEXT NOT NULL CHECK (length(trim(pickup_city_label_tj)) BETWEEN 1 AND 80),
  pickup_city_label_ru TEXT NOT NULL CHECK (length(trim(pickup_city_label_ru)) BETWEEN 1 AND 80),
  pickup_point_name TEXT NOT NULL CHECK (length(trim(pickup_point_name)) BETWEEN 2 AND 120),
  pickup_point_address TEXT NOT NULL CHECK (length(trim(pickup_point_address)) BETWEEN 3 AND 240),
  earliest_delivery_days INTEGER NOT NULL CHECK (earliest_delivery_days >= 1),
  latest_delivery_days INTEGER NOT NULL CHECK (latest_delivery_days >= earliest_delivery_days),
  delivery_deadline_at TEXT NOT NULL CHECK (julianday(delivery_deadline_at) IS NOT NULL),
  supplier_original_minor INTEGER NOT NULL CHECK (supplier_original_minor > 0),
  supplier_currency TEXT NOT NULL CHECK (supplier_currency IN ('CNY','TJS','USD')),
  supplier_tjs_minor INTEGER NOT NULL CHECK (supplier_tjs_minor > 0),
  supplier_fx_id TEXT REFERENCES fx_rates(id),
  supplier_fx_micros INTEGER NOT NULL CHECK (supplier_fx_micros > 0),
  freight_mode TEXT NOT NULL CHECK (freight_mode IN ('carrier_direct','entrusted_agency_funds')),
  freight_original_minor INTEGER NOT NULL CHECK (freight_original_minor > 0),
  freight_currency TEXT NOT NULL CHECK (freight_currency IN ('CNY','TJS','USD')),
  freight_tjs_minor INTEGER NOT NULL CHECK (freight_tjs_minor > 0),
  freight_fx_id TEXT REFERENCES fx_rates(id),
  freight_fx_micros INTEGER NOT NULL CHECK (freight_fx_micros > 0),
  CHECK (supplier_currency <> 'TJS' OR (supplier_fx_id IS NULL AND supplier_fx_micros = 1000000)),
  CHECK (freight_currency <> 'TJS' OR (freight_fx_id IS NULL AND freight_fx_micros = 1000000)),
  CHECK (supplier_currency = 'TJS' OR supplier_fx_id IS NOT NULL),
  CHECK (freight_currency = 'TJS' OR freight_fx_id IS NOT NULL),
  UNIQUE (order_id, quote_revision)
);
CREATE TRIGGER custom_quote_checkout_binding_immutable BEFORE UPDATE ON custom_quote_checkout_bindings
BEGIN SELECT RAISE(ABORT, 'custom_quote_checkout_binding_immutable'); END;
CREATE TRIGGER custom_quote_checkout_binding_no_delete BEFORE DELETE ON custom_quote_checkout_bindings
BEGIN SELECT RAISE(ABORT, 'custom_quote_checkout_binding_immutable'); END;

-- Same accepted Order and existing immutable address snapshot. This row
-- binds the otherwise distinct legal and delivery facts, not a second order.
CREATE TABLE custom_quote_checkout_acceptances (
  quote_id TEXT PRIMARY KEY REFERENCES custom_quote_checkout_bindings(quote_id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  order_snapshot_id TEXT NOT NULL REFERENCES accepted_order_address_snapshots(order_id),
  policy_version INTEGER NOT NULL REFERENCES custom_checkout_policy_versions(version),
  selected_address_revision INTEGER NOT NULL CHECK (selected_address_revision >= 1),
  displayed_locale TEXT NOT NULL CHECK (displayed_locale IN ('tj','ru')),
  accepted_at TEXT NOT NULL CHECK (julianday(accepted_at) IS NOT NULL),
  operation_key TEXT NOT NULL UNIQUE CHECK (length(operation_key) BETWEEN 8 AND 128),
  CHECK (order_snapshot_id = order_id)
);
CREATE TRIGGER custom_quote_checkout_acceptance_immutable BEFORE UPDATE ON custom_quote_checkout_acceptances
BEGIN SELECT RAISE(ABORT, 'custom_quote_checkout_acceptance_immutable'); END;
CREATE TRIGGER custom_quote_checkout_acceptance_no_delete BEFORE DELETE ON custom_quote_checkout_acceptances
BEGIN SELECT RAISE(ABORT, 'custom_quote_checkout_acceptance_immutable'); END;

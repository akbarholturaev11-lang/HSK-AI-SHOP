-- Step 16.4 / 16.8: Verified visit-to-order acquisition binding.
-- Connects an authenticated Shop order to a live, allowlisted first-party
-- public link (and optional exact public_link_events row) without cookies on
-- /q/:slug, raw IP/PII, or any mutation to order pricing, stock, or auth.
-- Append-only: once bound, an order's acquisition snapshot cannot be rewritten.

CREATE TABLE order_acquisition_bindings (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'oab_*' AND length(id) BETWEEN 10 AND 64),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders (id),
  order_ref TEXT NOT NULL UNIQUE CHECK (length(order_ref) BETWEEN 4 AND 64),
  public_link_id TEXT NOT NULL REFERENCES public_links (id),
  public_link_revision INTEGER NOT NULL CHECK (public_link_revision >= 1),
  public_link_event_id TEXT REFERENCES public_link_events (id),
  source TEXT CHECK (source IS NULL OR length(source) BETWEEN 1 AND 48),
  medium TEXT CHECK (medium IS NULL OR length(medium) BETWEEN 1 AND 48),
  campaign_ref TEXT CHECK (campaign_ref IS NULL OR length(campaign_ref) BETWEEN 1 AND 64),
  bound_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_order_acquisition_link_time
  ON order_acquisition_bindings (public_link_id, bound_at);

CREATE INDEX idx_order_acquisition_campaign_time
  ON order_acquisition_bindings (campaign_ref, bound_at)
  WHERE campaign_ref IS NOT NULL;

CREATE TRIGGER trg_order_acquisition_no_update
BEFORE UPDATE ON order_acquisition_bindings
BEGIN
  SELECT RAISE(ABORT, 'order_acquisition_bindings is append-only');
END;

CREATE TRIGGER trg_order_acquisition_no_delete
BEFORE DELETE ON order_acquisition_bindings
BEGIN
  SELECT RAISE(ABORT, 'order_acquisition_bindings is append-only');
END;

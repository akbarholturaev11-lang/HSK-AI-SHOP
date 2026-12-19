-- Step 16.1 (P5): Stable public QR, allowlisted first-party short links,
-- auditable destination revisions, and privacy-safe deduped scan/visit attribution.
-- Sources: PLAN data dictionary 08, lifecycle 9; specs/qr-and-rewards (S10.01a),
-- specs/marketing-recommendations (S12.03a).
-- Public QR scans NEVER grant entitlement, store PII, or expose secrets.

CREATE TABLE public_links (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'lnk_*' AND length(id) BETWEEN 6 AND 64),
  slug TEXT NOT NULL UNIQUE CHECK (
    slug GLOB '[a-z0-9]*'
    AND slug NOT GLOB '*[^a-z0-9-]*'
    AND length(slug) BETWEEN 3 AND 48
  ),
  target_kind TEXT NOT NULL CHECK (
    target_kind IN ('product', 'batch', 'catalog', 'hsk_level', 'order_entry')
  ),
  product_id TEXT REFERENCES products(id),
  stock_lot_id TEXT CHECK (stock_lot_id IS NULL OR length(stock_lot_id) BETWEEN 1 AND 64),
  print_group_ref TEXT CHECK (print_group_ref IS NULL OR length(print_group_ref) BETWEEN 1 AND 64),
  source TEXT CHECK (source IS NULL OR length(source) BETWEEN 1 AND 48),
  medium TEXT CHECK (medium IS NULL OR length(medium) BETWEEN 1 AND 48),
  campaign_ref TEXT CHECK (campaign_ref IS NULL OR length(campaign_ref) BETWEEN 1 AND 64),
  destination TEXT NOT NULL CHECK (
    destination GLOB '/*'
    AND destination NOT GLOB '//*'
    AND length(destination) BETWEEN 1 AND 256
  ),
  packaging_rights_verified INTEGER NOT NULL DEFAULT 0 CHECK (packaging_rights_verified IN (0, 1)),
  rights_evidence_ref TEXT CHECK (rights_evidence_ref IS NULL OR length(rights_evidence_ref) BETWEEN 1 AND 128),
  state TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE', 'PAUSED')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_public_links_product ON public_links(product_id) WHERE product_id IS NOT NULL;
CREATE INDEX idx_public_links_print_group ON public_links(print_group_ref) WHERE print_group_ref IS NOT NULL;
CREATE INDEX idx_public_links_state ON public_links(state, updated_at DESC);

-- Auditable destination and state history: printed QR stays on the same slug
-- while every eligible destination or pause change is durably logged.
CREATE TABLE public_link_revisions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'lrv_*' AND length(id) BETWEEN 6 AND 64),
  link_id TEXT NOT NULL REFERENCES public_links(id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  previous_destination TEXT,
  next_destination TEXT NOT NULL,
  previous_state TEXT,
  next_state TEXT NOT NULL CHECK (next_state IN ('ACTIVE', 'PAUSED')),
  changed_by TEXT NOT NULL CHECK (length(changed_by) BETWEEN 1 AND 128),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 240),
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (link_id, revision)
);

-- Privacy-safe, deduplicated scan and visit attribution.
-- Stores NO raw IP, NO user agent, NO customer PII, and NEVER grants entitlement.
CREATE TABLE public_link_events (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'lev_*' AND length(id) BETWEEN 6 AND 64),
  link_id TEXT NOT NULL REFERENCES public_links(id),
  event_kind TEXT NOT NULL CHECK (event_kind IN ('qr_scan', 'short_visit', 'paused_visit')),
  dedupe_bucket TEXT NOT NULL CHECK (length(dedupe_bucket) BETWEEN 8 AND 128),
  source TEXT,
  medium TEXT,
  campaign_ref TEXT,
  resolved_destination TEXT NOT NULL,
  observed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (link_id, event_kind, dedupe_bucket)
);

CREATE INDEX idx_public_link_events_link_kind ON public_link_events(link_id, event_kind, observed_at DESC);

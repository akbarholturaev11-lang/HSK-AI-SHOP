-- Step 8.2. Customer settings preferences, account deletion lifecycle, and
-- obligation tracking for automatic completion once pending refunds/orders/
-- disputes clear (PLAN S04.01m, S15.03a A11).

CREATE TABLE customer_settings (
  customer_id TEXT PRIMARY KEY REFERENCES customers(id),
  locale TEXT NOT NULL DEFAULT 'tj' CHECK (locale IN ('tj', 'ru')),
  -- Promotional notifications are OFF by default and require explicit opt-in.
  promotional_notifications_enabled INTEGER NOT NULL DEFAULT 0 CHECK (promotional_notifications_enabled IN (0, 1)),
  -- Order notifications control external pings only; website Inbox stays authoritative.
  order_notifications_enabled INTEGER NOT NULL DEFAULT 1 CHECK (order_notifications_enabled IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE account_deletion_requests (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL UNIQUE REFERENCES customers(id),
  status TEXT NOT NULL CHECK (status IN ('pending_obligations', 'completed')),
  requested_at TEXT NOT NULL,
  completed_at TEXT,
  reason_summary TEXT,
  last_checked_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1)
);

CREATE INDEX idx_account_deletion_requests_status
  ON account_deletion_requests (status, last_checked_at);

CREATE TABLE account_obligations (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL CHECK (kind IN ('pending_refund', 'active_order', 'open_dispute', 'custody_hold')),
  ref_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE (customer_id, kind, ref_id)
);

CREATE INDEX idx_account_obligations_customer_status
  ON account_obligations (customer_id, status);

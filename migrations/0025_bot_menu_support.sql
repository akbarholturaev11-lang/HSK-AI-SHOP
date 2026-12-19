-- Step 8.4. Transactional Shop bot webhook deduplication, short-lived opaque
-- owner-scoped callback/support references, and web fallback support cases
-- (PLAN S04.01k, S05.02a).

CREATE TABLE bot_webhook_updates (
  update_id TEXT PRIMARY KEY NOT NULL CHECK (length(update_id) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK (kind IN ('start', 'callback', 'message')),
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE bot_callback_tokens (
  token TEXT PRIMARY KEY NOT NULL CHECK (token GLOB 'cbk_*' AND length(token) BETWEEN 12 AND 96),
  owner_customer_id TEXT NOT NULL REFERENCES customers(id),
  action TEXT NOT NULL CHECK (action IN ('open_order', 'open_support', 'open_settings', 'open_inbox')),
  target_route TEXT NOT NULL CHECK (target_route GLOB '/*' AND length(target_route) BETWEEN 1 AND 200),
  resource_id TEXT,
  owner_revocation_epoch INTEGER NOT NULL DEFAULT 0 CHECK (owner_revocation_epoch >= 0),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_bot_callback_tokens_owner
  ON bot_callback_tokens (owner_customer_id, expires_at);

CREATE TABLE support_cases (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'sup_*' AND length(id) BETWEEN 10 AND 64),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  operation_key TEXT NOT NULL CHECK (length(operation_key) BETWEEN 8 AND 128),
  order_ref TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('web', 'telegram')),
  subject TEXT NOT NULL CHECK (length(subject) BETWEEN 2 AND 160),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 2 AND 2000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  -- Support case details are strictly excluded from public analytics and ranking.
  exclude_from_public_analytics INTEGER NOT NULL DEFAULT 1 CHECK (exclude_from_public_analytics = 1),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (customer_id, operation_key)
);

CREATE INDEX idx_support_cases_owner_created
  ON support_cases (customer_id, created_at DESC);

-- Step 7.12. B01.3 private Shop bot chat pairing challenges (PLAN §3A, S05.01a,
-- S05.02a, S05.03b, ID-06).
--
-- Strictly scoped to purpose = 'shop_delivery_pair'. Never accepts sign-in
-- codes and never inserts rows into customer_identities.

CREATE TABLE shop_bot_pair_challenges (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'bpr_*' AND length(id) BETWEEN 10 AND 64),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  purpose TEXT NOT NULL CHECK (purpose = 'shop_delivery_pair'),
  mode TEXT NOT NULL CHECK (mode IN ('same_telegram_owner', 'google_only_return_code')),
  start_token_digest TEXT NOT NULL UNIQUE CHECK (length(start_token_digest) = 64),
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'awaiting_return_code', 'confirmed', 'rejected', 'expired')),
  telegram_user_id TEXT,
  telegram_chat_id TEXT,
  destination_key TEXT CHECK (destination_key IS NULL OR length(destination_key) BETWEEN 1 AND 80),
  pending_binding_id TEXT REFERENCES customer_notification_bindings(id),
  return_code_digest TEXT UNIQUE CHECK (return_code_digest IS NULL OR length(return_code_digest) = 64),
  consent_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (consent_confirmed IN (0, 1)),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

CREATE INDEX idx_shop_bot_pair_customer_status
  ON shop_bot_pair_challenges (customer_id, status);

CREATE INDEX idx_shop_bot_pair_expires
  ON shop_bot_pair_challenges (expires_at);

-- Step 7.14. Web Push subscriptions with protected key digests, device-bound
-- one-use receipt verification, and 410 invalidation (PLAN §3A, S05.03a,
-- S05.03b, S15.01a, ID-06, ID-07).
--
-- Raw p256dh/auth keys are never stored in plaintext in this metadata table;
-- only SHA-256 digests and validated endpoint host/hash are persisted.

CREATE TABLE web_push_subscriptions (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'wps_*' AND length(id) BETWEEN 10 AND 64),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  binding_id TEXT NOT NULL UNIQUE REFERENCES customer_notification_bindings(id),
  destination_key TEXT NOT NULL CHECK (length(destination_key) BETWEEN 1 AND 80),
  endpoint_host TEXT NOT NULL CHECK (length(endpoint_host) BETWEEN 3 AND 128),
  endpoint_hash TEXT NOT NULL CHECK (length(endpoint_hash) = 64),
  p256dh_digest TEXT NOT NULL CHECK (length(p256dh_digest) = 64),
  auth_digest TEXT NOT NULL CHECK (length(auth_digest) = 64),
  device_fingerprint_hash TEXT NOT NULL CHECK (length(device_fingerprint_hash) = 64),
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
  receipt_challenge_digest TEXT NOT NULL UNIQUE CHECK (length(receipt_challenge_digest) = 64),
  provider_accepted_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'invalidated')),
  invalidation_reason TEXT CHECK (invalidation_reason IS NULL OR (invalidation_reason GLOB '[a-z]*' AND length(invalidation_reason) <= 64)),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  confirmed_at TEXT
);

CREATE INDEX idx_web_push_customer_status
  ON web_push_subscriptions (customer_id, status);

CREATE INDEX idx_web_push_destination
  ON web_push_subscriptions (destination_key, status);

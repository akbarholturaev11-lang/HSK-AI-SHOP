-- Step 7.11. Single server guard for active verified notification destination
-- and monotonic binding revision (PLAN §3A, S03.02c, S14.02a, S14.04).
--
-- Device and chat verification evidence is stored strictly separately from
-- customer_identities (login identities). Login, contact_phone, browser
-- permission, or Inbox alone never satisfy notification readiness.

CREATE TABLE customer_notification_bindings (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'nb_*' AND length(id) BETWEEN 10 AND 64),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  channel TEXT NOT NULL CHECK (channel IN ('telegram', 'web')),
  destination_key TEXT NOT NULL CHECK (length(destination_key) BETWEEN 1 AND 80),
  evidence_kind TEXT NOT NULL CHECK (evidence_kind IN ('telegram_private_chat', 'web_push_device')),
  evidence_ref TEXT NOT NULL CHECK (length(evidence_ref) BETWEEN 1 AND 128),
  evidence_hash TEXT NOT NULL CHECK (length(evidence_hash) BETWEEN 16 AND 128),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'superseded', 'revoked', 'invalidated')),
  binding_revision INTEGER NOT NULL DEFAULT 0 CHECK (binding_revision >= 0),
  verified_at TEXT,
  revoked_at TEXT,
  revocation_reason TEXT CHECK (revocation_reason IS NULL OR (revocation_reason GLOB '[a-z]*' AND length(revocation_reason) <= 64)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (channel = 'telegram' AND evidence_kind = 'telegram_private_chat')
    OR (channel = 'web' AND evidence_kind = 'web_push_device')
  ),
  CHECK (status <> 'active' OR (verified_at IS NOT NULL AND binding_revision >= 1))
);

-- At most one active verified notification destination per customer.
CREATE UNIQUE INDEX idx_notif_bindings_active_customer
  ON customer_notification_bindings (customer_id)
  WHERE status = 'active';

-- A chat or push device cannot simultaneously be active for two owners.
CREATE UNIQUE INDEX idx_notif_bindings_active_destination
  ON customer_notification_bindings (channel, destination_key)
  WHERE status = 'active';

CREATE INDEX idx_notif_bindings_customer_status
  ON customer_notification_bindings (customer_id, status);

-- Single server guard per customer tracking the currently active verified
-- binding and monotonic binding_revision for compare-and-set switches.
CREATE TABLE customer_notification_guard (
  customer_id TEXT PRIMARY KEY NOT NULL REFERENCES customers(id),
  active_binding_id TEXT REFERENCES customer_notification_bindings(id),
  binding_revision INTEGER NOT NULL DEFAULT 0 CHECK (binding_revision >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (active_binding_id IS NULL OR binding_revision >= 1)
);

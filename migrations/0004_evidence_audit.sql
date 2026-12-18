-- Step 3.3. Private evidence references and the redacted audit trail
-- (PLAN S15.01a, S15.02a, S15.03a; spec security-privacy S15.02a).
-- Evidence bytes live in the private R2 bucket SHOP_MEDIA under a random key
-- that never leaves the server. A row is created only after its object is
-- stored; an object without a row is an orphan for the 3.8 reconciliation.
CREATE TABLE evidence_objects (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'ev_*' AND length(id) BETWEEN 10 AND 64),
  kind TEXT NOT NULL CHECK (kind IN ('payment_receipt', 'listing_capture', 'delivery_proof', 'supplier_document')),
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('owner', 'customer', 'agent', 'service')),
  owner_ref TEXT NOT NULL CHECK (length(owner_ref) BETWEEN 1 AND 128),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  object_key TEXT NOT NULL UNIQUE CHECK (object_key GLOB 'evidence/*'),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL
);

CREATE INDEX evidence_objects_owner ON evidence_objects (owner_kind, owner_ref, created_at);

-- Short-lived, single-use retrieval tickets, bound to the evidence and to
-- the credential that asked. Only the token digest is stored.
CREATE TABLE evidence_tickets (
  id TEXT PRIMARY KEY NOT NULL,
  evidence_id TEXT NOT NULL REFERENCES evidence_objects (id),
  credential_id TEXT NOT NULL REFERENCES auth_credentials (id),
  token_digest TEXT NOT NULL UNIQUE CHECK (length(token_digest) = 64),
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

-- Append-only audit of sensitive operations. detail holds only allowlisted,
-- code-built fields: never file content, names, notes, tokens or object keys.
-- Step 3.4 adds the row for every winning guarded write.
CREATE TABLE audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor TEXT NOT NULL CHECK (length(actor) BETWEEN 1 AND 160),
  action TEXT NOT NULL CHECK (length(action) BETWEEN 1 AND 64),
  resource_type TEXT NOT NULL CHECK (length(resource_type) BETWEEN 1 AND 64),
  resource_id TEXT NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 64),
  outcome TEXT NOT NULL CHECK (outcome IN ('applied', 'read', 'denied')),
  detail TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail) AND length(detail) <= 512)
);

CREATE INDEX audit_events_resource ON audit_events (resource_type, resource_id, at);

CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit_events is append-only');
END;

CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit_events is append-only');
END;

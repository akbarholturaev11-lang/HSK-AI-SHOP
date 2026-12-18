-- Step 3.2. Independent operator sign-in by passkey, step-up and owner pause
-- (PLAN S11.06a, A01.2). Follows the parent HSK AI admin pattern: discoverable
-- passkey login, one-time enrollment grant, exact-operation step-up receipt
-- consumed in the same transaction as the write. Sessions are owner rows in
-- auth_credentials (0002). No password is stored anywhere.

CREATE TABLE operators (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One row per registered passkey. public_key is the COSE key, base64url.
CREATE TABLE operator_passkeys (
  id TEXT PRIMARY KEY NOT NULL,
  operator_id TEXT NOT NULL REFERENCES operators (id) ON DELETE RESTRICT,
  public_key TEXT NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
  transports TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(transports)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX operator_passkeys_operator ON operator_passkeys (operator_id);

-- One-time enrollment grant, issued by a local command run by the owner.
-- Only the digest of the grant token is stored.
CREATE TABLE operator_enrollment_grants (
  id TEXT PRIMARY KEY NOT NULL,
  operator_id TEXT NOT NULL REFERENCES operators (id) ON DELETE RESTRICT,
  token_digest TEXT NOT NULL UNIQUE CHECK (length(token_digest) = 64),
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

-- WebAuthn challenges. Single use, short lived. purpose decides which other
-- columns are bound: register -> grant_id; step_up -> session, action, payload.
CREATE TABLE auth_challenges (
  id TEXT PRIMARY KEY NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('login', 'register', 'step_up')),
  challenge TEXT NOT NULL UNIQUE,
  grant_id TEXT REFERENCES operator_enrollment_grants (id),
  session_credential_id TEXT REFERENCES auth_credentials (id),
  action TEXT,
  payload_hash TEXT,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  CHECK (purpose <> 'register' OR grant_id IS NOT NULL),
  CHECK (purpose <> 'step_up' OR (session_credential_id IS NOT NULL AND action IS NOT NULL AND payload_hash IS NOT NULL))
);

-- Proof that the owner confirmed one exact request with a passkey. Consumed
-- by the guarded write that it authorizes, inside the same batch.
CREATE TABLE step_up_receipts (
  id TEXT PRIMARY KEY NOT NULL,
  session_credential_id TEXT NOT NULL REFERENCES auth_credentials (id),
  action TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

-- Owner pause per scope. Guarded table (id, revision, last_operation_key).
CREATE TABLE shop_pauses (
  id TEXT PRIMARY KEY NOT NULL CHECK (id IN ('new_orders', 'automation')),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 200),
  changed_by TEXT,
  changed_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT
);
INSERT INTO shop_pauses (id) VALUES ('new_orders'), ('automation');

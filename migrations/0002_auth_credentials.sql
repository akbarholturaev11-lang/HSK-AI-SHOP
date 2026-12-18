-- Step 3.1. Separate, revocable credentials per principal (PLAN S15.02b,
-- L556-565 "Auth session/challenge"). One row per issued credential.
-- Only a SHA-256 digest of the opaque token is stored, never the token.
-- principal_kind keeps operator, customer, agent and service credentials
-- apart: a token of one kind never opens another kind's routes.
-- scopes is a JSON array of task scopes; it is used for agents only.
CREATE TABLE auth_credentials (
  id TEXT PRIMARY KEY NOT NULL,
  principal_kind TEXT NOT NULL CHECK (principal_kind IN ('owner', 'customer', 'agent', 'service')),
  principal_ref TEXT NOT NULL CHECK (length(principal_ref) BETWEEN 1 AND 128),
  token_digest TEXT NOT NULL UNIQUE CHECK (length(token_digest) = 64),
  scopes TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(scopes) AND json_type(scopes) = 'array'),
  issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  CHECK (expires_at > issued_at),
  CHECK (principal_kind = 'agent' OR scopes = '[]')
);

CREATE INDEX auth_credentials_principal ON auth_credentials (principal_kind, principal_ref);

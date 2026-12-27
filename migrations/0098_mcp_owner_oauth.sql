-- OAuth grants belong to one owner-approved client instance and the exact MCP
-- resource, never a customer, bank, or parent-token audience. Secret material
-- is hashed. A family has one stable principal_ref across access rotations.
CREATE TABLE mcp_oauth_grants (
  id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  owner_ref TEXT NOT NULL REFERENCES operators(id),
  client_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('chatgpt','claude','antigravity','antigravity_remote')),
  redirect_uri TEXT NOT NULL,
  resource TEXT NOT NULL,
  scope TEXT NOT NULL,
  code_digest TEXT NOT NULL UNIQUE CHECK (length(code_digest) = 64),
  code_challenge TEXT NOT NULL CHECK (length(code_challenge) = 43),
  code_expires_at TEXT NOT NULL,
  code_used_at TEXT,
  code_attempts INTEGER NOT NULL DEFAULT 0 CHECK (code_attempts BETWEEN 0 AND 5),
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  exchange_marker TEXT,
  last_rotated_at TEXT,
  rotation_count INTEGER NOT NULL DEFAULT 0 CHECK (rotation_count BETWEEN 0 AND 100000)
);
CREATE INDEX mcp_oauth_grants_owner ON mcp_oauth_grants(owner_ref, issued_at);
CREATE TABLE mcp_oauth_refresh_tokens (
  digest TEXT PRIMARY KEY NOT NULL CHECK (length(digest) = 64),
  grant_id TEXT NOT NULL REFERENCES mcp_oauth_grants(id),
  -- The access credential issued together with it, the only one still live
  -- when it is used: a rotation ends that row without walking the family.
  access_id TEXT NOT NULL REFERENCES auth_credentials(id),
  issued_at TEXT NOT NULL,
  consumed_at TEXT,
  exchange_marker TEXT
);
CREATE INDEX mcp_oauth_refresh_family ON mcp_oauth_refresh_tokens(grant_id);

-- Guarded business writes already check the live auth_credentials row. Couple
-- OAuth family revocation and owner disable to that same row in D1 itself so
-- the old guarded-write contract works even if revocation races a job write.
CREATE TRIGGER mcp_oauth_grant_revoke_credentials
AFTER UPDATE OF revoked_at ON mcp_oauth_grants
WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
BEGIN
  UPDATE auth_credentials SET revoked_at=NEW.revoked_at
    WHERE principal_kind='agent' AND principal_ref='shop-mcp:' || NEW.id AND revoked_at IS NULL;
END;

CREATE TRIGGER mcp_oauth_owner_disable
AFTER UPDATE OF status ON operators
WHEN OLD.status = 'active' AND NEW.status <> 'active'
BEGIN
  UPDATE auth_credentials SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE principal_kind='agent' AND revoked_at IS NULL AND principal_ref IN
      (SELECT 'shop-mcp:' || id FROM mcp_oauth_grants WHERE owner_ref=NEW.id AND revoked_at IS NULL);
  UPDATE mcp_oauth_grants SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), revision=revision+1
    WHERE owner_ref=NEW.id AND revoked_at IS NULL;
END;

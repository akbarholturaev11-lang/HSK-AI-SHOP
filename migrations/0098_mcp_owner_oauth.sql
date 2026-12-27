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
  rotation_count INTEGER NOT NULL DEFAULT 0 CHECK (rotation_count BETWEEN 0 AND 10000)
);
CREATE INDEX mcp_oauth_grants_owner ON mcp_oauth_grants(owner_ref, issued_at);
CREATE TABLE mcp_oauth_refresh_tokens (
  digest TEXT PRIMARY KEY NOT NULL CHECK (length(digest) = 64),
  grant_id TEXT NOT NULL REFERENCES mcp_oauth_grants(id),
  issued_at TEXT NOT NULL,
  consumed_at TEXT,
  exchange_marker TEXT
);
CREATE INDEX mcp_oauth_refresh_family ON mcp_oauth_refresh_tokens(grant_id);

-- Step 7.6. Customer identity foundation, guarded owner bindings and auth
-- exchange transactions (PLAN §3A, S03.02c, S03.02g, S13.01, S14.02a).
--
-- Local customer IDs are opaque and provider-independent. Contact fields
-- (phone, email) are strictly delivery/contact metadata and NEVER indexed or
-- queried for login resolution or account merging.

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'restricted', 'deleted')),
  terms_version TEXT,
  privacy_version TEXT,
  acknowledged_at TEXT,
  min_revocation_epoch INTEGER NOT NULL DEFAULT 0 CHECK (min_revocation_epoch >= 0),
  contact_phone TEXT,
  contact_email TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Verified identity mappings (HSK AI opaque subject and independently verified
-- Telegram subject). Active uniqueness is enforced in BOTH directions while
-- retaining revoked and deleted fences separately.
CREATE TABLE customer_identities (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL CHECK (kind IN ('hsk_ai_issuer', 'verified_telegram')),
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'revoked', 'deleted')),
  min_revocation_epoch INTEGER NOT NULL DEFAULT 0 CHECK (min_revocation_epoch >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TEXT
);

CREATE UNIQUE INDEX idx_customer_identities_active_subject
  ON customer_identities (kind, subject)
  WHERE status = 'active';

CREATE UNIQUE INDEX idx_customer_identities_active_owner
  ON customer_identities (customer_id, kind)
  WHERE status = 'active';

CREATE INDEX idx_customer_identities_lookup
  ON customer_identities (kind, subject, status);

CREATE INDEX idx_customer_identities_customer
  ON customer_identities (customer_id, status);

-- Single-use server-side sign-in transactions bound to the initiating browser,
-- PKCE S256 verifier, nonce, pinned issuer, purpose and allowlisted return path.
CREATE TABLE customer_auth_transactions (
  state TEXT PRIMARY KEY,
  browser_token_digest TEXT NOT NULL,
  nonce TEXT NOT NULL,
  pkce_challenge TEXT NOT NULL,
  pkce_verifier TEXT NOT NULL,
  issuer TEXT NOT NULL,
  client_id TEXT NOT NULL,
  callback_uri TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose = 'shop_customer_signin'),
  method_hint TEXT CHECK (method_hint IN ('google', 'telegram') OR method_hint IS NULL),
  return_path TEXT NOT NULL,
  draft_handle TEXT,
  expected_customer_id TEXT,
  acknowledgements_accepted INTEGER NOT NULL DEFAULT 0 CHECK (acknowledgements_accepted IN (0, 1)),
  terms_version TEXT,
  privacy_version TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

CREATE INDEX idx_customer_auth_transactions_expires
  ON customer_auth_transactions (expires_at);

-- Step 7.7. Issuer-outage pending linkage and revision reconciliation state
-- (PLAN §3A, S03.02f, S03.02g, S14.03a).

CREATE TABLE customer_pending_links (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  verified_telegram_sub TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'verified', 'conflict', 'revoked')),
  binding_revision INTEGER NOT NULL DEFAULT 1 CHECK (binding_revision >= 1),
  proof_verified_at TEXT NOT NULL,
  proof_expires_at TEXT NOT NULL,
  issuer_sub TEXT,
  last_error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_customer_pending_links_pending_tg
  ON customer_pending_links (verified_telegram_sub)
  WHERE state = 'pending';

CREATE INDEX idx_customer_pending_links_customer
  ON customer_pending_links (customer_id, state, binding_revision);

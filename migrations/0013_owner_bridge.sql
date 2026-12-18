-- Step 4.5. Owner bridge for the single admin panel (owner decision
-- 2026-12-18: one admin panel for HSK AI and the Shop, switched by a
-- toggle). The parent Admin PWA signs a short-lived owner assertion with a
-- key used only for this bridge; the Shop verifies it with the public key
-- and issues its own short-lived, revocable owner credential. No parent
-- secret, token, database or Worker is shared.

-- The parent admin subject an operator answers to. Set by the owner with
-- operator:grant --parent-subject. One operator per subject.
ALTER TABLE operators ADD COLUMN parent_subject TEXT
  CHECK (parent_subject IS NULL OR (length(parent_subject) BETWEEN 1 AND 128 AND parent_subject NOT GLOB '*[^A-Za-z0-9:._-]*'));
CREATE UNIQUE INDEX operators_parent_subject ON operators (parent_subject) WHERE parent_subject IS NOT NULL;

-- How a credential was obtained. 'direct' for every existing kind; 'bridge'
-- only for owner credentials issued from a verified parent assertion. A
-- bridge credential is accepted only as a Bearer token from the parent admin
-- origin; a direct owner credential only as the Shop session cookie.
ALTER TABLE auth_credentials ADD COLUMN via TEXT NOT NULL DEFAULT 'direct'
  CHECK (via IN ('direct', 'bridge') AND (via = 'direct' OR principal_kind = 'owner'));

-- Each assertion is used once: its id is recorded until it expires.
CREATE TABLE bridge_assertions (
  jti TEXT PRIMARY KEY NOT NULL CHECK (length(jti) BETWEEN 16 AND 64 AND jti NOT GLOB '*[^A-Za-z0-9_-]*'),
  operator_id TEXT NOT NULL REFERENCES operators (id),
  expires_at TEXT NOT NULL,
  used_at TEXT NOT NULL
);
CREATE TRIGGER bridge_assertions_no_update BEFORE UPDATE ON bridge_assertions
BEGIN
  SELECT RAISE(ABORT, 'bridge_assertions is append-only');
END;

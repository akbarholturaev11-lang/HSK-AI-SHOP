-- Step 2.5. First additive migration: operation uniqueness for guarded writes
-- (PLAN S13.01a, L445-451, L567-579). One row per winning operation.
-- Losing or rejected operations write nothing. Revisions are integers; money,
-- when it arrives, uses integer minor units in its own migration.
CREATE TABLE operation_journal (
  operation_key TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
  result_revision INTEGER NOT NULL CHECK (result_revision = expected_revision + 1),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX operation_journal_resource ON operation_journal (resource_type, resource_id);

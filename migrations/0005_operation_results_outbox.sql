-- Step 3.4. Stored operation results and the transactional outbox
-- (PLAN S13.01a; spec data-api-recovery "Deterministic backend").
-- Both are written only by the batch of a winning guarded write: a losing,
-- refused or failed operation leaves no result, no audit row and no event.

-- The result returned to every retry of the same operation key. JSON built
-- by server code; never request text or file content.
ALTER TABLE operation_journal ADD COLUMN result TEXT CHECK (result IS NULL OR (json_valid(result) AND length(result) <= 4096));

-- One logical domain event per winning operation and event type. Delivery
-- to recipients and channels (dispatch, retry, reconciliation) is task 3.5.
CREATE TABLE outbox_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_key TEXT NOT NULL REFERENCES operation_journal (operation_key),
  event_type TEXT NOT NULL CHECK (event_type GLOB '[a-z]*.[a-z]*' AND length(event_type) <= 64),
  resource_type TEXT NOT NULL CHECK (length(resource_type) BETWEEN 1 AND 64),
  resource_id TEXT NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 64),
  payload TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload) AND length(payload) <= 1024),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (operation_key, event_type)
);

CREATE INDEX outbox_events_created ON outbox_events (created_at, id);

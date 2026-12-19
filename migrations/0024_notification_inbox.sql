-- Step 8.3. Authoritative website notification Inbox (C14.4) mapped from
-- committed outbox events, strictly independent of external Telegram / Web Push
-- delivery states (PLAN S04.01n, S05.03a, S05.03b).

CREATE TABLE customer_inbox_notifications (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'inb_*' AND length(id) BETWEEN 10 AND 64),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  outbox_event_id INTEGER REFERENCES outbox_events(id),
  -- Logical idempotency key per customer (e.g. operation_key + ':' + event_type)
  -- so one committed event always produces exactly one Inbox entry.
  event_key TEXT NOT NULL CHECK (length(event_key) BETWEEN 4 AND 160),
  event_type TEXT NOT NULL CHECK (event_type GLOB '[a-z]*.[a-z]*' AND length(event_type) <= 64),
  category TEXT NOT NULL CHECK (category IN ('orders', 'offers')),
  title_tj TEXT NOT NULL CHECK (length(title_tj) BETWEEN 1 AND 160),
  body_tj TEXT NOT NULL CHECK (length(body_tj) BETWEEN 1 AND 400),
  title_ru TEXT NOT NULL CHECK (length(title_ru) BETWEEN 1 AND 160),
  body_ru TEXT NOT NULL CHECK (length(body_ru) BETWEEN 1 AND 400),
  target_route TEXT NOT NULL CHECK (target_route GLOB '/*' AND length(target_route) BETWEEN 1 AND 200),
  target_resource_type TEXT NOT NULL CHECK (length(target_resource_type) BETWEEN 1 AND 64),
  target_resource_id TEXT NOT NULL CHECK (length(target_resource_id) BETWEEN 1 AND 64),
  -- Read state is updated ONLY by authorized customer Inbox actions, never by
  -- Telegram or Web Push delivery receipts or failures.
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (customer_id, event_key)
);

CREATE INDEX idx_customer_inbox_owner_created
  ON customer_inbox_notifications (customer_id, created_at DESC, id DESC);

CREATE INDEX idx_customer_inbox_owner_unread
  ON customer_inbox_notifications (customer_id)
  WHERE read_at IS NULL;

-- Step 3.5. Shared dispatch queue (PLAN S13.03/S13.03a; design.md §8
-- notification dispatch; spec telegram-notifications "Canonical
-- notification"). One delivery per event, recipient and channel. External
-- calls run outside any database batch; every state change is a
-- compare-and-set on revision and, while sending, on the claim token.
--
-- PENDING -> SENDING -> SENT
--                    -> PENDING (known retryable failure, bounded backoff)
--                    -> FAILED  (permanent failure or attempts used up)
--                    -> UNKNOWN (timeout, crash or unreadable answer)
-- UNKNOWN -> SENT or PENDING only on a verified reconciliation answer.
-- PENDING -> SUPPRESSED when the recipient is no longer eligible.

-- Fan-out bookkeeping: an event is planned once into its deliveries.
ALTER TABLE outbox_events ADD COLUMN planned_at TEXT;
CREATE INDEX outbox_events_unplanned ON outbox_events (id) WHERE planned_at IS NULL;

CREATE TABLE dispatch_deliveries (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'dl_*' AND length(id) BETWEEN 10 AND 64),
  event_id INTEGER NOT NULL REFERENCES outbox_events (id),
  recipient TEXT NOT NULL CHECK (length(recipient) BETWEEN 1 AND 160),
  channel TEXT NOT NULL CHECK (channel IN ('telegram', 'web', 'instagram')),
  -- Stable key sent to the provider as its idempotency key and used to look
  -- the delivery up during reconciliation.
  operation_key TEXT NOT NULL UNIQUE CHECK (length(operation_key) BETWEEN 16 AND 128),
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNKNOWN', 'SUPPRESSED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  claim_token TEXT,
  sending_since TEXT,
  provider_receipt_ref TEXT CHECK (provider_receipt_ref IS NULL OR length(provider_receipt_ref) <= 128),
  last_error_code TEXT CHECK (last_error_code IS NULL OR last_error_code GLOB '[a-z]*' AND length(last_error_code) <= 64),
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  UNIQUE (event_id, recipient, channel),
  CHECK ((state = 'SENDING') = (claim_token IS NOT NULL AND sending_since IS NOT NULL)),
  CHECK (state <> 'SENT' OR sent_at IS NOT NULL)
);

-- Due work and stuck sends are found through partial indexes, so a restart
-- reads only what is due, never the whole table or catalog.
CREATE INDEX dispatch_due ON dispatch_deliveries (next_attempt_at, id) WHERE state = 'PENDING';
CREATE INDEX dispatch_sending ON dispatch_deliveries (sending_since, id) WHERE state = 'SENDING';
CREATE INDEX dispatch_unknown ON dispatch_deliveries (updated_at, id) WHERE state = 'UNKNOWN';

-- Customer-owned rows take the same guarded write as every other fact
-- (revision + last operation key), and a support case keeps the shop's answer.
-- PLAN S04.01k (support), S04.01l (addresses), S04.01m (settings), S15.03a (deletion).
ALTER TABLE customer_addresses ADD COLUMN last_operation_key TEXT;

ALTER TABLE customer_settings ADD COLUMN id TEXT;
ALTER TABLE customer_settings ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1);
ALTER TABLE customer_settings ADD COLUMN last_operation_key TEXT;
UPDATE customer_settings SET id = customer_id;
CREATE UNIQUE INDEX idx_customer_settings_id ON customer_settings (id);

ALTER TABLE account_deletion_requests ADD COLUMN last_operation_key TEXT;

ALTER TABLE support_cases ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1);
ALTER TABLE support_cases ADD COLUMN last_operation_key TEXT;
ALTER TABLE support_cases ADD COLUMN reply TEXT CHECK (reply IS NULL OR length(reply) BETWEEN 2 AND 2000);
ALTER TABLE support_cases ADD COLUMN replied_at TEXT;
CREATE INDEX idx_support_cases_status_updated ON support_cases (status, updated_at DESC, id DESC);

-- C13 owned profile edits use the existing guarded revision and journal.
-- Keep historical addresses, existing revisions and order snapshots unchanged.
ALTER TABLE customer_addresses ADD COLUMN last_operation_key TEXT;

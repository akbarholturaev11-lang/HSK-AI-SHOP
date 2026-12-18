-- Step 3.8. Restore bookkeeping (PLAN S13.04a, S15.04a; data-api-recovery
-- spec "Restore and external effects").
--
-- recovery_runs: one row per restore into this database. While a run is
-- LOCKED, workers claim nothing new: no job claim, no new delivery send.
-- Reading, reconciling an uncertain effect and fencing stuck leases go on.
-- The owner can unlock only after every unknown external effect of the run
-- has been reconciled.
--
-- recovery_quarantine: one row per affected item found by the restore. An
-- OPEN row keeps that item out of use even after workers are unlocked:
--   missing_media / media_mismatch  evidence whose private object is gone or
--                                   no longer matches its hash
--   revoked_after_backup            a credential revoked after the backup
--                                   point; the restore keeps it revoked
--   credential_unverified           a live credential restored without
--                                   current revocation evidence
--   unknown_effect                  a job or delivery whose external effect
--                                   was in flight at the backup point
-- Rows are never deleted; resolving one records who, when and how.
CREATE TABLE recovery_runs (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rcv_*' AND length(id) BETWEEN 10 AND 64),
  fixture_sha256 TEXT NOT NULL CHECK (length(fixture_sha256) = 64),
  fixture_version INTEGER NOT NULL CHECK (fixture_version >= 1),
  backup_at TEXT NOT NULL,
  restored_at TEXT NOT NULL,
  restored_by TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('LOCKED', 'UNLOCKED')),
  unlocked_by TEXT,
  unlocked_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT,
  CHECK ((state = 'UNLOCKED') = (unlocked_at IS NOT NULL AND unlocked_by IS NOT NULL))
);
CREATE INDEX recovery_runs_locked ON recovery_runs (state) WHERE state = 'LOCKED';

CREATE TABLE recovery_quarantine (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'rq_*' AND length(id) BETWEEN 10 AND 64),
  run_id TEXT NOT NULL REFERENCES recovery_runs (id),
  kind TEXT NOT NULL CHECK (
    kind IN ('missing_media', 'media_mismatch', 'revoked_after_backup', 'credential_unverified', 'unknown_effect')
  ),
  ref_type TEXT NOT NULL CHECK (ref_type IN ('evidence', 'credential', 'job', 'delivery')),
  ref_id TEXT NOT NULL CHECK (length(ref_id) BETWEEN 1 AND 64),
  state TEXT NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'RESOLVED')),
  resolution TEXT CHECK (resolution IS NULL OR length(resolution) <= 64),
  resolved_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT,
  UNIQUE (run_id, kind, ref_type, ref_id),
  CHECK ((state = 'RESOLVED') = (resolution IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE INDEX recovery_quarantine_open ON recovery_quarantine (ref_type, ref_id) WHERE state = 'OPEN';

CREATE TRIGGER recovery_quarantine_no_delete BEFORE DELETE ON recovery_quarantine
BEGIN
  SELECT RAISE(ABORT, 'recovery_quarantine is append-only');
END;

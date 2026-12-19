-- Step 3.6. Durable agent and system jobs (PLAN S06.07a, S13.02b, data
-- dictionary 07 "agent_jobs"; lifecycle table 7 "Durable agent/system jobs").
--
-- One row per job. A runner (an agent, a service, or the owner taking over)
-- holds the job through a lease; every claim or takeover raises
-- lease_generation, and every holder write must match the generation, the
-- holder and, for automated runners, an unexpired lease, so a late runner
-- can never overwrite the work of the one that replaced it.
-- business_key is PLAN's agent_jobs.operation_key: the unique business
-- operation the job performs. The per-request idempotency key stays in
-- operation_journal.
CREATE TABLE agent_jobs (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB 'job_*' AND length(id) BETWEEN 10 AND 64),
  kind TEXT NOT NULL CHECK (length(kind) BETWEEN 3 AND 64),
  target_kind TEXT NOT NULL CHECK (length(target_kind) BETWEEN 1 AND 32),
  target_ref TEXT NOT NULL CHECK (length(target_ref) BETWEEN 1 AND 64),
  business_key TEXT NOT NULL UNIQUE CHECK (length(business_key) BETWEEN 8 AND 128),
  -- Which automated runner may claim it. The owner may take over any job.
  runner TEXT NOT NULL CHECK (runner IN ('agent', 'service')),
  agent_scope TEXT CHECK (agent_scope IS NULL OR length(agent_scope) BETWEEN 3 AND 64),
  -- 0 paid obligation or urgent exception, 1 new order or quote, 2 price or
  -- availability check, 3 intake, 4 marketing or analysis (S06.07a).
  priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 4),
  state TEXT NOT NULL CHECK (state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
  not_before TEXT,
  lease_owner_kind TEXT CHECK (lease_owner_kind IS NULL OR lease_owner_kind IN ('owner', 'agent', 'service')),
  lease_owner_ref TEXT CHECK (lease_owner_ref IS NULL OR length(lease_owner_ref) BETWEEN 1 AND 128),
  lease_generation INTEGER NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_until TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  checkpoint TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(checkpoint) AND length(checkpoint) <= 16384),
  checkpoint_seq INTEGER NOT NULL DEFAULT 0 CHECK (checkpoint_seq >= 0),
  next_action TEXT CHECK (next_action IS NULL OR length(next_action) BETWEEN 1 AND 64),
  result_ref TEXT CHECK (result_ref IS NULL OR length(result_ref) BETWEEN 1 AND 128),
  blocker_code TEXT CHECK (blocker_code IS NULL OR length(blocker_code) BETWEEN 1 AND 64),
  -- State of the job's one external effect, if it has one. PENDING and
  -- UNKNOWN must be reconciled before a retry, completion or cancel.
  external_effect_state TEXT NOT NULL DEFAULT 'NONE' CHECK (external_effect_state IN ('NONE', 'PENDING', 'UNKNOWN', 'DONE')),
  created_by TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  last_operation_key TEXT NOT NULL,
  CHECK ((runner = 'agent') = (agent_scope IS NOT NULL)),
  -- A running job always has a holder; an automated holder always has an
  -- expiry. The owner's takeover holds until handback. Nothing else holds.
  CHECK (
    (state = 'RUNNING' AND lease_owner_kind IS NOT NULL AND lease_owner_ref IS NOT NULL
      AND (lease_owner_kind = 'owner' OR lease_until IS NOT NULL))
    OR (state <> 'RUNNING' AND lease_owner_kind IS NULL AND lease_owner_ref IS NULL AND lease_until IS NULL)
  ),
  CHECK (state <> 'RETRY_WAIT' OR not_before IS NOT NULL),
  CHECK (state <> 'BLOCKED' OR blocker_code IS NOT NULL)
);

-- One live job per business target.
CREATE UNIQUE INDEX agent_jobs_active_target ON agent_jobs (kind, target_kind, target_ref)
  WHERE state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED');
-- Claim reads only eligible rows; lease expiry reads only running rows.
CREATE INDEX agent_jobs_ready ON agent_jobs (runner, priority, created_at)
  WHERE state IN ('QUEUED', 'RETRY_WAIT');
CREATE INDEX agent_jobs_leases ON agent_jobs (lease_until)
  WHERE state = 'RUNNING' AND lease_owner_kind <> 'owner';

-- Partial facts and evidence saved under the job, append-only. Each
-- checkpoint adds a version; the current value of a name is its highest
-- seq. basis tells unverified inputs from verified work and actual external
-- effects. policy_basis records the policy revisions a value was computed
-- from, so a policy change flags only uncommitted values for recalculation.
-- A committed value is final: no later version is accepted.
CREATE TABLE job_outputs (
  job_id TEXT NOT NULL REFERENCES agent_jobs (id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  value TEXT NOT NULL CHECK (json_valid(value) AND length(value) <= 4096),
  basis TEXT NOT NULL CHECK (basis IN ('unverified', 'verified', 'effect')),
  policy_basis TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(policy_basis) AND length(policy_basis) <= 512),
  committed INTEGER NOT NULL DEFAULT 0 CHECK (committed IN (0, 1)),
  evidence_id TEXT REFERENCES evidence_objects (id),
  actor TEXT NOT NULL CHECK (length(actor) BETWEEN 1 AND 160),
  created_at TEXT NOT NULL,
  PRIMARY KEY (job_id, name, seq)
);

CREATE TRIGGER job_outputs_no_update BEFORE UPDATE ON job_outputs
BEGIN
  SELECT RAISE(ABORT, 'job_outputs is append-only');
END;

CREATE TRIGGER job_outputs_no_delete BEFORE DELETE ON job_outputs
BEGIN
  SELECT RAISE(ABORT, 'job_outputs is append-only');
END;

// Step 3.6. Durable agent and system jobs (PLAN S06.07a, S13.02b; lifecycle
// table 7 "Durable agent/system jobs"; data dictionary 07 "agent_jobs").
//
// One job row carries the whole task: its lease, its checkpoint and, in
// job_outputs, every partial fact and evidence link saved along the way.
//   - An agent or service claims the next eligible job. Paid obligations go
//     first; other work ages up one class per JOB_DEFAULTS.agingSeconds but
//     never above class 1, so it always progresses without overtaking paid
//     work (S06.07a priority and fairness).
//   - Every claim or owner takeover raises lease_generation. A holder write
//     must match the generation and the holder, and an automated holder's
//     lease must still be unexpired, all inside the guarded write. A late
//     runner is therefore refused even if it never noticed it was replaced.
//   - The owner can take over at any point, sees the saved checkpoint and
//     outputs, finishes by hand or hands back; the same job then resumes.
//   - An external effect that was PENDING when a holder left becomes
//     UNKNOWN, and a job with an unresolved effect cannot retry, complete or
//     be cancelled until someone reconciles it.
//   - Outputs record the policy revisions they were computed from. When a
//     policy changes, only uncommitted outputs computed from the old revision
//     need recalculation; committed outputs and evidence stay as they are.
// Every write goes through the operations layer with an operation key and an
// expected revision. Step 3.7 exposes the agent side through REST and MCP
// (adapters/jobs-commands.ts).
import { payloadHash } from "../auth/operator";
import { actorLabel, type Principal, type PrincipalKind } from "../auth/policy";
import { journalEntry, type Condition, type DependentInsert, type GuardedResult, type SqlValue } from "../db";
import { runCreate, runUpdate, type Detail } from "../operations";
import { backoffMs } from "../outbox/dispatch";
import { quarantinedSql, WORKERS_LOCKED_SQL } from "../recovery/gates";

export const JOB_STATES = ["QUEUED", "RUNNING", "RETRY_WAIT", "BLOCKED", "SUCCEEDED", "FAILED", "CANCELLED"] as const;
export type JobState = (typeof JOB_STATES)[number];
const LIVE_STATES: readonly JobState[] = ["QUEUED", "RUNNING", "RETRY_WAIT", "BLOCKED"];

// Lower number runs first (S06.07a).
export const PRIORITY = {
  paid_obligation: 0,
  new_order: 1,
  price_check: 2,
  intake: 3,
  marketing: 4,
} as const;
export type PriorityClass = keyof typeof PRIORITY;

export const EFFECT_STATES = ["NONE", "PENDING", "UNKNOWN", "DONE"] as const;
export type EffectState = (typeof EFFECT_STATES)[number];
// How a job's one external effect may move inside a checkpoint.
const EFFECT_MOVES: Record<EffectState, readonly EffectState[]> = {
  NONE: ["NONE", "PENDING"],
  PENDING: ["PENDING", "DONE", "UNKNOWN", "NONE"],
  UNKNOWN: ["UNKNOWN", "DONE", "NONE"],
  DONE: ["DONE"],
};
const settled = (e: EffectState) => e === "NONE" || e === "DONE";

// Defaults decided 2026-12-18 and recorded in the register; PLAN leaves the
// exact lease, backoff and fairness settings open.
export const JOB_DEFAULTS = {
  leaseSeconds: 600,
  maxLeaseSeconds: 3600,
  agingSeconds: 600,
  maxAttempts: 5,
  claimCandidates: 3,
  expireBatch: 25,
  maxOutputs: 32,
  checkpointBytes: 16384,
  outputBytes: 4096,
} as const;

const KIND = /^[a-z][a-z0-9_.]{2,63}$/;
const REF = /^[A-Za-z0-9_-]{1,64}$/;
const NAME = /^[a-z][a-z0-9_]{0,63}$/;
const BUSINESS_KEY = /^[A-Za-z0-9_.:-]{8,128}$/;
const RESULT_REF = /^[A-Za-z0-9_.:-]{1,128}$/;
const EVIDENCE_ID = /^ev_[A-Za-z0-9_-]{7,61}$/;
const SYSTEM_ACTOR = "service:jobs";

export interface JobRow {
  id: string;
  kind: string;
  target_kind: string;
  target_ref: string;
  business_key: string;
  runner: "agent" | "service";
  agent_scope: string | null;
  priority: number;
  state: JobState;
  not_before: string | null;
  lease_owner_kind: PrincipalKind | null;
  lease_owner_ref: string | null;
  lease_generation: number;
  lease_until: string | null;
  attempts: number;
  max_attempts: number;
  checkpoint: string;
  checkpoint_seq: number;
  next_action: string | null;
  result_ref: string | null;
  blocker_code: string | null;
  external_effect_state: EffectState;
  created_by: string;
  created_at: string;
  updated_at: string;
  revision: number;
}

// What a caller gets back, and what a retry of the same key gets again.
export interface JobView {
  id: string;
  state: JobState;
  priority: number;
  revision: number;
  lease_generation: number;
  lease_owner: string | null;
  lease_until: string | null;
  attempts: number;
  checkpoint_seq: number;
  not_before: string | null;
  blocker_code: string | null;
  external_effect_state: EffectState;
}

export type JobDenial =
  | "not_found"
  | "forbidden"
  | "invalid_request"
  | "invalid_state"
  | "fenced"
  | "lease_expired"
  | "conflict"
  | "revoked"
  | "paused"
  | "key_reused"
  | "effect_unresolved"
  | "stale_policy"
  | "output_committed"
  | "duplicate"
  | "none_available";

export type JobResult =
  | { outcome: "applied" | "replayed"; job: JobView }
  | { outcome: JobDenial; jobId?: string };

export type PolicyRevisions = Readonly<Record<string, number>>;

const iso = (d: Date) => d.toISOString();
const later = (d: Date, ms: number) => new Date(d.getTime() + ms).toISOString();

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const newJobId = () => `job_${base64url(crypto.getRandomValues(new Uint8Array(16)))}`;

function view(row: JobRow): JobView {
  return {
    id: row.id,
    state: row.state,
    priority: row.priority,
    revision: row.revision,
    lease_generation: row.lease_generation,
    lease_owner: row.lease_owner_kind === null ? null : `${row.lease_owner_kind}:${row.lease_owner_ref ?? ""}`,
    lease_until: row.lease_until,
    attempts: row.attempts,
    checkpoint_seq: row.checkpoint_seq,
    not_before: row.not_before,
    blocker_code: row.blocker_code,
    external_effect_state: row.external_effect_state,
  };
}

const deny = (outcome: JobDenial, jobId?: string): JobResult => (jobId === undefined ? { outcome } : { outcome, jobId });

// Step 3.7. Who may see a job through the API: the owner sees all; a service
// sees service jobs; an agent sees agent jobs in one of its scopes, plus any
// job it holds right now. Everyone else gets not_found, so a job outside the
// caller's scope cannot be discovered by id.
export function visibleTo(row: JobRow, principal: Principal): boolean {
  if (principal.kind === "owner") return true;
  if (row.lease_owner_kind === principal.kind && row.lease_owner_ref === principal.ref) return true;
  if (principal.kind === "service") return row.runner === "service";
  if (principal.kind === "agent") {
    return row.runner === "agent" && row.agent_scope !== null && principal.scopes.includes(row.agent_scope);
  }
  return false;
}

export async function loadJob(db: D1Database, id: string): Promise<JobRow | null> {
  if (!/^job_[A-Za-z0-9_-]{6,60}$/.test(id)) return null;
  return db.prepare("SELECT * FROM agent_jobs WHERE id = ?").bind(id).first<JobRow>();
}

// An agent or service write stops while automation is paused; the job
// itself, its checkpoint and its lease stay as they are (S06.07a).
const pauseFor = (p: Principal) => (p.kind === "agent" || p.kind === "service" ? ["automation"] : []);

// A retry of an operation key returns its first result; the same key with
// anything changed is refused. Checked before any state rule, so a retry
// after success replays instead of tripping over the new state.
async function replay(
  db: D1Database,
  key: string,
  actor: string,
  action: string,
  hash: string,
  jobId: string | null,
): Promise<JobResult | null> {
  const row = await journalEntry(db, key);
  if (row === null) return null;
  const same =
    row.actor === actor &&
    row.action === action &&
    row.payload_hash === hash &&
    row.resource_type === "agent_jobs" &&
    (jobId === null || row.resource_id === jobId);
  if (!same || row.result === null) return deny("key_reused");
  return { outcome: "replayed", job: JSON.parse(row.result) as JobView };
}

interface Commit {
  action: string;
  key: string;
  hash: string;
  actor: string;
  credentialId: string | null;
  pauses: readonly string[];
  row: JobRow;
  expectedRevision: number;
  set: Partial<Record<keyof JobRow, SqlValue>>;
  conditions?: readonly Condition[];
  rows?: readonly DependentInsert[];
  audit?: Detail;
  now: Date;
}

async function commit(db: D1Database, c: Commit): Promise<{ result: GuardedResult; next: JobRow }> {
  const set = { ...c.set, updated_at: iso(c.now) };
  const next = { ...c.row, ...set, revision: c.expectedRevision + 1 } as JobRow;
  const result = await runUpdate(db, {
    table: "agent_jobs",
    id: c.row.id,
    expectedRevision: c.expectedRevision,
    operation: { key: c.key, actor: c.actor, action: c.action, payloadHash: c.hash },
    credentialId: c.credentialId,
    pauseScopes: c.pauses,
    set,
    ...(c.conditions ? { conditions: c.conditions } : {}),
    resourceType: "job",
    ...(c.audit ? { audit: c.audit } : {}),
    ...(c.rows ? { rows: c.rows } : {}),
    result: view(next),
  });
  return { result, next };
}

function fromGuard(result: GuardedResult, next: JobRow): JobResult {
  switch (result.outcome) {
    case "applied":
      return { outcome: "applied", job: view(next) };
    case "replayed":
      return result.result === undefined ? deny("key_reused") : { outcome: "replayed", job: JSON.parse(result.result) as JobView };
    case "step_up_required":
      return deny("forbidden");
    default:
      return deny(result.outcome);
  }
}

// ------------------------------------------------------------------ create

export interface CreateInput {
  key: string;
  kind: string;
  targetKind: string;
  targetRef: string;
  businessKey: string;
  runner: "agent" | "service";
  agentScope?: string;
  priority: PriorityClass;
  // A dependent task takes the priority of the obligation it serves when
  // that is higher (S06.07a: source checks inherit obligation priority).
  inheritPriority?: number;
  maxAttempts?: number;
  // Allowed only for internal Worker cron service turns with no caller credential.
  systemNoCredential?: boolean;
  now?: Date;
}

const ACTIVE_TARGET_CONFLICT = /UNIQUE constraint failed: agent_jobs\.(business_key|kind, agent_jobs\.target_kind, agent_jobs\.target_ref)/;

async function existingJob(db: D1Database, input: CreateInput): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT id FROM agent_jobs WHERE business_key = ?
       OR (kind = ? AND target_kind = ? AND target_ref = ? AND state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED')) LIMIT 1`,
    )
    .bind(input.businessKey, input.kind, input.targetKind, input.targetRef)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export async function createJob(db: D1Database, principal: Principal, input: CreateInput): Promise<JobResult> {
  const now = input.now ?? new Date();
  const actor = actorLabel(principal);
  const body = {
    kind: input.kind,
    target_kind: input.targetKind,
    target_ref: input.targetRef,
    business_key: input.businessKey,
    runner: input.runner,
    agent_scope: input.agentScope ?? null,
    priority: input.priority,
    inherit_priority: input.inheritPriority ?? null,
    max_attempts: input.maxAttempts ?? JOB_DEFAULTS.maxAttempts,
  };
  const hash = await payloadHash("job.create", input.businessKey, body);
  const prior = await journalEntry(db, input.key);
  if (prior !== null) {
    const same = prior.actor === actor && prior.action === "job.create" && prior.payload_hash === hash && prior.resource_type === "agent_jobs";
    if (!same || prior.result === null) return deny("key_reused");
    return { outcome: "replayed", job: JSON.parse(prior.result) as JobView };
  }

  if (
    !KIND.test(input.kind) ||
    !KIND.test(input.targetKind) ||
    !REF.test(input.targetRef) ||
    !BUSINESS_KEY.test(input.businessKey) ||
    !Object.hasOwn(PRIORITY, input.priority) ||
    !Number.isSafeInteger(body.max_attempts) ||
    body.max_attempts < 1 ||
    body.max_attempts > 20
  ) {
    return deny("invalid_request");
  }
  if ((input.runner === "agent") !== (input.agentScope !== undefined)) return deny("invalid_request");
  if (input.agentScope !== undefined && !KIND.test(input.agentScope)) return deny("invalid_request");
  if (input.inheritPriority !== undefined && !(Number.isSafeInteger(input.inheritPriority) && input.inheritPriority >= 0 && input.inheritPriority <= 4)) {
    return deny("invalid_request");
  }
  // An agent creates only work it may run itself; owners and services any.
  if (principal.kind === "customer") return deny("forbidden");
  if (principal.kind === "agent" && !(input.runner === "agent" && principal.scopes.includes(input.agentScope ?? ""))) {
    return deny("forbidden");
  }
  const existing = await existingJob(db, input);
  if (existing !== null) return deny("duplicate", existing);

  const priority = Math.min(PRIORITY[input.priority], input.inheritPriority ?? 4);
  const id = newJobId();
  const row: JobRow = {
    id,
    kind: input.kind,
    target_kind: input.targetKind,
    target_ref: input.targetRef,
    business_key: input.businessKey,
    runner: input.runner,
    agent_scope: input.agentScope ?? null,
    priority,
    state: "QUEUED",
    not_before: null,
    lease_owner_kind: null,
    lease_owner_ref: null,
    lease_generation: 0,
    lease_until: null,
    attempts: 0,
    max_attempts: body.max_attempts,
    checkpoint: "{}",
    checkpoint_seq: 0,
    next_action: null,
    result_ref: null,
    blocker_code: null,
    external_effect_state: "NONE",
    created_by: actor,
    created_at: iso(now),
    updated_at: iso(now),
    revision: 1,
  };
  let result;
  const credentialId =
    input.systemNoCredential === true && principal.kind === "service"
      ? null
      : principal.credentialId;
  try {
    result = await runCreate(db, {
      table: "agent_jobs",
      id,
      operation: { key: input.key, actor, action: "job.create", payloadHash: hash },
      credentialId,
      pauseScopes: pauseFor(principal),
      values: {
        kind: row.kind,
        target_kind: row.target_kind,
        target_ref: row.target_ref,
        business_key: row.business_key,
        runner: row.runner,
        agent_scope: row.agent_scope,
        priority,
        state: "QUEUED",
        max_attempts: row.max_attempts,
        created_by: actor,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      resourceType: "job",
      audit: { kind: row.kind, priority },
      result: view(row),
    });
  } catch (err) {
    if (err instanceof Error && ACTIVE_TARGET_CONFLICT.test(`${err.message} ${String(err.cause ?? "")}`)) {
      const raced = await existingJob(db, input);
      if (raced !== null) return deny("duplicate", raced);
    }
    throw err;
  }
  switch (result.outcome) {
    case "applied":
      return { outcome: "applied", job: view(row) };
    case "replayed":
      return result.result === undefined ? deny("key_reused") : { outcome: "replayed", job: JSON.parse(result.result) as JobView };
    default:
      return deny(result.outcome);
  }
}

// ------------------------------------------------------------------ claim

export interface ClaimInput {
  key: string;
  // One named job instead of the next by priority.
  jobId?: string;
  leaseSeconds?: number;
  now?: Date;
}

function leaseMs(seconds: number | undefined): number | null {
  const s = seconds ?? JOB_DEFAULTS.leaseSeconds;
  return Number.isSafeInteger(s) && s >= 30 && s <= JOB_DEFAULTS.maxLeaseSeconds ? s * 1000 : null;
}

// Paid obligations (class 0) always first. Every other class rises one step
// per aging interval since the job was created, but stops at class 1.
const EFFECTIVE_PRIORITY =
  "CASE WHEN priority = 0 THEN 0 ELSE MAX(1, priority - CAST((julianday(?) - julianday(created_at)) * 86400.0 / ? AS INTEGER)) END";

export async function claimJob(db: D1Database, principal: Principal, input: ClaimInput): Promise<JobResult> {
  const now = input.now ?? new Date();
  const actor = actorLabel(principal);
  const hash = await payloadHash("job.claim", "-", { lease_seconds: input.leaseSeconds ?? null, ...(input.jobId === undefined ? {} : { job_id: input.jobId }) });
  const prior = await replay(db, input.key, actor, "job.claim", hash, null);
  if (prior !== null) return prior;
  if (principal.kind !== "agent" && principal.kind !== "service") return deny("forbidden");
  const ms = leaseMs(input.leaseSeconds);
  if (ms === null) return deny("invalid_request");
  const scopes = principal.kind === "agent" ? principal.scopes.filter((s) => KIND.test(s)) : [];
  if (principal.kind === "agent" && scopes.length === 0) return deny("none_available");

  const tried: string[] = [];
  for (let i = 0; i < JOB_DEFAULTS.claimCandidates; i++) {
    const params: SqlValue[] = [principal.kind, iso(now)];
    // Step 3.8: nothing is claimed while a restore keeps workers locked, and
    // a quarantined job is never claimed.
    let sql = `SELECT * FROM agent_jobs WHERE runner = ? AND state IN ('QUEUED', 'RETRY_WAIT')
      AND (state = 'QUEUED' OR not_before <= ?) AND NOT ${WORKERS_LOCKED_SQL} AND NOT ${quarantinedSql("job", "agent_jobs.id")}`;
    if (scopes.length > 0) {
      sql += ` AND agent_scope IN (${scopes.map(() => "?").join(", ")})`;
      params.push(...scopes);
    }
    if (input.jobId !== undefined) {
      sql += " AND id = ?";
      params.push(input.jobId);
    }
    if (principal.mcpOAuth) {
      // It ends with a new screenshot and not every remote host can take one, so
      // the screenshot comes first and the job is then claimed by its id.
      sql += input.jobId === undefined ? " AND kind NOT IN ('catalog.source_check', 'catalog.laklak_check')"
        : " AND (kind NOT IN ('catalog.source_check', 'catalog.laklak_check') OR EXISTS (SELECT 1 FROM evidence_objects e WHERE e.owner_kind = 'agent' AND e.owner_ref = ? AND e.created_at > agent_jobs.created_at))";
      if (input.jobId !== undefined) params.push(principal.ref);
    }
    if (tried.length > 0) {
      sql += ` AND id NOT IN (${tried.map(() => "?").join(", ")})`;
      params.push(...tried);
    }
    sql += ` ORDER BY ${EFFECTIVE_PRIORITY}, created_at, id LIMIT 1`;
    params.push(iso(now), JOB_DEFAULTS.agingSeconds);
    const row = await db.prepare(sql).bind(...params).first<JobRow>();
    // A named job that is held, blocked, waiting or finished is not free.
    if (row === null) return input.jobId === undefined ? deny("none_available") : deny("invalid_state", input.jobId);
    const generation = row.lease_generation + 1;
    const attempts = row.attempts + 1;
    const { result, next } = await commit(db, {
      action: "job.claim",
      key: input.key,
      hash,
      actor,
      credentialId: principal.credentialId,
      pauses: pauseFor(principal),
      row,
      expectedRevision: row.revision,
      set: {
        state: "RUNNING",
        lease_owner_kind: principal.kind,
        lease_owner_ref: principal.ref,
        lease_generation: generation,
        lease_until: later(now, ms),
        attempts,
        not_before: null,
      },
      audit: { generation, attempts },
      now,
    });
    // Another runner took this one between read and write: try the next.
    if (result.outcome === "conflict") {
      tried.push(row.id);
      continue;
    }
    return fromGuard(result, next);
  }
  return deny("none_available");
}

// ------------------------------------------------------------------ holder writes

export interface HolderInput {
  key: string;
  jobId: string;
  generation: number;
  expectedRevision: number;
  now?: Date;
}

function holderConditions(principal: Principal, generation: number, now: Date): Condition[] {
  const c: Condition[] = [
    { column: "state", op: "=", value: "RUNNING" },
    { column: "lease_owner_kind", op: "=", value: principal.kind },
    { column: "lease_owner_ref", op: "=", value: principal.ref },
    { column: "lease_generation", op: "=", value: generation },
  ];
  if (principal.kind !== "owner") c.push({ column: "lease_until", op: ">", value: iso(now) });
  return c;
}

// Why the caller no longer holds the job, if it does not.
function holderProblem(row: JobRow, principal: Principal, generation: number, now: Date): JobDenial | null {
  if (
    row.state !== "RUNNING" ||
    row.lease_generation !== generation ||
    row.lease_owner_kind !== principal.kind ||
    row.lease_owner_ref !== principal.ref
  ) {
    return "fenced";
  }
  if (principal.kind !== "owner" && (row.lease_until === null || row.lease_until <= iso(now))) return "lease_expired";
  return null;
}

async function holderStart(
  db: D1Database,
  principal: Principal,
  input: HolderInput,
  action: string,
  body: unknown,
): Promise<{ done: JobResult } | { row: JobRow; hash: string; actor: string; now: Date }> {
  const now = input.now ?? new Date();
  const actor = actorLabel(principal);
  const hash = await payloadHash(action, input.jobId, { generation: input.generation, expected_revision: input.expectedRevision, ...(body as object) });
  const prior = await replay(db, input.key, actor, action, hash, input.jobId);
  if (prior !== null) return { done: prior };
  if (!Number.isSafeInteger(input.generation) || !Number.isSafeInteger(input.expectedRevision)) {
    return { done: deny("invalid_request") };
  }
  const row = await loadJob(db, input.jobId);
  if (row === null) return { done: deny("not_found") };
  const problem = holderProblem(row, principal, input.generation, now);
  if (problem !== null) return { done: deny(problem, row.id) };
  if (row.revision !== input.expectedRevision) return { done: deny("conflict", row.id) };
  return { row, hash, actor, now };
}

async function holderCommit(
  db: D1Database,
  principal: Principal,
  input: HolderInput,
  start: { row: JobRow; hash: string; actor: string; now: Date },
  action: string,
  set: Commit["set"],
  extra: { rows?: readonly DependentInsert[]; audit?: Detail } = {},
): Promise<JobResult> {
  const { result, next } = await commit(db, {
    action,
    key: input.key,
    hash: start.hash,
    actor: start.actor,
    credentialId: principal.credentialId,
    pauses: pauseFor(principal),
    row: start.row,
    expectedRevision: input.expectedRevision,
    set,
    conditions: holderConditions(principal, input.generation, start.now),
    ...extra,
    now: start.now,
  });
  if (result.outcome !== "conflict") return fromGuard(result, next);
  // Lost the guard: say whether the lease moved on or only the revision did.
  const after = await loadJob(db, input.jobId);
  if (after === null) return deny("not_found");
  return deny(holderProblem(after, principal, input.generation, start.now) ?? "conflict", after.id);
}

export async function renewLease(
  db: D1Database,
  principal: Principal,
  input: HolderInput & { leaseSeconds?: number },
): Promise<JobResult> {
  const start = await holderStart(db, principal, input, "job.renew", { lease_seconds: input.leaseSeconds ?? null });
  if ("done" in start) return start.done;
  if (principal.kind === "owner") return deny("invalid_state", start.row.id);
  const ms = leaseMs(input.leaseSeconds);
  if (ms === null) return deny("invalid_request");
  return holderCommit(db, principal, input, start, "job.renew", { lease_until: later(start.now, ms) }, {
    audit: { generation: input.generation },
  });
}

export interface OutputInput {
  name: string;
  value: unknown;
  basis: "unverified" | "verified" | "effect";
  // Policy revisions this value was computed from, e.g. { pricing: 7 }.
  policy?: PolicyRevisions;
  // A bound or concluded value; final once saved.
  committed?: boolean;
  evidenceId?: string;
}

export interface CheckpointInput extends HolderInput {
  checkpoint: Record<string, unknown>;
  nextAction?: string;
  outputs?: readonly OutputInput[];
  effect?: EffectState;
  // Current policy revisions, read by the caller from settings (defaults to {}).
  policy?: PolicyRevisions;
}

function validPolicy(p: PolicyRevisions): boolean {
  const entries = Object.entries(p);
  return (
    entries.every(([k, v]) => NAME.test(k) && Number.isSafeInteger(v) && v >= 0) && JSON.stringify(p).length <= 512
  );
}

const policyMatches = (basis: PolicyRevisions, current: PolicyRevisions) =>
  Object.entries(basis).every(([k, v]) => current[k] === v);

export async function saveCheckpoint(db: D1Database, principal: Principal, input: CheckpointInput): Promise<JobResult> {
  const policy: PolicyRevisions = input.policy ?? {};
  const body = {
    checkpoint: input.checkpoint,
    next_action: input.nextAction ?? null,
    outputs: input.outputs ?? [],
    effect: input.effect ?? null,
    policy,
  };
  const start = await holderStart(db, principal, input, "job.checkpoint", body);
  if ("done" in start) return start.done;
  const { row, now } = start;

  const checkpoint = JSON.stringify(input.checkpoint);
  const outputs = input.outputs ?? [];
  if (
    input.checkpoint === null ||
    typeof input.checkpoint !== "object" ||
    Array.isArray(input.checkpoint) ||
    checkpoint.length > JOB_DEFAULTS.checkpointBytes ||
    (input.nextAction !== undefined && !KIND.test(input.nextAction)) ||
    outputs.length > JOB_DEFAULTS.maxOutputs ||
    new Set(outputs.map((o) => o.name)).size !== outputs.length ||
    !validPolicy(policy) ||
    (input.effect !== undefined && !(EFFECT_STATES as readonly string[]).includes(input.effect))
  ) {
    return deny("invalid_request", row.id);
  }
  for (const o of outputs) {
    const value = o.value === undefined ? undefined : JSON.stringify(o.value);
    if (
      !NAME.test(o.name) ||
      value === undefined ||
      value.length > JOB_DEFAULTS.outputBytes ||
      !["unverified", "verified", "effect"].includes(o.basis) ||
      (o.policy !== undefined && !validPolicy(o.policy)) ||
      (o.evidenceId !== undefined && !EVIDENCE_ID.test(o.evidenceId))
    ) {
      return deny("invalid_request", row.id);
    }
    // A value computed from an old policy revision is refused; recalculate.
    if (o.policy !== undefined && !policyMatches(o.policy, policy)) return deny("stale_policy", row.id);
  }
  const effect = input.effect ?? row.external_effect_state;
  if (!EFFECT_MOVES[row.external_effect_state].includes(effect)) return deny("invalid_request", row.id);

  if (outputs.length > 0) {
    const names = outputs.map((o) => o.name);
    const committed = await db
      .prepare(
        `SELECT 1 AS c FROM job_outputs WHERE job_id = ? AND committed = 1 AND name IN (${names.map(() => "?").join(", ")}) LIMIT 1`,
      )
      .bind(row.id, ...names)
      .first();
    if (committed !== null) return deny("output_committed", row.id);
    const evidence = [...new Set(outputs.flatMap((o) => (o.evidenceId === undefined ? [] : [o.evidenceId])))];
    if (evidence.length > 0) {
      const found = await db
        .prepare(`SELECT id, owner_kind, owner_ref FROM evidence_objects WHERE custom_reference_intent_key IS NULL AND id IN (${evidence.map(() => "?").join(", ")})`)
        .bind(...evidence)
        .all<{ id: string; owner_kind: string; owner_ref: string }>();
      const rows = found.results;
      if (rows.length !== evidence.length) return deny("invalid_request", row.id);
      // Only the owner may link evidence someone else uploaded. What an
      // earlier holder already linked to this job stays usable on it.
      const foreign = rows.filter((e) => e.owner_kind !== principal.kind || e.owner_ref !== principal.ref).map((e) => e.id);
      if (principal.kind !== "owner" && foreign.length > 0) {
        const linked = await db
          .prepare(`SELECT COUNT(DISTINCT evidence_id) AS n FROM job_outputs WHERE job_id = ? AND evidence_id IN (${foreign.map(() => "?").join(", ")})`)
          .bind(row.id, ...foreign)
          .first<{ n: number }>();
        if (linked?.n !== foreign.length) return deny("forbidden", row.id);
      }
    }
  }

  const seq = row.checkpoint_seq + 1;
  const rows: DependentInsert[] = outputs.map((o) => ({
    table: "job_outputs",
    values: {
      job_id: row.id,
      name: o.name,
      seq,
      value: JSON.stringify(o.value),
      basis: o.basis,
      policy_basis: JSON.stringify(o.policy ?? {}),
      committed: o.committed ? 1 : 0,
      evidence_id: o.evidenceId ?? null,
      actor: start.actor,
      created_at: iso(now),
    },
  }));
  return holderCommit(
    db,
    principal,
    input,
    start,
    "job.checkpoint",
    {
      checkpoint,
      checkpoint_seq: seq,
      next_action: input.nextAction ?? row.next_action,
      external_effect_state: effect,
    },
    { rows, audit: { seq, outputs: outputs.length, effect: effect.toLowerCase() } },
  );
}

// Where a job goes when its holder lets go: back to the queue, or held if
// its external effect may have happened. A PENDING effect becomes UNKNOWN.
function letGo(row: JobRow): Commit["set"] {
  const effect: EffectState = row.external_effect_state === "PENDING" ? "UNKNOWN" : row.external_effect_state;
  const clear = { lease_owner_kind: null, lease_owner_ref: null, lease_until: null, not_before: null };
  return settled(effect)
    ? { ...clear, state: "QUEUED", blocker_code: null, external_effect_state: effect }
    : { ...clear, state: "BLOCKED", blocker_code: "effect_uncertain", external_effect_state: effect };
}

// An agent or service lets go of a job it holds (S06.07a fallback).
export async function releaseJob(db: D1Database, principal: Principal, input: HolderInput): Promise<JobResult> {
  const start = await holderStart(db, principal, input, "job.release", {});
  if ("done" in start) return start.done;
  if (principal.kind === "owner") return deny("invalid_state", start.row.id);
  const set = letGo(start.row);
  return holderCommit(db, principal, input, start, "job.release", set, { audit: { to: String(set.state).toLowerCase() } });
}

// The owner hands the job back: saved work stays, an eligible runner may
// claim the same job again.
export async function handBack(db: D1Database, principal: Principal, input: HolderInput): Promise<JobResult> {
  const start = await holderStart(db, principal, input, "job.handback", {});
  if ("done" in start) return start.done;
  if (principal.kind !== "owner") return deny("forbidden", start.row.id);
  // A person looked at it: the runner gets its full number of attempts again.
  const set = { ...letGo(start.row), attempts: 0 };
  return holderCommit(db, principal, input, start, "job.handback", set, { audit: { to: String(set.state).toLowerCase() } });
}

const CODE = /^[a-z][a-z0-9_]{0,63}$/;
const clearLease = { lease_owner_kind: null, lease_owner_ref: null, lease_until: null };

// Safe retryable failure: only when no external effect is in doubt.
export async function retryLater(db: D1Database, principal: Principal, input: HolderInput & { code: string }): Promise<JobResult> {
  const start = await holderStart(db, principal, input, "job.retry", { code: input.code });
  if ("done" in start) return start.done;
  const { row, now } = start;
  if (principal.kind === "owner") return deny("invalid_state", row.id);
  if (!CODE.test(input.code)) return deny("invalid_request", row.id);
  if (!settled(row.external_effect_state)) return deny("effect_unresolved", row.id);
  const exhausted = row.attempts >= row.max_attempts;
  const set: Commit["set"] = exhausted
    ? { ...clearLease, state: "FAILED", blocker_code: input.code }
    : { ...clearLease, state: "RETRY_WAIT", blocker_code: input.code, not_before: later(now, backoffMs(row.attempts)) };
  return holderCommit(db, principal, input, start, "job.retry", set, {
    audit: { attempts: row.attempts, to: exhausted ? "failed" : "retry_wait" },
  });
}

// Missing evidence, approval or provider: hold with an actionable reason.
export async function blockJob(db: D1Database, principal: Principal, input: HolderInput & { code: string }): Promise<JobResult> {
  const start = await holderStart(db, principal, input, "job.block", { code: input.code });
  if ("done" in start) return start.done;
  if (!CODE.test(input.code)) return deny("invalid_request", start.row.id);
  const effect = start.row.external_effect_state === "PENDING" ? "UNKNOWN" : start.row.external_effect_state;
  return holderCommit(
    db,
    principal,
    input,
    start,
    "job.block",
    { ...clearLease, state: "BLOCKED", blocker_code: input.code, not_before: null, external_effect_state: effect },
    { audit: { blocker: input.code } },
  );
}

// Permanent verified failure, with no external effect left in doubt.
export async function failJob(db: D1Database, principal: Principal, input: HolderInput & { code: string }): Promise<JobResult> {
  const start = await holderStart(db, principal, input, "job.fail", { code: input.code });
  if ("done" in start) return start.done;
  if (!CODE.test(input.code)) return deny("invalid_request", start.row.id);
  if (!settled(start.row.external_effect_state)) return deny("effect_unresolved", start.row.id);
  return holderCommit(db, principal, input, start, "job.fail", { ...clearLease, state: "FAILED", blocker_code: input.code }, {
    audit: { code: input.code },
  });
}

export async function completeJob(
  db: D1Database,
  principal: Principal,
  input: HolderInput & { resultRef?: string; policy?: PolicyRevisions },
): Promise<JobResult> {
  const policy: PolicyRevisions = input.policy ?? {};
  const start = await holderStart(db, principal, input, "job.complete", { result_ref: input.resultRef ?? null, policy });
  if ("done" in start) return start.done;
  const { row } = start;
  if (row.kind === "catalog.laklak_check") {
    // Finishing the queue item must never stand in for a fresh observation.
    const observation = await db.prepare("SELECT id FROM offers WHERE id=? AND channel='laklak' AND observed_at>=? AND observed_at<=? AND expires_at>?")
      .bind(row.target_ref, row.created_at, iso(start.now), iso(start.now)).first();
    if (!observation || input.resultRef !== row.target_ref) return deny("invalid_state", row.id);
  }
  if ((input.resultRef !== undefined && !RESULT_REF.test(input.resultRef)) || !validPolicy(policy)) {
    return deny("invalid_request", row.id);
  }
  if (!settled(row.external_effect_state)) return deny("effect_unresolved", row.id);
  if ((await currentOutputs(db, row.id)).some((o) => needsRecalculation(o, policy))) return deny("stale_policy", row.id);
  return holderCommit(
    db,
    principal,
    input,
    start,
    "job.complete",
    { ...clearLease, state: "SUCCEEDED", blocker_code: null, result_ref: input.resultRef ?? row.result_ref },
    { audit: {} },
  );
}

// ------------------------------------------------------------------ owner and system

export interface TargetInput {
  key: string;
  jobId: string;
  expectedRevision: number;
  now?: Date;
}

async function targetStart(
  db: D1Database,
  principal: Principal | null,
  input: TargetInput,
  action: string,
): Promise<{ done: JobResult } | { row: JobRow; hash: string; actor: string; now: Date }> {
  const now = input.now ?? new Date();
  const actor = principal === null ? SYSTEM_ACTOR : actorLabel(principal);
  const hash = await payloadHash(action, input.jobId, { expected_revision: input.expectedRevision });
  const prior = await replay(db, input.key, actor, action, hash, input.jobId);
  if (prior !== null) return { done: prior };
  if (!Number.isSafeInteger(input.expectedRevision)) return { done: deny("invalid_request") };
  const row = await loadJob(db, input.jobId);
  if (row === null) return { done: deny("not_found") };
  if (row.revision !== input.expectedRevision) return { done: deny("conflict", row.id) };
  return { row, hash, actor, now };
}

// The owner takes the job at any point (S06.07a). Any automated holder is
// fenced by the new generation; the checkpoint and outputs stay.
export async function takeOver(db: D1Database, principal: Principal, input: TargetInput): Promise<JobResult> {
  const start = await targetStart(db, principal, input, "job.takeover");
  if ("done" in start) return start.done;
  const { row, now } = start;
  if (principal.kind !== "owner") return deny("forbidden", row.id);
  if (row.state === "SUCCEEDED" || row.state === "CANCELLED") return deny("invalid_state", row.id);
  const generation = row.lease_generation + 1;
  const { result, next } = await commit(db, {
    action: "job.takeover",
    key: input.key,
    hash: start.hash,
    actor: start.actor,
    credentialId: principal.credentialId,
    pauses: [],
    row,
    expectedRevision: input.expectedRevision,
    set: {
      state: "RUNNING",
      lease_owner_kind: "owner",
      lease_owner_ref: principal.ref,
      lease_generation: generation,
      lease_until: null,
      not_before: null,
    },
    audit: { generation, from: row.state.toLowerCase() },
    now,
  });
  return fromGuard(result, next);
}

// An authorized stop. The underlying order or customer obligation is not
// touched here; an effect in doubt must be reconciled first.
export async function cancelJob(db: D1Database, principal: Principal, input: TargetInput): Promise<JobResult> {
  const start = await targetStart(db, principal, input, "job.cancel");
  if ("done" in start) return start.done;
  const { row, now } = start;
  if (principal.kind !== "owner" && principal.kind !== "service") return deny("forbidden", row.id);
  if (!LIVE_STATES.includes(row.state)) return deny("invalid_state", row.id);
  if (!settled(row.external_effect_state)) return deny("effect_unresolved", row.id);
  const { result, next } = await commit(db, {
    action: "job.cancel",
    key: input.key,
    hash: start.hash,
    actor: start.actor,
    credentialId: principal.credentialId,
    pauses: pauseFor(principal),
    row,
    expectedRevision: input.expectedRevision,
    set: { ...clearLease, state: "CANCELLED", not_before: null },
    audit: { from: row.state.toLowerCase() },
    now,
  });
  return fromGuard(result, next);
}

// A verified resolution sends a blocked job back to the queue. An effect in
// doubt is reconciled first by a holder (usually the owner after takeover).
export async function unblockJob(db: D1Database, principal: Principal, input: TargetInput): Promise<JobResult> {
  const start = await targetStart(db, principal, input, "job.unblock");
  if ("done" in start) return start.done;
  const { row, now } = start;
  if (principal.kind === "customer") return deny("forbidden", row.id);
  if (principal.kind === "agent" && !(row.agent_scope !== null && principal.scopes.includes(row.agent_scope))) {
    return deny("forbidden", row.id);
  }
  if (row.state !== "BLOCKED") return deny("invalid_state", row.id);
  if (!settled(row.external_effect_state)) return deny("effect_unresolved", row.id);
  const { result, next } = await commit(db, {
    action: "job.unblock",
    key: input.key,
    hash: start.hash,
    actor: start.actor,
    credentialId: principal.credentialId,
    pauses: pauseFor(principal),
    row,
    expectedRevision: input.expectedRevision,
    set: { state: "QUEUED", blocker_code: null, attempts: 0 },
    audit: {},
    now,
  });
  return fromGuard(result, next);
}

// System sweep: an automated lease that ran out goes back to the queue, or
// is held when its effect may have happened. It runs during a pause too,
// because it only fences and preserves state. Bounded per run.
export async function expireLeases(db: D1Database, now: Date = new Date(), limit: number = JOB_DEFAULTS.expireBatch): Promise<number> {
  const due = await db
    .prepare(
      `SELECT * FROM agent_jobs WHERE state = 'RUNNING' AND lease_owner_kind <> 'owner' AND lease_until <= ?
       ORDER BY lease_until LIMIT ?`,
    )
    .bind(iso(now), limit)
    .all<JobRow>();
  let expired = 0;
  for (const row of due.results) {
    // Deterministic key: two sweeps of the same lease commit once.
    const key = `jobexp_${row.id.slice(4)}_g${String(row.lease_generation)}`;
    const hash = await payloadHash("job.expire", row.id, { generation: row.lease_generation });
    const set = letGo(row);
    const { result } = await commit(db, {
      action: "job.expire",
      key,
      hash,
      actor: SYSTEM_ACTOR,
      credentialId: null,
      pauses: [],
      row,
      expectedRevision: row.revision,
      set,
      conditions: [
        { column: "state", op: "=", value: "RUNNING" },
        { column: "lease_generation", op: "=", value: row.lease_generation },
        { column: "lease_until", op: "<=", value: iso(now) },
      ],
      audit: { generation: row.lease_generation, to: String(set.state).toLowerCase() },
      now,
    });
    if (result.outcome === "applied") expired++;
  }
  return expired;
}

// ------------------------------------------------------------------ read

export interface JobOutput {
  name: string;
  seq: number;
  value: unknown;
  basis: "unverified" | "verified" | "effect";
  policy: PolicyRevisions;
  committed: boolean;
  evidence_id: string | null;
}

interface OutputRow {
  name: string;
  seq: number;
  value: string;
  basis: JobOutput["basis"];
  policy_basis: string;
  committed: number;
  evidence_id: string | null;
}

export async function currentOutputs(db: D1Database, jobId: string): Promise<JobOutput[]> {
  const rows = await db
    .prepare(
      `SELECT name, seq, value, basis, policy_basis, committed, evidence_id FROM job_outputs o
       WHERE job_id = ? AND seq = (SELECT MAX(seq) FROM job_outputs i WHERE i.job_id = o.job_id AND i.name = o.name)
       ORDER BY name`,
    )
    .bind(jobId)
    .all<OutputRow>();
  return rows.results.map((r) => ({
    name: r.name,
    seq: r.seq,
    value: JSON.parse(r.value) as unknown,
    basis: r.basis,
    policy: JSON.parse(r.policy_basis) as PolicyRevisions,
    committed: r.committed === 1,
    evidence_id: r.evidence_id,
  }));
}

// Only an uncommitted value computed from an older policy revision needs
// recalculation; committed values and values with no policy basis never do.
export function needsRecalculation(output: JobOutput, current: PolicyRevisions): boolean {
  return !output.committed && !policyMatches(output.policy, current);
}

export type JobListView = "ready" | "open" | "mine" | "finished";
export type JobListItem = JobView & Pick<JobRow, "kind" | "target_kind" | "target_ref" | "next_action" | "created_at" | "updated_at">;
const LIST_PAGE = 50;

// What an agent may see (visibleTo), without checkpoints or outputs. A lease
// that ran out counts as ready: the next claim releases it first.
export async function listJobs(db: D1Database, principal: Principal, listView: JobListView, now: Date = new Date()): Promise<{ jobs: JobListItem[]; has_more: boolean }> {
  if (principal.kind !== "agent") return { jobs: [], has_more: false };
  const held = "(lease_owner_kind = 'agent' AND lease_owner_ref = ?)";
  const scopes = principal.scopes.filter((s) => KIND.test(s));
  const inScope = scopes.length === 0 ? "0" : `(runner = 'agent' AND agent_scope IN (${scopes.map(() => "?").join(", ")}))`;
  const at = iso(now);
  const [where, extra]: [string, string[]] = {
    ready: [`(state = 'QUEUED' OR (state = 'RETRY_WAIT' AND not_before <= ?) OR (state = 'RUNNING' AND lease_owner_kind <> 'owner'
      AND lease_until <= ? AND external_effect_state IN ('NONE', 'DONE')))`, [at, at]] as [string, string[]],
    open: ["state NOT IN ('SUCCEEDED', 'CANCELLED')", []] as [string, string[]],
    mine: [`state = 'RUNNING' AND ${held}`, [principal.ref]] as [string, string[]],
    finished: ["state IN ('SUCCEEDED', 'CANCELLED')", []] as [string, string[]],
  }[listView];
  const rows = await db
    .prepare(`SELECT * FROM agent_jobs WHERE (${held} OR ${inScope}) AND (${where}) AND NOT ${quarantinedSql("job", "agent_jobs.id")}
      ORDER BY ${listView === "finished" ? "updated_at DESC" : "priority, created_at"}, id LIMIT ${LIST_PAGE + 1}`)
    .bind(principal.ref, ...scopes, ...extra)
    .all<JobRow>();
  return {
    jobs: rows.results.slice(0, LIST_PAGE).map((row) => ({
      ...view(row), kind: row.kind, target_kind: row.target_kind, target_ref: row.target_ref, next_action: row.next_action,
      created_at: row.created_at, updated_at: row.updated_at,
    })),
    has_more: rows.results.length > LIST_PAGE,
  };
}

export interface JobDetail {
  job: JobView & { kind: string; target_kind: string; target_ref: string; checkpoint: unknown; next_action: string | null };
  outputs: JobOutput[];
  recalculate: string[];
}

export async function readJob(db: D1Database, jobId: string, policy: PolicyRevisions = {}): Promise<JobDetail | null> {
  const row = await loadJob(db, jobId);
  if (row === null) return null;
  const outputs = await currentOutputs(db, jobId);
  return {
    job: {
      ...view(row),
      kind: row.kind,
      target_kind: row.target_kind,
      target_ref: row.target_ref,
      checkpoint: JSON.parse(row.checkpoint) as unknown,
      next_action: row.next_action,
    },
    outputs,
    recalculate: outputs.filter((o) => needsRecalculation(o, policy)).map((o) => o.name),
  };
}

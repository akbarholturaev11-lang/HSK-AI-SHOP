// Step 3.7. One command layer for the agent job API (PLAN S13.02b). The REST
// routes (routes/jobs.ts) and the Remote MCP adapter (adapters/mcp.ts) both
// call runJobCommand, so the policy check, the request schema, the job
// module call and the error mapping are the same code on both. A write sent
// on REST and retried on MCP with the same operation key replays the first
// result instead of writing twice.
import {
  jobBlockRequestSchema,
  jobCheckpointRequestSchema,
  jobClaimRequestSchema,
  jobCompleteRequestSchema,
  jobFailRequestSchema,
  jobIdSchema,
  jobReadRequestSchema,
  jobReleaseRequestSchema,
  jobRenewRequestSchema,
  jobRetryRequestSchema,
  operationKeySchema,
  type ErrorCode,
  type JobBlockRequest,
  type JobCheckpointRequest,
  type JobClaimRequest,
  type JobCompleteRequest,
  type JobFailRequest,
  type JobRenewRequest,
  type JobRetryRequest,
} from "@hsk-ai-shop/shared";
import { authorize, type Principal } from "../auth/policy";
import { getCurrentFinanceSettings } from "../finance/capacity";
import {
  blockJob,
  claimJob,
  completeJob,
  failJob,
  loadJob,
  readJob,
  releaseJob,
  renewLease,
  retryLater,
  saveCheckpoint,
  visibleTo,
  type HolderInput,
  type JobDenial,
  type JobResult,
  type OutputInput,
  type PolicyRevisions,
} from "../jobs";

export const JOB_COMMANDS = [
  "job.read",
  "job.claim",
  "job.renew",
  "job.checkpoint",
  "job.release",
  "job.block",
  "job.retry",
  "job.fail",
  "job.complete",
] as const;
export type JobCommand = (typeof JOB_COMMANDS)[number];

export const JOB_COMMAND_SCHEMAS = {
  "job.read": jobReadRequestSchema,
  "job.claim": jobClaimRequestSchema,
  "job.renew": jobRenewRequestSchema,
  "job.checkpoint": jobCheckpointRequestSchema,
  "job.release": jobReleaseRequestSchema,
  "job.block": jobBlockRequestSchema,
  "job.retry": jobRetryRequestSchema,
  "job.fail": jobFailRequestSchema,
  "job.complete": jobCompleteRequestSchema,
} as const;

// Largest request a job command accepts: a full checkpoint plus the most
// outputs at their largest, with room for field names.
export const JOB_BODY_BYTES = 163_840;

export interface JobCommandInput {
  jobId?: string | undefined;
  operationKey?: string | undefined;
  body?: unknown;
  now?: Date;
}

export type JobCommandOutcome = { ok: true; body: unknown } | { ok: false; code: ErrorCode };

// Job module refusals as API error codes. none_available is not an error:
// claim answers { job: null }.
const DENIAL_CODE: Record<Exclude<JobDenial, "none_available">, ErrorCode> = {
  not_found: "not_found",
  forbidden: "forbidden",
  invalid_request: "invalid_request",
  invalid_state: "state_conflict",
  effect_unresolved: "state_conflict",
  output_committed: "state_conflict",
  duplicate: "state_conflict",
  fenced: "lease_lost",
  lease_expired: "lease_lost",
  conflict: "revision_conflict",
  revoked: "unauthorized",
  paused: "paused",
  key_reused: "operation_key_reused",
  stale_policy: "recalculation_required",
};

// One authoritative revision for preview/prepare/resume paths through REST and
// MCP. Only attach the price policy after the owner has reviewed a version.
async function currentPolicyRevisions(db: D1Database): Promise<PolicyRevisions> {
  const settings = await getCurrentFinanceSettings(db);
  return settings.version > 0 ? { pricing: settings.version } : {};
}

const fail = (code: ErrorCode): JobCommandOutcome => ({ ok: false, code });

function fromResult(result: JobResult): JobCommandOutcome {
  if (result.outcome === "applied" || result.outcome === "replayed") return { ok: true, body: { job: result.job } };
  if (result.outcome === "none_available") return { ok: true, body: { job: null } };
  return fail(DENIAL_CODE[result.outcome]);
}

// Fields the policy checks: the body names minus the lease and revision
// control fields, which the job module checks itself.
function policyFields(body: Record<string, unknown>): string[] {
  return Object.keys(body).filter((k) => k !== "generation" && k !== "expected_revision");
}

function outputs(list: JobCheckpointRequest["outputs"]): OutputInput[] | undefined {
  return list?.map((o) => {
    const out: OutputInput = { name: o.name, value: o.value, basis: o.basis };
    if (o.policy !== undefined) out.policy = o.policy;
    if (o.committed !== undefined) out.committed = o.committed;
    if (o.evidence_id !== undefined) out.evidenceId = o.evidence_id;
    return out;
  });
}

export async function runJobCommand(
  db: D1Database,
  principal: Principal,
  command: JobCommand,
  input: JobCommandInput,
): Promise<JobCommandOutcome> {
  const parsed = JOB_COMMAND_SCHEMAS[command].safeParse(input.body ?? {});
  if (!parsed.success) return fail("invalid_request");
  const body = parsed.data as Record<string, unknown>;
  const write = command !== "job.read";
  let key: string | undefined;
  if (write) {
    const k = operationKeySchema.safeParse(input.operationKey);
    if (!k.success) return fail("invalid_request");
    key = k.data;
  }
  const expected = typeof body.expected_revision === "number" ? body.expected_revision : undefined;
  const decision = authorize(principal, {
    action: command,
    resource: { type: "job" },
    fields: policyFields(body),
    ...(key === undefined ? {} : { operationKey: key }),
    ...(expected === undefined ? {} : { expectedRevision: expected }),
  });
  if (!decision.allow) return fail(decision.code);
  const now = input.now ?? new Date();

  if (command === "job.claim") {
    const b = body as JobClaimRequest;
    return fromResult(
      await claimJob(db, principal, { key: key as string, now, ...(b.lease_seconds === undefined ? {} : { leaseSeconds: b.lease_seconds }) }),
    );
  }

  // Every other command names one job. An id the caller may not see answers
  // not_found, the same as an id that does not exist.
  const id = jobIdSchema.safeParse(input.jobId);
  if (!id.success) return fail("not_found");
  const row = await loadJob(db, id.data);
  if (row === null || !visibleTo(row, principal)) return fail("not_found");

  if (command === "job.read") {
    const detail = await readJob(db, row.id, await currentPolicyRevisions(db));
    return detail === null ? fail("not_found") : { ok: true, body: detail };
  }

  const holder: HolderInput = {
    key: key as string,
    jobId: row.id,
    generation: body.generation as number,
    expectedRevision: expected as number,
    now,
  };
  switch (command) {
    case "job.renew": {
      const b = body as JobRenewRequest;
      return fromResult(await renewLease(db, principal, { ...holder, ...(b.lease_seconds === undefined ? {} : { leaseSeconds: b.lease_seconds }) }));
    }
    case "job.checkpoint": {
      const b = body as JobCheckpointRequest;
      const outs = outputs(b.outputs);
      return fromResult(
        await saveCheckpoint(db, principal, {
          ...holder,
          checkpoint: b.checkpoint,
          policy: await currentPolicyRevisions(db),
          ...(b.next_action === undefined ? {} : { nextAction: b.next_action }),
          ...(outs === undefined ? {} : { outputs: outs }),
          ...(b.effect === undefined ? {} : { effect: b.effect }),
        }),
      );
    }
    case "job.release":
      return fromResult(await releaseJob(db, principal, holder));
    case "job.block": {
      const b = body as JobBlockRequest;
      return fromResult(await blockJob(db, principal, { ...holder, code: b.code }));
    }
    case "job.retry": {
      const b = body as JobRetryRequest;
      return fromResult(await retryLater(db, principal, { ...holder, code: b.code }));
    }
    case "job.fail": {
      const b = body as JobFailRequest;
      return fromResult(await failJob(db, principal, { ...holder, code: b.code }));
    }
    case "job.complete": {
      const b = body as JobCompleteRequest;
      return fromResult(
        await completeJob(db, principal, { ...holder, policy: await currentPolicyRevisions(db), ...(b.result_ref === undefined ? {} : { resultRef: b.result_ref }) }),
      );
    }
  }
}

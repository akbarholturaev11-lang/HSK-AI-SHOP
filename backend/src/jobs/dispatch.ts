// Step 15.1: Ordered runner selection, failover and verified shared experience
// (PLAN S06.07a, S06.07b; catalog-and-agents spec).
//
// Single durable execution model: reuses agent_jobs, lease fencing and
// job_outputs from ./index.ts without a second scheduler, without a paid model
// API fallback and without provider-specific backend logic.
import type { Principal } from "../auth/policy";
import {
  blockJob,
  claimJob,
  expireLeases,
  needsRecalculation,
  readJob,
  releaseJob,
  type JobDetail,
  type JobOutput,
  type JobView,
  type PolicyRevisions,
} from "./index";

export type RunnerAdapterKind = "rest" | "mcp";
export type RunnerBillingMode = "subscription" | "paid_api";

export type RecoverableFailoverTrigger =
  | "quota_exhausted"
  | "runner_start_failed"
  | "runner_interrupted"
  | "runner_timeout"
  | "rate_limited";

export type TerminalFailoverTrigger =
  | "shared_source_outage"
  | "shared_host_down"
  | "business_authorization_unresolved"
  | "policy_paused"
  | "credential_revoked"
  | "uncertain_external_effect";

export type FailoverTrigger = RecoverableFailoverTrigger | TerminalFailoverTrigger;

const RECOVERABLE_TRIGGERS: ReadonlySet<FailoverTrigger> = new Set<RecoverableFailoverTrigger>([
  "quota_exhausted",
  "runner_start_failed",
  "runner_interrupted",
  "runner_timeout",
  "rate_limited",
]);

export interface RunnerProfile {
  readonly id: string;
  readonly order: number;
  readonly adapter: RunnerAdapterKind;
  readonly billingMode: RunnerBillingMode;
  readonly enabled: boolean;
  readonly entitled: boolean;
  readonly principal: Principal;
  readonly sources: readonly string[];
  readonly sharedHostId?: string;
  readonly sharedSourceAccountIds?: Readonly<Record<string, string>>;
}

export interface VerifiedLesson {
  readonly id: string;
  readonly jobKind: string;
  readonly cause: string;
  readonly fix: string;
  readonly evidenceRef: string;
  readonly verified: boolean;
  readonly stale?: boolean;
}

export interface LoadedRunnerContext {
  readonly job: JobView;
  readonly detail: JobDetail;
  readonly generation: number;
  readonly revision: number;
  readonly verifiedLessons: readonly VerifiedLesson[];
  readonly recalculateOutputs: readonly JobOutput[];
  readonly retainedCommittedOutputs: readonly JobOutput[];
}

export type RunnerExecutionOutcome =
  | { readonly status: "completed" }
  | { readonly status: "partial_checkpoint" }
  | {
      readonly status: "failed";
      readonly trigger: FailoverTrigger;
      readonly reason: string;
      readonly failedSource?: string;
      readonly failedHostId?: string;
      readonly leaveLeaseExpired?: boolean;
    };

export type RunnerInvoker = (
  runner: RunnerProfile,
  context: LoadedRunnerContext,
) => Promise<RunnerExecutionOutcome>;

export type RunnerSkipReason =
  | "paid_api_forbidden"
  | "disabled"
  | "not_entitled"
  | "not_agent_principal"
  | "missing_scope"
  | "missing_source_capability"
  | "shared_host_failed"
  | "shared_source_account_failed";

export interface RunnerAttemptRecord {
  readonly runnerId: string;
  readonly adapter: RunnerAdapterKind;
  readonly status: "skipped" | "failed" | "completed" | "partial_checkpoint" | "claim_denied";
  readonly trigger?: FailoverTrigger;
  readonly reason: string;
  readonly generation?: number;
}

export interface OwnerEscalation {
  readonly dedupeKey: string;
  readonly channel: "owner_telegram";
  readonly jobId: string | null;
  readonly blockerCode: string;
  readonly summary: string;
  readonly sharedDependencyFailed: boolean;
  readonly manualContinuationAvailable: true;
  readonly attemptedRunners: readonly RunnerAttemptRecord[];
}

export interface DispatchInput {
  readonly db: D1Database;
  readonly runners: readonly RunnerProfile[];
  readonly requiredScope: string;
  readonly requiredSource?: string;
  readonly policyRevisions: PolicyRevisions;
  readonly lessons?: readonly VerifiedLesson[];
  readonly invokeRunner: RunnerInvoker;
  readonly leaseSeconds?: number;
  readonly now?: Date;
}

export interface DispatchResult {
  readonly outcome: "completed" | "partial_checkpoint" | "escalated" | "none_available";
  readonly jobId: string | null;
  readonly activeRunnerId: string | null;
  readonly generation: number | null;
  readonly attempted: readonly RunnerAttemptRecord[];
  readonly escalation: OwnerEscalation | null;
}

export function isRecoverableTrigger(trigger: FailoverTrigger): trigger is RecoverableFailoverTrigger {
  return RECOVERABLE_TRIGGERS.has(trigger);
}

export function filterVerifiedLessons(
  jobKind: string,
  lessons: readonly VerifiedLesson[],
): VerifiedLesson[] {
  return lessons.filter(
    (l) =>
      l.verified === true &&
      l.stale !== true &&
      l.jobKind === jobKind &&
      l.cause.trim().length > 0 &&
      l.fix.trim().length > 0 &&
      l.evidenceRef.trim().length > 0,
  );
}

export function partitionOutputsForPolicy(
  outputs: readonly JobOutput[],
  currentPolicy: PolicyRevisions,
): {
  readonly recalculateOutputs: JobOutput[];
  readonly retainedCommittedOutputs: JobOutput[];
} {
  const recalculateOutputs: JobOutput[] = [];
  const retainedCommittedOutputs: JobOutput[] = [];
  for (const out of outputs) {
    if (out.committed) {
      retainedCommittedOutputs.push(out);
    } else if (needsRecalculation(out, currentPolicy)) {
      recalculateOutputs.push(out);
    }
  }
  return { recalculateOutputs, retainedCommittedOutputs };
}

export function checkRunnerEligibility(
  runner: RunnerProfile,
  options: {
    readonly requiredScope: string;
    readonly requiredSource?: string;
    readonly failedHostIds: ReadonlySet<string>;
    readonly failedSourceAccounts: ReadonlySet<string>;
  },
): RunnerSkipReason | null {
  if (runner.billingMode === "paid_api") return "paid_api_forbidden";
  if (!runner.enabled) return "disabled";
  if (!runner.entitled) return "not_entitled";
  if (runner.principal.kind !== "agent") return "not_agent_principal";
  if (!runner.principal.scopes.includes(options.requiredScope)) return "missing_scope";
  if (options.requiredSource && !runner.sources.includes(options.requiredSource)) {
    return "missing_source_capability";
  }
  if (runner.sharedHostId && options.failedHostIds.has(runner.sharedHostId)) {
    return "shared_host_failed";
  }
  if (options.requiredSource && runner.sharedSourceAccountIds) {
    const acct = runner.sharedSourceAccountIds[options.requiredSource];
    if (acct && options.failedSourceAccounts.has(`${options.requiredSource}:${acct}`)) {
      return "shared_source_account_failed";
    }
  }
  return null;
}


function makeDispatchKey(...parts: Array<string | number>): string {
  const clean = parts
    .map((part) => String(part).replace(/[^A-Za-z0-9_-]/g, "_"))
    .join("-");
  return clean.length >= 16 ? clean.slice(0, 128) : clean.padEnd(16, "0");
}

function buildEscalation(params: {
  jobId: string | null;
  blockerCode: string;
  summary: string;
  sharedDependencyFailed: boolean;
  attempted: readonly RunnerAttemptRecord[];
}): OwnerEscalation {
  const dedupeKey = `esc:${params.jobId ?? "no_job"}:${params.blockerCode}`;
  return {
    dedupeKey,
    channel: "owner_telegram",
    jobId: params.jobId,
    blockerCode: params.blockerCode,
    summary: params.summary,
    sharedDependencyFailed: params.sharedDependencyFailed,
    manualContinuationAvailable: true,
    attemptedRunners: params.attempted,
  };
}

export async function dispatchWithFailover(input: DispatchInput): Promise<DispatchResult> {
  const ordered = [...input.runners].sort((a, b) => a.order - b.order);
  const attempted: RunnerAttemptRecord[] = [];
  const failedHostIds = new Set<string>();
  const failedSourceAccounts = new Set<string>();
  const baseNow = input.now ?? new Date();
  let stepIndex = 0;
  let trackedJobId: string | null = null;
  let lastTrigger: FailoverTrigger | null = null;
  let sharedDependencyFailed = false;

  for (const runner of ordered) {
    const skipReason = checkRunnerEligibility(runner, {
      requiredScope: input.requiredScope,
      ...(input.requiredSource ? { requiredSource: input.requiredSource } : {}),
      failedHostIds,
      failedSourceAccounts,
    });
    if (skipReason !== null) {
      attempted.push({
        runnerId: runner.id,
        adapter: runner.adapter,
        status: "skipped",
        reason: skipReason,
      });
      continue;
    }

    stepIndex += 1;
    const stepNow = new Date(baseNow.getTime() + stepIndex * 1000);
    const claimKey = makeDispatchKey("dispatch", "claim", runner.id, stepNow.getTime(), stepIndex);
    const claimed = await claimJob(input.db, runner.principal, {
      key: claimKey,
      ...(input.leaseSeconds !== undefined ? { leaseSeconds: input.leaseSeconds } : {}),
      now: stepNow,
    });

    if (claimed.outcome !== "applied" && claimed.outcome !== "replayed") {
      if (claimed.outcome === "none_available") {
        if (trackedJobId === null && attempted.every((a) => a.status === "skipped")) {
          return {
            outcome: "none_available",
            jobId: null,
            activeRunnerId: null,
            generation: null,
            attempted,
            escalation: null,
          };
        }
        attempted.push({
          runnerId: runner.id,
          adapter: runner.adapter,
          status: "claim_denied",
          reason: claimed.outcome,
        });
        break;
      }
      const trigger: FailoverTrigger =
        claimed.outcome === "paused"
          ? "policy_paused"
          : claimed.outcome === "revoked"
            ? "credential_revoked"
            : "business_authorization_unresolved";
      attempted.push({
        runnerId: runner.id,
        adapter: runner.adapter,
        status: "claim_denied",
        trigger,
        reason: claimed.outcome,
      });
      if (trigger === "policy_paused") {
        return {
          outcome: "escalated",
          jobId: trackedJobId,
          activeRunnerId: null,
          generation: null,
          attempted,
          escalation: buildEscalation({
            jobId: trackedJobId,
            blockerCode: "policy_paused",
            summary: "Automation is paused; no provider failover attempted. Owner may continue manually.",
            sharedDependencyFailed: false,
            attempted,
          }),
        };
      }
      continue;
    }

    const job = claimed.job;
    trackedJobId = job.id;
    const detail = await readJob(input.db, job.id, input.policyRevisions);
    if (detail === null) {
      attempted.push({
        runnerId: runner.id,
        adapter: runner.adapter,
        status: "failed",
        reason: "job_not_found_after_claim",
        generation: job.lease_generation,
      });
      break;
    }

    const verifiedLessons = filterVerifiedLessons(input.requiredScope, input.lessons ?? []);
    const { recalculateOutputs, retainedCommittedOutputs } = partitionOutputsForPolicy(
      detail.outputs,
      input.policyRevisions,
    );

    const exec = await input.invokeRunner(runner, {
      job,
      detail,
      generation: job.lease_generation,
      revision: job.revision,
      verifiedLessons,
      recalculateOutputs,
      retainedCommittedOutputs,
    });

    if (exec.status === "completed") {
      attempted.push({
        runnerId: runner.id,
        adapter: runner.adapter,
        status: "completed",
        reason: "ok",
        generation: job.lease_generation,
      });
      return {
        outcome: "completed",
        jobId: job.id,
        activeRunnerId: runner.id,
        generation: job.lease_generation,
        attempted,
        escalation: null,
      };
    }

    if (exec.status === "partial_checkpoint") {
      attempted.push({
        runnerId: runner.id,
        adapter: runner.adapter,
        status: "partial_checkpoint",
        reason: "checkpoint_saved",
        generation: job.lease_generation,
      });
      return {
        outcome: "partial_checkpoint",
        jobId: job.id,
        activeRunnerId: runner.id,
        generation: job.lease_generation,
        attempted,
        escalation: null,
      };
    }

    // Runner failed: inspect current persisted job state before deciding failover.
    lastTrigger = exec.trigger;
    attempted.push({
      runnerId: runner.id,
      adapter: runner.adapter,
      status: "failed",
      trigger: exec.trigger,
      reason: exec.reason,
      generation: job.lease_generation,
    });

    const latest = await readJob(input.db, job.id, input.policyRevisions);
    const latestJob = latest?.job ?? job;
    const uncertainEffect =
      latestJob.external_effect_state === "PENDING" || latestJob.external_effect_state === "UNKNOWN";

    // Track shared host / shared source account failures so backups on the same
    // failed dependency are not falsely claimed as independent infrastructure.
    if (exec.trigger === "shared_host_down") {
      sharedDependencyFailed = true;
      const hostId = exec.failedHostId ?? runner.sharedHostId;
      if (hostId) failedHostIds.add(hostId);
    }
    if (exec.trigger === "shared_source_outage") {
      sharedDependencyFailed = true;
      const src = exec.failedSource ?? input.requiredSource;
      if (src && runner.sharedSourceAccountIds?.[src]) {
        failedSourceAccounts.add(`${src}:${runner.sharedSourceAccountIds[src]}`);
      }
    }

    const shouldStopFailover =
      uncertainEffect ||
      exec.trigger === "shared_source_outage" ||
      exec.trigger === "business_authorization_unresolved" ||
      exec.trigger === "policy_paused" ||
      exec.trigger === "credential_revoked" ||
      exec.trigger === "uncertain_external_effect";

    if (shouldStopFailover) {
      const blockerCode = uncertainEffect ? "uncertain_external_effect" : exec.trigger;
      if (latestJob.state === "RUNNING") {
        await blockJob(input.db, runner.principal, {
          key: makeDispatchKey("dispatch", "block", runner.id, job.id, latestJob.revision),
          jobId: job.id,
          generation: latestJob.lease_generation,
          expectedRevision: latestJob.revision,
          code: blockerCode,
          now: new Date(stepNow.getTime() + 500),
        });
      }
      return {
        outcome: "escalated",
        jobId: job.id,
        activeRunnerId: null,
        generation: latestJob.lease_generation,
        attempted,
        escalation: buildEscalation({
          jobId: job.id,
          blockerCode,
          summary: `${blockerCode}: ${exec.reason}`,
          sharedDependencyFailed,
          attempted,
        }),
      };
    }

    // Recoverable failure or shared_host_down (where an independent backup may exist):
    // fence the failed runner's lease cleanly so the next runner gets lease_generation + 1.
    if (latestJob.state === "RUNNING") {
      if (exec.leaveLeaseExpired) {
        const afterExpiry = new Date(
          (latestJob.lease_until ? Date.parse(latestJob.lease_until) : stepNow.getTime()) + 1000,
        );
        await expireLeases(input.db, afterExpiry);
      } else {
        await releaseJob(input.db, runner.principal, {
          key: makeDispatchKey("dispatch", "release", runner.id, job.id, latestJob.revision),
          jobId: job.id,
          generation: latestJob.lease_generation,
          expectedRevision: latestJob.revision,
          now: new Date(stepNow.getTime() + 500),
        });
      }
    }
  }

  const blockerCode = lastTrigger ?? "all_runners_unavailable";
  return {
    outcome: "escalated",
    jobId: trackedJobId,
    activeRunnerId: null,
    generation: null,
    attempted,
    escalation: buildEscalation({
      jobId: trackedJobId,
      blockerCode,
      summary: `No eligible runner completed job (${blockerCode}); safe checkpoint preserved for owner takeover.`,
      sharedDependencyFailed,
      attempted,
    }),
  };
}

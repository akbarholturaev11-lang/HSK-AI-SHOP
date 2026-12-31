// Steps 15.1 & 15.2: Ordered runner selection, subscription-first failover across
// REST & MCP adapters, lease fencing, shared dependency failures, verified shared
// lessons, policy revision revalidation, and owner takeover/handback without AI.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  createJob,
  handBack,
  readJob,
  saveCheckpoint,
  takeOver,
  type JobView,
} from "../src/jobs";
import {
  dispatchWithFailover,
  filterVerifiedLessons,
  type RunnerProfile,
  type VerifiedLesson,
} from "../src/jobs/dispatch";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
const T0 = new Date();
const at = (s: number) => new Date(T0.getTime() + s * 1000);
let seq = 0;
const key = () => `failover-key-${String(++seq).padStart(6, "0")}`;

interface IssuedAgent {
  principal: Principal;
  token: string;
}

async function makePrincipal(
  kind: "owner" | "agent" | "service",
  ref: string,
  scopes: string[] = [],
): Promise<IssuedAgent> {
  // Issued today: the database holds a credential against the real clock, not against T0.
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 86400 * 30, scopes });
  const principal = await resolveCredential(db, token, T0);
  if (principal === null) throw new Error("failed to resolve test principal");
  return { principal, token };
}

async function seedPreparedJob(owner: Principal, targetRef: string): Promise<JobView> {
  const res = await createJob(db, owner, {
    key: key(),
    kind: "catalog.prepare",
    targetKind: "product",
    targetRef,
    businessKey: `prepare:${targetRef}:v1`,
    runner: "agent",
    agentScope: "catalog.prepare",
    priority: "intake",
    now: T0,
  });
  if (res.outcome !== "applied" && res.outcome !== "replayed") throw new Error(`createJob failed: ${res.outcome}`);
  return res.job;
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
});

afterEach(async () => {
  await mf.dispose();
});

describe("15.1 & 15.2 Agent continuation, ordered failover and owner takeover", () => {
  it("fails over from exhausted REST primary to MCP subscription backup, skips paid_api, fences stale lease, and loads verified lessons only", async () => {
    const owner = await makePrincipal("owner", "akbarshoh");
    const codex = await makePrincipal("agent", "codex-cli", ["jobs.run", "catalog.prepare"]);
    const paidFallback = await makePrincipal("agent", "paid-api-runner", ["jobs.run", "catalog.prepare"]);
    const claude = await makePrincipal("agent", "claude-code", ["jobs.run", "catalog.prepare"]);

    const seeded = await seedPreparedJob(owner.principal, "prod_hsk3_book");
    const env = testEnvBindings({ SHOP_DB: db });
    const origin = String(env["SHOP_ORIGIN"]);

    const lessons: VerifiedLesson[] = [
      {
        id: "les_1",
        jobKind: "catalog.prepare",
        cause: "1688 pack variant mismatch",
        fix: "Verify pack_qty against supplier SKU table before saving offer",
        evidenceRef: "tests/catalog/pack-check.md",
        verified: true,
      },
      {
        id: "les_unverified",
        jobKind: "catalog.prepare",
        cause: "Unproven guess",
        fix: "Guess price",
        evidenceRef: "none",
        verified: false,
      },
      {
        id: "les_stale",
        jobKind: "catalog.prepare",
        cause: "Old layout",
        fix: "Old selector",
        evidenceRef: "old.md",
        verified: true,
        stale: true,
      },
    ];
    expect(filterVerifiedLessons("catalog.prepare", lessons).map((l) => l.id)).toEqual(["les_1"]);

    const runners: RunnerProfile[] = [
      {
        id: "codex-cli",
        order: 0,
        adapter: "rest",
        billingMode: "subscription",
        enabled: true,
        entitled: true,
        principal: codex.principal,
        sources: ["1688", "laklak"],
        sharedHostId: "mac-a",
      },
      {
        id: "paid-api-forbidden",
        order: 1,
        adapter: "rest",
        billingMode: "paid_api",
        enabled: true,
        entitled: true,
        principal: paidFallback.principal,
        sources: ["1688", "laklak"],
      },
      {
        id: "claude-code",
        order: 2,
        adapter: "mcp",
        billingMode: "subscription",
        enabled: true,
        entitled: true,
        principal: claude.principal,
        sources: ["1688", "laklak"],
        sharedHostId: "mac-b",
      },
    ];

    let primaryGeneration = 0;
    let primaryRevisionAfterCheckpoint = 0;
    let backupSeenLessons: string[] = [];
    let backupSeenOutputs: string[] = [];
    let backupRecalcOutputs: string[] = [];

    const result = await dispatchWithFailover({
      db,
      runners,
      requiredScope: "catalog.prepare",
      requiredSource: "1688",
      policyRevisions: { margin: 2 },
      lessons,
      now: T0,
      invokeRunner: async (runner, ctx) => {
        if (runner.id === "codex-cli") {
          primaryGeneration = ctx.generation;
          // Primary saves partial evidence via REST adapter (/api/v1/agent/jobs/:id/checkpoint)
          const cpRes = await app.fetch(
            new Request(`${origin}/api/v1/agent/jobs/${ctx.job.id}/checkpoint`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${codex.token}`,
                "Content-Type": "application/json",
                "Idempotency-Key": key(),
              },
              body: JSON.stringify({
                generation: ctx.generation,
                expected_revision: ctx.revision,
                checkpoint: { step: "supplier_checked" },
                next_action: "compute_quote",
                outputs: [
                  {
                    name: "supplier_sku",
                    value: { sku: "1688-hsk3-v1" },
                    basis: "verified",
                    policy: {},
                    committed: true,
                  },
                ],
              }),
            }),
            env,
          );
          expect(cpRes.status).toBe(200);
          const cpBody = (await cpRes.json()) as { job: JobView };
          // Also persist an uncommitted draft bound to policy revision { margin: 1 }
          // so failover under { margin: 2 } flags only the uncommitted draft for recalculation.
          const cpPolicy = await saveCheckpoint(db, codex.principal, {
            key: key(),
            jobId: ctx.job.id,
            generation: ctx.generation,
            expectedRevision: cpBody.job.revision,
            checkpoint: { step: "draft_quoted" },
            nextAction: "verify_and_complete",
            policy: { margin: 1 },
            outputs: [
              {
                name: "draft_quote_tjs",
                value: { minor: 12000 },
                basis: "unverified",
                policy: { margin: 1 },
                committed: false,
              },
            ],
            now: new Date(T0.getTime() + 1500),
          });
          expect(cpPolicy.outcome).toBe("applied");
          primaryRevisionAfterCheckpoint =
            cpPolicy.outcome === "applied" ? cpPolicy.job.revision : cpBody.job.revision;
          return {
            status: "failed",
            trigger: "quota_exhausted",
            reason: "Codex subscription window exhausted",
          };
        }

        if (runner.id === "claude-code") {
          expect(ctx.job.id).toBe(seeded.id);
          expect(ctx.generation).toBeGreaterThan(primaryGeneration);
          backupSeenLessons = ctx.verifiedLessons.map((l) => l.id);
          backupSeenOutputs = ctx.detail.outputs.map((o) => o.name);
          backupRecalcOutputs = ctx.recalculateOutputs.map((o) => o.name);
          expect(ctx.retainedCommittedOutputs.map((o) => o.name)).toEqual(["supplier_sku"]);

          // Backup recalculates the stale uncommitted draft via MCP job_checkpoint,
          // then completes the exact same job via MCP job_complete.
          const mcpRecalcRes = await app.fetch(
            new Request(`${origin}/api/v1/agent/mcp`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${claude.token}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/call",
                params: {
                  name: "job_checkpoint",
                  arguments: {
                    operation_key: key(),
                    job_id: ctx.job.id,
                    generation: ctx.generation,
                    expected_revision: ctx.revision,
                    checkpoint: { step: "recalculated_under_current_policy" },
                    next_action: "complete",
                    outputs: [
                      {
                        name: "draft_quote_tjs",
                        value: { minor: 12500 },
                        basis: "unverified",
                        policy: {},
                        committed: false,
                      },
                    ],
                  },
                },
              }),
            }),
            env,
          );
          expect(mcpRecalcRes.status).toBe(200);
          const recalcRpc = (await mcpRecalcRes.json()) as {
            result: { isError?: boolean; structuredContent?: { job: JobView } };
          };
          expect(recalcRpc.result.isError).not.toBe(true);
          const revAfterRecalc = recalcRpc.result.structuredContent?.job.revision ?? ctx.revision + 1;

          const mcpRes = await app.fetch(
            new Request(`${origin}/api/v1/agent/mcp`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${claude.token}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                jsonrpc: "2.0",
                id: 2,
                method: "tools/call",
                params: {
                  name: "job_complete",
                  arguments: {
                    operation_key: key(),
                    job_id: ctx.job.id,
                    generation: ctx.generation,
                    expected_revision: revAfterRecalc,
                    result_ref: "draft:hsk3:ready",
                  },
                },
              }),
            }),
            env,
          );
          expect(mcpRes.status).toBe(200);
          const rpc = (await mcpRes.json()) as { result: { isError?: boolean } };
          expect(rpc.result.isError).not.toBe(true);
          return { status: "completed" };
        }

        throw new Error(`Unexpected runner invoked: ${runner.id}`);
      },
    });

    expect(result.outcome).toBe("completed");
    expect(result.jobId).toBe(seeded.id);
    expect(result.activeRunnerId).toBe("claude-code");
    expect(result.escalation).toBeNull();
    expect(backupSeenLessons).toEqual(["les_1"]);
    expect(backupSeenOutputs.sort()).toEqual(["draft_quote_tjs", "supplier_sku"]);
    expect(backupRecalcOutputs).toEqual(["draft_quote_tjs"]);

    // Verify attempt audit trail: primary failed -> paid_api skipped -> backup completed
    expect(result.attempted.map((a) => `${a.runnerId}:${a.status}:${a.reason}`)).toEqual([
      "codex-cli:failed:Codex subscription window exhausted",
      "paid-api-forbidden:skipped:paid_api_forbidden",
      "claude-code:completed:ok",
    ]);

    // Stale write from interrupted primary using old lease_generation MUST be denied
    const staleWrite = await saveCheckpoint(db, codex.principal, {
      key: key(),
      jobId: seeded.id,
      generation: primaryGeneration,
      expectedRevision: primaryRevisionAfterCheckpoint,
      checkpoint: { stale: true },
      policy: {},
      now: at(30),
    });
    expect(staleWrite.outcome).not.toBe("applied");
  });

  it("halts failover on shared source outage and produces one actionable owner escalation", async () => {
    const owner = await makePrincipal("owner", "akbarshoh");
    const codex = await makePrincipal("agent", "codex-cli", ["jobs.run", "catalog.prepare"]);
    const claude = await makePrincipal("agent", "claude-code", ["jobs.run", "catalog.prepare"]);
    const seeded = await seedPreparedJob(owner.principal, "prod_shared_outage");

    let backupInvoked = false;
    const result = await dispatchWithFailover({
      db,
      requiredScope: "catalog.prepare",
      requiredSource: "1688",
      policyRevisions: {},
      now: T0,
      runners: [
        {
          id: "codex-cli",
          order: 0,
          adapter: "rest",
          billingMode: "subscription",
          enabled: true,
          entitled: true,
          principal: codex.principal,
          sources: ["1688"],
          sharedSourceAccountIds: { "1688": "acct_main" },
        },
        {
          id: "claude-code",
          order: 1,
          adapter: "mcp",
          billingMode: "subscription",
          enabled: true,
          entitled: true,
          principal: claude.principal,
          sources: ["1688"],
          sharedSourceAccountIds: { "1688": "acct_main" },
        },
      ],
      invokeRunner: async (runner) => {
        if (runner.id === "codex-cli") {
          return {
            status: "failed",
            trigger: "shared_source_outage",
            reason: "1688 supplier portal returned 503 for shared account",
            failedSource: "1688",
          };
        }
        backupInvoked = true;
        return { status: "completed" };
      },
    });

    expect(backupInvoked).toBe(false);
    expect(result.outcome).toBe("escalated");
    expect(result.escalation).not.toBeNull();
    expect(result.escalation?.channel).toBe("owner_telegram");
    expect(result.escalation?.blockerCode).toBe("shared_source_outage");
    expect(result.escalation?.sharedDependencyFailed).toBe(true);
    expect(result.escalation?.manualContinuationAvailable).toBe(true);

    const stored = await readJob(db, seeded.id, {});
    expect(stored?.job.state).toBe("BLOCKED");
    expect(stored?.job.blocker_code).toBe("shared_source_outage");
  });

  it("skips backup sharing a failed host and supports owner takeover and handback without AI", async () => {
    const owner = await makePrincipal("owner", "akbarshoh");
    const codex = await makePrincipal("agent", "codex-cli", ["jobs.run", "catalog.prepare"]);
    const sameHostBackup = await makePrincipal("agent", "claude-same-mac", ["jobs.run", "catalog.prepare"]);
    const seeded = await seedPreparedJob(owner.principal, "prod_host_fail");

    // 1. Shared host down skips backup on the same Mac rather than claiming independent infra
    const hostRes = await dispatchWithFailover({
      db,
      requiredScope: "catalog.prepare",
      policyRevisions: {},
      now: T0,
      runners: [
        {
          id: "codex-cli",
          order: 0,
          adapter: "rest",
          billingMode: "subscription",
          enabled: true,
          entitled: true,
          principal: codex.principal,
          sources: ["1688"],
          sharedHostId: "mac-air-1",
        },
        {
          id: "claude-same-mac",
          order: 1,
          adapter: "mcp",
          billingMode: "subscription",
          enabled: true,
          entitled: true,
          principal: sameHostBackup.principal,
          sources: ["1688"],
          sharedHostId: "mac-air-1",
        },
      ],
      invokeRunner: async () => ({
        status: "failed",
        trigger: "shared_host_down",
        reason: "Local Mac network offline",
        failedHostId: "mac-air-1",
      }),
    });

    expect(hostRes.outcome).toBe("escalated");
    expect(hostRes.escalation?.sharedDependencyFailed).toBe(true);
    expect(hostRes.attempted.map((a) => `${a.runnerId}:${a.status}:${a.reason}`)).toEqual([
      "codex-cli:failed:Local Mac network offline",
      "claude-same-mac:skipped:shared_host_failed",
    ]);

    // 2. Owner takeover & handback without AI on the exact same durable job
    const detailBefore = await readJob(db, seeded.id, {});
    expect(detailBefore).not.toBeNull();
    if (detailBefore === null) return;
    const took = await takeOver(db, owner.principal, {
      key: key(),
      jobId: seeded.id,
      expectedRevision: detailBefore.job.revision,
      now: at(40),
    });
    expect(took.outcome).toBe("applied");
    if (took.outcome !== "applied") return;

    // Owner saves verified manual draft without AI
    const manualCp = await saveCheckpoint(db, owner.principal, {
      key: key(),
      jobId: seeded.id,
      generation: took.job.lease_generation,
      expectedRevision: took.job.revision,
      checkpoint: { owner_manual: true },
      policy: {},
      outputs: [
        {
          name: "manual_supplier_quote",
          value: { tjs_minor: 9500 },
          basis: "verified",
          committed: true,
        },
      ],
      now: at(50),
    });
    expect(manualCp.outcome).toBe("applied");
    if (manualCp.outcome !== "applied") return;

    // Owner hands back the same record so an eligible subscription runner can finish it
    const handed = await handBack(db, owner.principal, {
      key: key(),
      jobId: seeded.id,
      generation: manualCp.job.lease_generation,
      expectedRevision: manualCp.job.revision,
      now: at(60),
    });
    expect(handed.outcome).toBe("applied");

    const resumed = await dispatchWithFailover({
      db,
      requiredScope: "catalog.prepare",
      policyRevisions: {},
      now: at(70),
      runners: [
        {
          id: "claude-remote",
          order: 0,
          adapter: "mcp",
          billingMode: "subscription",
          enabled: true,
          entitled: true,
          principal: sameHostBackup.principal,
          sources: ["1688"],
          sharedHostId: "mac-air-2",
        },
      ],
      invokeRunner: async (_runner, ctx) => {
        expect(ctx.job.id).toBe(seeded.id);
        expect(ctx.retainedCommittedOutputs.map((o) => o.name)).toContain("manual_supplier_quote");
        return { status: "completed" };
      },
    });
    expect(resumed.outcome).toBe("completed");
    expect(resumed.jobId).toBe(seeded.id);
  });
});

// Step 3.6: durable jobs with fenced leases, owner takeover and handback,
// partial outputs, policy recalculation and fair priority. Real local D1.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential, revokeCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  JOB_DEFAULTS,
  blockJob,
  cancelJob,
  claimJob,
  completeJob,
  createJob,
  expireLeases,
  failJob,
  handBack,
  readJob,
  releaseJob,
  renewLease,
  retryLater,
  saveCheckpoint,
  takeOver,
  unblockJob,
  type CreateInput,
  type JobResult,
  type JobView,
} from "../src/jobs";
import { guardedWrite } from "../src/db";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
const T0 = new Date("2026-12-18T08:00:00.000Z");
const at = (s: number) => new Date(T0.getTime() + s * 1000);
let n = 0;
const key = () => `job-test-key-${String(++n).padStart(6, "0")}`;

async function principal(kind: "owner" | "agent" | "service", ref: string, scopes: string[] = []): Promise<Principal> {
  // Issued today: the database holds a credential against the real clock, not against T0.
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 86400 * 30, scopes });
  const p = await resolveCredential(db, token, T0);
  if (p === null) throw new Error("no principal");
  return p;
}

let owner: Principal;
let agentA: Principal;
let agentB: Principal;
let service: Principal;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  owner = await principal("owner", "akbarshoh");
  agentA = await principal("agent", "codex-a", ["catalog.prepare"]);
  agentB = await principal("agent", "codex-b", ["catalog.prepare"]);
  service = await principal("service", "dispatcher");
});
afterEach(async () => {
  await mf?.dispose();
});

function job(r: JobResult): JobView {
  if (r.outcome !== "applied" && r.outcome !== "replayed") throw new Error(`expected a job, got ${r.outcome}`);
  return r.job;
}

// agentScope: null builds a service job, which carries no scope.
function sku(target: string, extra: Partial<Omit<CreateInput, "agentScope">> & { agentScope?: string | null } = {}): CreateInput {
  const { agentScope, ...rest } = extra;
  const input: CreateInput = {
    key: key(),
    kind: "catalog.prepare_offer",
    targetKind: "offer",
    targetRef: target,
    businessKey: `prepare:${target}`,
    runner: "agent",
    agentScope: "catalog.prepare",
    priority: "intake",
    now: T0,
    ...rest,
  };
  if (agentScope === null) delete input.agentScope;
  else if (agentScope !== undefined) input.agentScope = agentScope;
  return input;
}

const holder = (j: JobView, now: Date) => ({ key: key(), jobId: j.id, generation: j.lease_generation, expectedRevision: j.revision, now });
const count = async (sql: string, ...binds: (string | number)[]) =>
  (await db.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? -1;

describe("3.6 create", () => {
  it("creates once per business key and replays the same key", async () => {
    const input = sku("offer-1");
    const first = job(await createJob(db, owner, input));
    expect(first).toMatchObject({ state: "QUEUED", priority: 3, revision: 1, lease_generation: 0 });
    const again = await createJob(db, owner, input);
    expect(again).toEqual({ outcome: "replayed", job: first });
    expect(await createJob(db, owner, sku("offer-1"))).toEqual({ outcome: "duplicate", jobId: first.id });
    expect(await createJob(db, owner, { ...input, targetRef: "offer-2" })).toEqual({ outcome: "key_reused" });
    expect(await count("SELECT COUNT(*) AS n FROM agent_jobs")).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'job.create'")).toBe(1);
  });

  it("lets an agent create only work in its own scope and inherits obligation priority", async () => {
    expect(await createJob(db, agentA, sku("offer-1", { agentScope: "finance.pay" }))).toEqual({ outcome: "forbidden" });
    expect(await createJob(db, agentA, sku("offer-1", { runner: "service", agentScope: null }))).toEqual({ outcome: "forbidden" });
    const check = job(await createJob(db, service, sku("offer-1", { kind: "order.source_check", priority: "price_check", inheritPriority: 0 })));
    expect(check.priority).toBe(0);
    expect(await createJob(db, owner, sku("offer-2", { runner: "agent", agentScope: null }))).toEqual({ outcome: "invalid_request" });
  });
});

describe("3.6 owner resumes partial SKU after lease loss", () => {
  it("keeps the same job and evidence, fences the late runner and resumes after handback", async () => {
    await db
      .prepare(
        "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES ('ev_listing01', 'listing_capture', 'agent', 'codex-a', 'image/png', 10, ?, 'evidence/x1', 'k')",
      )
      .bind("a".repeat(64))
      .run();
    const created = job(await createJob(db, owner, sku("offer-1")));
    const claimed = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    expect(claimed).toMatchObject({ id: created.id, state: "RUNNING", lease_generation: 1, lease_owner: "agent:codex-a", attempts: 1 });

    const half = job(
      await saveCheckpoint(db, agentA, {
        ...holder(claimed, at(60)),
        checkpoint: { step: "titles_done", remaining: ["price", "photos"] },
        nextAction: "price.compute",
        policy: {},
        outputs: [
          { name: "title_tj", value: "Ҷузвдони HSK 1", basis: "unverified" },
          { name: "title_ru", value: "Учебник HSK 1", basis: "unverified" },
          { name: "source_listing", value: { url_ref: "listing-1" }, basis: "verified", evidenceId: "ev_listing01" },
        ],
      }),
    );
    expect(half.checkpoint_seq).toBe(1);

    // The runner disappears; its lease runs out and the sweep fences it.
    expect(await expireLeases(db, at(JOB_DEFAULTS.leaseSeconds + 1))).toBe(1);
    const queued = await readJob(db, created.id, {});
    expect(queued?.job).toMatchObject({ state: "QUEUED", lease_owner: null, lease_generation: 1 });

    // The owner takes over and sees everything saved so far.
    const mine = job(await takeOver(db, owner, { key: key(), jobId: created.id, expectedRevision: queued?.job.revision ?? 0, now: at(700) }));
    expect(mine).toMatchObject({ state: "RUNNING", lease_owner: "owner:akbarshoh", lease_generation: 2, lease_until: null });
    const seen = await readJob(db, created.id, {});
    expect(seen?.job.checkpoint).toEqual({ step: "titles_done", remaining: ["price", "photos"] });
    expect(seen?.outputs.map((o) => o.name)).toEqual(["source_listing", "title_ru", "title_tj"]);
    expect(seen?.outputs.find((o) => o.name === "source_listing")).toMatchObject({ basis: "verified", evidence_id: "ev_listing01" });

    // The late runner wakes up and tries to write: refused, nothing changes.
    const late = await saveCheckpoint(db, agentA, {
      ...holder(half, at(710)),
      checkpoint: { step: "overwritten" },
      policy: {},
      outputs: [{ name: "title_tj", value: "wrong", basis: "unverified" }],
    });
    expect(late).toEqual({ outcome: "fenced", jobId: created.id });
    expect(await completeJob(db, agentA, { ...holder(half, at(710)), policy: {} })).toEqual({ outcome: "fenced", jobId: created.id });

    // The owner fixes the title by hand and hands back.
    const fixed = job(
      await saveCheckpoint(db, owner, {
        ...holder(mine, at(720)),
        checkpoint: { step: "titles_done", remaining: ["photos"] },
        policy: { pricing: 1 },
        outputs: [{ name: "price_tjs_minor", value: 12500, basis: "verified", policy: { pricing: 1 } }],
      }),
    );
    const back = job(await handBack(db, owner, holder(fixed, at(730))));
    expect(back).toMatchObject({ state: "QUEUED", lease_owner: null });

    // Another runner resumes the same job, with the same saved work.
    const resumed = job(await claimJob(db, agentB, { key: key(), now: at(740) }));
    expect(resumed).toMatchObject({ id: created.id, lease_generation: 3, lease_owner: "agent:codex-b" });
    const final = await readJob(db, created.id, { pricing: 1 });
    expect(final?.outputs.find((o) => o.name === "title_tj")?.value).toBe("Ҷузвдони HSK 1");
    expect(final?.outputs.find((o) => o.name === "price_tjs_minor")?.value).toBe(12500);
    expect(await count("SELECT COUNT(*) AS n FROM agent_jobs")).toBe(1);
  });

  it("refuses a runner whose lease ran out even before any sweep", async () => {
    job(await createJob(db, owner, sku("offer-1")));
    const claimed = job(await claimJob(db, agentA, { key: key(), now: T0, leaseSeconds: 60 }));
    const r = await saveCheckpoint(db, agentA, { ...holder(claimed, at(61)), checkpoint: { a: 1 }, policy: {} });
    expect(r).toEqual({ outcome: "lease_expired", jobId: claimed.id });
    expect(await count("SELECT checkpoint_seq AS n FROM agent_jobs")).toBe(0);
    const renewed = await renewLease(db, agentA, { ...holder(claimed, at(30)), leaseSeconds: 120 });
    expect(job(renewed).lease_until).toBe(at(150).toISOString());
  });

  it("fences an agent when the owner takes over mid-run, with no write of its committing", async () => {
    job(await createJob(db, owner, sku("offer-1")));
    const claimed = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    const taken = job(await takeOver(db, owner, { key: key(), jobId: claimed.id, expectedRevision: claimed.revision, now: at(5) }));
    expect(taken.lease_generation).toBe(2);
    for (const r of [
      await saveCheckpoint(db, agentA, { ...holder(claimed, at(6)), checkpoint: { x: 1 }, policy: {} }),
      await releaseJob(db, agentA, holder(claimed, at(6))),
      await renewLease(db, agentA, holder(claimed, at(6))),
      await blockJob(db, agentA, { ...holder(claimed, at(6)), code: "missing_photo" }),
    ]) {
      expect(r.outcome).toBe("fenced");
    }
    expect(await count("SELECT COUNT(*) AS n FROM job_outputs")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action LIKE 'job.%'")).toBe(3);
  });
});

describe("3.6 policy revision", () => {
  it("recalculates only uncommitted outputs and keeps committed prices and evidence", async () => {
    job(await createJob(db, owner, sku("offer-1")));
    const c = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    const s1 = job(
      await saveCheckpoint(db, agentA, {
        ...holder(c, at(10)),
        checkpoint: {},
        policy: { pricing: 1 },
        outputs: [
          { name: "draft_price", value: 13000, basis: "unverified", policy: { pricing: 1 } },
          { name: "concluded_price", value: 12000, basis: "verified", policy: { pricing: 1 }, committed: true },
          { name: "weight_grams", value: 450, basis: "verified" },
        ],
      }),
    );
    // Margin changes to revision 2.
    const detail = await readJob(db, c.id, { pricing: 2 });
    expect(detail?.recalculate).toEqual(["draft_price"]);
    expect(await completeJob(db, agentA, { ...holder(s1, at(20)), policy: { pricing: 2 } })).toEqual({ outcome: "stale_policy", jobId: c.id });
    // A value from the old revision is refused; a committed value is final.
    expect(
      await saveCheckpoint(db, agentA, {
        ...holder(s1, at(21)),
        checkpoint: {},
        policy: { pricing: 2 },
        outputs: [{ name: "draft_price", value: 13000, basis: "unverified", policy: { pricing: 1 } }],
      }),
    ).toEqual({ outcome: "stale_policy", jobId: c.id });
    expect(
      await saveCheckpoint(db, agentA, {
        ...holder(s1, at(21)),
        checkpoint: {},
        policy: { pricing: 2 },
        outputs: [{ name: "concluded_price", value: 99, basis: "verified", policy: { pricing: 2 } }],
      }),
    ).toEqual({ outcome: "output_committed", jobId: c.id });
    const s2 = job(
      await saveCheckpoint(db, agentA, {
        ...holder(s1, at(22)),
        checkpoint: {},
        policy: { pricing: 2 },
        outputs: [{ name: "draft_price", value: 13500, basis: "unverified", policy: { pricing: 2 } }],
      }),
    );
    const after = await readJob(db, c.id, { pricing: 2 });
    expect(after?.recalculate).toEqual([]);
    expect(after?.outputs.find((o) => o.name === "concluded_price")).toMatchObject({ value: 12000, committed: true, seq: 1 });
    expect(after?.outputs.find((o) => o.name === "weight_grams")).toMatchObject({ value: 450, seq: 1 });
    expect(job(await completeJob(db, agentA, { ...holder(s2, at(30)), policy: { pricing: 2 }, resultRef: "offer-1" })).state).toBe("SUCCEEDED");
  });
});

describe("3.6 priority and fairness", () => {
  it("runs paid work first, then lets older low-priority work progress", async () => {
    const marketing = job(await createJob(db, owner, sku("offer-m", { priority: "marketing", now: T0 })));
    const intake = job(await createJob(db, owner, sku("offer-i", { priority: "intake", now: at(60) })));
    const paid = job(await createJob(db, owner, sku("offer-p", { priority: "paid_obligation", now: at(3000) })));
    const order = job(await createJob(db, owner, sku("offer-o", { priority: "new_order", now: at(3000) })));
    const now = at(3001);
    // Paid work first, however old the rest is.
    expect(job(await claimJob(db, agentA, { key: key(), now })).id).toBe(paid.id);
    // After 50 minutes marketing and intake have aged to class 1; the older
    // marketing job goes next, ahead of the fresh new order. Nothing starves.
    expect(job(await claimJob(db, agentA, { key: key(), now })).id).toBe(marketing.id);
    expect(job(await claimJob(db, agentA, { key: key(), now })).id).toBe(intake.id);
    expect(job(await claimJob(db, agentA, { key: key(), now })).id).toBe(order.id);
    expect(await claimJob(db, agentA, { key: key(), now })).toEqual({ outcome: "none_available" });
  });

  it("keeps fresh work in class order and uses one queue for agents and services", async () => {
    const intake = job(await createJob(db, owner, sku("offer-i", { priority: "intake" })));
    const check = job(await createJob(db, owner, sku("offer-c", { priority: "price_check" })));
    const sys = job(await createJob(db, owner, sku("offer-s", { runner: "service", agentScope: null, kind: "media.cleanup" })));
    const other = await principal("agent", "marketer", ["marketing.draft"]);
    expect(await claimJob(db, other, { key: key(), now: T0 })).toEqual({ outcome: "none_available" });
    expect(job(await claimJob(db, agentA, { key: key(), now: T0 })).id).toBe(check.id);
    expect(job(await claimJob(db, agentA, { key: key(), now: T0 })).id).toBe(intake.id);
    expect(await claimJob(db, agentA, { key: key(), now: T0 })).toEqual({ outcome: "none_available" });
    expect(job(await claimJob(db, service, { key: key(), now: T0 })).id).toBe(sys.id);
    expect(await claimJob(db, owner, { key: key(), now: T0 })).toEqual({ outcome: "forbidden" });
  });

  it("replays a claim retry and gives two runners two different jobs", async () => {
    job(await createJob(db, owner, sku("offer-1")));
    job(await createJob(db, owner, sku("offer-2")));
    const k = key();
    const first = job(await claimJob(db, agentA, { key: k, now: T0 }));
    expect(await claimJob(db, agentA, { key: k, now: at(1) })).toEqual({ outcome: "replayed", job: first });
    const second = job(await claimJob(db, agentB, { key: key(), now: at(1) }));
    expect(second.id).not.toBe(first.id);
    expect(await claimJob(db, agentB, { key: k, now: at(2) })).toEqual({ outcome: "key_reused" });
  });
});

describe("3.6 external effects, retries and stops", () => {
  it("holds a job whose effect may have happened until the owner reconciles it", async () => {
    job(await createJob(db, owner, sku("offer-1")));
    const c = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    const pending = job(await saveCheckpoint(db, agentA, { ...holder(c, at(5)), checkpoint: { publishing: true }, effect: "PENDING", policy: {} }));
    expect(await retryLater(db, agentA, { ...holder(pending, at(6)), code: "provider_timeout" })).toEqual({ outcome: "effect_unresolved", jobId: c.id });
    expect(await expireLeases(db, at(JOB_DEFAULTS.leaseSeconds + 10))).toBe(1);
    const held = await readJob(db, c.id, {});
    expect(held?.job).toMatchObject({ state: "BLOCKED", blocker_code: "effect_uncertain", external_effect_state: "UNKNOWN" });
    expect(await unblockJob(db, owner, { key: key(), jobId: c.id, expectedRevision: held?.job.revision ?? 0, now: at(700) })).toEqual({
      outcome: "effect_unresolved",
      jobId: c.id,
    });
    expect(await cancelJob(db, owner, { key: key(), jobId: c.id, expectedRevision: held?.job.revision ?? 0, now: at(700) })).toEqual({
      outcome: "effect_unresolved",
      jobId: c.id,
    });
    const mine = job(await takeOver(db, owner, { key: key(), jobId: c.id, expectedRevision: held?.job.revision ?? 0, now: at(700) }));
    const checked = job(await saveCheckpoint(db, owner, { ...holder(mine, at(710)), checkpoint: { published: true }, effect: "DONE", policy: {} }));
    expect(checked.external_effect_state).toBe("DONE");
    expect(job(await handBack(db, owner, holder(checked, at(720)))).state).toBe("QUEUED");
  });

  it("backs off a safe retry and fails after the last attempt", async () => {
    job(await createJob(db, owner, sku("offer-1", { maxAttempts: 2 })));
    const c1 = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    const r1 = job(await retryLater(db, agentA, { ...holder(c1, at(1)), code: "provider_busy" }));
    expect(r1).toMatchObject({ state: "RETRY_WAIT", not_before: at(31).toISOString(), blocker_code: "provider_busy" });
    expect(await claimJob(db, agentA, { key: key(), now: at(30) })).toEqual({ outcome: "none_available" });
    const c2 = job(await claimJob(db, agentA, { key: key(), now: at(31) }));
    expect(c2.attempts).toBe(2);
    expect(job(await retryLater(db, agentA, { ...holder(c2, at(32)), code: "provider_busy" })).state).toBe("FAILED");
  });

  it("blocks with a reason, unblocks, fails and cancels only where allowed", async () => {
    job(await createJob(db, owner, sku("offer-1")));
    const c = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    const b = job(await blockJob(db, agentA, { ...holder(c, at(1)), code: "missing_photo" }));
    expect(b).toMatchObject({ state: "BLOCKED", blocker_code: "missing_photo", lease_owner: null });
    const u = job(await unblockJob(db, agentA, { key: key(), jobId: c.id, expectedRevision: b.revision, now: at(2) }));
    expect(u.state).toBe("QUEUED");
    expect(await cancelJob(db, agentA, { key: key(), jobId: c.id, expectedRevision: u.revision, now: at(3) })).toEqual({ outcome: "forbidden", jobId: c.id });
    const again = job(await claimJob(db, agentA, { key: key(), now: at(3) }));
    const failed = job(await failJob(db, agentA, { ...holder(again, at(4)), code: "listing_gone" }));
    expect(failed.state).toBe("FAILED");
    expect(await cancelJob(db, owner, { key: key(), jobId: c.id, expectedRevision: failed.revision, now: at(5) })).toEqual({ outcome: "invalid_state", jobId: c.id });
    // A failed job with no effect in doubt can still be finished by hand.
    expect(job(await takeOver(db, owner, { key: key(), jobId: c.id, expectedRevision: failed.revision, now: at(6) })).state).toBe("RUNNING");
  });
});

describe("3.6 authority", () => {
  it("denies a revoked agent and stops agents, not the owner, during an automation pause", async () => {
    job(await createJob(db, owner, sku("offer-1")));
    const c = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    await revokeCredential(db, agentA.credentialId, at(1));
    expect(await saveCheckpoint(db, agentA, { ...holder(c, at(2)), checkpoint: { a: 1 }, policy: {} })).toEqual({ outcome: "revoked" });

    job(await createJob(db, owner, sku("offer-2")));
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    expect(await claimJob(db, agentB, { key: key(), now: at(3) })).toEqual({ outcome: "paused" });
    // The sweep only fences and preserves state, so it runs during a pause.
    expect(await expireLeases(db, at(JOB_DEFAULTS.leaseSeconds + 5))).toBe(1);
    const row = await readJob(db, c.id, {});
    expect(job(await takeOver(db, owner, { key: key(), jobId: c.id, expectedRevision: row?.job.revision ?? 0, now: at(700) })).state).toBe(
      "RUNNING",
    );
  });

  it("refuses evidence the agent did not upload", async () => {
    await db
      .prepare(
        "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES ('ev_receipt01', 'payment_receipt', 'customer', 'c1', 'image/png', 10, ?, 'evidence/r1', 'k')",
      )
      .bind("b".repeat(64))
      .run();
    job(await createJob(db, owner, sku("offer-1")));
    const c = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    const r = await saveCheckpoint(db, agentA, {
      ...holder(c, at(1)),
      checkpoint: {},
      policy: {},
      outputs: [{ name: "proof", value: 1, basis: "verified", evidenceId: "ev_receipt01" }],
    });
    expect(r).toEqual({ outcome: "forbidden", jobId: c.id });
  });
});

describe("3.6 storage", () => {
  it("enforces holder rules and append-only outputs in the database", async () => {
    const base =
      "INSERT INTO agent_jobs (id, kind, target_kind, target_ref, business_key, runner, agent_scope, priority, state, lease_owner_kind, lease_owner_ref, lease_until, created_by, created_at, updated_at, last_operation_key) VALUES (?, 'catalog.prepare_offer', 'offer', ?, ?, 'agent', 'catalog.prepare', 3, ?, ?, ?, ?, 'owner:x', 't', 't', 'k')";
    await expect(db.prepare(base).bind("job_norunner", "o1", "bk-000001", "RUNNING", null, null, null).run()).rejects.toThrow(/CHECK/);
    await expect(db.prepare(base).bind("job_agentnoexp", "o2", "bk-000002", "RUNNING", "agent", "a", null).run()).rejects.toThrow(/CHECK/);
    await expect(db.prepare(base).bind("job_queuedlease", "o3", "bk-000003", "QUEUED", "agent", "a", "t").run()).rejects.toThrow(/CHECK/);
    await db.prepare(base).bind("job_ownerhold", "o4", "bk-000004", "RUNNING", "owner", "akbarshoh", null).run();
    await expect(db.prepare(base).bind("job_twolive1", "o4", "bk-000005", "QUEUED", null, null, null).run()).rejects.toThrow(/UNIQUE/);

    job(await createJob(db, owner, sku("offer-9")));
    const c = job(await claimJob(db, agentA, { key: key(), now: T0 }));
    job(await saveCheckpoint(db, agentA, { ...holder(c, at(1)), checkpoint: {}, policy: {}, outputs: [{ name: "a", value: 1, basis: "unverified" }] }));
    await expect(db.prepare("UPDATE job_outputs SET value = '2'").run()).rejects.toThrow(/append-only/);
    await expect(db.prepare("DELETE FROM job_outputs").run()).rejects.toThrow(/append-only/);
  });

  it("serves lease expiry and claims from partial indexes", async () => {
    const plan = async (sql: string, ...b: (string | number)[]) =>
      (await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...b).all<{ detail: string }>()).results.map((r) => r.detail).join(" | ");
    expect(
      await plan("SELECT * FROM agent_jobs WHERE state = 'RUNNING' AND lease_owner_kind <> 'owner' AND lease_until <= ? ORDER BY lease_until LIMIT 25", "t"),
    ).toContain("agent_jobs_leases");
    expect(await plan("SELECT * FROM agent_jobs WHERE runner = ? AND state IN ('QUEUED', 'RETRY_WAIT')", "agent")).toContain("agent_jobs_ready");
  });
});

describe("3.6 guarded write conditions", () => {
  it("checks extra conditions in the same statement and rejects unsafe ones", async () => {
    const created = job(await createJob(db, owner, sku("offer-1")));
    const write = (conditions: Parameters<typeof guardedWrite>[1]["conditions"], k = key()) =>
      guardedWrite(db, {
        table: "agent_jobs",
        id: created.id,
        expectedRevision: 1,
        operation: { key: k, actor: "service:test", action: "job.test", payloadHash: "h" },
        credentialId: null,
        set: { next_action: "x.y.z" },
        ...(conditions ? { conditions } : {}),
      });
    expect(await write([{ column: "state", op: "=", value: "RUNNING" }])).toEqual({ outcome: "conflict" });
    expect(await write([{ column: "lease_owner_kind", op: "is_null" }])).toMatchObject({ outcome: "applied", revision: 2 });
    await expect(write([{ column: "state; DROP", op: "=", value: "x" }])).rejects.toThrow(/unsafe identifier/);
    await expect(write([{ column: "state", op: "=", value: null }])).rejects.toThrow(/needs a value/);
    expect(await count("SELECT COUNT(*) AS n FROM operation_journal WHERE action = 'job.test'")).toBe(1);
  });
});

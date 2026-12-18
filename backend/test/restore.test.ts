// Step 3.8: a versioned, protected fixture of the state, restored into an
// isolated copy with its workers locked until unknown external effects are
// reconciled. Two separate local stacks (D1 + R2): the source and the copy.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { claimJob, createJob, saveCheckpoint, type JobResult, type JobView } from "../src/jobs";
import { loadEvidence } from "../src/evidence/store";
import { createProduct, setProductCategories } from "../src/catalog";
import { dueDeliveries, planDeliveries, type Resolver } from "../src/outbox/dispatch";
import {
  exportFixture,
  FIXTURE_TABLES,
  reconcileOrphans,
  resolveQuarantine,
  restoreFixture,
  unlockWorkers,
  verifyFixture,
  workersLocked,
  type Fixture,
  type QuarantineRow,
  type RestoreReport,
} from "../src/recovery";
import { applyMigrations, localStack, seedOperators } from "./helpers";

interface Stack {
  mf: Miniflare;
  db: D1Database;
  media: R2Bucket;
}

let source: Stack;
let target: Stack;
let n = 0;
const key = () => `rst-test-key-${String(++n).padStart(6, "0")}`;

const tokens = { owner: "", agentA: "", agentB: "" };
const credentialIds = { agentB: "" };
const ids = { effectJob: "", heldByB: "", queued: "", sendingDelivery: "", goodEvidence: "ev_goodgoodgoodgoodgood01", lostEvidence: "ev_lostlostlostlostlost01" };
const GOOD = new TextEncoder().encode("receipt bytes that survive");
const LOST = new TextEncoder().encode("receipt bytes lost with the bucket");

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function job(r: JobResult): JobView {
  if (r.outcome !== "applied" && r.outcome !== "replayed") throw new Error(`job outcome ${r.outcome}`);
  return r.job;
}

async function principal(db: D1Database, token: string): Promise<Principal> {
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no principal");
  return p;
}

async function newJob(db: D1Database, owner: Principal, target: string): Promise<string> {
  return job(
    await createJob(db, owner, {
      key: key(),
      kind: "catalog.prepare_offer",
      targetKind: "offer",
      targetRef: target,
      businessKey: `prepare:${target}`,
      runner: "agent",
      agentScope: "catalog.prepare",
      priority: "intake",
    }),
  ).id;
}

async function putEvidence(db: D1Database, media: R2Bucket, id: string, bytes: Uint8Array): Promise<void> {
  const objectKey = `evidence/${id}`;
  await media.put(objectKey, bytes);
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'payment_receipt', 'customer', 'cust-a', 'image/png', ?, ?, ?, ?)",
    )
    .bind(id, bytes.length, await sha256Hex(bytes), objectKey, key())
    .run();
}

const toOwner: Record<string, Resolver> = {
  "shop.pause_changed": () => [
    { recipient: "owner:akbarshoh", channel: "telegram" },
    { recipient: "owner:akbarshoh", channel: "web" },
  ],
};

// The source: a job with an external write in flight, a job held by an agent
// whose credential is revoked after the backup, a queued job, a delivery
// caught mid-send and two evidence objects.
async function seedSource(s: Stack): Promise<void> {
  const db = s.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  tokens.owner = (await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 86400 })).token;
  tokens.agentA = (await issueCredential(db, { kind: "agent", ref: "codex-a", ttlSeconds: 86400, scopes: ["jobs.run", "catalog.prepare"] })).token;
  const b = await issueCredential(db, { kind: "agent", ref: "codex-b", ttlSeconds: 86400, scopes: ["jobs.run", "catalog.prepare"] });
  tokens.agentB = b.token;
  credentialIds.agentB = b.id;
  const owner = await principal(db, tokens.owner);
  const agentA = await principal(db, tokens.agentA);
  const agentB = await principal(db, tokens.agentB);

  ids.effectJob = await newJob(db, owner, "offer-1");
  const running = job(await claimJob(db, agentA, { key: key() }));
  expect(running.id).toBe(ids.effectJob);
  job(
    await saveCheckpoint(db, agentA, {
      key: key(),
      jobId: running.id,
      generation: running.lease_generation,
      expectedRevision: running.revision,
      checkpoint: { step: "listing_publish_sent" },
      effect: "PENDING",
      policy: {},
    }),
  );
  ids.heldByB = await newJob(db, owner, "offer-2");
  expect(job(await claimJob(db, agentB, { key: key() })).id).toBe(ids.heldByB);
  ids.queued = await newJob(db, owner, "offer-3");

  const opKey = "op-key-0001-xxxxxxxx";
  await db
    .prepare(
      "INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision) VALUES (?, 'owner:akbarshoh', 'shop.set_pause', 'h', 'pause', 'new_orders', 0, 1)",
    )
    .bind(opKey)
    .run();
  await db
    .prepare("INSERT INTO outbox_events (operation_key, event_type, resource_type, resource_id, payload) VALUES (?, 'shop.pause_changed', 'pause', 'new_orders', '{}')")
    .bind(opKey)
    .run();
  expect(await planDeliveries(db, toOwner, new Date(), 10)).toBe(1);
  const sending = await db
    .prepare("UPDATE dispatch_deliveries SET state = 'SENDING', claim_token = 'ct-1', sending_since = ? WHERE channel = 'telegram' RETURNING id")
    .bind(new Date().toISOString())
    .first<{ id: string }>();
  ids.sendingDelivery = sending?.id ?? "";

  await putEvidence(db, s.media, ids.goodEvidence, GOOD);
  await putEvidence(db, s.media, ids.lostEvidence, LOST);
}

async function copyMedia(from: R2Bucket, to: R2Bucket, skip: readonly string[]): Promise<void> {
  const page = await from.list();
  for (const o of page.objects) {
    if (skip.includes(o.key)) continue;
    const body = await from.get(o.key);
    if (body !== null) await to.put(o.key, await body.arrayBuffer());
  }
}

async function restored(revocations: { revoked: { credentialId: string; revokedAt: string }[] } | null): Promise<RestoreReport> {
  const fixture = await exportFixture(source.db);
  await copyMedia(source.media, target.media, [`evidence/${ids.lostEvidence}`]);
  const r = await restoreFixture(target.db, { fixture, media: target.media, restoredBy: "owner:akbarshoh", revocations });
  if (r.outcome !== "restored") throw new Error(r.outcome);
  return r.report;
}

const revokeB = () => ({ revoked: [{ credentialId: credentialIds.agentB, revokedAt: new Date().toISOString() }] });

async function quarantine(db: D1Database, kind: string, refId: string): Promise<QuarantineRow> {
  const q = await db
    .prepare("SELECT * FROM recovery_quarantine WHERE kind = ? AND ref_id = ?")
    .bind(kind, refId)
    .first<QuarantineRow>();
  if (q === null) throw new Error(`no quarantine ${kind} ${refId}`);
  return q;
}

async function runOf(db: D1Database): Promise<{ id: string; revision: number; state: string }> {
  const r = await db.prepare("SELECT id, revision, state FROM recovery_runs").first<{ id: string; revision: number; state: string }>();
  if (r === null) throw new Error("no run");
  return r;
}

beforeEach(async () => {
  source = await localStack();
  target = await localStack();
  await seedSource(source);
  await applyMigrations(target.db);
});
afterEach(async () => {
  await source?.mf.dispose();
  await target?.mf.dispose();
});

describe("fixture export", () => {
  it("is versioned and protected: counts, digests, references, outstanding work and revocations", async () => {
    const f = await exportFixture(source.db);
    expect(f).toMatchObject({ format: "hsk-ai-shop/fixture", version: 1 });
    expect(f.manifest.counts.agent_jobs).toBe(3);
    expect(f.manifest.counts.dispatch_deliveries).toBe(2);
    expect(f.manifest.references.evidence.map((e) => e.id).sort()).toEqual([ids.goodEvidence, ids.lostEvidence]);
    expect(f.manifest.outstanding.jobs.map((j) => j.id)).toEqual(expect.arrayContaining([ids.effectJob, ids.heldByB, ids.queued]));
    expect(f.manifest.outstanding.deliveries.map((d) => d.id)).toContain(ids.sendingDelivery);
    expect(Array.isArray(f.manifest.revoked_credentials)).toBe(true);
    // Single-use and short-lived secrets are not part of the fixture.
    expect(Object.keys(f.tables)).not.toContain("auth_challenges");
    expect(Object.keys(f.tables)).not.toContain("evidence_tickets");
    expect(JSON.stringify(f)).not.toContain(tokens.owner);
    expect(await verifyFixture(JSON.parse(JSON.stringify(f)))).toMatchObject({ ok: true });
  });

  it("refuses a tampered row, a changed manifest and an unknown version", async () => {
    const f = await exportFixture(source.db);
    const rowEdit = JSON.parse(JSON.stringify(f)) as Fixture;
    (rowEdit.tables.agent_jobs[0] as Record<string, unknown>).state = "SUCCEEDED";
    expect(await verifyFixture(rowEdit)).toEqual({ ok: false, problem: "digest_mismatch", table: "agent_jobs" });
    const countEdit = JSON.parse(JSON.stringify(f)) as Fixture;
    countEdit.tables.agent_jobs.pop();
    expect(await verifyFixture(countEdit)).toMatchObject({ ok: false, problem: "count_mismatch" });
    const headEdit = JSON.parse(JSON.stringify(f)) as Fixture;
    headEdit.manifest.counts.agent_jobs = 2;
    expect(await verifyFixture(headEdit)).toMatchObject({ ok: false, problem: "hash_mismatch" });
    expect(await verifyFixture({ ...f, version: 2 })).toMatchObject({ ok: false, problem: "unsupported_version" });
    expect(await verifyFixture("nope")).toMatchObject({ ok: false, problem: "malformed" });
    const r = await restoreFixture(target.db, { fixture: rowEdit, media: target.media, restoredBy: "owner:akbarshoh", revocations: null });
    expect(r).toMatchObject({ outcome: "invalid_fixture", problem: "digest_mismatch" });
  });
});

describe("restore", () => {
  it("restores only into an isolated copy with the same schema", async () => {
    const f = await exportFixture(source.db);
    expect(await restoreFixture(source.db, { fixture: f, media: source.media, restoredBy: "owner:akbarshoh", revocations: null })).toEqual({
      outcome: "not_isolated",
    });
    await target.db.prepare("DELETE FROM d1_migrations WHERE name = (SELECT MAX(name) FROM d1_migrations)").run();
    expect(await restoreFixture(target.db, { fixture: f, media: target.media, restoredBy: "owner:akbarshoh", revocations: null })).toEqual({
      outcome: "schema_mismatch",
    });
  });

  it("counts and hashes of the copy match the source", async () => {
    const report = await restored(revokeB());
    const again = await exportFixture(target.db);
    const before = await exportFixture(source.db);
    for (const t of FIXTURE_TABLES) {
      expect(again.manifest.counts[t]).toBe(before.manifest.counts[t]);
      if (t !== "auth_credentials") expect(again.manifest.digests[t]).toBe(before.manifest.digests[t]);
    }
    expect(report.counts).toEqual(before.manifest.counts);
    expect(report.quarantined).toEqual({
      missing_media: 1,
      media_mismatch: 0,
      revoked_after_backup: 2,
      credential_unverified: 0,
      unknown_effect: 2,
    });
  });

  it("missing media stays quarantined until the object is back", async () => {
    await restored(revokeB());
    expect(await loadEvidence(target.db, ids.lostEvidence)).toBeNull();
    expect(await loadEvidence(target.db, ids.goodEvidence)).not.toBeNull();
    const owner = await principal(target.db, tokens.owner);
    const q = await quarantine(target.db, "missing_media", ids.lostEvidence);
    const early = await resolveQuarantine(target.db, target.media, owner, { key: key(), id: q.id, expectedRevision: q.revision, resolution: "media_recovered" });
    expect(early).toEqual({ outcome: "unresolved" });
    await target.media.put(`evidence/${ids.lostEvidence}`, new TextEncoder().encode("different bytes"));
    expect(await resolveQuarantine(target.db, target.media, owner, { key: key(), id: q.id, expectedRevision: q.revision, resolution: "media_recovered" })).toEqual({
      outcome: "unresolved",
    });
    await target.media.put(`evidence/${ids.lostEvidence}`, LOST);
    const ok = await resolveQuarantine(target.db, target.media, owner, { key: key(), id: q.id, expectedRevision: q.revision, resolution: "media_recovered" });
    expect(ok).toMatchObject({ outcome: "applied" });
    expect(await loadEvidence(target.db, ids.lostEvidence)).not.toBeNull();
  });

  it("a session revoked after the backup is not revived, and its held work stays out", async () => {
    await restored(revokeB());
    expect(await resolveCredential(target.db, tokens.agentB)).toBeNull();
    expect(await resolveCredential(target.db, tokens.agentA)).not.toBeNull();
    const held = await quarantine(target.db, "revoked_after_backup", ids.heldByB);
    expect(held.state).toBe("OPEN");
    const cred = await quarantine(target.db, "revoked_after_backup", credentialIds.agentB);
    const owner = await principal(target.db, tokens.owner);
    expect(
      await resolveQuarantine(target.db, target.media, owner, { key: key(), id: cred.id, expectedRevision: cred.revision, resolution: "confirmed_live" }),
    ).toEqual({ outcome: "invalid_request" });
    expect(
      await resolveQuarantine(target.db, target.media, owner, { key: key(), id: cred.id, expectedRevision: cred.revision, resolution: "kept_revoked" }),
    ).toMatchObject({ outcome: "applied" });
    // Still revoked after the quarantine is lifted.
    expect(await resolveCredential(target.db, tokens.agentB)).toBeNull();
  });

  it("without current revocation evidence every live credential waits for the owner", async () => {
    const report = await restored(null);
    expect(report.quarantined.credential_unverified).toBe(3);
    expect(await resolveCredential(target.db, tokens.agentA)).toBeNull();
    expect(await resolveCredential(target.db, tokens.owner)).toBeNull();
    // The owner signs in afresh on the copy; restored sessions stay out until confirmed.
    const fresh = (await issueCredential(target.db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 })).token;
    const owner = await principal(target.db, fresh);
    const rows = await target.db
      .prepare("SELECT q.*, c.principal_ref FROM recovery_quarantine q JOIN auth_credentials c ON c.id = q.ref_id WHERE q.state = 'OPEN' AND c.principal_kind = 'agent'")
      .all<QuarantineRow & { principal_ref: string }>();
    const a = rows.results.find((r) => r.principal_ref === "codex-a");
    const b = rows.results.find((r) => r.principal_ref === "codex-b");
    if (a === undefined || b === undefined) throw new Error("missing");
    expect(await resolveQuarantine(target.db, target.media, owner, { key: key(), id: a.id, expectedRevision: a.revision, resolution: "confirmed_live" })).toMatchObject({
      outcome: "applied",
    });
    expect(await resolveCredential(target.db, tokens.agentA)).not.toBeNull();
    // A stale revision or revoked owner must not mutate auth_credentials.
    expect(
      await resolveQuarantine(target.db, target.media, owner, { key: key(), id: b.id, expectedRevision: b.revision + 5, resolution: "revoked" }),
    ).toEqual({ outcome: "conflict" });
    const afterConflict = await target.db
      .prepare("SELECT revoked_at FROM auth_credentials WHERE id = ?")
      .bind(b.ref_id)
      .first<{ revoked_at: string | null }>();
    expect(afterConflict?.revoked_at).toBeNull();

    const dead = await issueCredential(target.db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
    const deadOwner = await principal(target.db, dead.token);
    await target.db.prepare("UPDATE auth_credentials SET revoked_at = ? WHERE id = ?").bind(new Date().toISOString(), dead.id).run();
    expect(
      await resolveQuarantine(target.db, target.media, deadOwner, { key: key(), id: b.id, expectedRevision: b.revision, resolution: "revoked" }),
    ).toEqual({ outcome: "revoked" });
    const afterRevokedCaller = await target.db
      .prepare("SELECT revoked_at FROM auth_credentials WHERE id = ?")
      .bind(b.ref_id)
      .first<{ revoked_at: string | null }>();
    expect(afterRevokedCaller?.revoked_at).toBeNull();

    expect(await resolveQuarantine(target.db, target.media, owner, { key: key(), id: b.id, expectedRevision: b.revision, resolution: "revoked" })).toMatchObject({
      outcome: "applied",
    });
    expect(await resolveCredential(target.db, tokens.agentB)).toBeNull();
  });

  it("workers stay locked until every unknown external effect is reconciled", async () => {
    await restored(revokeB());
    const db = target.db;
    expect(await workersLocked(db)).toBe(true);
    const agentA = await principal(db, tokens.agentA);
    const owner = await principal(db, tokens.owner);
    expect(await claimJob(db, agentA, { key: key() })).toMatchObject({ outcome: "none_available" });
    expect(await dueDeliveries(db, ["telegram", "web"], new Date(Date.now() + 60_000), 10)).toEqual([]);
    expect(await quarantine(db, "unknown_effect", ids.effectJob)).toMatchObject({ state: "OPEN", ref_type: "job" });
    expect(await quarantine(db, "unknown_effect", ids.sendingDelivery)).toMatchObject({ state: "OPEN", ref_type: "delivery" });

    const run = await runOf(db);
    expect(await unlockWorkers(db, agentA, { key: key(), runId: run.id, expectedRevision: run.revision })).toEqual({ outcome: "forbidden" });
    expect(await unlockWorkers(db, owner, { key: key(), runId: run.id, expectedRevision: run.revision })).toEqual({ outcome: "unresolved" });

    // Words alone do not settle it: the job's effect is still PENDING.
    const qJob = await quarantine(db, "unknown_effect", ids.effectJob);
    expect(await resolveQuarantine(db, target.media, owner, { key: key(), id: qJob.id, expectedRevision: qJob.revision, resolution: "effect_reconciled" })).toEqual({
      outcome: "unresolved",
    });
    expect(await resolveQuarantine(db, target.media, agentA, { key: key(), id: qJob.id, expectedRevision: qJob.revision, resolution: "effect_reconciled" })).toEqual({
      outcome: "forbidden",
    });
    // Reconciled against the provider: the write happened, the send did not.
    await db.prepare("UPDATE agent_jobs SET external_effect_state = 'DONE' WHERE id = ?").bind(ids.effectJob).run();
    await db
      .prepare("UPDATE dispatch_deliveries SET state = 'PENDING', claim_token = NULL, sending_since = NULL WHERE id = ?")
      .bind(ids.sendingDelivery)
      .run();
    const resolveKey = key();
    expect(await resolveQuarantine(db, target.media, owner, { key: resolveKey, id: qJob.id, expectedRevision: qJob.revision, resolution: "effect_reconciled" })).toMatchObject({
      outcome: "applied",
    });
    expect(await resolveQuarantine(db, target.media, owner, { key: resolveKey, id: qJob.id, expectedRevision: qJob.revision, resolution: "effect_reconciled" })).toMatchObject({
      outcome: "replayed",
    });
    expect(await unlockWorkers(db, owner, { key: key(), runId: run.id, expectedRevision: run.revision })).toEqual({ outcome: "unresolved" });
    const qSend = await quarantine(db, "unknown_effect", ids.sendingDelivery);
    expect(await resolveQuarantine(db, target.media, owner, { key: key(), id: qSend.id, expectedRevision: qSend.revision, resolution: "effect_reconciled" })).toMatchObject({
      outcome: "applied",
    });

    expect(await unlockWorkers(db, owner, { key: key(), runId: run.id, expectedRevision: run.revision })).toMatchObject({ outcome: "applied" });
    expect(await workersLocked(db)).toBe(false);
    // Work starts again, but the job a revoked agent held stays quarantined.
    const next = job(await claimJob(db, agentA, { key: key() }));
    expect(next.id).toBe(ids.queued);
    expect(await claimJob(db, agentA, { key: key() })).toMatchObject({ outcome: "none_available" });
    expect((await dueDeliveries(db, ["telegram", "web"], new Date(Date.now() + 60_000), 10)).map((d) => d.channel).sort()).toEqual(["telegram", "web"]);
    const audit = await db.prepare("SELECT action FROM audit_events WHERE action LIKE 'recovery.%' ORDER BY id").all<{ action: string }>();
    expect(audit.results.map((r) => r.action)).toEqual(["recovery.resolve", "recovery.resolve", "recovery.unlock"]);
  });
});

describe("catalog in the fixture", () => {
  it("restores products with their category history and rebuilds the category links", async () => {
    const owner = await principal(source.db, tokens.owner);
    const made = await createProduct(source.db, owner, {
      key: key(),
      slug: "hsk1-kit",
      titleTj: "Маҷмуаи HSK 1",
      titleRu: "Набор HSK 1",
      scope: "educational",
      categories: ["sets", "writing"],
    });
    if (made.outcome !== "applied") throw new Error(made.outcome);
    expect((await setProductCategories(source.db, owner, { key: key(), productId: made.productId, expectedRevision: 1, categories: ["sets", "books"] })).outcome).toBe("applied");
    await restored(revokeB());
    const links = await target.db.prepare("SELECT category_id FROM product_categories WHERE product_id = ? ORDER BY category_id").bind(made.productId).all();
    expect(links.results).toEqual([{ category_id: "cat_books" }, { category_id: "cat_sets" }]);
    expect(await target.db.prepare("SELECT COUNT(*) AS n FROM product_category_sets").first()).toEqual({ n: 2 });
    expect(await target.db.prepare("SELECT COUNT(*) AS n FROM categories").first()).toEqual({ n: 4 });
  });
});

describe("orphan objects", () => {
  it("keeps everything while a restore is locked, then deletes only old unreferenced objects from before the backup", async () => {
    await target.media.put("evidence/ev_orphan_000001", new TextEncoder().encode("orphan"));
    const fixture = await exportFixture(source.db, new Date(Date.now() + 2 * 86400_000));
    await copyMedia(source.media, target.media, []);
    const r = await restoreFixture(target.db, { fixture, media: target.media, restoredBy: "owner:akbarshoh", revocations: revokeB() });
    expect(r.outcome).toBe("restored");
    const later = new Date(Date.now() + 3 * 86400_000);
    expect((await reconcileOrphans(target.db, target.media, { now: later })).kept).toEqual([{ key: "evidence/ev_orphan_000001", reason: "restore_locked" }]);
    await target.db.prepare("UPDATE recovery_runs SET state = 'UNLOCKED', unlocked_by = 'test', unlocked_at = ?").bind(later.toISOString()).run();
    expect((await reconcileOrphans(target.db, target.media, { now: new Date() })).kept).toEqual([{ key: "evidence/ev_orphan_000001", reason: "too_new" }]);
    const dry = await reconcileOrphans(target.db, target.media, { now: later, dryRun: true });
    expect(dry.deleted).toEqual(["evidence/ev_orphan_000001"]);
    expect(await target.media.head("evidence/ev_orphan_000001")).not.toBeNull();
    const real = await reconcileOrphans(target.db, target.media, { now: later });
    expect(real).toEqual({ deleted: ["evidence/ev_orphan_000001"], kept: [] });
    expect(await target.media.head("evidence/ev_orphan_000001")).toBeNull();
    // Referenced objects are never touched.
    expect(await target.media.head(`evidence/${ids.goodEvidence}`)).not.toBeNull();
  });

  it("keeps an unreferenced object uploaded after the backup point", async () => {
    const fixture = await exportFixture(source.db, new Date(Date.now() - 86400_000));
    await copyMedia(source.media, target.media, []);
    await target.media.put("evidence/ev_newer_000001", new TextEncoder().encode("after backup"));
    expect((await restoreFixture(target.db, { fixture, media: target.media, restoredBy: "owner:akbarshoh", revocations: revokeB() })).outcome).toBe("restored");
    await target.db.prepare("UPDATE recovery_runs SET state = 'UNLOCKED', unlocked_by = 'test', unlocked_at = ?").bind(new Date().toISOString()).run();
    const report = await reconcileOrphans(target.db, target.media, { now: new Date(Date.now() + 2 * 86400_000) });
    expect(report).toEqual({ deleted: [], kept: [{ key: "evidence/ev_newer_000001", reason: "after_backup" }] });
  });
});

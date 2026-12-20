// Isolated D1 and the existing software Passkey. This test never opens an
// app route or supplies receiving details; it creates disposable fixture rows.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { resolveCredential, revokeCredential } from "../src/auth/credentials";
import {
  beginLogin, beginRegistration, beginStepUp, createEnrollmentGrant, createOperator,
  finishLogin, finishRegistration, finishStepUp, payloadHash,
} from "../src/auth/operator";
import { createStepUpBody } from "../src/db";
import { actorLabel, type Principal } from "../src/auth/policy";
import { runCreate, runStepUpCreate, type StepUpCreateCommand } from "../src/operations";
import { FakePasskey } from "./fake-authenticator";
import { applyMigrations, journalLookupBarrier, localD1 } from "./helpers";

const rp = { origin: "https://shop.test", rpId: "shop.test" };
// Existing audit action vocabulary; all business rows remain fixture-only.
const action = "receiving.create";
const target = "fixture-draft";
const body = { label: "synthetic draft", enabled: false };
let mf: Miniflare;
let db: D1Database;
let next = 0;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await db.batch([
    db.prepare("CREATE TABLE fixture_creation (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, last_operation_key TEXT, label TEXT NOT NULL)"),
    db.prepare("CREATE TABLE fixture_note (id TEXT PRIMARY KEY, note TEXT NOT NULL)"),
  ]);
});
afterEach(async () => { await mf?.dispose(); });

async function signIn(passkey: FakePasskey): Promise<Principal> {
  const options = await beginLogin(db, rp);
  const login = await finishLogin(db, rp, await passkey.assert(options, rp.origin));
  if (login === null) throw new Error("fixture login not established");
  const principal = await resolveCredential(db, login.token);
  if (principal?.kind !== "owner") throw new Error("fixture owner not resolved");
  return principal;
}

async function prepareOwner() {
  const passkey = await FakePasskey.create();
  const operatorRef = await createOperator(db, "Synthetic owner");
  const grant = await createEnrollmentGrant(db, operatorRef);
  const options = await beginRegistration(db, rp, grant.token);
  if (options === null) throw new Error("fixture enrollment unavailable");
  expect(await finishRegistration(db, rp, grant.token, await passkey.register(options, rp.origin))).toBe(true);
  return { passkey, principal: await signIn(passkey) };
}

type Owner = Awaited<ReturnType<typeof prepareOwner>>;
async function getReceipt(owner: Owner, c: StepUpCreateCommand, now = new Date()) {
  const hash = await payloadHash(c.operation.action, c.approval.target, createStepUpBody(c.operation.key, body));
  const options = await beginStepUp(db, rp, owner.principal, c.operation.action, hash, now);
  if (options === null) throw new Error("fixture step-up unavailable");
  const receipt = await finishStepUp(db, rp, owner.principal, await owner.passkey.assert(options, rp.origin), now);
  if (receipt === null) throw new Error("fixture step-up was refused");
  return receipt.receiptId;
}

function command(principal: Principal, stepUpReceiptId = ""): StepUpCreateCommand {
  const seq = ++next;
  return {
    table: "fixture_creation", id: `fixture-${seq}`,
    values: { label: body.label },
    resourceType: "fixture", credentialId: principal.credentialId, stepUpReceiptId,
    operation: { key: `op_fixture_${String(seq).padStart(12, "0")}`, action, actor: actorLabel(principal) },
    approval: { target, body: { enabled: false, label: body.label } },
    rows: [{ table: "fixture_note", values: { id: `note-${seq}`, note: "synthetic" } }],
    result: { stage: "draft" }, audit: { version: 1 },
  };
}

async function authorizedCommand(owner: Owner) {
  const c = command(owner.principal);
  return { ...c, stepUpReceiptId: await getReceipt(owner, c) };
}

// The canonical recovery-quarantine record, written only in isolated D1.
async function holdCredential(credentialId: string) {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO recovery_runs
      (id, fixture_sha256, fixture_version, backup_at, restored_at, restored_by, state)
      VALUES ('rcv_fixture_test', ?, 1, ?, ?, 'synthetic', 'LOCKED')`).bind("a".repeat(64), now, now),
    db.prepare(`INSERT INTO recovery_quarantine
      (id, run_id, kind, ref_type, ref_id, created_at)
      VALUES ('rq_fixture_test', 'rcv_fixture_test', 'credential_unverified', 'credential', ?, ?)`).bind(credentialId, now),
  ]);
}

async function receiptConsumed(id: string) {
  return (await db.prepare("SELECT consumed_at FROM step_up_receipts WHERE id = ?")
    .bind(id).first<{ consumed_at: string | null }>())?.consumed_at;
}

async function counts() {
  return db.prepare(`SELECT
    (SELECT COUNT(*) FROM fixture_creation) AS created,
    (SELECT COUNT(*) FROM fixture_note) AS dependent,
    (SELECT COUNT(*) FROM operation_journal) AS journal,
    (SELECT COUNT(*) FROM audit_events WHERE resource_type = 'fixture') AS audit`).first();
}
const none = { created: 0, dependent: 0, journal: 0, audit: 0 };
const once = { created: 1, dependent: 1, journal: 1, audit: 1 };

describe("opt-in Passkey step-up for canonical creates", () => {
  it("commits one row, dependent, audited journal and receipt; only the same ceremony can recover its response", async () => {
    const owner = await prepareOwner();
    const c = await authorizedCommand(owner);
    const id = c.stepUpReceiptId;
    expect(await runStepUpCreate(db, c)).toEqual({ outcome: "applied", id: c.id, result: '{"stage":"draft"}' });
    expect(await receiptConsumed(id)).toEqual(expect.any(String));
    expect(await counts()).toEqual(once);
    expect(await runStepUpCreate(db, c)).toEqual({ outcome: "replayed", id: c.id, result: '{"stage":"draft"}' });
    const newer = await getReceipt(owner, c);
    expect(await runStepUpCreate(db, { ...c, stepUpReceiptId: newer })).toEqual({ outcome: "step_up_required" });
    expect(await receiptConsumed(newer)).toBeNull();
    expect(await runStepUpCreate(db, command(owner.principal, id))).toEqual({ outcome: "step_up_required" });
    expect(await runStepUpCreate(db, { ...c, approval: { ...c.approval, body: { label: "different" } } }))
      .toEqual({ outcome: "key_reused" });
    expect(await counts()).toEqual(once);
  });

  it("keeps two independently authorized same-content operations bound to their own already-spent receipt", async () => {
    const owner = await prepareOwner();
    const a = await authorizedCommand(owner);
    const b = await authorizedCommand(owner);
    expect(a.operation.key).not.toBe(b.operation.key);
    expect(a.approval).toEqual(b.approval);
    expect(await runStepUpCreate(db, a)).toMatchObject({ outcome: "applied", id: a.id });
    expect(await runStepUpCreate(db, b)).toMatchObject({ outcome: "applied", id: b.id });
    expect(await receiptConsumed(a.stepUpReceiptId)).toEqual(expect.any(String));
    expect(await receiptConsumed(b.stepUpReceiptId)).toEqual(expect.any(String));
    expect(await runStepUpCreate(db, a)).toMatchObject({ outcome: "replayed", id: a.id });
    expect(await runStepUpCreate(db, b)).toMatchObject({ outcome: "replayed", id: b.id });
    expect(await runStepUpCreate(db, { ...a, stepUpReceiptId: b.stepUpReceiptId })).toEqual({ outcome: "step_up_required" });
    expect(await runStepUpCreate(db, { ...b, stepUpReceiptId: a.stepUpReceiptId })).toEqual({ outcome: "step_up_required" });
    expect(await counts()).toEqual({ created: 2, dependent: 2, journal: 2, audit: 2 });
  });

  it("leaves no partial effects and does not spend a valid receipt for another action, target, body, actor or session", async () => {
    const owner = await prepareOwner();
    const c = await authorizedCommand(owner);
    const id = c.stepUpReceiptId;
    const otherSession = await signIn(owner.passkey);
    expect(otherSession.credentialId).not.toBe(owner.principal.credentialId);
    const variants = [
      { ...c, stepUpReceiptId: "" },
      { ...c, stepUpReceiptId: "missing-fixture-receipt" },
      { ...c, credentialId: otherSession.credentialId },
      { ...c, operation: { ...c.operation, actor: "owner:unrelated-fixture-owner" } },
      { ...c, operation: { ...c.operation, action: "receiving.update" } },
      { ...c, approval: { ...c.approval, target: "another-target" } },
      { ...c, approval: { ...c.approval, body: { ...body, enabled: true } } },
    ];
    for (const variant of variants) expect(await runStepUpCreate(db, variant)).toEqual({ outcome: "step_up_required" });
    expect(await counts()).toEqual(none);
    expect(await receiptConsumed(id)).toBeNull();
    const expired = await getReceipt(owner, c, new Date(Date.now() - 10 * 60_000));
    expect(await runStepUpCreate(db, { ...c, stepUpReceiptId: expired })).toEqual({ outcome: "step_up_required" });
    expect(await receiptConsumed(expired)).toBeNull();
    expect(await runStepUpCreate(db, c)).toMatchObject({ outcome: "applied" });
  });

  it("serializes two different creates against one live receipt", async () => {
    const owner = await prepareOwner();
    const a = await authorizedCommand(owner);
    const id = a.stepUpReceiptId;
    const b = command(owner.principal, id);
    const barrier = journalLookupBarrier(2);
    const client = async () => barrier((await mf.getD1Database("SHOP_DB")) as unknown as D1Database);
    const results = await Promise.all([runStepUpCreate(await client(), a), runStepUpCreate(await client(), b)]);
    expect(results.map((result) => result.outcome).sort()).toEqual(["applied", "step_up_required"]);
    expect(await counts()).toEqual(once);
    expect(await receiptConsumed(id)).toEqual(expect.any(String));
  });

  it("replays same-key concurrent requests with exactly one consumption and one audit", async () => {
    const owner = await prepareOwner();
    const c = await authorizedCommand(owner);
    const id = c.stepUpReceiptId;
    const barrier = journalLookupBarrier(2);
    const client = async () => barrier((await mf.getD1Database("SHOP_DB")) as unknown as D1Database);
    const results = await Promise.all([runStepUpCreate(await client(), c), runStepUpCreate(await client(), c)]);
    expect(results.map((result) => result.outcome).sort()).toEqual(["applied", "replayed"]);
    expect(await counts()).toEqual(once);
    expect(await receiptConsumed(id)).toEqual(expect.any(String));
  });

  it("consumes only the winning same-key approval when two ceremonies raced", async () => {
    const owner = await prepareOwner();
    const a = await authorizedCommand(owner);
    const b = { ...a, stepUpReceiptId: await getReceipt(owner, a) };
    const barrier = journalLookupBarrier(2);
    const client = async () => barrier((await mf.getD1Database("SHOP_DB")) as unknown as D1Database);
    const [resultA, resultB] = await Promise.all([
      runStepUpCreate(await client(), a), runStepUpCreate(await client(), b),
    ]);
    expect([resultA.outcome, resultB.outcome].sort()).toEqual(["applied", "step_up_required"]);
    const [winner, other] = resultA.outcome === "applied" ? [a, b] : [b, a];
    expect(await receiptConsumed(winner.stepUpReceiptId)).toEqual(expect.any(String));
    expect(await receiptConsumed(other.stepUpReceiptId)).toBeNull();
    expect(await runStepUpCreate(db, winner)).toMatchObject({ outcome: "replayed", id: winner.id });
    expect(await runStepUpCreate(db, other)).toEqual({ outcome: "step_up_required" });
    expect(await counts()).toEqual(once);
  });

  it("stops a revoked owner credential at commit; plain creates still need no step-up", async () => {
    const owner = await prepareOwner();
    const c = await authorizedCommand(owner);
    const id = c.stepUpReceiptId;
    const revocationAtBatch = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "batch") return Reflect.get(target, prop, receiver) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          await revokeCredential(db, c.credentialId);
          return target.batch(statements);
        };
      },
    });
    expect(await runStepUpCreate(revocationAtBatch, c)).toEqual({ outcome: "revoked" });
    expect(await counts()).toEqual(none);
    expect(await receiptConsumed(id)).toBeNull();
    expect(await runCreate(db, {
      ...c, credentialId: null,
      operation: { ...c.operation, actor: "fixture job", payloadHash: await payloadHash(action, target, body) },
    })).toMatchObject({ outcome: "applied" });
    expect(await counts()).toEqual(once);
    expect(await receiptConsumed(id)).toBeNull();
  });

  it("enforces credential quarantine both at commit and when recovering an earlier valid result", async () => {
    const owner = await prepareOwner();
    const committed = await authorizedCommand(owner);
    expect(await runStepUpCreate(db, committed)).toMatchObject({ outcome: "applied" });
    const pending = await authorizedCommand(owner);
    const quarantineAtBatch = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "batch") return Reflect.get(target, prop, receiver) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          await holdCredential(pending.credentialId);
          return target.batch(statements);
        };
      },
    });
    expect(await runStepUpCreate(quarantineAtBatch, pending)).toEqual({ outcome: "revoked" });
    expect(await runStepUpCreate(db, committed)).toEqual({ outcome: "revoked" });
    expect(await receiptConsumed(pending.stepUpReceiptId)).toBeNull();
    expect(await receiptConsumed(committed.stepUpReceiptId)).toEqual(expect.any(String));
    expect(await counts()).toEqual(once);
  });

  it("rolls back the receipt and audit atomically if a dependent insert fails", async () => {
    const owner = await prepareOwner();
    const c = await authorizedCommand(owner);
    const id = c.stepUpReceiptId;
    const invalidRow = { table: "fixture_note", values: { id: "broken-fixture-note", note: null } };
    await expect(runStepUpCreate(db, { ...c, rows: [invalidRow] })).rejects.toThrow(/NOT NULL/);
    expect(await counts()).toEqual(none);
    expect(await receiptConsumed(id)).toBeNull();
    expect(await runStepUpCreate(db, c)).toMatchObject({ outcome: "applied" });
    expect(await counts()).toEqual(once);
    expect(await receiptConsumed(id)).toEqual(expect.any(String));
  });
});

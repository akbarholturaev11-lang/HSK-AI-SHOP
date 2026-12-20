// Step 3.2: operator passkey sign-in, step-up, pause and revocation, through
// the HTTP routes against local Miniflare D1 and a software passkey.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { createEnrollmentGrant, createOperator, disableOperator, revokePasskey } from "../src/auth/operator";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { authorize, type Principal } from "../src/auth/policy";
import { guardedWrite } from "../src/db";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";
import { FakePasskey } from "./fake-authenticator";
import { ownerMeSchema } from "@hsk-ai-shop/shared";

const ORIGIN = "http://localhost:5173";
const COOKIE = "__Host-hsk_shop_owner";
let mf: Miniflare;
let db: D1Database;
let seq = 0;
const key = () => `op_test_${String(++seq).padStart(12, "0")}`;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});
afterEach(async () => {
  await mf?.dispose();
});

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(
    path,
    { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) },
    testEnvBindings({ SHOP_DB: db }),
  );
}
function get(path: string, headers: Record<string, string> = {}) {
  return app.request(path, { headers: { Origin: ORIGIN, ...headers } }, testEnvBindings({ SHOP_DB: db }));
}
const cookie = (token: string) => ({ Cookie: `${COOKIE}=${token}` });

async function enroll(passkey: FakePasskey, name = "Akbarshoh") {
  const operatorId = await createOperator(db, name);
  const grant = await createEnrollmentGrant(db, operatorId);
  const opts = (await (await post("/api/v1/operator-auth/enroll/options", { grant: grant.token })).json()) as {
    public_key: { challenge: string; rp: { id?: string } };
  };
  const res = await post("/api/v1/operator-auth/enroll/verify", {
    grant: grant.token,
    response: await passkey.register(opts.public_key, ORIGIN),
  });
  return { operatorId, grant, res };
}

async function signIn(passkey: FakePasskey, flags?: number): Promise<{ res: Response; token: string | null }> {
  const opts = (await (await post("/api/v1/operator-auth/login/options", {})).json()) as {
    public_key: { challenge: string; rpId?: string };
  };
  const res = await post("/api/v1/operator-auth/login/verify", { response: await passkey.assert(opts.public_key, ORIGIN, flags) });
  const set = res.headers.get("set-cookie") ?? "";
  const match = new RegExp(`${COOKIE}=([^;]+)`).exec(set);
  return { res, token: match?.[1] ?? null };
}

async function stepUp(passkey: FakePasskey, token: string, action: string, resourceId: string, body: unknown) {
  const opts = (await (
    await post("/api/v1/owner/step-up/options", { action, resource_id: resourceId, body }, cookie(token))
  ).json()) as { public_key: { challenge: string; rpId?: string } };
  const res = await post("/api/v1/owner/step-up/verify", { response: await passkey.assert(opts.public_key, ORIGIN) }, cookie(token));
  return (await res.json()) as { receipt_id?: string };
}

describe("3.2 enrollment", () => {
  it("a one-time grant registers one passkey and cannot be used again", async () => {
    const pk = await FakePasskey.create();
    const { grant, res } = await enroll(pk);
    expect(res.status).toBe(201);
    const again = await post("/api/v1/operator-auth/enroll/options", { grant: grant.token });
    expect(again.status).toBe(401);
    const n = await db.prepare("SELECT COUNT(*) AS n FROM operator_passkeys").first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("an expired or unknown grant opens nothing", async () => {
    const operatorId = await createOperator(db, "A");
    const old = await createEnrollmentGrant(db, operatorId, new Date(Date.now() - 10 * 60_000));
    expect((await post("/api/v1/operator-auth/enroll/options", { grant: old.token })).status).toBe(401);
    expect((await post("/api/v1/operator-auth/enroll/options", { grant: "hskg_" + "A".repeat(43) })).status).toBe(401);
  });

  it.each(["expires", "challenge expires", "operator disabled"] as const)(
    "does not consume the grant or add a passkey when %s before commit",
    async (condition) => {
      const pk = await FakePasskey.create();
      const operatorId = await createOperator(db, "Fixture operator");
      const grant = await createEnrollmentGrant(db, operatorId);
      const options = await post("/api/v1/operator-auth/enroll/options", { grant: grant.token });
      expect(options.status).toBe(200);
      const { public_key } = (await options.json()) as { public_key: { challenge: string; rp: { id?: string } } };
      const response = await pk.register(public_key, ORIGIN);

      // Make a real isolated D1 state transition at the commit boundary
      // while the HTTP/WebAuthn pipeline and transaction stay real.
      const expires = new Date(Date.now() - 1_000).toISOString();
      const atCommit = vi.fn(async (statements: D1PreparedStatement[]) => {
        switch (condition) {
          case "expires":
            await db.prepare("UPDATE operator_enrollment_grants SET expires_at = ? WHERE id = ?").bind(expires, grant.id).run();
            break;
          case "challenge expires":
            await db.prepare("UPDATE auth_challenges SET expires_at = ? WHERE grant_id = ?").bind(expires, grant.id).run();
            break;
          case "operator disabled":
            await disableOperator(db, operatorId);
            break;
        }
        return db.batch(statements);
      });
      const verified = await app.request(
        "/api/v1/operator-auth/enroll/verify",
        { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ grant: grant.token, response }) },
        testEnvBindings({ SHOP_DB: { prepare: db.prepare.bind(db), batch: atCommit } }),
      );
      expect(atCommit).toHaveBeenCalledOnce();
      expect(verified.status).toBe(401);
      expect(verified.headers.get("set-cookie")).toBeNull();
      expect(await db.prepare("SELECT consumed_at FROM operator_enrollment_grants WHERE id = ?").bind(grant.id).first()).toEqual({ consumed_at: null });
      expect(await db.prepare("SELECT COUNT(*) AS n FROM operator_passkeys").first()).toEqual({ n: 0 });
    },
  );
});

describe("3.2 sign-in", () => {
  it("a verified passkey opens an HttpOnly, Secure, SameSite=Strict owner session", async () => {
    const pk = await FakePasskey.create();
    await enroll(pk);
    const { res, token } = await signIn(pk);
    expect(res.status).toBe(200);
    const set = res.headers.get("set-cookie") ?? "";
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/Secure/i);
    expect(set).toMatch(/SameSite=Strict/i);
    expect(set).toMatch(/Path=\//);
    const me = await get("/api/v1/owner/me", cookie(token as string));
    expect(me.status).toBe(200);
    const body = ownerMeSchema.parse(await me.json());
    expect(body.display_name).toBe("Akbarshoh");
  });

  it("an assertion without user verification is refused", async () => {
    const pk = await FakePasskey.create();
    await enroll(pk);
    const { res, token } = await signIn(pk, 0x01);
    expect(res.status).toBe(401);
    expect(token).toBeNull();
  });

  it("a challenge works once, and only from the Shop origin", async () => {
    const pk = await FakePasskey.create();
    await enroll(pk);
    const opts = (await (await post("/api/v1/operator-auth/login/options", {})).json()) as { public_key: { challenge: string } };
    const foreign = await pk.assert(opts.public_key, "https://evil.example");
    expect((await post("/api/v1/operator-auth/login/verify", { response: foreign })).status).toBe(401);
    // The failed try used up the challenge.
    const retry = await pk.assert(opts.public_key, ORIGIN);
    expect((await post("/api/v1/operator-auth/login/verify", { response: retry })).status).toBe(401);
  });

  it("ceremonies refuse another origin and other methods", async () => {
    const res = await app.request(
      "/api/v1/operator-auth/login/options",
      { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" },
      testEnvBindings({ SHOP_DB: db }),
    );
    expect(res.status).toBe(403);
    expect((await get("/api/v1/operator-auth/login/options")).status).toBe(405);
  });

  it("a customer login never opens admin", async () => {
    const customer = await issueCredential(db, { kind: "customer", ref: "cust-a", ttlSeconds: 3600 });
    expect((await get("/api/v1/owner/me", cookie(customer.token))).status).toBe(403);
    expect((await get("/api/v1/owner/me", { Authorization: `Bearer ${customer.token}` })).status).toBe(401);
  });

  it("logout, passkey revocation and expiry each end the session", async () => {
    const pk = await FakePasskey.create();
    await enroll(pk);
    const a = (await signIn(pk)).token as string;
    expect((await post("/api/v1/operator-auth/logout", {}, cookie(a))).status).toBe(200);
    expect((await get("/api/v1/owner/me", cookie(a))).status).toBe(401);

    const b = (await signIn(pk)).token as string;
    await revokePasskey(db, pk.id);
    expect((await get("/api/v1/owner/me", cookie(b))).status).toBe(401);
    expect((await signIn(pk)).res.status).toBe(401);

    const stale = await issueCredential(db, { kind: "owner", ref: "o", ttlSeconds: 60, now: new Date(Date.now() - 3600_000) });
    expect((await get("/api/v1/owner/me", cookie(stale.token))).status).toBe(401);
  });
});

describe("3.2 pause and step-up", () => {
  async function owner() {
    const pk = await FakePasskey.create();
    await enroll(pk);
    return { pk, token: (await signIn(pk)).token as string };
  }

  it("pausing is immediate; resuming needs a passkey step-up for that exact request", async () => {
    const { pk, token } = await owner();
    const pause = await post("/api/v1/owner/pauses/new_orders", { active: true, expected_revision: 1, reason: "Санҷиш" }, { ...cookie(token), "Idempotency-Key": key() });
    expect(pause.status).toBe(200);
    expect(await pause.json()).toMatchObject({ scope: "new_orders", active: true, revision: 2 });

    const resumeBody = { active: false, expected_revision: 2 };
    const noReceipt = await post("/api/v1/owner/pauses/new_orders", resumeBody, { ...cookie(token), "Idempotency-Key": key() });
    expect(noReceipt.status).toBe(403);
    expect(await noReceipt.json()).toEqual({ error: { code: "step_up_required" } });

    // A receipt for a different body does not fit.
    const other = await stepUp(pk, token, "shop.set_pause", "new_orders", { active: false, expected_revision: 2, reason: "x" });
    const wrong = await post("/api/v1/owner/pauses/new_orders", resumeBody, { ...cookie(token), "Idempotency-Key": key(), "X-Step-Up-Receipt": other.receipt_id as string });
    expect(wrong.status).toBe(403);

    const right = await stepUp(pk, token, "shop.set_pause", "new_orders", resumeBody);
    const k = key();
    const resumed = await post("/api/v1/owner/pauses/new_orders", resumeBody, { ...cookie(token), "Idempotency-Key": k, "X-Step-Up-Receipt": right.receipt_id as string });
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).toMatchObject({ active: false, revision: 3 });

    // The receipt was consumed with the write: a new key cannot reuse it.
    const reuse = await post("/api/v1/owner/pauses/new_orders", { active: false, expected_revision: 3 }, { ...cookie(token), "Idempotency-Key": key(), "X-Step-Up-Receipt": right.receipt_id as string });
    expect(reuse.status).toBe(403);
    // The same key and body replay the result without a new receipt use.
    const replay = await post("/api/v1/owner/pauses/new_orders", resumeBody, { ...cookie(token), "Idempotency-Key": k, "X-Step-Up-Receipt": right.receipt_id as string });
    expect(replay.status).toBe(200);
  });

  it("a stale revision conflicts and a reused key with a new body is refused", async () => {
    const { token } = await owner();
    const k = key();
    expect((await post("/api/v1/owner/pauses/automation", { active: true, expected_revision: 1 }, { ...cookie(token), "Idempotency-Key": k })).status).toBe(200);
    const stale = await post("/api/v1/owner/pauses/automation", { active: true, expected_revision: 1, reason: "x" }, { ...cookie(token), "Idempotency-Key": key() });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: { code: "revision_conflict" } });
    const reused = await post("/api/v1/owner/pauses/automation", { active: true, expected_revision: 2 }, { ...cookie(token), "Idempotency-Key": k });
    expect(await reused.json()).toEqual({ error: { code: "operation_key_reused" } });
    const unknown = await post("/api/v1/owner/pauses/everything", { active: true, expected_revision: 1 }, { ...cookie(token), "Idempotency-Key": key() });
    expect(unknown.status).toBe(404);
    const extra = await post("/api/v1/owner/pauses/automation", { active: true, expected_revision: 2, role: "owner" }, { ...cookie(token), "Idempotency-Key": key() });
    expect(extra.status).toBe(400);
  });

  it("a scoped pause stops new commitments in its scope and keeps obligations", async () => {
    const later = new Date(Date.now() + 3600_000).toISOString();
    const customer: Principal = { kind: "customer", ref: "c", credentialId: "x", expiresAt: later, scopes: [] };
    const owner: Principal = { kind: "owner", ref: "o", credentialId: "y", expiresAt: later, scopes: [] };
    const agent: Principal = { kind: "agent", ref: "a", credentialId: "z", expiresAt: later, scopes: ["catalog.prepare"] };
    const submit = { action: "order.submit_custom_request", resource: { type: "order" as const }, fields: ["request_text"], operationKey: key() };
    const prepare = { action: "offer.prepare_draft", resource: { type: "offer" as const }, fields: ["title_tj"], operationKey: key(), expectedRevision: 1 };
    const confirm = { action: "payment.confirm_receipt", resource: { type: "payment" as const }, operationKey: key(), expectedRevision: 1 };
    const read = { action: "order.read", resource: { type: "order" as const, ownerRef: "c" } };

    const newOrders = new Set(["new_orders"] as const);
    expect(authorize(customer, submit, new Date(), undefined, newOrders)).toMatchObject({ allow: false, code: "paused" });
    expect(authorize(customer, read, new Date(), undefined, newOrders).allow).toBe(true);
    expect(authorize(owner, confirm, new Date(), undefined, newOrders).allow).toBe(true);
    expect(authorize(agent, prepare, new Date(), undefined, newOrders).allow).toBe(true);

    const automation = new Set(["automation"] as const);
    expect(authorize(agent, prepare, new Date(), undefined, automation)).toMatchObject({ allow: false, code: "paused" });
    expect(authorize(owner, prepare, new Date(), undefined, automation).allow).toBe(true);
    expect(authorize(customer, submit, new Date(), undefined, automation).allow).toBe(true);
  });

  it("a pause that lands after authorization still stops the write", async () => {
    const { token } = await owner();
    await db.batch([
      db.prepare("CREATE TABLE fixture_item (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, last_operation_key TEXT, label TEXT)"),
      db.prepare("INSERT INTO fixture_item (id, revision, label) VALUES ('item-1', 1, 'start')"),
    ]);
    expect((await post("/api/v1/owner/pauses/automation", { active: true, expected_revision: 1 }, { ...cookie(token), "Idempotency-Key": key() })).status).toBe(200);
    const agentCred = await issueCredential(db, { kind: "agent", ref: "a", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
    const result = await guardedWrite(db, {
      table: "fixture_item",
      id: "item-1",
      expectedRevision: 1,
      operation: { key: key(), actor: "agent:a", action: "offer.prepare_draft", payloadHash: "h" },
      credentialId: agentCred.id,
      pauseScopes: ["automation"],
      set: { label: "new" },
    });
    expect(result).toEqual({ outcome: "paused" });
    expect(await db.prepare("SELECT revision FROM fixture_item").first()).toEqual({ revision: 1 });
  });

  it("an agent or customer cannot change a pause", async () => {
    const agentCred = await issueCredential(db, { kind: "agent", ref: "a", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
    const res = await post("/api/v1/owner/pauses/new_orders", { active: false, expected_revision: 1 }, { ...cookie(agentCred.token), "Idempotency-Key": key() });
    expect(res.status).toBe(403);
  });
});

describe("review fixes after 3.2", () => {
  async function owner() {
    const pk = await FakePasskey.create();
    const { operatorId } = await enroll(pk);
    const { token } = await signIn(pk);
    return { pk, operatorId, token: token as string };
  }

  it("disabling an operator ends its open sessions for reads at once", async () => {
    const { operatorId, token } = await owner();
    expect((await get("/api/v1/owner/me", cookie(token))).status).toBe(200);
    expect((await get("/api/v1/owner/pauses", cookie(token))).status).toBe(200);
    expect(await disableOperator(db, operatorId)).toBe(true);
    expect((await get("/api/v1/owner/me", cookie(token))).status).toBe(401);
    expect((await get("/api/v1/owner/pauses", cookie(token))).status).toBe(401);
    const live = await db
      .prepare("SELECT COUNT(*) AS n FROM auth_credentials WHERE principal_kind = 'owner' AND principal_ref = ? AND revoked_at IS NULL")
      .bind(operatorId)
      .first<{ n: number }>();
    expect(live?.n).toBe(0);
    expect(await disableOperator(db, operatorId)).toBe(false);
  });

  it("a disabled operator's credential is refused even before it is revoked", async () => {
    const { operatorId, token } = await owner();
    // Status changed by itself (no revocation): reads and the guarded write
    // still refuse the credential.
    await db.prepare("UPDATE operators SET status = 'disabled' WHERE id = ?").bind(operatorId).run();
    expect(await resolveCredential(db, token)).toBeNull();
    expect((await get("/api/v1/owner/me", cookie(token))).status).toBe(401);
    const cred = await db.prepare("SELECT id FROM auth_credentials WHERE principal_ref = ? AND revoked_at IS NULL").bind(operatorId).first<{ id: string }>();
    if (cred === null) throw new Error("credential missing");
    const result = await guardedWrite(db, {
      table: "shop_pauses",
      id: "new_orders",
      expectedRevision: 1,
      operation: { key: key(), actor: `owner:${operatorId}`, action: "shop.set_pause", payloadHash: "h" },
      credentialId: cred.id,
      set: { active: 1 },
    });
    expect(result).toEqual({ outcome: "revoked" });
    expect(await db.prepare("SELECT revision, active FROM shop_pauses WHERE id = 'new_orders'").first()).toEqual({ revision: 1, active: 0 });
  });

  it("a write through the pause route stops once the operator is disabled", async () => {
    const { operatorId, token } = await owner();
    await disableOperator(db, operatorId);
    const res = await post("/api/v1/owner/pauses/new_orders", { active: true, expected_revision: 1 }, { ...cookie(token), "Idempotency-Key": key() });
    expect(res.status).toBe(401);
    expect(await db.prepare("SELECT revision FROM shop_pauses WHERE id = 'new_orders'").first()).toEqual({ revision: 1 });
  });

  it("step-up verify refuses a response without a valid id or type with 400, not 500", async () => {
    const { pk, token } = await owner();
    const opts = (await (
      await post("/api/v1/owner/step-up/options", { action: "shop.set_pause", resource_id: "new_orders", body: { active: false, expected_revision: 1 } }, cookie(token))
    ).json()) as { public_key: { challenge: string; rpId?: string } };
    const good = (await pk.assert(opts.public_key, ORIGIN)) as unknown as Record<string, unknown>;
    const noId = { ...good };
    delete noId.id;
    const badType = { ...good, type: "password" };
    const numericId = { ...good, id: 42 };
    for (const response of [noId, badType, numericId, { ...good, type: undefined }]) {
      const res = await post("/api/v1/owner/step-up/verify", { response }, cookie(token));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: "invalid_request" } });
    }
  });

  it("registering a passkey that already exists is refused with 401, and the grant stays unused", async () => {
    const pk = await FakePasskey.create();
    expect((await enroll(pk)).res.status).toBe(201);
    const second = await enroll(pk, "Second");
    expect(second.res.status).toBe(401);
    const grant = await db.prepare("SELECT consumed_at FROM operator_enrollment_grants WHERE id = ?").bind(second.grant.id).first<{ consumed_at: string | null }>();
    expect(grant?.consumed_at).toBeNull();
    expect(await db.prepare("SELECT COUNT(*) AS n FROM operator_passkeys").first()).toEqual({ n: 1 });
  });

  it("a grant that expires before commit cannot be consumed", async () => {
    const pk = await FakePasskey.create();
    const operatorId = await createOperator(db, "Late");
    const grant = await createEnrollmentGrant(db, operatorId);
    const opts = (await (await post("/api/v1/operator-auth/enroll/options", { grant: grant.token })).json()) as {
      public_key: { challenge: string; rp: { id?: string } };
    };
    const response = await pk.register(opts.public_key, ORIGIN);
    // The grant was live when options were made; it expires before verify.
    await db.prepare("UPDATE operator_enrollment_grants SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").bind(grant.id).run();
    expect((await post("/api/v1/operator-auth/enroll/verify", { grant: grant.token, response })).status).toBe(401);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM operator_passkeys").first()).toEqual({ n: 0 });
  });
});

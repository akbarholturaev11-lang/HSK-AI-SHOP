// Step 4.5: owner bridge for the single admin panel. The parent Admin PWA
// signs a short-lived EdDSA assertion; the Shop verifies it and issues its
// own owner credential, usable only as a Bearer token from the parent origin.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { BRIDGE, exchangeAssertion, verifyAssertion } from "../src/auth/bridge";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { payloadHash } from "../src/auth/operator";
import { BindingError, parseBridge, validateEnv } from "../src/env";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

const SHOP = "http://localhost:5173";
const PARENT = "https://hskai.app";

let mf: Miniflare;
let db: D1Database;
let keys: CryptoKeyPair;
let publicKeyB64: string;
let n = 0;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const enc = (v: unknown) => b64(new TextEncoder().encode(JSON.stringify(v)));
const rawKey = async (k: CryptoKey) => new Uint8Array((await crypto.subtle.exportKey("raw", k)) as ArrayBuffer);
const nowS = () => Math.floor(Date.now() / 1000);

async function sign(
  claims: Record<string, unknown> = {},
  { header = { alg: "EdDSA", typ: "JWT" } as Record<string, unknown>, key = keys.privateKey } = {},
): Promise<string> {
  const iat = nowS();
  const payload = {
    iss: BRIDGE.issuer,
    aud: BRIDGE.audience,
    scope: BRIDGE.scope,
    sub: "admin:1001",
    iat,
    exp: iat + 60,
    jti: `jti-test-${String(++n).padStart(10, "0")}`,
    ...claims,
  };
  const input = `${enc(header)}.${enc(payload)}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(input)));
  return `${input}.${b64(sig)}`;
}

const env = (over: Record<string, unknown> = {}) =>
  testEnvBindings({ SHOP_DB: db, PARENT_ADMIN_ORIGIN: PARENT, PARENT_BRIDGE_PUBLIC_KEY: publicKeyB64, ...over });

function exchange(assertion: unknown, origin = PARENT, e = env()) {
  return app.request(
    "/api/v1/owner-bridge",
    { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ assertion }) },
    e,
  );
}

async function token(): Promise<string> {
  const res = await exchange(await sign());
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

const overview = (headers: Record<string, string>, e = env()) => app.request("/api/v1/owner/overview", { headers }, e);

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  await db.prepare("UPDATE operators SET parent_subject = 'admin:1001' WHERE id = 'akbarshoh'").run();
  keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  publicKeyB64 = b64(await rawKey(keys.publicKey));
});
afterEach(async () => {
  await mf?.dispose();
});

describe("configuration", () => {
  it("is off unless both settings are present, and fails closed on a half or bad setting", () => {
    expect(validateEnv(testEnvBindings()).bridge).toBeNull();
    expect(validateEnv(env()).bridge?.parentOrigin).toBe(PARENT);
    expect(() => parseBridge(PARENT, undefined, SHOP)).toThrow(BindingError);
    expect(() => parseBridge(undefined, publicKeyB64, SHOP)).toThrow(BindingError);
    expect(() => parseBridge("http://hskai.app", publicKeyB64, SHOP)).toThrow(BindingError);
    expect(() => parseBridge(`${PARENT}/admin`, publicKeyB64, SHOP)).toThrow(BindingError);
    expect(() => parseBridge(SHOP, publicKeyB64, SHOP)).toThrow(BindingError);
    expect(() => parseBridge(PARENT, "short", SHOP)).toThrow(BindingError);
  });

  it("with the bridge off the exchange does not exist and no cross-origin header is sent", async () => {
    const off = testEnvBindings({ SHOP_DB: db });
    expect((await exchange(await sign(), PARENT, off)).status).toBe(404);
    const pre = await app.request("/api/v1/owner/overview", { method: "OPTIONS", headers: { Origin: PARENT } }, off);
    expect(pre.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("assertion", () => {
  it("a valid assertion verifies", async () => {
    expect(await verifyAssertion(await sign(), await rawKey(keys.publicKey), new Date())).toMatchObject({ sub: "admin:1001" });
  });

  it("refuses a wrong key, issuer, audience, scope, lifetime, time, header or shape", async () => {
    const other = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const iat = nowS();
    const bad = [
      await sign({}, { key: other.privateKey }),
      await sign({ iss: "someone-else" }),
      await sign({ aud: "hsk-ai" }),
      await sign({ scope: "shop.admin" }),
      await sign({ iat, exp: iat + BRIDGE.maxLifetimeSeconds + 1 }),
      await sign({ iat: iat - 300, exp: iat - 200 }),
      await sign({ iat: iat + 600, exp: iat + 660 }),
      await sign({ exp: iat - 1, iat: iat - 30 }),
      await sign({ jti: "short" }),
      await sign({ sub: "" }),
      await sign({ sub: "has space" }),
      await sign({}, { header: { alg: "none" } }),
      await sign({}, { header: { alg: "HS256", typ: "JWT" } }),
      await sign({}, { header: { alg: "EdDSA", kid: "x" } }),
      "a.b",
      "not-a-token",
      `${(await sign()).slice(0, -4)}AAAA`,
      "x".repeat(BRIDGE.maxAssertionLength + 1),
    ];
    for (const a of bad) expect((await exchange(a)).status, a.slice(0, 40)).toBe(401);
    expect((await exchange(42)).status).toBe(400);
  });

  it("each assertion is used once, even when sent twice at the same time", async () => {
    const a = await sign();
    const settings = validateEnv(env()).bridge;
    if (settings === null) throw new Error("bridge off");
    const results = await Promise.all([exchangeAssertion(db, settings, a), exchangeAssertion(db, settings, a)]);
    expect(results.map((r) => r.outcome).sort()).toEqual(["issued", "replayed"]);
    expect((await exchange(a)).status).toBe(401);
  });

  it("an unknown or disabled subject gets nothing", async () => {
    expect((await exchange(await sign({ sub: "admin:9999" }))).status).toBe(401);
    await db.prepare("UPDATE operators SET status = 'disabled' WHERE id = 'akbarshoh'").run();
    expect((await exchange(await sign())).status).toBe(401);
  });

  it("only the parent admin origin may exchange", async () => {
    expect((await exchange(await sign(), SHOP)).status).toBe(403);
    expect((await exchange(await sign(), "https://evil.example")).status).toBe(403);
  });
});

describe("bridge credential", () => {
  it("is an owner credential for the linked operator, 15 minutes, marked as bridge", async () => {
    const t = await token();
    const p = await resolveCredential(db, t);
    expect(p).toMatchObject({ kind: "owner", ref: "akbarshoh", via: "bridge" });
    const minutes = (Date.parse(p?.expiresAt ?? "") - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
  });

  it("reads owner routes as a Bearer token from the parent origin, with exact CORS headers", async () => {
    const t = await token();
    const res = await overview({ Authorization: `Bearer ${t}`, Origin: PARENT });
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBeNull();
    expect(res.headers.get("Vary")).toContain("Origin");
  });

  it("answers the preflight for the parent origin only", async () => {
    const ok = await app.request("/api/v1/owner/overview", { method: "OPTIONS", headers: { Origin: PARENT } }, env());
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
    expect(ok.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
    const other = await app.request("/api/v1/owner/overview", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }, env());
    expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const agentPath = await app.request("/api/v1/agent/jobs/claim", { method: "OPTIONS", headers: { Origin: PARENT } }, env());
    expect(agentPath.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("never works as a cookie, and a Shop session never works as a Bearer from the parent", async () => {
    const t = await token();
    expect((await overview({ Cookie: `__Host-hsk_shop_owner=${t}` })).status).toBe(401);
    expect((await overview({ Authorization: `Bearer ${t}`, Origin: "https://evil.example" })).status).toBe(401);
    const { token: session } = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 600 });
    expect((await overview({ Authorization: `Bearer ${session}`, Origin: PARENT })).status).toBe(401);
    // From the parent origin a cookie is never read.
    expect((await overview({ Cookie: `__Host-hsk_shop_owner=${session}`, Origin: PARENT })).status).toBe(401);
    expect((await overview({ Cookie: `__Host-hsk_shop_owner=${session}` })).status).toBe(200);
  });

  it("stops when the operator is disabled; writes from the parent origin go through the same Shop rules", async () => {
    const t = await token();
    const headers = { Authorization: `Bearer ${t}`, Origin: PARENT, "Content-Type": "application/json", "Idempotency-Key": "bridge-pause-key-0001" };
    const res = await app.request("/api/v1/owner/pauses/new_orders", { method: "POST", headers, body: JSON.stringify({ active: true, expected_revision: 1 }) }, env());
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
    // Resume without a step-up receipt is refused.
    const resumeBody = { active: false, expected_revision: 2 };
    const resumeNoStepUp = await app.request(
      "/api/v1/owner/pauses/new_orders",
      { method: "POST", headers: { ...headers, "Idempotency-Key": "bridge-pause-key-0002" }, body: JSON.stringify(resumeBody) },
      env(),
    );
    expect(resumeNoStepUp.status).toBe(403);

    // Parent passkey step-up assertion bound to the exact action + payload hash
    // issues a single-use Shop step-up receipt that lets the bridge resume.
    const hash = await payloadHash("shop.set_pause", "new_orders", resumeBody);
    const stepUpAssertion = await sign({ scope: BRIDGE.stepUpScope, action: "shop.set_pause", payload_hash: hash });
    const stepUpRes = await app.request(
      "/api/v1/owner/step-up/bridge",
      { method: "POST", headers: { Authorization: `Bearer ${t}`, Origin: PARENT, "Content-Type": "application/json" }, body: JSON.stringify({ assertion: stepUpAssertion }) },
      env(),
    );
    expect(stepUpRes.status).toBe(200);
    const { receipt_id } = (await stepUpRes.json()) as { receipt_id: string };

    // Replaying the same step-up assertion is refused.
    const replayStepUp = await app.request(
      "/api/v1/owner/step-up/bridge",
      { method: "POST", headers: { Authorization: `Bearer ${t}`, Origin: PARENT, "Content-Type": "application/json" }, body: JSON.stringify({ assertion: stepUpAssertion }) },
      env(),
    );
    expect(replayStepUp.status).toBe(403);

    // Wrong subject, wrong scope, or disallowed action is refused.
    const wrongSub = await sign({ scope: BRIDGE.stepUpScope, sub: "admin:9999", action: "shop.set_pause", payload_hash: hash });
    expect(
      (await app.request("/api/v1/owner/step-up/bridge", { method: "POST", headers: { Authorization: `Bearer ${t}`, Origin: PARENT, "Content-Type": "application/json" }, body: JSON.stringify({ assertion: wrongSub }) }, env())).status,
    ).toBe(403);
    const badAction = await sign({ scope: BRIDGE.stepUpScope, action: "product.create", payload_hash: hash });
    expect(
      (await app.request("/api/v1/owner/step-up/bridge", { method: "POST", headers: { Authorization: `Bearer ${t}`, Origin: PARENT, "Content-Type": "application/json" }, body: JSON.stringify({ assertion: badAction }) }, env())).status,
    ).toBe(403);

    // Non-bridge cookie session cannot call /step-up/bridge.
    const { token: cookieSession } = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 600 });
    const freshAssertion = await sign({ scope: BRIDGE.stepUpScope, action: "shop.set_pause", payload_hash: hash });
    expect(
      (await app.request("/api/v1/owner/step-up/bridge", { method: "POST", headers: { Cookie: `__Host-hsk_shop_owner=${cookieSession}`, Origin: SHOP, "Content-Type": "application/json" }, body: JSON.stringify({ assertion: freshAssertion }) }, env())).status,
    ).toBe(403);

    // Using the receipt resumes the pause cleanly.
    const resumed = await app.request(
      "/api/v1/owner/pauses/new_orders",
      { method: "POST", headers: { ...headers, "Idempotency-Key": "bridge-pause-key-0003", "X-Step-Up-Receipt": receipt_id }, body: JSON.stringify(resumeBody) },
      env(),
    );
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).toMatchObject({ scope: "new_orders", active: false, revision: 3 });

    await db.prepare("UPDATE operators SET status = 'disabled' WHERE id = 'akbarshoh'").run();
    expect((await overview({ Authorization: `Bearer ${t}`, Origin: PARENT })).status).toBe(401);
  });

  it("only owner credentials can be bridge credentials", async () => {
    await expect(issueCredential(db, { kind: "agent", ref: "a", ttlSeconds: 60, scopes: ["jobs.run"], via: "bridge" })).rejects.toThrow();
    await expect(
      db.prepare("INSERT INTO auth_credentials (id, principal_kind, principal_ref, token_digest, expires_at, via) VALUES ('x', 'agent', 'a', ?, '2099-01-01T00:00:00Z', 'bridge')").bind("0".repeat(64)).run(),
    ).rejects.toThrow();
  });
});

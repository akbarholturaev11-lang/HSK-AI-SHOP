import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { MCP_CATALOG_DRAFT_TOOL, MCP_JOB_TOOLS, PRODUCT_SAVE_TOOL } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { digestToken, issueCredential, resolveCredential } from "../src/auth/credentials";
import {
  beginLogin, beginRegistration, createEnrollmentGrant, createOperator, finishLogin, finishRegistration,
} from "../src/auth/operator";
import { createD1PricePolicy } from "../src/catalog/publication";
import { FakePasskey } from "./fake-authenticator";
import { applyMigrations, localStack, testEnvBindings } from "./helpers";

const origin = "https://shop.hskai.app";
const rp = { origin, rpId: "shop.hskai.app" };
const base = "/api/v1/owner/agent-access/catalog";
const agentPath = "/api/v1/agent/mcp";
let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;

beforeEach(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
});
afterEach(async () => { await mf?.dispose(); });

function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: origin, "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, testEnvBindings({
    SHOP_DB: db, SHOP_MEDIA: media, SHOP_ENV: "production", SHOP_ORIGIN: origin,
    ASSETS: { fetch: () => Promise.resolve(new Response(null, { status: 404 })) },
  }));
}

async function operator() {
  const owner = await createOperator(db, "Fixture operator");
  const passkey = await FakePasskey.create();
  const enrollment = await createEnrollmentGrant(db, owner);
  const registration = await beginRegistration(db, rp, enrollment.token);
  if (!registration) throw Error("missing registration");
  expect(await finishRegistration(db, rp, enrollment.token, await passkey.register(registration, origin))).toBe(true);
  const login = await finishLogin(db, rp, await passkey.assert(await beginLogin(db, rp), origin));
  if (!login) throw Error("missing login");
  return { passkey, headers: { Cookie: `__Host-hsk_shop_owner=${login.token}` }, token: login.token };
}

function token() {
  const random = Buffer.from(crypto.getRandomValues(new Uint8Array(32)));
  return "hska_" + random.toString("base64url");
}

const op = "fixture-agent-grant-op-00001";
type Input = { name: string; digest: string; ttl_days?: number };
type Owner = Awaited<ReturnType<typeof operator>>;
async function approval(owner: Owner, body: Input, key = op) {
  const options = await call("/api/v1/owner/step-up/options", {
    action: "credential.grant_catalog", resource_id: body.name,
    body: { purpose: "guarded_create", operation_key: key, body },
  }, owner.headers);
  expect(options.status).toBe(200);
  const { public_key } = await options.json() as { public_key: Parameters<FakePasskey["assert"]>[0] };
  const receipt = await call("/api/v1/owner/step-up/verify", {
    response: await owner.passkey.assert(public_key, origin),
  }, owner.headers);
  expect(receipt.status).toBe(200);
  const { receipt_id } = await receipt.json() as { receipt_id: string };
  return { ...owner.headers, "Idempotency-Key": key, "X-Step-Up-Receipt": receipt_id };
}

const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
const count = async (sql: string) => (await db.prepare(sql).first<{ n: number }>())?.n;

it("connects the named client by owner Passkey and revokes it on the mounted production-shaped MCP", async () => {
  const owner = await operator();
  const bearer = token();
  const agent = { Authorization: `Bearer ${bearer}` };
  const input = { name: "bro-shop", digest: await digestToken(bearer) };
  expect((await call(agentPath, list, agent)).status).toBe(401);
  expect((await call(base, input, { ...owner.headers, "Idempotency-Key": op })).status).toBe(403);
  const headers = await approval(owner, input);
  const first = await call(base, input, headers);
  expect(first.status).toBe(201);
  const row = await first.json() as { id: string; name: string; expires_at: string };
  expect(row).toEqual({ id: expect.any(String), name: "bro-shop", expires_at: expect.any(String) });
  expect(await (await call(base, input, headers)).json()).toEqual(row);
  const newKey = "fixture-agent-grant-op-00002";
  expect((await call(base, input, { ...headers, "Idempotency-Key": newKey })).status).toBe(403);
  expect((await call(base, input, await approval(owner, input, newKey))).status).toBe(409);
  expect(await resolveCredential(db, bearer)).toMatchObject({ kind: "agent", scopes: ["catalog.prepare", "jobs.run", "routine.work"], ref: "shop-catalog:bro-shop:" + row.id });
  expect(await (await call(base, undefined, owner.headers)).json()).toEqual({ credentials: [row] });
  const tools = await call(agentPath, list, agent);
  expect(tools.status).toBe(200);
  const listed = await tools.text();
  for (const name of [PRODUCT_SAVE_TOOL, "intake_resume", ...Object.keys(MCP_JOB_TOOLS)]) expect(listed).toContain(`"${name}"`);
  const jobs = await call(agentPath, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "job_claim", arguments: { operation_key: "fixture-agent-claim-00001" } } }, agent);
  expect(await jobs.json()).toMatchObject({ result: { isError: false, structuredContent: { job: null } } });
  const draft = await call(agentPath, { jsonrpc: "2.0", id: 2, method: "tools/call", params: {
    name: MCP_CATALOG_DRAFT_TOOL, arguments: {
      operation_key: "fixture-agent-draft-00001", slug: "fixture-hsk-copybook",
      title_tj: "Дафтари санҷишӣ", title_ru: "Тестовая тетрадь", categories: ["writing"],
    },
  } }, agent);
  expect(await draft.json()).toMatchObject({ result: {
    isError: false, structuredContent: { product_id: expect.any(String) },
  } });
  const secondBearer = token();
  const secondInput = { name: input.name, digest: await digestToken(secondBearer) };
  const second = await call(base, secondInput, await approval(owner, secondInput, "fixture-agent-grant-op-00003"));
  expect(second.status).toBe(201);
  const otherRow = await second.json() as { id: string; expires_at: string; name: string };
  expect(otherRow.name).toBe(row.name);
  expect(otherRow.id).not.toBe(row.id);
  expect(await resolveCredential(db, secondBearer)).toMatchObject({ ref: "shop-catalog:bro-shop:" + otherRow.id });
  expect((await call(base + "/" + row.id + "/revoke", {}, agent)).status).toBe(401);
  expect((await call(base + "/" + row.id + "/revoke", {}, owner.headers)).status).toBe(200);
  expect((await call(base + "/" + row.id + "/revoke", {}, owner.headers)).status).toBe(200);
  expect((await call(agentPath, list, agent)).status).toBe(401);
  expect(await (await call(base, undefined, owner.headers)).json()).toEqual({ credentials: [otherRow] });
  expect((await call(agentPath, list, { Authorization: `Bearer ${secondBearer}` })).status).toBe(200);
  expect(await count("SELECT COUNT(*) AS n FROM auth_credentials WHERE principal_kind = 'agent'")).toBe(2);
  expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'credential.revoke'")).toBe(1);
  expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'credential.grant_catalog'")).toBe(2);
  const journal = await db.prepare("SELECT result FROM operation_journal WHERE operation_key = ?").bind(op).first();
  expect(JSON.stringify(journal)).not.toContain(input.digest);
});

it("connects for the number of days the owner approved with the Passkey", async () => {
  const owner = await operator();
  const input = { name: "claude-code", digest: await digestToken(token()), ttl_days: 30 };
  const headers = await approval(owner, input);
  // The approved length cannot be changed afterwards, and only the offered ones exist.
  expect((await call(base, { ...input, ttl_days: 90 }, headers)).status).toBe(403);
  expect((await call(base, { ...input, ttl_days: 365 }, headers)).status).toBe(400);
  const granted = await call(base, input, headers);
  expect(granted.status).toBe(201);
  const { expires_at } = await granted.json() as { expires_at: string };
  expect(Math.round((Date.parse(expires_at) - Date.now()) / 86_400_000)).toBe(30);
});

it("rejects altered requests, agent self-grants and a Passkey approval from another owner session", async () => {
  const owner = await operator();
  const other = await operator();
  const input = { name: "bro-shop", digest: await digestToken(token()) };
  const headers = await approval(owner, input);
  const agent = await issueCredential(db, { kind: "agent", ref: "fixture-agent", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
  expect((await call(base, input, { Authorization: `Bearer ${agent.token}` })).status).toBe(401);
  expect((await call(base, { ...input, scopes: ["jobs.run"] }, headers)).status).toBe(400);
  expect((await call(base, { ...input, name: "different-agent" }, headers)).status).toBe(403);
  expect((await call(base, input, { ...headers, ...other.headers })).status).toBe(403);
  expect((await call(base, input, { ...headers, Origin: "https://other.example" })).status).toBe(403);
  const ownerPrincipal = await resolveCredential(db, owner.token);
  if (ownerPrincipal === null) throw Error("owner fixture missing");
  await db.prepare("UPDATE auth_credentials SET revoked_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), ownerPrincipal.credentialId).run();
  expect((await call(base, input, headers)).status).toBe(401);
  expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'credential.grant_catalog'")).toBe(0);
});

it("saves exact inactive receiving details only after standalone Passkey; retries do not open payments", async () => {
  const auth = await operator();
  const other = await operator();
  const path = "/api/v1/owner/receiving-methods/drafts";
  const key = "fixture-private-receiving-draft-op";
  const body = { bank_name: "Fixture Bank", recipient_name: "Fixture Receiver", account_or_card: "TEST00001234" };
  const authHeaders = { ...auth.headers, "Idempotency-Key": key };
  expect((await call(path, body, authHeaders)).status).toBe(403);

  const options = await call("/api/v1/owner/step-up/options", {
    action: "receiving.prepare_draft", resource_id: "shop-receiving-draft",
    body: { purpose: "guarded_create", operation_key: key, body },
  }, auth.headers);
  expect(options.status).toBe(200);
  const { public_key } = await options.json() as { public_key: Parameters<FakePasskey["assert"]>[0] };
  const proof = await call("/api/v1/owner/step-up/verify", {
    response: await auth.passkey.assert(public_key, origin),
  }, auth.headers);
  expect(proof.status).toBe(200);
  const { receipt_id } = await proof.json() as { receipt_id: string };
  const approved = { ...authHeaders, "X-Step-Up-Receipt": receipt_id };
  expect((await call(path, body, { ...approved, ...other.headers })).status).toBe(403);
  expect((await call(path, { ...body, account_or_card: "TEST00005678" }, approved)).status).toBe(403);
  expect((await call(path, { ...body, active: true, verified: true }, approved)).status).toBe(400);
  for (const response of await Promise.all([call(path, body, approved), call(path, body, approved)])) {
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.json()).toEqual({ version: 1, inactive: true });
  }
  expect(await db.prepare("SELECT COUNT(*) n, active, verified FROM receiving_methods").first()).toEqual({ n: 1, active: 0, verified: 0 });
  expect(await db.prepare("SELECT COUNT(*) n, active, verified FROM receiving_method_versions").first()).toEqual({ n: 1, active: 0, verified: 0 });
  expect(await db.prepare("SELECT COUNT(*) n FROM payment_instructions").first()).toEqual({ n: 0 });
  const view = await call("/api/v1/owner/receiving-methods", undefined, auth.headers);
  expect(view.status).toBe(200);
  const json = await view.text();
  expect(json).not.toMatch(/TEST00001234|Fixture Receiver/);
  expect(JSON.parse(json)).toMatchObject({ methods: [{ account_or_card: "•••• 1234", active: false, verified: false }] });
});

it("saves the owner's margin limits with a Passkey, which is what lets a product be published", async () => {
  const auth = await operator();
  const path = "/api/v1/owner/finance/settings";
  const target = "shop-finance-settings";
  const body = { expected_version: 0, budget_tjs_minor: null, protected_reserve_tjs_minor: null, min_margin_bps: 2000, target_margin_bps: 3000 };
  const approve = async (key: string, value: object) => {
    const options = await call("/api/v1/owner/step-up/options", {
      action: "finance.settings_update", resource_id: target, body: { purpose: "guarded_create", operation_key: key, body: value },
    }, auth.headers);
    expect(options.status).toBe(200);
    const { public_key } = await options.json() as { public_key: Parameters<FakePasskey["assert"]>[0] };
    const proof = await call("/api/v1/owner/step-up/verify", { response: await auth.passkey.assert(public_key, origin) }, auth.headers);
    const { receipt_id } = await proof.json() as { receipt_id: string };
    return { ...auth.headers, "Idempotency-Key": key, "X-Step-Up-Receipt": receipt_id };
  };
  const price = { offerId: "ofr_x", skuId: "sku_x", channel: "laklak" as const, priceTjsMinor: 3900, verifiedSourceCost: null, now: new Date() };
  expect(await createD1PricePolicy(db)(price)).toEqual({ ok: false, reason: "missing_margin_policy" });

  const key = "fixture-finance-settings-op-1";
  expect((await call(path, body, { ...auth.headers, "Idempotency-Key": key })).status).toBe(403);
  const first = await approve(key, body);
  const agent = await issueCredential(db, { kind: "agent", ref: "fixture-agent", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
  expect((await call(path, body, { ...first, Cookie: "", Authorization: `Bearer ${agent.token}` })).status).toBe(401);
  expect((await call(path, { ...body, min_margin_bps: 1000 }, first)).status).toBe(403);
  for (const wrong of [{ ...body, min_margin_bps: 4000 }, { ...body, budget_tjs_minor: -1 }, { ...body, note: "x" }]) {
    expect((await call(path, wrong, first)).status).toBe(400);
  }
  for (const response of [await call(path, body, first), await call(path, body, first)]) {
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.json()).toEqual({ version: 1 });
  }
  expect(await createD1PricePolicy(db)(price)).toEqual({ ok: true, policyRevision: 1, contributionMarginBps: null });

  // Two approved saves over the same version: exactly one wins and nothing is overwritten.
  const next = { ...body, expected_version: 1, budget_tjs_minor: 100_000 };
  const rival = { ...next, budget_tjs_minor: 200_000 };
  const [a, b] = [await approve("fixture-finance-settings-op-2", next), await approve("fixture-finance-settings-op-3", rival)];
  const both = await Promise.all([call(path, next, a), call(path, rival, b)]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await count("SELECT COUNT(*) AS n FROM finance_settings_versions")).toBe(2);
  expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'finance.settings_update'")).toBe(2);
  expect(await count("SELECT COUNT(*) AS n FROM payment_instructions")).toBe(0);
});

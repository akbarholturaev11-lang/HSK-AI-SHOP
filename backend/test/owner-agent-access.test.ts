import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { MCP_CATALOG_DRAFT_TOOL } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { digestToken, issueCredential, resolveCredential } from "../src/auth/credentials";
import {
  beginLogin, beginRegistration, createEnrollmentGrant, createOperator, finishLogin, finishRegistration,
} from "../src/auth/operator";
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
type Input = { name: string; digest: string };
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
  expect(await resolveCredential(db, bearer)).toMatchObject({ kind: "agent", scopes: ["catalog.prepare"], ref: "shop-catalog:bro-shop:" + row.id });
  expect(await (await call(base, undefined, owner.headers)).json()).toEqual({ credentials: [row] });
  const tools = await call(agentPath, list, agent);
  expect(tools.status).toBe(200);
  expect(await tools.text()).toContain(MCP_CATALOG_DRAFT_TOOL);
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

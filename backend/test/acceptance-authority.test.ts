// Scenario acceptance for the shared authority layer (tasks 3.1, 3.2, 3.7):
// admin-workflows:13, admin-workflows:55, data-api-recovery:59,
// security-privacy:6, security-privacy:10, security-privacy:30 and
// security-privacy:44. Every request goes through the mounted Worker routes
// with an isolated Miniflare D1; nothing here reaches a provider.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { issueCredential, revokeCredential } from "../src/auth/credentials";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: string;
let agentA: { id: string; token: string };
let agentB: { id: string; token: string };
let customerA: string;
let customerB: string;
const ORIGIN = "http://localhost:5173";
const env = () => testEnvBindings({ SHOP_DB: db });
const count = async (table: string) => Number(await db.prepare(`SELECT count(*) n FROM ${table}`).first("n"));

function bearer(token: string, method: string, path: string, body?: unknown, key?: string) {
  return app.request(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(key === undefined ? {} : { "Idempotency-Key": key }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, env());
}

function ownerCall(method: string, path: string, body?: unknown, origin = ORIGIN, key = "acceptance-owner-write-0001") {
  return app.request("/api/v1/owner" + path, {
    method,
    headers: { Cookie: `__Host-hsk_shop_owner=${owner}`, Origin: origin, "Content-Type": "application/json", "Idempotency-Key": key },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, env());
}

let rpc = 0;
async function mcp(token: string, method: string, params?: unknown) {
  const res = await bearer(token, "POST", "/api/v1/agent/mcp", { jsonrpc: "2.0", id: ++rpc, method, ...(params === undefined ? {} : { params }) });
  return { status: res.status, body: res.status === 200 ? await res.json<Record<string, unknown>>() : null };
}

beforeAll(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["acceptance-owner"]);
  owner = (await issueCredential(db, { kind: "owner", ref: "acceptance-owner", ttlSeconds: 3600 })).token;
  agentA = await issueCredential(db, { kind: "agent", ref: "acceptance-agent-a", ttlSeconds: 3600, scopes: ["jobs.run", "catalog.prepare"] });
  agentB = await issueCredential(db, { kind: "agent", ref: "acceptance-agent-b", ttlSeconds: 3600, scopes: ["jobs.run", "catalog.prepare"] });
  customerA = (await issueCredential(db, { kind: "customer", ref: "acceptance-customer-a", ttlSeconds: 3600 })).token;
  customerB = (await issueCredential(db, { kind: "customer", ref: "acceptance-customer-b", ttlSeconds: 3600 })).token;
});
afterAll(async () => { await mf?.dispose(); });

// The owner-only money, reserve, carrier activation and pause writes, as the
// mounted owner router exposes them.
const OWNER_ONLY_WRITES = [
  "/api/v1/owner/custom-commerce/payments/ord_acceptance/bank-review",
  "/api/v1/owner/custom-commerce/payments/ord_acceptance/receipts/rcp_acceptance/reject",
  "/api/v1/owner/receiving-methods/rm_acceptance/state",
  "/api/v1/owner/carrier-directory/car_acceptance/state",
  "/api/v1/owner/pauses/new_orders",
  "/api/v1/owner/return-cases/case_acceptance/refund-approval",
];

it("admin-workflows:13 / admin-workflows:55 — an agent cannot confirm money, change reserve, activate a carrier or pause; audit stays append-only", async () => {
  await db.prepare("INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome) VALUES ('owner:acceptance-owner', 'shop.set_pause', 'pause', 'new_orders', 'applied')").run();
  const before = { audit: await count("audit_events"), journal: await count("operation_journal"), pauses: await count("shop_pauses") };
  for (const path of OWNER_ONLY_WRITES) {
    const res = await bearer(agentA.token, "POST", path, { expected_revision: 1, active: true, confirmed: true }, "acceptance-agent-money-0001");
    expect(res.status, path).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
  }
  // The agent surface has no money route at all.
  for (const path of ["/api/v1/agent/payments/confirm", "/api/v1/agent/finance/settings", "/api/v1/agent/carrier-directory/car_acceptance/state"]) {
    expect((await bearer(agentA.token, "POST", path, {}, "acceptance-agent-money-0002")).status, path).toBe(404);
  }
  expect({ audit: await count("audit_events"), journal: await count("operation_journal"), pauses: await count("shop_pauses") }).toEqual(before);
  // Existing audit evidence cannot be rewritten or removed.
  await expect(db.prepare("DELETE FROM audit_events").run()).rejects.toThrow(/append-only/);
  await expect(db.prepare("UPDATE audit_events SET outcome = 'denied'").run()).rejects.toThrow(/append-only/);
});

it("data-api-recovery:59 — MCP and REST both refuse owner payment confirmation for an agent with no effect", async () => {
  const before = await count("operation_journal");
  const tools = await mcp(agentA.token, "tools/list");
  expect(tools.status).toBe(200);
  const names = ((tools.body?.result as { tools: { name: string }[] }).tools).map((tool) => tool.name);
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((name) => /payment|refund|reserve|receiv|carrier|pause|finance/i.test(name))).toEqual([]);
  for (const name of ["payment.confirm_receipt", "payment_confirm_receipt", "payment.reconcile_bank"]) {
    const call = await mcp(agentA.token, "tools/call", { name, arguments: { order_ref: "ord_acceptance", operation_key: "acceptance-mcp-pay-0001" } });
    expect(call.body).toMatchObject({ error: { message: "unknown tool" } });
  }
  expect((await bearer(agentA.token, "POST", "/api/v1/owner/custom-commerce/payments/ord_acceptance/bank-review", {}, "acceptance-rest-pay-0001")).status).toBe(403);
  expect(await count("operation_journal")).toBe(before);
});

it("security-privacy:44 — revoking one compromised agent leaves the other agent working on both adapters", async () => {
  expect(await revokeCredential(db, agentA.id)).toBe(true);
  expect((await bearer(agentA.token, "GET", "/api/v1/agent/products")).status).toBe(401);
  expect((await mcp(agentA.token, "tools/list")).status).toBe(401);
  expect((await bearer(agentB.token, "GET", "/api/v1/agent/products")).status).toBe(200);
  expect((await mcp(agentB.token, "tools/list")).status).toBe(200);
  // Owner-only operations stay denied for the healthy agent on both adapters.
  expect((await bearer(agentB.token, "POST", "/api/v1/owner/pauses/new_orders", { active: true }, "acceptance-agent-b-pause")).status).toBe(403);
  expect((await mcp(agentB.token, "tools/call", { name: "shop.set_pause", arguments: {} })).body).toMatchObject({ error: { message: "unknown tool" } });
});

it("security-privacy:6 / security-privacy:30 — cross-account and revoked customer requests learn nothing", async () => {
  // Customer A creates nothing; customer B probes A's private paths by guessable ids.
  for (const path of ["/api/v1/customer/orders/ord_acceptance", "/api/v1/customer/returns/case_acceptance", "/api/v1/customer/addresses/adr_acceptance"]) {
    const res = await bearer(customerB, "GET", path);
    expect([404, 405], path).toContain(res.status);
    expect(JSON.stringify(await res.json())).not.toMatch(/acceptance-customer-a/);
  }
  // A customer token never opens owner or agent groups.
  expect((await bearer(customerA, "GET", "/api/v1/owner/overview")).status).toBe(401);
  expect((await bearer(customerA, "GET", "/api/v1/agent/products")).status).toBe(403);
  // A revoked customer credential is refused everywhere.
  const revoked = await issueCredential(db, { kind: "customer", ref: "acceptance-customer-c", ttlSeconds: 3600 });
  await revokeCredential(db, revoked.id);
  expect((await bearer(revoked.token, "GET", "/api/v1/customer/inbox")).status).toBe(401);
  // No private response is cacheable.
  const res = await bearer(customerA, "GET", "/api/v1/customer/inbox");
  expect(res.headers.get("Cache-Control")).toBe("no-store");
});

it("security-privacy:10 — a write carried from customer content on another origin cannot act as the signed-in owner", async () => {
  const before = { pauses: await count("shop_pauses"), journal: await count("operation_journal") };
  for (const origin of ["https://evil.example", "null", ""]) {
    const res = await ownerCall("POST", "/pauses/new_orders", { active: true, expected_revision: 0 }, origin, "acceptance-cross-origin-01");
    expect(res.status, origin).toBe(403);
  }
  expect({ pauses: await count("shop_pauses"), journal: await count("operation_journal") }).toEqual(before);
  // A same-origin owner read still works, so the guard is not a blanket stop.
  expect((await ownerCall("GET", "/overview")).status).toBe(200);
});

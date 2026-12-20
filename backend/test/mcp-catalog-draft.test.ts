import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { MCP_CATALOG_DRAFT_TOOL } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential, resolveCredential, revokeCredential } from "../src/auth/credentials";
import { applyMigrations, journalLookupBarrier, localStack, seedOperators, testEnvBindings } from "./helpers";

const baseDraft = {
  operation_key: "fixture-mcp-draft-op-0001",
  slug: "fixture-mcp-hsk-copybook",
  title_tj: "Санҷиш: дафтари HSK",
  title_ru: "Тест: тетрадь HSK",
  categories: ["writing"],
};

let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;
let agents: { catalog: string; jobs: string; owner: string };
let nextId = 0;

beforeEach(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  await seedOperators(db, ["fixture-owner"]);
  agents = {
    catalog: (await issueCredential(db, { kind: "agent", ref: "fixture-catalog", scopes: ["catalog.prepare"], ttlSeconds: 3600 })).token,
    jobs: (await issueCredential(db, { kind: "agent", ref: "fixture-jobs", scopes: ["jobs.run"], ttlSeconds: 3600 })).token,
    owner: (await issueCredential(db, { kind: "owner", ref: "fixture-owner", ttlSeconds: 3600 })).token,
  };
});

afterEach(async () => { await mf?.dispose(); });

const bindings = (overrides: Record<string, unknown> = {}) => testEnvBindings({
  SHOP_DB: db, SHOP_MEDIA: media, ...overrides,
});

async function rpc(token: string, method: string, params?: unknown, env = bindings(), notification = false) {
  return app.request("/api/v1/agent/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({
      jsonrpc: "2.0", ...(!notification ? { id: ++nextId } : {}), method,
      ...(params === undefined ? {} : { params }),
    }),
  }, env);
}

const callDraft = (token: string, args: Record<string, unknown>, env = bindings()) =>
  rpc(token, "tools/call", { name: MCP_CATALOG_DRAFT_TOOL, arguments: args }, env);

async function callResult(response: Response) {
  expect(response.status).toBe(200);
  const envelope = await response.json() as { result: {
    isError: boolean; structuredContent: { product_id?: string; error?: { code: string } };
    content: readonly { type: string; text: string }[];
  } };
  const content = envelope.result.content[0];
  if (!content) throw new Error("expected MCP text content");
  expect(JSON.parse(content.text)).toEqual(envelope.result.structuredContent);
  return envelope.result;
}

const ownerHeaders = () => ({ Cookie: `__Host-hsk_shop_owner=${agents.owner}` });
const count = async (sql: string, ...args: string[]) =>
  (await db.prepare(sql).bind(...args).first<{ n: number }>())?.n;

const productionBindings = (overrides: Record<string, unknown> = {}) => bindings({
  SHOP_ENV: "production", SHOP_ORIGIN: "https://shop.hskai.app",
  ASSETS: { fetch: () => Promise.resolve(new Response(null, { status: 404 })) },
  ...overrides,
});

describe("mounted catalog draft MCP", () => {
  it.each(["local", "production-shaped"])("adds and reopens one private HSK draft (%s)", async (mode) => {
    const makeBindings = mode === "local" ? bindings : productionBindings;
    const config = makeBindings();
    const init = await rpc(agents.catalog, "initialize", { protocolVersion: "2025-06-18", capabilities: {} }, config);
    expect(init.status).toBe(200);
    expect(await init.json()).toMatchObject({ result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } });
    expect((await rpc(agents.catalog, "notifications/initialized", undefined, config, true)).status).toBe(202);
    const list = await (await rpc(agents.catalog, "tools/list", undefined, config)).json() as
      { result: { tools: { name: string; inputSchema: unknown }[] } };
    const tool = list.result.tools.find((t) => t.name === MCP_CATALOG_DRAFT_TOOL);
    expect(tool?.inputSchema).toMatchObject({
      additionalProperties: false,
      required: ["operation_key", "slug", "title_tj", "title_ru", "categories"],
    });

    // A real same-key race on the mounted endpoint: both clients observe no prior journal.
    const racing = makeBindings({ SHOP_DB: journalLookupBarrier(2)(db) });
    const [first, retry] = await Promise.all([
      callDraft(agents.catalog, baseDraft, racing).then(callResult),
      callDraft(agents.catalog, baseDraft, racing).then(callResult),
    ]);
    expect(first.isError).toBe(false);
    expect(first.structuredContent.product_id).toMatch(/^prd_/);
    expect(retry).toEqual(first);
    expect(await callResult(await callDraft(agents.catalog, baseDraft, config))).toEqual(first);
    const id = first.structuredContent.product_id;
    if (!id) throw new Error("expected the draft product ID");

    expect(await callResult(await callDraft(agents.catalog, { ...baseDraft, title_ru: "Другое название" }, config)))
      .toMatchObject({ isError: true, structuredContent: { error: { code: "operation_key_reused" } } });
    expect(await callResult(await callDraft(agents.catalog, { ...baseDraft, operation_key: "fixture-mcp-draft-op-0002" }, config)))
      .toMatchObject({ isError: true, structuredContent: { error: { code: "state_conflict" } } });

    // The existing authorized owner catalog path reads that exact canonical product.
    const detail = await app.request(`/api/v1/owner/products/${id}`, { headers: ownerHeaders() }, config);
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      product: { id, slug: baseDraft.slug, scope: "educational", status: "DRAFT",
        title_tj: baseDraft.title_tj, title_ru: baseDraft.title_ru, skus: [] },
    });
    const guest = makeBindings({ RELEASE_FLAGS: '{"catalog.laklak":true}' });
    expect((await app.request(`/api/v1/catalog/products/${baseDraft.slug}`, {}, guest)).status).toBe(404);

    expect(await count("SELECT COUNT(*) AS n FROM products WHERE slug = ?", baseDraft.slug)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM product_category_sets WHERE product_id = ?", id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM operation_journal WHERE action = 'product.create' AND resource_id = ?", id)).toBe(1);
    expect(await db.prepare("SELECT actor, outcome, detail FROM audit_events WHERE action = 'product.create' AND resource_id = ?")
      .bind(id).all()).toMatchObject({
      results: [{ actor: "agent:fixture-catalog", outcome: "applied", detail: '{"scope":"educational"}' }],
    });
    for (const table of ["skus", "offers", "supplier_sources", "evidence_objects", "outbox_events"]) {
      expect(await count(`SELECT COUNT(*) AS n FROM ${table}`)).toBe(0);
    }
  });

  it("does not grant authority, accept unverified commercial fields, or bypass a pause", async () => {
    expect(await (await rpc(agents.jobs, "tools/list")).text()).not.toContain(MCP_CATALOG_DRAFT_TOOL);
    expect(await callResult(await callDraft(agents.jobs, baseDraft)))
      .toMatchObject({ isError: true, structuredContent: { error: { code: "forbidden" } } });
    expect((await callDraft(agents.owner, baseDraft)).status).toBe(403);
    expect(await callResult(await callDraft(agents.catalog, { ...baseDraft, status: "PUBLISHED" })))
      .toMatchObject({ isError: true, structuredContent: { error: { code: "invalid_request" } } });
    expect(await callResult(await callDraft(agents.catalog, { ...baseDraft, source_url: "https://supplier.example/item/1" })))
      .toMatchObject({ isError: true, structuredContent: { error: { code: "invalid_request" } } });
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    expect(await callResult(await callDraft(agents.catalog, baseDraft)))
      .toMatchObject({ isError: true, structuredContent: { error: { code: "paused" } } });
    const credential = await resolveCredential(db, agents.catalog);
    if (!credential) throw new Error("expected fixture agent");
    await revokeCredential(db, credential.credentialId);
    expect((await callDraft(agents.catalog, baseDraft)).status).toBe(401);
    expect(await count("SELECT COUNT(*) AS n FROM products")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM operation_journal WHERE action = 'product.create'")).toBe(0);
  });

  it("requires the same agent authority in production and rejects non-loopback preview", async () => {
    const production = productionBindings();
    expect((await callDraft("", baseDraft, production)).status).toBe(401);
    expect((await callDraft(agents.owner, baseDraft, production)).status).toBe(403);
    expect(await (await rpc(agents.jobs, "tools/list", undefined, production)).text())
      .not.toContain(MCP_CATALOG_DRAFT_TOOL);
    expect(await callResult(await callDraft(agents.jobs, baseDraft, production)))
      .toMatchObject({ isError: true, structuredContent: { error: { code: "forbidden" } } });
    const configs = [bindings({ SHOP_ORIGIN: "https://preview.example" })];
    for (const config of configs) {
      const listed = await rpc(agents.catalog, "tools/list", undefined, config);
      expect(listed.status).toBe(200);
      const response = await listed.text();
      expect(response).toContain("job_read");
      expect(response).not.toContain(MCP_CATALOG_DRAFT_TOOL);
      const refused = await callDraft(agents.catalog, baseDraft, config);
      expect(await refused.json()).toMatchObject({ error: { code: -32602, message: "unknown tool" } });
    }
    expect(await count("SELECT COUNT(*) AS n FROM products")).toBe(0);
  });
});

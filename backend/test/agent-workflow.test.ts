// S06.07a, S13.02b: one catalog job from start to end over Remote MCP, passed
// between two agents and the owner, with the rights the panel really grants.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import type { IntakeDraft, JobViewBody, OwnerCatalogJobs, OwnerJobControl } from "@hsk-ai-shop/shared";
import worker, { app } from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { CATALOG_AGENT_SCOPES } from "../src/db";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;
const tokens = { alpha: "", beta: "", owner: "" };
type Agent = "alpha" | "beta";
let n = 0;
const key = () => `workflow-op-${String(++n).padStart(8, "0")}`;
const env = () => testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media });

beforeAll(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  await seedOperators(db, ["ega"]);
  const scopes = JSON.parse(CATALOG_AGENT_SCOPES) as string[];
  for (const who of ["alpha", "beta"] as const) {
    tokens[who] = (await issueCredential(db, { kind: "agent", ref: `shop-catalog:${who}:1`, ttlSeconds: 3600, scopes })).token;
  }
  tokens.owner = (await issueCredential(db, { kind: "owner", ref: "ega", ttlSeconds: 3600 })).token;
});
afterAll(async () => { await mf?.dispose(); });
beforeEach(async () => {
  await db.prepare("UPDATE agent_jobs SET state = 'CANCELLED', lease_owner_kind = NULL, lease_owner_ref = NULL, lease_until = NULL WHERE state <> 'SUCCEEDED'").run();
});

interface Result { isError: boolean; content: { type: string; mimeType?: string }[]; structuredContent: Record<string, unknown> & { error?: { code: string; reason?: string; fields?: string[] } } }
async function tool(who: Agent, name: string, args: Record<string, unknown> = {}): Promise<Result> {
  const res = await app.request("/api/v1/agent/mcp", {
    method: "POST", headers: { Authorization: `Bearer ${tokens[who]}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  }, env());
  expect(res.status).toBe(200);
  return ((await res.json()) as { result: Result }).result;
}
async function ok<T>(who: Agent, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await tool(who, name, args);
  expect(r.structuredContent.error, name).toBeUndefined();
  return r.structuredContent as T;
}
const refused = async (who: Agent, name: string, args: Record<string, unknown>) => (await tool(who, name, args)).structuredContent.error;

async function owner<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const res = await app.request(`/api/v1/owner${path}`, {
    method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { Cookie: `__Host-hsk_shop_owner=${tokens.owner}`, Origin: "http://localhost:5173", "Content-Type": "application/json", "Idempotency-Key": key() },
  }, env());
  expect(res.status, `${method} ${path}`).toBe(status);
  return await res.json() as T;
}
const control = async (id: string, body: OwnerJobControl, status = 200) => (await owner<{ job: JobViewBody }>("POST", `/catalog/jobs/${id}`, body, status)).job;

async function photo(who: Agent | "owner"): Promise<string> {
  const res = await app.request(`/api/v1/${who === "owner" ? "owner" : "agent"}/evidence?kind=listing_capture`, {
    method: "POST", body: PNG,
    headers: { ...(who === "owner" ? { Cookie: `__Host-hsk_shop_owner=${tokens.owner}`, Origin: "http://localhost:5173" } : { Authorization: `Bearer ${tokens[who]}` }), "Content-Type": "image/png", "Idempotency-Key": key() },
  }, env());
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function newJob(priority = 3): Promise<string> {
  const id = `job_${String(++n).padStart(22, "0")}`;
  const at = new Date(Date.now() + n).toISOString();
  await db.prepare(`INSERT INTO agent_jobs (id, kind, target_kind, target_ref, business_key, runner, agent_scope, priority, state, created_by, created_at, updated_at, last_operation_key)
    VALUES (?, 'catalog.check', 'product', ?, ?, 'agent', 'catalog.prepare', ?, 'QUEUED', 'fixture', ?, ?, ?)`).bind(id, `ref-${n}`, `fixture-job:${n}`, priority, at, at, key()).run();
  return id;
}
const claim = async (who: Agent, jobId: string) => (await ok<{ job: JobViewBody }>(who, "job_claim", { job_id: jobId, operation_key: key() })).job;
const hold = (job: JobViewBody) => ({ job_id: job.id, generation: job.lease_generation, expected_revision: job.revision, operation_key: key() });
const lapse = (id: string) => db.prepare("UPDATE agent_jobs SET lease_until = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(id).run();
async function product(slug: string): Promise<string> {
  return (await ok<{ product_id: string }>("alpha", "catalog_create_product_draft", { operation_key: key(), slug, title_tj: "Дафтари HSK", title_ru: "Прописи HSK", categories: ["writing"] })).product_id;
}
const facts = { pack_qty: 10, attributes: { size: "A5" }, price_minor: 2500, currency: "CNY", price_basis: "normal_payable", cargo_cost_minor: 600, availability_state: "in_stock", available_qty: 40 };

describe("agent work on a catalog job over MCP", () => {
  it("lists what is free, takes the named job and lets no second agent in", async () => {
    const [first, second] = [await newJob(1), await newJob()];
    expect((await ok<{ jobs: { id: string }[] }>("alpha", "job_list", { view: "ready" })).jobs.map((j) => j.id)).toEqual([first, second]);
    const mine = await claim("alpha", second);
    expect(mine.lease_owner).toBe("agent:shop-catalog:alpha:1");
    expect(await refused("beta", "job_claim", { job_id: second, operation_key: key() })).toEqual({ code: "state_conflict", reason: "invalid_state" });
    expect((await ok<{ jobs: { id: string }[] }>("alpha", "job_list", { view: "mine" })).jobs.map((j) => j.id)).toEqual([second]);
    expect(await refused("alpha", "job_claim", { operation_key: key(), lease_seconds: 5, foo: 1 })).toEqual({ code: "invalid_request", fields: ["lease_seconds", "foo"] });

    const blocked = (await ok<{ job: JobViewBody }>("alpha", "job_block", { ...hold(mine), code: "missing_photo" })).job;
    const back = (await ok<{ job: JobViewBody }>("beta", "job_unblock", { job_id: second, expected_revision: blocked.revision, operation_key: key() })).job;
    expect(back).toMatchObject({ state: "QUEUED", blocker_code: null, attempts: 0 });
  });

  it("gives the job of a silent runner to the next one, on a claim and on the scheduled turn", async () => {
    const id = await newJob();
    const dead = await claim("alpha", id);
    await lapse(id);
    expect((await ok<{ jobs: { id: string }[] }>("beta", "job_list", { view: "ready" })).jobs.map((j) => j.id)).toEqual([id]);
    const next = (await ok<{ job: JobViewBody }>("beta", "job_claim", { operation_key: key() })).job;
    expect(next).toMatchObject({ id, lease_generation: 2 });
    expect(await refused("alpha", "job_complete", hold(dead))).toEqual({ code: "lease_lost", reason: "fenced" });
    await lapse(id);
    await worker.scheduled({} as ScheduledController, env() as never);
    expect(await db.prepare("SELECT state FROM agent_jobs WHERE id = ?").bind(id).first()).toEqual({ state: "QUEUED" });
  });

  it("lets the owner take over, settle an unknown outside effect, hand back, finish and stop a job", async () => {
    const id = await newJob();
    const held = await claim("alpha", id);
    await ok("alpha", "job_checkpoint", { ...hold(held), checkpoint: { sent: 1 }, effect: "PENDING" });
    await lapse(id);
    expect((await ok<{ job: null }>("beta", "job_claim", { operation_key: key() })).job).toBeNull();
    const row = (await owner<OwnerCatalogJobs>("GET", "/catalog/jobs?view=attention")).items.find((item) => item.id === id);
    if (row === undefined) throw new Error("the owner cannot see the job");
    expect(row).toMatchObject({ state: "BLOCKED", blocker_code: "effect_uncertain", external_effect_state: "UNKNOWN" });
    for (const action of ["unblock", "cancel", "hand_back"] as const) await control(id, { action, expected_revision: row.revision }, 409);
    let job = await control(id, { action: "take_over", expected_revision: row.revision });
    expect(job.lease_owner).toBe("owner:ega");
    await control(id, { action: "complete", expected_revision: job.revision }, 409);
    job = await control(id, { action: "settle", effect: "DONE", expected_revision: job.revision });
    job = await control(id, { action: "hand_back", expected_revision: job.revision });
    expect(job).toMatchObject({ state: "QUEUED", external_effect_state: "DONE", attempts: 0 });
    await claim("beta", id);
    expect(await ok("beta", "job_read", { job_id: id })).toMatchObject({ job: { checkpoint: { sent: 1 } } });

    // While an agent works: its late write is refused, and the owner closes or stops the job.
    const working = await claim("alpha", await newJob());
    job = await control(working.id, { action: "take_over", expected_revision: working.revision });
    expect((await refused("alpha", "job_checkpoint", { ...hold(working), checkpoint: {} }))?.code).toBe("lease_lost");
    expect(await control(working.id, { action: "complete", expected_revision: job.revision })).toMatchObject({ state: "SUCCEEDED" });
    expect(await control(await newJob(), { action: "cancel", expected_revision: 1 })).toMatchObject({ state: "CANCELLED" });
  });

  it("carries an intake the owner began through two agents to the offer, with the owner's photo", async () => {
    const productId = await product("workflow-owner-began");
    const [first, second, unrelated] = [await photo("owner"), await photo("owner"), await photo("owner")];
    let { draft } = await owner<{ draft: IntakeDraft }>("POST", "/intake", { channel: "china", product_id: productId, source_url: "https://1688.example/offer/501.html", evidence_ids: [first, second] }, 201);
    await newJob(0); // More urgent, and still not the one intake_resume takes.

    const seen = await tool("alpha", "evidence_view", { evidence_id: second });
    expect(seen.content[1]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect((await refused("alpha", "evidence_view", { evidence_id: unrelated }))?.code).toBe("not_found");

    await ok("alpha", "job_unblock", { job_id: draft.job_id, expected_revision: draft.revision, operation_key: key() });
    const held = await claim("alpha", draft.job_id);
    // The general commands can neither wipe the draft nor close it without an offer.
    expect(await refused("alpha", "job_checkpoint", { ...hold(held), checkpoint: {} })).toEqual({ code: "state_conflict", reason: "use_intake_resume" });
    expect(await refused("alpha", "job_complete", hold(held))).toEqual({ code: "state_conflict", reason: "use_intake_resume" });

    const part = { operation_key: key(), job_id: draft.job_id, expected_revision: held.revision, listing_ref: "501", exact_variant_ref: "a5-10" };
    draft = (await ok<{ draft: IntakeDraft }>("alpha", "intake_resume", part)).draft;
    expect(draft).toMatchObject({ state: "BLOCKED", evidence_ids: [first, second] });
    expect((await ok<{ draft: IntakeDraft }>("alpha", "intake_resume", part)).draft.revision).toBe(draft.revision);
    expect((await refused("alpha", "intake_resume", { ...part, listing_ref: "999" }))?.code).toBe("operation_key_reused");

    draft = (await ok<{ draft: IntakeDraft }>("beta", "intake_resume", { operation_key: key(), job_id: draft.job_id, expected_revision: draft.revision, ...facts })).draft;
    expect(draft).toMatchObject({ state: "SUCCEEDED", sku_id: expect.any(String), offer_id: expect.any(String), source_id: expect.any(String) });
    await ok("beta", "media_bind", { operation_key: key(), sku_id: draft.sku_id, evidence_id: first });
    const snapshot = () => db.prepare("SELECT status,revision,last_operation_key FROM offers WHERE id=?").bind(draft.offer_id).first();
    const before = await snapshot();
    expect(await ok("beta", "catalog_preview_offer", { offer_id: draft.offer_id })).toMatchObject({ changed: false, evaluation: { eligible: false, channel: "china" } });
    expect(await snapshot()).toEqual(before);
    const publish = await tool("beta", "catalog_publish_offer", { operation_key: key(), offer_id: draft.offer_id, expected_revision: 1 });
    expect(publish.isError).toBe(true);
    expect(publish.structuredContent).toMatchObject({ error: { code: "state_conflict" }, blocked: true, evaluation: expect.any(Object) });
    expect(await refused("beta", "catalog_publish_offer", { operation_key: key(), offer_id: draft.offer_id, expected_revision: 1, dispatch_social: true })).toEqual({ code: "invalid_request", fields: ["dispatch_social"] });

    // The periodic price check on that source, end to end.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    try {
      await db.prepare("UPDATE supplier_sources SET monitor_interval_hours = 12, observed_at = '2026-01-01T00:00:00.000Z', expires_at = '2026-01-02T00:00:00.000Z' WHERE id = ?").bind(draft.source_id).run();
      const due = await ok<{ scheduled: { job_id: string }[] }>("alpha", "source_schedule_checks", { operation_key: key() });
      const check = await ok<{ job: JobViewBody; work: { kind: string; target_ref: string } }>("alpha", "job_claim", { job_id: due.scheduled[0]?.job_id, operation_key: key() });
      expect(check.work).toMatchObject({ kind: "catalog.source_check", target_ref: draft.source_id });
      const { source } = await ok<{ source: { revision: number; attributes: Record<string, string>; terms: Record<string, unknown> } }>("alpha", "source_get", { source_id: check.work.target_ref });
      const look = { operation_key: key(), source_id: draft.source_id, expected_revision: source.revision, pack_qty: 10, attributes: source.attributes, evidence_id: await photo("alpha"),
        observed_at: new Date(Date.now() - 1000).toISOString(), terms: { ...source.terms, price_basis: "normal_payable", price_minor: 2700 } };
      expect(await refused("alpha", "source_observe", { ...look, pack_qty: 12 })).toEqual({ code: "state_conflict", reason: "variant_mismatch" });
      expect(await ok("alpha", "source_observe", look)).toMatchObject({ changed: 1 });
      await ok("alpha", "job_complete", { ...hold(check.job), result_ref: draft.source_id });
      expect(await ok("beta", "source_get", { source_id: draft.source_id })).toMatchObject({ source: { usable: true, terms: { price_minor: 2700 } } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns the same intake after a lost answer, and the owner finishes what an agent began", async () => {
    const productId = await product("workflow-agent-began");
    const evidence = await photo("alpha");
    for (const link of [{ source_url: "https://1688.example/offer/601.html" }, {}]) {
      const request = { operation_key: key(), channel: "china", product_id: productId, evidence_ids: [evidence], ...link };
      const { draft } = await ok<{ draft: IntakeDraft }>("alpha", "intake_submit", request);
      expect((await ok<{ draft: IntakeDraft }>("alpha", "intake_submit", request)).draft).toEqual(draft);
      expect((await refused("beta", "intake_submit", request))?.code).toBe("operation_key_reused");
      if (!("source_url" in link)) continue;
      const done = await owner<{ draft: IntakeDraft }>("POST", `/intake/${draft.job_id}/resume`, { expected_revision: draft.revision, listing_ref: "601", exact_variant_ref: "a5-20", ...facts, pack_qty: 20 });
      expect(done.draft.state).toBe("SUCCEEDED");
      expect((await refused("alpha", "intake_resume", { operation_key: key(), job_id: draft.job_id, expected_revision: done.draft.revision, pack_qty: 3 }))?.code).toBe("state_conflict");
    }
  });
});

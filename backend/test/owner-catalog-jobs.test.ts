import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { ownerCatalogJobsSchema, type OwnerCatalogJobs } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: string;
let agent: string;

beforeAll(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["qa-owner"]);
  owner = (await issueCredential(db, { kind: "owner", ref: "qa-owner", ttlSeconds: 900 })).token;
  agent = (await issueCredential(db, { kind: "agent", ref: "qa-agent", ttlSeconds: 900, scopes: ["jobs.run"] })).token;
});
afterAll(async () => { await mf?.dispose(); });

function route(query = "", token?: string, method = "GET") {
  return app.request("/api/v1/owner/catalog/jobs" + query, {
    method, ...(token ? { headers: { Cookie: "__Host-hsk_shop_owner=" + token } } : {}),
  }, testEnvBindings({ SHOP_DB: db }));
}

type Item = OwnerCatalogJobs["items"][number];
async function job(id: string, state: Item["state"], effect: Item["external_effect_state"] = "NONE", kind = "product", target = "test-target-" + id) {
  const running = state === "RUNNING";
  const iso = "2026-12-19T10:00:00.000Z";
  await db.prepare(`INSERT INTO agent_jobs (
    id,kind,target_kind,target_ref,business_key,runner,agent_scope,priority,state,
    lease_owner_kind,lease_owner_ref,blocker_code,external_effect_state,checkpoint,created_by,created_at,updated_at,last_operation_key
  ) VALUES (?, 'check_price', ?, ?, ?, 'agent', 'catalog.prepare', 3, ?, ?, ?, ?, ?, '{"private":"excluded"}', 'qa-owner', ?, ?, 'fixture-key')`)
    .bind(id, kind, target, "fixture-" + id, state, running ? "owner" : null, running ? "qa-private-holder" : null,
      state === "BLOCKED" ? "review" : null, effect, iso, iso).run();
}

describe("owner catalog job projection", () => {
  it("guards the read, returns a real empty result and does not expose writes", async () => {
    expect((await route()).status).toBe(401);
    expect((await route("", agent)).status).toBe(403);
    const result = await route("", owner);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(ownerCatalogJobsSchema.parse(await result.json())).toEqual({ items: [], next_offset: null });
    expect((await route("?view=not-a-view", owner)).status).toBe(400);
    expect((await route("?offset=2", owner)).status).toBe(400);
    expect((await route("", owner, "POST")).ok).toBe(false);
  });

  it("projects current job states and safe product title only, keeps unknown effects in attention, and paginates", async () => {
    await db.prepare(`INSERT INTO products (id,slug,title_tj,title_ru,scope,status,created_by,created_at,updated_at,last_operation_key)
      VALUES ('prd_qa_fixture','fixture-title','Моли санҷишӣ','Тестовый товар','educational','DRAFT','fixture','2026-12-01','2026-12-01','fixture-key')`).run();
    await job("job_1running", "RUNNING", "NONE", "product", "prd_qa_fixture");
    await job("job_2unknown", "RUNNING", "UNKNOWN", "sku");
    await job("job_3blocked", "BLOCKED", "NONE", "source");
    await job("job_4finished", "SUCCEEDED", "DONE", "offer");
    await job("job_5order", "BLOCKED", "NONE", "order");
    await Promise.all(Array.from({ length: 20 }, (_, index) => job("job_page_" + String(index), "QUEUED")));
    const waiting = ownerCatalogJobsSchema.parse(await (await route("", owner)).json());
    expect(waiting.items).toHaveLength(20);
    expect(waiting.items[0]).toMatchObject({ id: "job_1running", title_ru: "Тестовый товар", state: "RUNNING", owner_holding: true });
    expect(waiting.next_offset).toBe(20);
    expect(JSON.stringify(waiting)).not.toMatch(/qa-private-holder|checkpoint|fixture-key|job_2unknown/);
    const next = ownerCatalogJobsSchema.parse(await (await route("?offset=20", owner)).json());
    expect(next.items).toHaveLength(1);
    expect(waiting.items.some((saved) => saved.id === next.items[0]?.id)).toBe(false);
    const attention = ownerCatalogJobsSchema.parse(await (await route("?view=attention", owner)).json());
    expect(attention.items.map((row) => row.id)).toEqual(["job_2unknown", "job_3blocked"]);
    const finished = ownerCatalogJobsSchema.parse(await (await route("?view=finished", owner)).json());
    expect(finished.items.map((row) => row.id)).toEqual(["job_4finished"]);
  });
});

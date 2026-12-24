// Step 4.5: A01.1 overview read model and owner route (S11.01a, S11.03a).
// Real local D1 with all migrations. Jobs are seeded directly so each queue
// reason can be set up without running a lease cycle.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { adminOverviewSchema, ADMIN_SECTIONS } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, publishProduct, resolveSku } from "../src/catalog";
import { attachSource } from "../src/catalog/sources";
import { readOverview, sectionOfTarget } from "../src/overview";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let n = 0;
const key = () => `ovw-test-key-${String(++n).padStart(6, "0")}`;
let owner: Principal;
let agent: Principal;
let ownerToken: string;

const NOW = new Date("2026-12-18T08:00:00.000Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * 3600 * 1000).toISOString();

async function issue(kind: Principal["kind"], ref: string, scopes: string[] = []): Promise<{ p: Principal; token: string }> {
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 3600, scopes });
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no principal");
  return { p, token };
}

interface JobSeed {
  id: string;
  state: "QUEUED" | "RUNNING" | "RETRY_WAIT" | "BLOCKED" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  priority: number;
  kind?: string;
  targetKind?: string;
  targetRef?: string;
  effect?: "NONE" | "PENDING" | "UNKNOWN" | "DONE";
  holder?: "owner" | "agent";
  createdHoursAgo: number;
}

async function job(s: JobSeed) {
  const running = s.state === "RUNNING";
  const holder = running ? (s.holder ?? "agent") : null;
  await db
    .prepare(
      `INSERT INTO agent_jobs (id, kind, target_kind, target_ref, business_key, runner, agent_scope, priority, state,
         not_before, lease_owner_kind, lease_owner_ref, lease_until, blocker_code, external_effect_state,
         created_by, created_at, updated_at, last_operation_key)
       VALUES (?, ?, ?, ?, ?, 'agent', 'catalog.prepare', ?, ?, ?, ?, ?, ?, ?, ?, 'owner:akbarshoh', ?, ?, ?)`,
    )
    .bind(
      s.id,
      s.kind ?? "check_price",
      s.targetKind ?? "offer",
      s.targetRef ?? `ref_${s.id}`,
      `bk-${s.id}-0000`,
      s.priority,
      s.state,
      s.state === "RETRY_WAIT" ? at(1) : null,
      holder,
      holder === null ? null : holder === "owner" ? "akbarshoh" : "codex-a",
      holder === "agent" ? at(0.2) : null,
      s.state === "BLOCKED" ? "needs_owner_evidence" : null,
      s.effect ?? "NONE",
      at(-s.createdHoursAgo),
      at(-s.createdHoursAgo),
      `jobkey-${s.id}-000`,
    )
    .run();
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  ({ p: owner, token: ownerToken } = await issue("owner", "akbarshoh"));
  ({ p: agent } = await issue("agent", "codex-a", ["jobs.run", "catalog.prepare"]));
});
afterEach(async () => {
  await mf?.dispose();
});

describe("sections", () => {
  it("has exactly the four approved sections; an unbuilt section reports unknown, never zero", async () => {
    const o = adminOverviewSchema.parse(await readOverview(db, NOW));
    expect(o.sections.map((s) => s.section)).toEqual([...ADMIN_SECTIONS]);
    for (const s of o.sections.slice(3)) {
      expect(s.available).toBe(false);
      expect(s.as_of).toBeNull();
      expect(Object.values(s.counts).length).toBeGreaterThan(0);
      expect(Object.values(s.counts).every((v) => v === null)).toBe(true);
    }
    expect(JSON.stringify(o)).not.toMatch(/carrier|qr/i);
  });

  it("an empty shop reads true zeros with a read time", async () => {
    for (const [index, section] of ["products", "orders", "finance"].entries()) {
      const read = (await readOverview(db, NOW)).sections[index];
      expect(read).toMatchObject({ section, available: true, as_of: NOW.toISOString() });
      expect(Object.values(read?.counts ?? {}).every((v) => v === 0)).toBe(true);
    }
  });

  it("counts products by status, stale published offers and sources that need a check", async () => {
    const p = await createProduct(db, agent, { key: key(), slug: "gel-pens", titleTj: "Ручкаҳои гелӣ", titleRu: "Гелевые ручки", scope: "educational", categories: ["writing"] });
    const d = await createProduct(db, agent, { key: key(), slug: "notebook", titleTj: "Дафтар", titleRu: "Тетрадь", scope: "educational", categories: ["writing"] });
    if (p.outcome !== "applied" || d.outcome !== "applied") throw new Error("product");
    const sku = await resolveSku(db, agent, { key: key(), productId: p.productId, attributes: { color: "black" }, packQty: 4 });
    if (sku.outcome !== "created") throw new Error("sku");
    expect((await publishProduct(db, owner, { key: key(), productId: p.productId, expectedRevision: 1 })).outcome).toBe("applied");
    const laklak = await createOffer(db, agent, { key: key(), skuId: sku.skuId, channel: "laklak" });
    const china = await createOffer(db, agent, { key: key(), skuId: sku.skuId, channel: "china" });
    if (laklak.outcome !== "applied" || china.outcome !== "applied") throw new Error("offer");
    // Fresh LakLak fact; China published but its fact is unknown.
    await db
      .prepare("UPDATE offers SET status = 'PUBLISHED', availability_state = 'in_stock', available_qty = 3, observed_at = ?, expires_at = ? WHERE id = ?")
      .bind(at(-1), at(24), laklak.offerId)
      .run();
    await db.prepare("UPDATE offers SET status = 'PUBLISHED' WHERE id = ?").bind(china.offerId).run();
    const src = await attachSource(db, agent, {
      key: key(),
      skuId: sku.skuId,
      provider: "taobao",
      listingRef: "549038916673",
      exactVariantRef: "black-4",
      attributes: { color: "black" },
      packQty: 4,
      terms: { verifiedUrl: "https://item.taobao.com/item.htm?id=549038916673", originCountry: "CN" },
      now: NOW,
    });
    expect(src.outcome).toBe("applied");

    const counts = (await readOverview(db, NOW)).sections[0]?.counts;
    expect(counts).toEqual({
      products_draft: 1,
      products_published: 1,
      products_unpublished: 0,
      offers_published: 2,
      offers_stale: 1,
      sources_need_check: 1,
    });
    // Once the LakLak fact expires, both published offers are stale.
    expect((await readOverview(db, new Date(at(25)))).sections[0]?.counts.offers_stale).toBe(2);
  });
});

describe("owner queue", () => {
  it("lists only work that waits on the owner, urgent first, then oldest, one action per job", async () => {
    await job({ id: "job_routine_blocked", state: "BLOCKED", priority: 3, targetKind: "intake", createdHoursAgo: 30 });
    await job({ id: "job_refund_unknown", state: "RETRY_WAIT", priority: 0, targetKind: "refund", effect: "UNKNOWN", createdHoursAgo: 1 });
    await job({ id: "job_owner_holding", state: "RUNNING", priority: 1, targetKind: "order", holder: "owner", createdHoursAgo: 2 });
    await job({ id: "job_old_blocked_p1", state: "BLOCKED", priority: 1, targetKind: "quote", createdHoursAgo: 5 });
    // Excluded: automated, waiting or finished.
    await job({ id: "job_queued", state: "QUEUED", priority: 0, createdHoursAgo: 9 });
    await job({ id: "job_agent_running", state: "RUNNING", priority: 0, holder: "agent", targetKind: "sku", createdHoursAgo: 9 });
    await job({ id: "job_retrying", state: "RETRY_WAIT", priority: 0, targetKind: "product", createdHoursAgo: 9 });
    await job({ id: "job_succeeded", state: "SUCCEEDED", priority: 0, targetKind: "source", createdHoursAgo: 9 });
    await job({ id: "job_failed", state: "FAILED", priority: 0, targetKind: "bundle", effect: "UNKNOWN", createdHoursAgo: 9 });

    const q = (await readOverview(db, NOW)).queue;
    expect(q.total).toBe(4);
    expect(q.items.map((i) => [i.job_id, i.reason, i.section])).toEqual([
      ["job_refund_unknown", "effect_unknown", "finance"],
      ["job_old_blocked_p1", "blocked", "orders"],
      ["job_owner_holding", "owner_holding", "orders"],
      ["job_routine_blocked", "blocked", "products"],
    ]);
    expect(new Set(q.items.map((i) => i.action_id)).size).toBe(4);
    expect(q.items[0]).toMatchObject({ action_id: "job:job_refund_unknown", age_seconds: 3600, blocker_code: null });
    expect(q.items[3]?.blocker_code).toBe("needs_owner_evidence");
  });

  it("maps targets to sections by default", () => {
    expect(sectionOfTarget("offer", 2)).toBe("products");
    expect(sectionOfTarget("payout", 0)).toBe("finance");
    expect(sectionOfTarget("campaign", 4)).toBe("demand");
    expect(sectionOfTarget("anything", 4)).toBe("demand");
    expect(sectionOfTarget("batch", 1)).toBe("orders");
    expect(sectionOfTarget("carrier", 1)).toBe("orders");
  });
});

describe("route", () => {
  const env = () => testEnvBindings({ SHOP_DB: db });

  it("the owner session reads the overview; it matches the shared schema", async () => {
    const res = await app.request("/api/v1/owner/overview", { headers: { Cookie: `__Host-hsk_shop_owner=${ownerToken}` } }, env());
    expect(res.status).toBe(200);
    const body = adminOverviewSchema.parse(await res.json());
    expect(body.pauses.map((p) => p.scope).sort()).toEqual(["automation", "new_orders"]);
  });

  it("agents, customers and anonymous callers are refused", async () => {
    const { token: agentToken } = await issue("agent", "codex-b", ["catalog.prepare"]);
    expect((await app.request("/api/v1/owner/overview", {}, env())).status).toBe(401);
    expect((await app.request("/api/v1/owner/overview", { headers: { Cookie: `__Host-hsk_shop_owner=${agentToken}` } }, env())).status).toBe(403);
    expect((await app.request("/api/v1/owner/overview", { headers: { Authorization: `Bearer ${agentToken}` } }, env())).status).toBe(401);
  });

  it("overview is read-only", async () => {
    const res = await app.request(
      "/api/v1/owner/overview",
      { method: "POST", headers: { Cookie: `__Host-hsk_shop_owner=${ownerToken}`, Origin: "http://localhost:5173" } },
      env(),
    );
    expect(res.status).toBe(404);
  });
});

it("reads exactly the canonical Custom refund requested by the authenticated owner without widening the projection", async () => {
  const cust = "cust_queue_refund_fixture";
  await db.batch([
    db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?, 'active', 0, ?, ?)").bind(cust, at(0), at(0)),
    db.prepare(`INSERT INTO customer_notification_bindings
      (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash)
      VALUES ('nb_queue_fixture',?,'web','fixture','web_push_device','fixture','synthetic_fixture_hash_1')`).bind(cust),
    db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,
      origin_host,notification_binding_id,notification_binding_revision,created_at,updated_at,last_operation_key)
      VALUES ('ord_queue_fixture','HSK-QUEUE-QA',?,'queue_fixture_intent',?,'custom_inquiry','wakalah_agency',
      'browser','nb_queue_fixture',1,?,?,'queue_fixture_operation')`).bind(cust, "a".repeat(64), at(0), at(0)),
    db.prepare(`INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,title_tj_snapshot,title_ru_snapshot,quantity,inquiry_description,created_at)
      VALUES ('oi_queue_item','ord_queue_fixture',?,1,'custom_inquiry','Санҷиш','Тест',1,'Fixture sourced item',?)`).bind(cust, at(0)),
    db.prepare(`INSERT INTO return_cases (id,order_ref,item_ref,issue_key,authorized_customer_ref,contract_kind,
      formed,purchased,custody_state,route,reason_code,quantity,eligible_amount_minor,evidence_status,actor_ref,last_operation_key)
      VALUES ('queue_case','HSK-QUEUE-QA','oi_queue_item','queue_issue',?,'custom_agency',1,1,'received',
      'post_receipt_return_review','defect_or_damaged',1,1200,'provided','fixture','queue_case_operation')`).bind(cust),
    db.prepare(`INSERT INTO refund_intents (id,case_id,customer_id,contract_kind,entitlement_source,amount_minor,destination_version,
      status,transfer_evidence_ref,verified_at,actor_ref,last_operation_key)
      VALUES ('queue_refund_a','queue_case',?,'custom_agency','agency_12_3',110,1,
       'approved_pending',NULL,NULL,'fixture','queue_refund_operation01'),
       ('queue_refund_b','queue_case',?,'custom_agency','agency_12_3',220,2,
       'failed',NULL,NULL,'fixture','queue_refund_operation02')`).bind(cust,cust),
  ]);
  const env = testEnvBindings({ SHOP_DB: db });
  const url = "/api/v1/owner/custom-commerce/refunds";
  const get = (query: string) => app.request(url + query, {
    headers: { Cookie: `__Host-hsk_shop_owner=${ownerToken}` },
  }, env);
  const product = await createProduct(db, agent, { key: key(), slug: "queue-test-product",
    titleTj: "Маҳсулоти санҷишӣ", titleRu: "Товар для проверки", scope: "educational", categories: ["writing"] });
  if (product.outcome !== "applied") throw new Error("product fixture");
  await job({ id: "job_queue_product", targetKind: "product", targetRef: product.productId, state: "BLOCKED", priority: 3, createdHoursAgo: 48 });
  const headers = { Cookie: `__Host-hsk_shop_owner=${ownerToken}` };
  const read = async () => {
    const response = await app.request("/api/v1/owner/overview", { headers }, env);
    expect(response.status).toBe(200);
    return adminOverviewSchema.parse(await response.json());
  };
  const overview = await read();
  expect(overview.queue).toMatchObject({ total: 2, items: [
    { action_id: "refund:queue_refund_a", job_id: null, target_ref: "queue_refund_a", kind: "refund_review",
      order_ref: "HSK-QUEUE-QA", case_ref: "queue_case", reason: "refund_pending" },
    { action_id: "job:job_queue_product", target_ref: product.productId },
  ] });
  expect(overview.sections.find((section) => section.section === "finance")?.counts).toEqual({
    payments_to_confirm: overview.queue.items.filter((row) => row.kind === "payment_receipt_review").length,
    refunds_due: overview.queue.items.filter((row) => row.kind === "refund_review").length });
  // If an old explicit same-kind job points to this exact intent, don't
  // duplicate it. Preserve independent or different canonical actions.
  await job({ id: "job_queue_refund", kind: "refund_review", targetKind: "refund", targetRef: "queue_refund_a",
    state: "BLOCKED", priority: 0, createdHoursAgo: 24 });
  expect((await read()).queue.items.map((row) => row.action_id)).toEqual(overview.queue.items.map((row) => row.action_id));
  const detail = await app.request(`/api/v1/owner/products/${product.productId}`, { headers }, env);
  expect(detail.status).toBe(200);
  expect(await detail.json()).toMatchObject({ product: { id: product.productId, title_ru: "Товар для проверки" } });
  const a = await get("?record=queue_refund_a");
  expect(a.status).toBe(200);
  expect(await a.json()).toEqual({ items: [{
    order_ref: "HSK-QUEUE-QA", currency: "TJS", amount_minor: 110, verified_at: null, status: "approved_pending",
  }] });
  expect(await (await get("?record=queue_refund_b")).json()).toMatchObject({ items: [{ amount_minor: 220 }] });
  expect(await (await get("?record=queue_refund_missing")).json()).toEqual({ items: [] });
  expect(await (await get("")).json()).toMatchObject({ items: [expect.any(Object), expect.any(Object)] });
  expect((await get("?record=one&record=two")).status).toBe(400);

  await job({ id: "job_order_internal", kind: "order.source_custom", targetKind: "order", targetRef: "ord_queue_fixture",
    state: "BLOCKED", priority: 1, createdHoursAgo: 2 });
  await job({ id: "job_order_imported", targetKind: "order", targetRef: "HSK-QUEUE-QA",
    state: "BLOCKED", priority: 1, createdHoursAgo: 2 });
  await job({ id: "job_order_unknown", targetKind: "order", targetRef: "HSK-OTHER",
    state: "BLOCKED", priority: 1, createdHoursAgo: 2 });
  const orderJobs = (await read()).queue.items.filter((row) => row.target_kind === "order");
  expect(orderJobs).toHaveLength(3);
  expect(orderJobs.find((row) => row.job_id === "job_order_internal")).toMatchObject({ order_ref: "HSK-QUEUE-QA" });
  expect(orderJobs.find((row) => row.job_id === "job_order_imported")).toMatchObject({ order_ref: "HSK-QUEUE-QA" });
  expect(orderJobs.find((row) => row.job_id === "job_order_unknown")).not.toHaveProperty("order_ref");

});

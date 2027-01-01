// Panel plan, task 4.1. An agent finds the goods and prepares the price of a
// China order. It never learns who the buyer is, and only the owner sends the
// price. What happens after the payment is in quote-checkout-agreement.test.ts.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { CURRENT_LEGAL_DOCS } from "../src/auth/terms";
import { app } from "../src/index";
import { submitCustomInquiry } from "../src/inquiry";
import { stagePendingNotificationBinding, verifyAndSwitchNotificationDestination } from "../src/notifications/channels";
import { withoutContacts } from "../src/orders/agent-work";

let db: D1Database, mf: Miniflare, ownerToken: string, agent: string, plain: string, ref: string;
const owner = "work-owner", customer = "work-customer-private", agentRef = "work-agent";
const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const ev = (name: string) => `ev_${name.padEnd(22, "0")}`;
const proof = (id: string, kind: string, who: "owner" | "agent", ownerRef: string) => db.prepare(`INSERT INTO evidence_objects
  (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key) VALUES (?,?,?,?,'image/png',40,?,?,?)`)
  .bind(ev(id), kind, who, ownerRef, "1".repeat(64), `evidence/${id}`, `fixture-${id}`).run();

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, [owner]);
  const now = at(0);
  await db.prepare(`INSERT INTO customers (id,status,terms_version,privacy_version,acknowledged_at,created_at,updated_at) VALUES (?,'active',?,?,?,?,?)`)
    .bind(customer, CURRENT_LEGAL_DOCS.termsVersion, CURRENT_LEGAL_DOCS.privacyVersion, now, now, now).run();
  const staged = await stagePendingNotificationBinding(db, { customerId: customer, channel: "telegram", destinationKey: "tg-private-chat", evidenceRef: "ev-chat", evidenceProof: "proof" });
  if (!staged.staged) throw new Error("no channel");
  await verifyAndSwitchNotificationDestination(db, { customerId: customer, pendingBindingId: staged.bindingId, expectedRevision: 0, verificationEvidenceRef: "ev-chat-2", verificationProof: "proof" });
  const asked = await submitCustomInquiry(db, { customerId: customer, intentKey: "work-inquiry-fixture", originHost: "browser", quantity: 2,
    description: "Brush set, 5 sizes. Call +992 90 123-45-67 or @private_buyer" });
  if (!asked.ok) throw new Error(asked.errorCode);
  ref = asked.order.orderRef;
  ownerToken = (await issueCredential(db, { kind: "owner", ref: owner, ttlSeconds: 3600 })).token;
  const scopes = ["catalog.prepare", "jobs.run", "routine.work"];
  const connected = await issueCredential(db, { kind: "agent", ref: agentRef, ttlSeconds: 3600, scopes });
  agent = connected.token;
  plain = (await issueCredential(db, { kind: "agent", ref: "work-catalog-agent", ttlSeconds: 3600, scopes: scopes.slice(0, 2) })).token;
  const credential = await db.prepare("SELECT id FROM auth_credentials WHERE principal_ref = ?").bind(agentRef).first<string>("id");
  await db.prepare(`INSERT INTO operation_journal (operation_key,actor,action,payload_hash,resource_type,resource_id,expected_revision,result_revision)
    VALUES ('fixture-agent-connected',?,'credential.grant_catalog',?,'auth_credentials',?,0,1)`).bind(`owner:${owner}`, "2".repeat(64), credential).run();
  await proof("rate", "supplier_document", "owner", owner);
  for (const id of ["page-1", "page-2"]) await proof(id, "supplier_document", "agent", agentRef);
  await proof("foreign", "supplier_document", "agent", "another-agent");
}, 60_000);
afterEach(async () => { await mf?.dispose(); });

async function tool(name: string, args: object, token = agent) {
  const res = await app.request("/api/v1/agent/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }, testEnvBindings({ SHOP_DB: db }));
  return ((await res.json()) as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent;
}
const own = (path: string, body?: unknown, key = "") => app.request("/api/v1/owner" + path, body === undefined ? { headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}` } } : {
  method: "POST", body: JSON.stringify(body), headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}`, Origin: "http://localhost:5173", "Content-Type": "application/json", "Idempotency-Key": key },
}, testEnvBindings({ SHOP_DB: db }));
const rate = (hours = 0, key = "fixture-rate-0001") => own("/finance/rates", { currency: "CNY", rate_micros: 1_500_000, evidence_ref: ev("rate"), observed_at: at(hours) }, key);
const quote = { source_url: "https://detail.1688.com/offer/77.html", exact_variant: "Bamboo, set of 5", unit_cost: 40, currency: "CNY", available_qty: 9, service_fee_tjs: 15, evidence_id: ev("page-1") };
const save = (operation_key: string, change: object = {}, token = agent) => tool("order_save", { operation_key, order_ref: ref, quote: { ...quote, ...change } }, token);

// The reviewed contract terms (checkout-terms.test.ts records them for real).
const recordTerms = async () => {
  for (const id of ["terms", "seller"]) await proof(id, "supplier_document", "owner", owner);
  await db.prepare(`INSERT INTO custom_checkout_policy_versions (version,seller_legal_name,terms_tj,terms_ru,reviewed_by_scholar_and_lawyer,terms_evidence_ref,seller_evidence_ref,approved_by,effective_at,valid_until)
    VALUES (1,'Fixture seller','Шартҳо','Условия',1,?,?,?,?,?)`).bind(ev("terms"), ev("seller"), owner, at(-2), at(100)).run();
};

it("asks for no price before the contract terms are recorded", async () => {
  expect(await tool("order_list", {})).toEqual({ orders: [] });
  expect(await tool("order_get", { order_ref: ref })).toMatchObject({ order: { todo: "owner_records_terms" } });
  expect(await save("fixture-quote-no-terms")).toEqual({ error: { code: "state_conflict", reason: "owner_records_contract_terms" } });
  expect((await (await own(`/custom-commerce/quotes/${ref}/issuance`)).json())).toMatchObject({ issuance: null });
});

it("prepares a price the owner only has to send, and never shows who the buyer is", async () => {
  await recordTerms();
  expect(await tool("order_list", {})).toMatchObject({ orders: [{ order_ref: ref, todo: "quote", quantity: 2, wanted: "Brush set, 5 sizes. Call … or …" }] });
  expect(await save("fixture-quote-no-rate")).toEqual({ error: { code: "state_conflict", reason: "exchange_rate_unavailable_try_later" } });
  // A picture of the rate that is three days old no longer counts.
  expect((await rate(-73)).status).toBe(400);
  expect((await rate(-49)).status).toBe(200);
  expect(await save("fixture-quote-old-rate")).toEqual({ error: { code: "state_conflict", reason: "exchange_rate_unavailable_try_later" } });
  expect((await rate(0, "fixture-rate-0002")).status).toBe(200);
  expect(await save("fixture-quote-foreign", { evidence_id: ev("foreign") })).toMatchObject({ error: { reason: "needs_new_supplier_document" } });
  expect(await save("fixture-quote-owners", { evidence_id: ev("rate") })).toMatchObject({ error: { reason: "needs_new_supplier_document" } });
  expect(await save("fixture-quote-few", { available_qty: 1 })).toMatchObject({ error: { reason: "not_enough_stock" } });
  expect(await save("fixture-quote-plain", {}, plain)).toMatchObject({ error: { code: "forbidden" } });
  expect(await tool("order_save", { operation_key: "fixture-nothing-to-save", order_ref: ref })).toEqual({ error: { code: "invalid_request", fields: ["quote", "cargo"] } });
  expect(await save("fixture-quote-total", { total_tjs: 1 })).toMatchObject({ error: { code: "invalid_request", fields: ["quote.total_tjs"] } });

  // 2 × 40 CNY at 1.5 is 120 somoni, and 15 for the service.
  const prepared = { order_ref: ref, quote: { goods_tjs: 120, fee_tjs: 15, total_tjs: 135 }, waits_for_owner: ["send_quote"] };
  expect(await save("fixture-quote-good")).toMatchObject(prepared);
  expect(await save("fixture-quote-good")).toMatchObject(prepared);
  expect(await save("fixture-quote-good", { service_fee_tjs: 1 })).toEqual({ error: { code: "operation_key_reused" } });
  expect(await save("fixture-quote-same-page")).toMatchObject({ error: { reason: "needs_new_supplier_document" } });
  // A price seen again replaces the first one.
  expect(await save("fixture-quote-cheaper", { unit_cost: 38, evidence_id: ev("page-2") })).toMatchObject({ quote: { goods_tjs: 114, total_tjs: 129 } });
  expect(await tool("order_list", {})).toEqual({ orders: [] });
  const work = await tool("order_get", { order_ref: ref });
  expect(work).toMatchObject({ order: { todo: "owner_sends_quote", purchase: null, cargo: null, photos: [],
    quote: { source_url: quote.source_url, exact_variant: quote.exact_variant, unit_cost_minor: 3800, currency: "CNY", service_fee_tjs_minor: 1500, total_tjs_minor: 12900 } } });
  expect(JSON.stringify(work)).not.toMatch(/work-customer|tg-private|123-45|private_buyer/);

  // The owner sees whose work it is and the page behind the price.
  expect((await (await own("/orders")).json())).toMatchObject({ items: [{ order_ref: ref, quote_prepared: true, to_purchase: false }] });
  expect((await (await own(`/custom-commerce/quotes/${ref}/issuance`)).json())).toMatchObject({ issuance: { by_agent: true, source_url: quote.source_url,
    exact_variant_spec: quote.exact_variant, supplier_evidence_ref: ev("page-2"), has_amounts: true, routes: [] } });
  expect(await db.prepare("SELECT approved_by, prepared_by FROM custom_checkout_source_reviews ORDER BY rowid DESC LIMIT 1").first()).toEqual({ approved_by: owner, prepared_by: agentRef });
});

it("waits for a buyer who has not connected Telegram yet, and appears the moment they do", async () => {
  await recordTerms();
  await db.prepare("UPDATE customer_notification_guard SET active_binding_id = NULL").run();
  expect(await tool("order_list", {})).toEqual({ orders: [] });
  expect(await tool("order_get", { order_ref: ref })).toMatchObject({ order: { todo: "buyer_connects_telegram" } });
  await db.prepare("UPDATE customer_notification_guard SET active_binding_id = (SELECT id FROM customer_notification_bindings WHERE status = 'active')").run();
  expect(await tool("order_list", {})).toMatchObject({ orders: [{ order_ref: ref, todo: "quote" }] });
});

it("an order from a catalogue card comes with the seller's page the card was made from", async () => {
  expect(await tool("order_get", { order_ref: ref })).toMatchObject({ order: { catalog: null } });
  const now = at(-1), sku = "sku_" + "c".repeat(22), product = "prd_" + "c".repeat(22);
  await db.batch([
    db.prepare("INSERT INTO products (id,slug,title_tj,title_ru,scope,status,created_by,created_at,updated_at,last_operation_key) VALUES (?,'brush-set','Мӯқалам','Кисти','educational','PUBLISHED','fixture',?,?,'fixture-prd-0001')").bind(product, now, now),
    db.prepare("INSERT INTO skus (id,product_id,variant_key,variant_attributes,pack_qty,created_by,created_at,updated_at,last_operation_key) VALUES (?,?,'pack=5|color=red','{\"color\":\"red\"}',5,'fixture',?,?,'fixture-sku-0001')").bind(sku, product, now, now),
    db.prepare(`INSERT INTO supplier_sources (id,sku_id,provider,listing_ref,exact_variant_ref,variant_key,verified_url,origin_country,source_price_minor,currency,availability_state,verification_state,evidence_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,'1688','77','pack=5|color=red','pack=5|color=red','https://detail.1688.com/offer/77.html','CN',4000,'CNY','in_stock','VERIFIED',?,?,?,'fixture',?,?,'fixture-src-0001')`).bind("src_" + "c".repeat(22), sku, ev("page-1"), now, at(100), now, now),
    db.prepare("UPDATE order_items SET inquiry_source_url = ? WHERE order_id = (SELECT id FROM orders WHERE order_ref = ?)").bind(`https://shop.hskai.app/ru/p/brush-set?sku=${sku}`, ref),
  ]);
  expect(await tool("order_get", { order_ref: ref })).toMatchObject({ order: { catalog: { seller_url: "https://detail.1688.com/offer/77.html", price_cny: 40, attributes: { color: "red" }, pack_qty: 5 } } });
});

it("sends, confirms, buys and refunds nothing", async () => {
  for (const path of [`custom-commerce/quotes/${ref}/issuance`, `custom-commerce/payments/${ref}/bank-review`, `custom-commerce/purchases/${ref}`, "return-cases/cs_aaaaaaaaaaaa/refund-approval", "finance/rates"]) {
    const res = await app.request("/api/v1/owner/" + path, { method: "POST", body: "{}", headers: { Authorization: `Bearer ${agent}`, "Content-Type": "application/json", "Idempotency-Key": "fixture-agent-tries" } }, testEnvBindings({ SHOP_DB: db }));
    expect([path, res.status === 401 || res.status === 403]).toEqual([path, true]);
  }
  expect(await tool("order_save", { operation_key: "fixture-cargo-unpaid", order_ref: ref, cargo: { stage: "accepted", at: at(-1), evidence_id: ev("page-1") } })).toMatchObject({ error: { code: "not_found" } });
  // The owner's pause stops an agent before a new price.
  await recordTerms();
  expect((await rate()).status).toBe(200);
  expect((await own("/pauses/automation", { active: true, expected_revision: 1 }, "fixture-pause-agents")).status).toBe(200);
  expect(await save("fixture-quote-paused")).toEqual({ error: { code: "paused" } });
});

it("hides a phone number and an account name, and keeps sizes and links", () => {
  expect(withoutContacts("+992 90 123-45-67")).toBe("…");
  expect(withoutContacts("write to @akbar_shop please")).toBe("write to … please");
  expect(withoutContacts("size 600 x 400, HSK 1-6, 2026 edition")).toBe("size 600 x 400, HSK 1-6, 2026 edition");
  expect(withoutContacts("like https://detail.1688.com/offer/712345678901.html in red")).toBe("like https://detail.1688.com/offer/712345678901.html in red");
  expect(withoutContacts(null)).toBeNull();
});

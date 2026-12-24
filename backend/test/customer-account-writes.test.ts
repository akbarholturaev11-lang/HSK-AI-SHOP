// S04.01k–m, S15.03a over HTTP: support, addresses, settings, Inbox marks and
// the account deletion request, as the browser sends them.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import app from "../src/index";
import { continueAccountDeletions } from "../src/account";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE, lookupCustomerSession, resolveOrCreateLocalOwner } from "../src/auth/exchange";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

const ORIGIN = "http://localhost:5173";
let mf: Miniflare, db: D1Database, keys = 0;
beforeEach(async () => { ({ mf, db } = await localD1()); await applyMigrations(db); });
afterEach(async () => { await mf.dispose(); });

const signIn = (sub: string, more: { startedAt?: string; revocationEpoch?: number } = {}) => resolveOrCreateLocalOwner(db, {
  issuerSub: sub, verifiedTelegramSub: null, revocationEpoch: 1, accountStatus: "active", activeShopCustomerId: null,
  explicitSwitchConfirmed: false, acknowledgementsAccepted: true, termsVersion: "2026-12-17", privacyVersion: "2026-12-17", ...more,
});
async function buyer(sub: string) {
  const { customerId } = await signIn(sub);
  if (customerId === null) throw new Error("fixture");
  const { token } = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600 });
  return { id: customerId, token, cookie: `${CUSTOMER_SESSION_COOKIE}=${token}` };
}
type Actor = { cookie: string };
async function call(actor: Actor, method: string, path: string, body?: unknown, key = `test-operation-${String(++keys).padStart(4, "0")}`, origin = ORIGIN) {
  const response = await app.request(`${ORIGIN}/api/v1/${path}`, { method, headers: { Cookie: actor.cookie, Origin: origin, [OPERATION_KEY_HEADER]: key,
    ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, testEnvBindings({ SHOP_DB: db }));
  return { status: response.status, body: await response.json() as Record<string, never>, headers: response.headers };
}
async function operator(): Promise<Actor> {
  await seedOperators(db, ["op_support"]);
  const { token } = await issueCredential(db, { kind: "owner", ref: "op_support", ttlSeconds: 3600 });
  return { cookie: `${OWNER_COOKIE}=${token}` };
}
const count = async (sql: string, ...values: unknown[]) => (await db.prepare(sql).bind(...values).first<{ n: number }>())?.n;
const order = (id: string, customer: string, status: string, payment = "not_started") => db.batch([
  db.prepare(`INSERT OR IGNORE INTO customer_notification_bindings (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash,status)
    VALUES (?1,?2,'web',?1,'web_push_device','fixture','fixture_hash_123456789','revoked')`).bind(`nb_${id}_fixture`, customer),
  db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,origin_host,notification_binding_id,
    notification_binding_revision,order_status,payment_state,created_at,updated_at,last_operation_key)
    VALUES (?1,?2,?3,?4,?5,'custom_inquiry','wakalah_agency','browser',?6,1,?7,?8,?9,?9,'fixture_order_key')`)
    .bind(`ord_${id}_fixture`, `HSK-${id.toUpperCase()}`, customer, `fixture_${id}`, "x".repeat(64), `nb_${id}_fixture`, status, payment, new Date().toISOString()),
]);

it("carries one question to the owner and the answer back, without showing it to another buyer", async () => {
  const a = await buyer("support_a"), b = await buyer("support_b"), owner = await operator();
  await order("mine", a.id, "active"); await order("other", b.id, "active");
  const question = { message: "Мол кай мерасад?", order_ref: "HSK-MINE" };
  const sent = await call(a, "POST", "customer/support", question, "support-question-0001");
  expect(sent.status).toBe(201);
  expect(sent.headers.get("Cache-Control")).toContain("no-store");
  expect((await call(a, "POST", "customer/support", question, "support-question-0001")).status).toBe(200);
  expect((await call(a, "POST", "customer/support", { message: "Дигар" }, "support-question-0001")).status).toBe(409);
  expect((await call(a, "POST", "customer/support", { ...question, order_ref: "HSK-OTHER" })).status).toBe(404);
  expect((await call(a, "POST", "customer/support", { message: " " })).status).toBe(400);
  expect((await call(a, "POST", "customer/support", question, undefined, "https://evil.example")).status).toBe(403);
  expect(await count("SELECT COUNT(*) AS n FROM support_cases")).toBe(1);

  expect((await call(a, "GET", "owner/support")).status).toBe(401);
  const list = await call(owner, "GET", "owner/support") as { body: { open_count?: number; cases?: Array<Record<string, unknown>> } };
  expect(list.body.open_count).toBe(1);
  const row = list.body.cases?.[0];
  expect(row).toMatchObject({ message: question.message, order_ref: "HSK-MINE", status: "open", revision: 1, channel: "web" });
  expect(JSON.stringify(list.body)).not.toContain(a.id);
  const answer = { expected_revision: 1, status: "resolved", reply: "Пагоҳ мерасад." };
  expect((await call(owner, "POST", `owner/support/${String(row?.id)}`, answer, "support-answer-0001")).status).toBe(200);
  expect((await call(owner, "POST", `owner/support/${String(row?.id)}`, answer, "support-answer-0001")).status).toBe(200);
  expect((await call(owner, "POST", `owner/support/${String(row?.id)}`, answer)).status).toBe(409);
  expect(((await call(owner, "GET", "owner/support")).body as { open_count?: number }).open_count).toBe(0);

  const mine = (await call(a, "GET", "customer/support")).body as { cases?: Array<Record<string, unknown>> };
  expect(mine.cases?.[0]).toMatchObject({ status: "resolved", reply: "Пагоҳ мерасад." });
  expect((await call(b, "GET", "customer/support")).body).toEqual({ cases: [], has_more: false });
  // Exactly one notice, and it does not repeat the conversation.
  const inbox = (await call(a, "GET", "customer/inbox")).body as { unread_count?: number; items?: Array<{ id: string }> };
  expect(inbox.unread_count).toBe(1);
  expect(JSON.stringify(inbox)).not.toContain("мерасад");
  const notice = inbox.items?.[0]?.id ?? "";
  expect((await call(a, "GET", `customer/inbox/${notice}/destination`)).body).toEqual({ destination: "/support" });
  expect((await call(b, "PUT", `customer/inbox/${notice}/read`)).status).toBe(404);
  expect((await call(a, "PUT", `customer/inbox/${notice}/read`)).body).toEqual({ unread_count: 0 });
}, 20_000);

it("stops a flood of open questions but never a question about an open order of a restricted account", async () => {
  const a = await buyer("support_flood");
  for (let i = 0; i < 10; i++) expect((await call(a, "POST", "customer/support", { message: `Савол ${i}` })).status).toBe(201);
  expect((await call(a, "POST", "customer/support", { message: "Боз як савол" })).status).toBe(409);
  const b = await buyer("support_restricted");
  await db.prepare("UPDATE customers SET status = 'restricted' WHERE id = ?").bind(b.id).run();
  expect((await call(b, "POST", "customer/support", { message: "Маблағ кай бармегардад?" })).status).toBe(201);
}, 20_000);

it("marks only what the buyer has seen as read", async () => {
  const a = await buyer("inbox_marks");
  const add = (id: string, at: string, category = "orders") => db.prepare(`INSERT INTO customer_inbox_notifications (id,customer_id,event_key,event_type,category,title_tj,body_tj,title_ru,body_ru,
    target_route,target_resource_type,target_resource_id,created_at) VALUES (?1,?2,?1,'order.dispatched',?3,'п','п','с','с','/orders','order','x',?4)`).bind(id, a.id, category, at).run();
  await add("inb_first01", "2026-12-24T08:00:00.000Z"); await add("inb_offer01", "2026-12-24T08:30:00.000Z", "offers");
  await add("inb_second1", "2026-12-24T09:00:00.000Z"); await add("inb_later01", "2026-12-24T10:00:00.000Z");
  expect((await call(a, "PUT", "customer/inbox/read", { filter: "orders", through: "inb_second1" })).body).toEqual({ unread_count: 2 });
  expect((await call(a, "PUT", "customer/inbox/read", { filter: "all", through: "inb_second1" })).body).toEqual({ unread_count: 1 });
  expect((await call(a, "PUT", "customer/inbox/read", { through: "inb_absent1" })).status).toBe(404);
});

it("saves, edits, picks and removes addresses, one change at a time", async () => {
  const a = await buyer("address_a"), b = await buyer("address_b");
  const home = { label: "Хона", recipient_name: "Фарид", contact_phone: "+992 90 123 45 67", locality_id: "loc_dushanbe", street: "Рӯдакӣ 1", delivery_note: "" };
  const saved = await call(a, "POST", "customer/addresses", home, "address-create-0001");
  expect(saved.status).toBe(201);
  const id = (saved.body as { id?: string }).id ?? "";
  expect((await call(a, "POST", "customer/addresses", home, "address-create-0001")).body).toEqual({ id });
  for (const bad of [{ ...home, contact_phone: "abc" }, { ...home, contact_phone: "12" }, { ...home, locality_id: "loc_absent" }, { ...home, customer_id: b.id }]) {
    expect((await call(a, "POST", "customer/addresses", bad)).status).toBe(400);
  }
  const work = ((await call(a, "POST", "customer/addresses", { ...home, label: "Кор", street: null })).body as { id?: string }).id ?? "";
  // The first address is the default without asking.
  expect(((await call(a, "GET", "customer/addresses")).body as { addresses?: Array<Record<string, unknown>> }).addresses?.map((row) => [row.id, row.is_default]))
    .toEqual([[id, true], [work, false]]);
  expect((await call(a, "POST", `customer/addresses/${id}/default`, { expected_revision: 1 })).status).toBe(200);
  expect((await call(a, "POST", `customer/addresses/${work}/default`, { expected_revision: 1 })).status).toBe(200);
  expect((await call(a, "PUT", `customer/addresses/${work}`, { ...home, label: "Идора", locality_id: "loc_khujand", expected_revision: 2 })).status).toBe(200);
  expect((await call(a, "PUT", `customer/addresses/${work}`, { ...home, expected_revision: 2 })).status).toBe(409);

  const book = (await call(a, "GET", "customer/addresses")).body as { addresses?: Array<Record<string, unknown>>; default_locality?: { id: string } };
  expect(book.addresses?.map((row) => [row.label, row.is_default])).toEqual([["Идора", true], ["Хона", false]]);
  expect(book.default_locality?.id).toBe("loc_khujand");
  expect(JSON.stringify(book)).not.toContain("123 45");
  expect((await call(a, "GET", `customer/addresses/${id}/contact`)).body).toEqual({ contact_phone: "+992 90 123 45 67", delivery_note: null });

  for (const [method, path, body] of [["GET", `${id}/contact`, undefined], ["PUT", id, { ...home, expected_revision: 2 }],
    ["POST", `${id}/default`, { expected_revision: 2 }]] as const) expect((await call(b, method, `customer/addresses/${path}`, body)).status).toBe(404);
  expect((await call(b, "DELETE", `customer/addresses/${id}?revision=2`)).body).toEqual({ removed: false });
  expect((await call(a, "DELETE", `customer/addresses/${work}?revision=1`)).status).toBe(409);
  expect((await call(a, "DELETE", `customer/addresses/${work}?revision=3`)).body).toEqual({ removed: true });
  expect((await call(a, "DELETE", `customer/addresses/${work}?revision=3`)).body).toEqual({ removed: false });
  // Removing the default leaves the remaining address as the default.
  expect(((await call(a, "GET", "customer/addresses")).body as { addresses?: Array<Record<string, unknown>> }).addresses?.map((row) => [row.id, row.is_default])).toEqual([[id, true]]);
  expect((await call(a, "DELETE", `customer/addresses/${id}?revision=2`)).body).toEqual({ removed: true });
  expect(await count("SELECT COUNT(*) AS n FROM customer_addresses")).toBe(0);
  expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE detail LIKE '%Фарид%' OR detail LIKE '%992%'")).toBe(0);
}, 20_000);

it("keeps the language and the advertising choice, and asks again after new documents", async () => {
  const a = await buyer("settings_a");
  const read = async () => ((await call(a, "GET", "customer/settings")).body as { preferences?: Record<string, unknown> }).preferences;
  expect(await read()).toMatchObject({ source: "defaults", revision: 1, locale: "tj", promotional_notifications_enabled: false });
  expect((await call(a, "PUT", "customer/settings", { expected_revision: 1, locale: "ru" })).body).toEqual({ revision: 2 });
  expect((await call(a, "PUT", "customer/settings", { expected_revision: 1, promotional_notifications_enabled: true })).status).toBe(409);
  expect((await call(a, "PUT", "customer/settings", { expected_revision: 2, promotional_notifications_enabled: true })).body).toEqual({ revision: 3 });
  expect(await read()).toMatchObject({ source: "saved", revision: 3, locale: "ru", promotional_notifications_enabled: true });
  for (const bad of [{ expected_revision: 3 }, { expected_revision: 3, locale: "uz" }]) expect((await call(a, "PUT", "customer/settings", bad)).status).toBe(400);

  const now = { termsVersion: "2026-12-17", privacyVersion: "2026-12-17" };
  expect((await lookupCustomerSession(db, a.token, new Date(), now))?.acknowledgementsAccepted).toBe(true);
  expect((await lookupCustomerSession(db, a.token, new Date(), { ...now, privacyVersion: "2027-02-01" }))?.acknowledgementsAccepted).toBe(false);
});

it("deletes an account with nothing open at once, and a later sign-in starts empty", async () => {
  const a = await buyer("delete_now");
  await call(a, "POST", "customer/support", { message: "Савол" });
  await call(a, "POST", "customer/addresses", { label: "Хона", recipient_name: "Фарид", contact_phone: "+992901234567", locality_id: "loc_dushanbe" });
  await order("unpaid", a.id, "quote_pending");
  expect((await call(a, "POST", "customer/settings/deletion", {})).status).toBe(400);
  const before = new Date(Date.now() - 1000).toISOString();
  expect((await call(a, "POST", "customer/settings/deletion", { confirmed: true })).body).toEqual({ status: "completed" });
  expect((await call(a, "GET", "customer/settings")).status).toBe(401);
  for (const table of ["customer_addresses", "support_cases", "customer_settings"]) expect(await count(`SELECT COUNT(*) AS n FROM ${table}`), table).toBe(0);
  expect(await count("SELECT COUNT(*) AS n FROM orders WHERE order_status = 'cancelled'")).toBe(1);
  // A sign-in opened before the deletion cannot bring the account back.
  expect((await signIn("delete_now", { startedAt: before })).errorCode).toBe("account_deleted");
  const again = await signIn("delete_now", { startedAt: new Date(Date.now() + 1000).toISOString() });
  expect(again.outcome).toBe("allow_create_shop_membership");
  expect(again.customerId).not.toBe(a.id);
  expect((await signIn("delete_now", { startedAt: new Date(Date.now() + 1000).toISOString() })).customerId).toBe(again.customerId);
}, 20_000);

it("keeps an account with an open order reachable until the order ends, then deletes it without a second request", async () => {
  const a = await buyer("delete_wait");
  await order("paid", a.id, "active", "verified_paid");
  expect((await call(a, "POST", "customer/settings/deletion", { confirmed: true })).body).toEqual({ status: "pending" });
  expect((await call(a, "GET", "customer/settings/deletion-status")).body).toMatchObject({ status: "pending", open_obligations: true });
  expect((await call(a, "GET", "customer/support")).status).toBe(200);
  expect((await call(a, "POST", "customer/addresses", { label: "Хона" })).status).toBe(404);
  // The session may end first: the same HSK AI account still opens this order.
  expect((await signIn("delete_wait")).customerId).toBe(a.id);
  await continueAccountDeletions(db);
  expect(await count("SELECT COUNT(*) AS n FROM customers WHERE status = 'restricted'")).toBe(1);
  await db.prepare("UPDATE orders SET order_status = 'completed', logistics_state = 'received'").run();
  await continueAccountDeletions(db);
  expect(await count("SELECT COUNT(*) AS n FROM customers WHERE status = 'deleted'")).toBe(1);
  expect(await count("SELECT COUNT(*) AS n FROM orders WHERE order_status = 'completed'")).toBe(1);
  expect(await count("SELECT COUNT(*) AS n FROM account_deletion_requests WHERE status = 'completed'")).toBe(1);
}, 20_000);

it("finishes the other waiting deletions when one of them keeps failing", async () => {
  const bad = await buyer("delete_bad"), good = await buyer("delete_good");
  for (const [name, who] of [["badorder", bad], ["goodorder", good]] as const) {
    await order(name, who.id, "active", "verified_paid");
    expect((await call(who, "POST", "customer/settings/deletion", { confirmed: true })).body).toEqual({ status: "pending" });
  }
  await db.prepare("UPDATE orders SET order_status = 'completed', logistics_state = 'received'").run();
  // The failing request is the oldest one, so it is tried first.
  await db.prepare("UPDATE account_deletion_requests SET last_checked_at = '2026-01-01T00:00:00.000Z' WHERE customer_id = ?").bind(bad.id).run();
  await db.prepare(`CREATE TRIGGER fixture_broken BEFORE UPDATE ON account_obligations WHEN OLD.customer_id = '${bad.id}'
    BEGIN SELECT RAISE(ABORT, 'secret detail'); END`).run();
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    await continueAccountDeletions(db);
    expect(log.mock.calls).toEqual([["account deletion step failed"]]);
  } finally { log.mockRestore(); }
  const status = async (id: string) => (await db.prepare("SELECT status FROM customers WHERE id = ?").bind(id).first<{ status: string }>())?.status;
  expect([await status(bad.id), await status(good.id)]).toEqual(["restricted", "deleted"]);
  expect(await count("SELECT COUNT(*) AS n FROM account_deletion_requests WHERE customer_id = ? AND last_checked_at > '2026-06-01'", bad.id)).toBe(1);
}, 20_000);

it("signs out this device only, or every Shop device when asked", async () => {
  const a = await buyer("logout_all"), b = await buyer("logout_other");
  const second = async () => ({ cookie: `${CUSTOMER_SESSION_COOKIE}=${(await issueCredential(db, { kind: "customer", ref: a.id, ttlSeconds: 3600 })).token}` });
  const [phone, laptop] = [await second(), await second()];
  const alive = async (actor: Actor) => (await call(actor, "GET", "customer/settings")).status === 200;
  expect((await call(a, "POST", "auth/logout")).body).toEqual({ signed_out: true });
  expect([await alive(a), await alive(phone), await alive(laptop)]).toEqual([false, true, true]);
  expect((await call(phone, "POST", "auth/logout", { all_devices: true }, undefined, "https://evil.example")).status).toBe(403);
  expect((await call(phone, "POST", "auth/logout", { all_devices: true })).body).toEqual({ signed_out: true });
  expect([await alive(phone), await alive(laptop), await alive(b)]).toEqual([false, false, true]);
  // The buyer signs in again as the same customer.
  expect((await signIn("logout_all")).customerId).toBe(a.id);
});

it("shows the owner every open order and every finished one, without the buyer's identity", async () => {
  const a = await buyer("owner_list"), owner = await operator();
  const item = (id: string, text: string) => db.prepare(`INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,quantity,inquiry_description,created_at)
    VALUES (?,?,?,1,'custom_inquiry',2,?,?)`).bind(`oi_${id}_fixture`, `ord_${id}_fixture`, a.id, text, new Date().toISOString()).run();
  await order("asked", a.id, "inquiry_submitted"); await item("asked", "Қалам");
  await order("moving", a.id, "active", "verified_paid"); await item("moving", "Китоб");
  await order("done", a.id, "completed", "verified_paid"); await item("done", "Дафтар");
  await db.prepare("UPDATE orders SET procurement_state = 'purchased', logistics_state = 'in_transit' WHERE order_ref = 'HSK-MOVING'").run();
  const refs = async (view: string) => ((await call(owner, "GET", `owner/orders?view=${view}`)).body as { items?: Array<Record<string, unknown>> }).items ?? [];
  expect((await refs("active")).map((row) => [row.order_ref, row.label, row.logistics_state])).toEqual([
    ["HSK-ASKED", "Қалам", "not_started"], ["HSK-MOVING", "Китоб", "in_transit"]]);
  expect((await refs("history")).map((row) => row.order_ref)).toEqual(["HSK-DONE"]);
  expect(JSON.stringify([await refs("active"), await refs("history")])).not.toContain(a.id);
  expect((await call(owner, "GET", "owner/orders?view=all")).status).toBe(400);
  expect((await call(a, "GET", "owner/orders")).status).toBe(401);
  const overview = (await call(owner, "GET", "owner/overview")).body as { sections?: Array<{ section: string; counts: Record<string, number> }> };
  expect(overview.sections?.find((row) => row.section === "orders")?.counts).toMatchObject({ open: 2, to_quote: 1, to_purchase: 0, in_transit: 1, at_warehouse: 0 });
});

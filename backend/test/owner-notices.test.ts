// What waits for the owner reaches them through HSK AI at once, and once.
import { generateKeyPairSync, verify } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { CURRENT_LEGAL_DOCS } from "../src/auth/terms";
import type { Env } from "../src/env";
import worker, { app } from "../src/index";
import { submitCustomInquiry } from "../src/inquiry";
import { sendOwnerNotices } from "../src/parent/owner-notices";
import { remindBuyersToCollect } from "../src/reports/schedule";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

const SHOP = "https://shop.hskai.app", PARENT = "https://parent.example", BUYER = "notice-buyer-private";
const pair = generateKeyPairSync("ed25519");
const seed = pair.privateKey.export({ format: "jwk" }).d ?? "";
const settings = { parentOrigin: PARENT, signingKey: new Uint8Array(Buffer.from(seed, "base64url")) };
let db: D1Database, mf: Miniflare;
const told: { ref: string; text: string }[][] = [];
let answer: () => Response | Promise<Response>;

const parent = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
  expect(String(url)).toBe(`${PARENT}/api/shop/p7/owner-notices`);
  const token = (JSON.parse(String(init?.body)) as { notices: string }).notices, [head = "", body = "", signature = ""] = token.split(".");
  expect(verify(null, Buffer.from(`${head}.${body}`), pair.publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as { notices: { ref: string; text: string }[] };
  expect(claims).toMatchObject({ iss: SHOP, aud: PARENT, purpose: "owner_notices" });
  told.push(claims.notices);
  return await answer();
});
const turn = (now = new Date(), timed = false) => sendOwnerNotices(db, settings, { shopOrigin: SHOP, now, timed, fetch: parent });
const texts = () => told.at(-1)?.map((n) => n.text);
async function request(key: string) {
  const asked = await submitCustomInquiry(db, { customerId: BUYER, intentKey: key, originHost: "browser", description: "Кисти, мой номер +992 90 123-45-67" });
  if (!asked.ok) throw new Error(asked.errorCode);
  return asked.order.orderRef;
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO customers (id,status,terms_version,privacy_version,acknowledged_at,created_at,updated_at) VALUES (?,'active',?,?,?,?,?)`)
    .bind(BUYER, CURRENT_LEGAL_DOCS.termsVersion, CURRENT_LEGAL_DOCS.privacyVersion, now, now, now).run();
  told.length = 0; parent.mockClear();
  answer = () => Response.json({ ok: true });
}, 60_000);
afterEach(async () => { vi.unstubAllGlobals(); await mf?.dispose(); });

it("says what waits and the number of the order, once, and nothing about the buyer", async () => {
  expect(await turn()).toBe("nothing");
  const ref = await request("notice-first-request");
  expect(await turn()).toBe("sent");
  expect(texts()).toEqual([`Янги буюртма: ${ref}`]);
  expect(JSON.stringify(told)).not.toMatch(/123-45|Кисти|notice-buyer/);
  expect(await turn()).toBe("nothing");
  const at = new Date().toISOString();
  await db.prepare(`INSERT INTO support_cases (id,customer_id,operation_key,channel,subject,message,status,created_at,updated_at)
    VALUES ('sup_notice_0001',?,'notice-support-0001','web','Когда?','Когда приедет?','open',?,?)`).bind(BUYER, at, at).run();
  await db.prepare(`INSERT INTO owner_alerts (id,dedupe_key,category,severity,channel,title,summary,canonical_action_path,state,cooldown_until,created_at,updated_at)
    VALUES ('alt_notice_open_01','notice_open','source_degraded','material','telegram','Нарх кескин ўзгарди: Кисти','Товар сайтдан олинди','/admin/products','OPEN',?,?,?),
           ('alt_notice_news_01','notice_news','report_digest','routine','telegram','Агент товар чиқарди','Сайтда','/admin/products','OPEN',?,?,?)`).bind(at, at, at, at, at, at).run();
  expect(await turn()).toBe("sent");
  expect(texts()?.sort()).toEqual(["Мижоз савол ёзди.", "Нарх кескин ўзгарди: Кисти"].sort());
  // An order nobody told about in time is not news any more.
  await request("notice-late-request");
  expect(await turn(new Date(Date.now() + 4 * 86_400_000))).toBe("nothing");
});

it("keeps what HSK AI did not take for the next turn", async () => {
  const ref = await request("notice-kept-request");
  for (const bad of [() => new Response("<html>", { status: 200 }), () => new Response(null, { status: 503 }), () => Promise.reject(new TypeError("down"))]) {
    answer = bad;
    expect(await turn()).toBe("unavailable");
  }
  answer = () => Response.json({ ok: true });
  expect(await turn()).toBe("sent");
  expect(texts()).toEqual([`Янги буюртма: ${ref}`]);
  expect(await sendOwnerNotices(db, null, { shopOrigin: SHOP, now: new Date(), fetch: parent })).toBe("off");
});

it("tells the day, the week and the month once, and only when there is something to tell", async () => {
  // Dushanbe is five hours ahead: 04:30 UTC is half past nine on Monday the 1st of February 2027.
  const morning = new Date("2027-02-01T04:30:00.000Z"), sentTexts = () => told.flatMap((n) => n.map(({ text }) => text));
  expect(await turn(new Date("2027-02-01T03:30:00.000Z"), true)).toBe("nothing");
  expect(await turn(morning, true)).toBe("sent");
  expect(sentTexts()).toEqual(["Ўтган ҳафта, 25 январь – 31 январь\nБуюртма бўлмади.", "Ўтган ой, январь\nБуюртма бўлмади."]);
  expect(await turn(new Date("2027-02-01T05:30:00.000Z"), true)).toBe("nothing");

  // The next day tells what came in and what waits; an hour later it is silent.
  const ref = await request("notice-report-request");
  await db.prepare("UPDATE orders SET created_at = '2027-02-01T18:59:00.000Z' WHERE order_ref = ?").bind(ref).run();
  await db.batch([
    db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES ('ev_fixture0000000000000000','supplier_document','owner','x','image/png',40,?,'evidence/fixture','fixture-evidence-01')`).bind("1".repeat(64)),
    db.prepare(`INSERT INTO ledger_entries (id,posting_key,direction,source_kind,source_ref,category,accounting_effect,signed_amount_minor,currency,is_cash_movement,evidence_ref,actor_ref,effective_at,last_operation_key)
      VALUES ('led_fixture_cash_000001','fixture-posting-1','custom_agency','bank_receipt','fixture','cash','increase',13550,'TJS',1,'ev_fixture0000000000000000','owner:x','2027-02-01T10:00:00.000Z','fixture-ledger-0001')`),
  ]);
  told.length = 0;
  expect(await turn(new Date("2027-02-02T04:30:00.000Z"), true)).toBe("sent");
  expect(sentTexts()).toEqual([`Янги буюртма: ${ref}`, "Кеча, 1 февраль\nЯнги буюртма: 1\nТушган пул: 135,50 сомони\nСизни кутаётган иш: 1"]);
  expect(await turn(new Date("2027-02-02T06:30:00.000Z"), true)).toBe("nothing");
  // Between the hours nobody writes, and a write of a buyer brings no report.
  expect(await turn(new Date("2027-02-03T20:30:00.000Z"), true)).toBe("nothing");
  expect(await turn(new Date("2027-02-03T04:30:00.000Z"))).toBe("nothing");
});

it("reminds the buyer after a day and the owner after three, once each", async () => {
  const ref = await request("notice-pickup-request"), at = (hours: number) => new Date(Date.parse("2027-02-10T05:00:00.000Z") + hours * 3_600_000);
  await db.prepare("UPDATE orders SET created_at = '2027-01-01T00:00:00.000Z', order_status = 'active' WHERE order_ref = ?").bind(ref).run();
  await db.prepare(`INSERT INTO warehouse_releases (id,order_ref,item_ref,contract_kind,authorized_customer_ref,warehouse_name,warehouse_address,warehouse_contact,required_id_mode,status,actor_ref,last_operation_key,created_at,updated_at)
    VALUES ('wr_fixture_ready_000001',?,'item','custom_agency',?,'Омбор','Айнӣ 5','+992','phone_only','ready_for_pickup','op','fixture-release-01',?1,?1)`.replaceAll("?1", "'2027-02-10T05:00:00.000Z'")).bind(ref, BUYER).run();
  const inbox = async () => (await db.prepare("SELECT title_ru, target_route FROM customer_inbox_notifications").all()).results;
  expect(await remindBuyersToCollect(db, at(23))).toBe(0);
  // Not at night: 22:00 in Dushanbe.
  expect(await remindBuyersToCollect(db, at(36))).toBe(0);
  expect(await remindBuyersToCollect(db, at(25))).toBe(1);
  expect(await remindBuyersToCollect(db, at(26))).toBe(0);
  expect(await inbox()).toEqual([{ title_ru: "Ваш заказ ждёт вас на складе", target_route: `/orders/${ref}` }]);
  expect(await turn(at(70), true)).not.toBe("unavailable");
  expect(JSON.stringify(told)).not.toContain("олиб кетмади");
  told.length = 0;
  await turn(at(73), true);
  expect(texts()?.filter((t) => t.includes("олиб кетмади"))).toEqual([`Мижоз буюртмасини 3 кундан бери олиб кетмади: ${ref}`]);
  told.length = 0;
  await turn(at(74), true);
  expect(JSON.stringify(told)).not.toContain("олиб кетмади");
});

it("leaves right after the buyer's request, without holding the answer, and the hourly turn repeats it", async () => {
  const network = globalThis.fetch;
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => String(url).startsWith(PARENT)
    ? String(url).endsWith("/owner-notices") ? parent(url, init) : Promise.resolve(new Response(null, { status: 503 }))
    : /^https:\/\/(alif|dc|nbt)\.tj\//.test(String(url)) ? Promise.reject(new Error("no bank in tests")) : network(url, init));
  const env = testEnvBindings({ SHOP_ENV: "production", SHOP_ORIGIN: SHOP, SHOP_DB: db, SHOP_MEDIA: { get: async () => null }, ASSETS: { fetch: async () => new Response("shell") },
    RELEASE_FLAGS: '{"parent.snapshot":true}', SHOP_P7_PARENT_ORIGIN: PARENT, SHOP_P7_SIGNING_KEY: seed });
  const { token } = await issueCredential(db, { kind: "customer", ref: BUYER, ttlSeconds: 3600 });
  const later: Promise<unknown>[] = [];
  const context = { waitUntil: (work: Promise<unknown>) => { later.push(work); }, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
  const call = (path: string, body?: object) => app.request(SHOP + path, { headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}`, Origin: SHOP, "Content-Type": "application/json", "Idempotency-Key": "notice-from-the-site" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }, env, context);
  answer = () => new Response(null, { status: 503 });
  const sent = await call("/api/v1/customer/orders/custom-requests", { intent_key: "notice-from-the-site", request_text: "Кисти для каллиграфии", request_quantity: 1 });
  expect(sent.status, await sent.clone().text()).toBeLessThan(300);
  expect(later).toHaveLength(1);
  await Promise.all(later);
  expect(texts()).toEqual([expect.stringMatching(/^Янги буюртма: HSK-/)]);
  // Reading tells nobody anything.
  await call("/api/v1/customer/orders/custom-requests");
  expect(later).toHaveLength(1);
  answer = () => Response.json({ ok: true });
  await worker.scheduled({} as ScheduledController, env as unknown as Env);
  await worker.scheduled({} as ScheduledController, env as unknown as Env);
  // The third is about the banks: none of them answers in a test.
  // What the real clock adds in the morning is left out.
  expect(told.map((n) => n.filter(({ ref }) => !ref.startsWith("report_")).map(({ text }) => text.split(":")[0]))).toEqual([["Янги буюртма"], ["Янги буюртма"], ["Валюта курси янгиланмаяпти"]]);
});

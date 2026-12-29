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
const turn = (now = new Date()) => sendOwnerNotices(db, settings, { shopOrigin: SHOP, now, fetch: parent });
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
  expect(told.map((n) => n.map(({ text }) => text.split(":")[0]))).toEqual([["Янги буюртма"], ["Янги буюртма"], ["Валюта курси янгиланмаяпти"]]);
});

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import app from "../src/index";
import type { Env } from "../src/env";
import { submitCustomInquiry } from "../src/inquiry/submit";
import { issueQuoteVersion } from "../src/quotes/issue";
import { issueCredential } from "../src/auth/credentials";
import { resolveOrCreateLocalOwner, CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { computeTelegramWebAppHash } from "../src/bot/launch";
import { dispatchShopBotNotifications } from "../src/bot/notification-sender";
import { emitCommittedCustomerNotification, getUnreadBellCount } from "../src/notifications/events";
import { checkNotificationReadiness, hashNotificationDestination } from "../src/notifications/channels";
import { TELEGRAM_SECRET_HEADER } from "../src/routes/telegram-webhook";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

const ORIGIN = "https://shop.hskai.app";
const PARENT = "https://parent.hskai.example";
const URL = "/api/v1/webhooks/telegram";
const TOKEN = "12345678" + ":" + "X".repeat(40);
const TEST_TOKEN = "test-shop-nonroutable";
// HSK AI names a Telegram account to the Shop by an alias, never by its number.
const alias = (id: number | string) => createHash("sha256").update(`fixture:${id}`).digest("hex");
const SECRET = "offline-shop-webhook-fixture";
const USERNAME = "hsk_test_shop_bot";
type BotCall = { url: string; body: { text: string; chat_id?: string; callback_query_id?: string;
  reply_markup?: { inline_keyboard: Array<Array<{ text: string; url?: string; web_app?: { url: string }; callback_data?: string }>> } } };

describe("Shop worker Telegram HTTP entrypoint (no external connection)", () => {
  let mf: Miniflare;
  let db: D1Database;
  let calls: BotCall[];
  let env: Record<string, unknown>;

  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
    calls = [];
    const network = globalThis.fetch.bind(globalThis);
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === `${PARENT}/oauth/shop-telegram-subject`) return Response.json({ subject: alias((JSON.parse(String(init?.body)) as { telegram_id: string }).telegram_id) });
      if (!url.startsWith("https://api.telegram.org/")) return network(input, init);
      if (!url.startsWith(`https://api.telegram.org/bot${TOKEN}/`)) throw new Error("wrong test token");
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return Response.json({ ok: true, result: url.endsWith("/sendMessage") ? { message_id: 25 } : true });
    });
    env = testEnvBindings({ SHOP_ENV: "production", SHOP_DB: db, SHOP_ORIGIN: ORIGIN, SHOP_MEDIA: { get: async () => null },
      ASSETS: { fetch: async () => new Response("shell") }, RELEASE_FLAGS: JSON.stringify({ "customer.signin": true }),
      SHOP_CUSTOMER_ISSUER: PARENT, SHOP_CUSTOMER_CLIENT_ID: "fixture-shop-client", SHOP_CUSTOMER_AUDIENCE: "fixture-shop-audience",
      SHOP_CUSTOMER_CLIENT_CREDENTIAL: "fixture-".repeat(6), SHOP_CUSTOMER_SIGNING_KID: "fixture-kid", SHOP_CUSTOMER_SIGNING_PUBLIC_KEY: "A".repeat(43),
      SHOP_TELEGRAM_BOT_TOKEN: TOKEN, SHOP_TELEGRAM_WEBHOOK_SECRET: SECRET, SHOP_TELEGRAM_BOT_USERNAME: USERNAME });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await mf?.dispose();
  });

  const startBody = (update_id: number, id: number, text: string, language = "tg", chatType = "private") => ({
    update_id, message: { from: { id, language_code: language }, chat: { id, type: chatType }, text },
  });
  const callback = (update_id: number, id: number, data: string, chatId = id) => ({
    update_id, callback_query: { id: `callback_${update_id}`, data, from: { id, language_code: "ru" },
      message: { chat: { id: chatId, type: "private" } } },
  });
  function webhook(body: object, secret: string | null = SECRET, bindings = env) {
    return app.request(ORIGIN + URL, { method: "POST", body: JSON.stringify(body), headers: {
      "Content-Type": "application/json", ...(secret ? { [TELEGRAM_SECRET_HEADER]: secret } : {}),
    } }, bindings);
  }
  function browser(path: string, token: string, body?: object, origin = ORIGIN, bindings = env) {
    return app.request(ORIGIN + path, { headers: {
      Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}`, Origin: origin, "Content-Type": "application/json",
    }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }, bindings);
  }
  async function customer(handle: string, id?: number) {
    const owner = await resolveOrCreateLocalOwner(db, {
      issuerSub: `shop_${handle}`, verifiedTelegramSub: id ? alias(id) : null,
      revocationEpoch: 1, accountStatus: "active", activeShopCustomerId: null, explicitSwitchConfirmed: false,
      acknowledgementsAccepted: true, termsVersion: "2026-12-17", privacyVersion: "2026-12-17",
    });
    if (!owner.customerId) throw new Error("test account missing");
    const { token } = await issueCredential(db, { kind: "customer", ref: owner.customerId, ttlSeconds: 3600 });
    return { id: owner.customerId, token };
  }
  const api = "/api/v1/customer/bot";

  it("keeps default Worker and storefront healthy without a bot, rejects invalid webhook proof before use", async () => {
    const missing = testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN: ORIGIN, SHOP_TELEGRAM_BOT_TOKEN: TEST_TOKEN });
    expect((await app.request(ORIGIN + "/api/v1/health", {}, missing)).status).toBe(200);
    expect((await webhook(startBody(1, 450, "/start"), SECRET, missing)).status).toBe(403);
    expect((await webhook(startBody(1, 450, "/start"), null)).status).toBe(401);
    expect((await webhook(startBody(1, 450, "/start"), "wrong")).status).toBe(401);
    expect((await app.request(ORIGIN + URL, { method: "GET" }, env)).status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it("sends five localized menu links, never binds a plain Start, ignores duplicate/group and foreign bot names", async () => {
    for (const [update, id, language] of [[1, 450, "ru"], [2, 451, "tg"]] as const) {
      const response = await webhook(startBody(update, id, "/start", language));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    }
    await webhook(startBody(1, 450, "/start", "ru"));
    await webhook(startBody(3, 450, "/start", "ru", "group"));
    await webhook(startBody(4, 450, "/start@other_bot", "ru"));
    await webhook(startBody(5, 450, "/start signin_012345", "ru", "supergroup"));
    expect(calls).toHaveLength(2);
    expect(calls[0]?.body.chat_id).toBe("450");
    expect(calls[0]?.body.reply_markup?.inline_keyboard.map((row) => row[0]?.url)).toEqual(
      ["/ru", "/ru/orders", "/ru/order", "/ru/support", "/ru/settings"].map((path) => ORIGIN + path),
    );
    expect(calls[1]?.body.text).toContain("Хуш омадед");
    expect(await db.prepare("SELECT count(*) n FROM shop_bot_pair_challenges").first("n")).toBe(0);
  });

  it("Start in the buyer's own Telegram connects at once; another account cannot", async () => {
    const original = await customer("same", 4501);
    expect((await browser(`${api}/pair/start`, original.token, {}, "https://other.example")).status).toBe(403);
    // The request goes first, without any channel.
    const inquiry = await submitCustomInquiry(db, { customerId: original.id, intentKey: "request_before_telegram", originHost: "browser", description: "Кисти" });
    if (!inquiry.ok) throw new Error(inquiry.errorCode);
    const listed = async () => (await browser("/api/v1/customer/orders/custom-requests?outcomes=1", original.token)).json();
    expect(await listed()).toMatchObject({ reachable: false, requests: [{ public_ref: inquiry.order.orderRef }] });

    const start = await browser(`${api}/pair/start`, original.token, {});
    expect(start.status).toBe(201);
    const { start_payload, bot_username } = await start.json() as { start_payload: string; bot_username: string };
    expect(bot_username).toMatch(/bot$/i);
    await webhook(startBody(1, 9999, `/start ${start_payload}`, "ru"));
    expect(calls.at(-1)?.body.text).toBe("Вы вошли в магазин с другим Telegram. Откройте ссылку в том же Telegram.");
    expect((await checkNotificationReadiness(db, original.id)).ready).toBe(false);

    await webhook(startBody(2, 4501, `/start ${start_payload}`, "ru"));
    expect(calls.at(-1)?.body.text).toBe("Ваш заказ принят. Цену напишем сюда.");
    expect(calls.at(-1)?.body.reply_markup?.inline_keyboard[0]?.[0]?.web_app?.url).toBe(`${ORIGIN}/ru/orders?tab=requests`);
    expect((await checkNotificationReadiness(db, original.id)).ready).toBe(true);
    expect(await listed()).toMatchObject({ reachable: true });
    // The same button again, or a delivery Telegram repeats, changes nothing.
    const sent = calls.length;
    await webhook(startBody(2, 4501, `/start ${start_payload}`, "ru"));
    expect(calls).toHaveLength(sent);
    await webhook(startBody(3, 4501, `/start ${start_payload}`));
    expect(calls.at(-1)?.body.text).toBe("Фармоиши шумо қабул шуд. Нархро ҳамин ҷо менависем.");
    expect((await checkNotificationReadiness(db, original.id)).bindingRevision).toBe(1);

    expect((await browser(`${api}/binding/revoke`, original.token, { binding_revision: 2 })).status).toBe(409);
    expect((await browser(`${api}/binding/revoke`, original.token, { binding_revision: 1 })).status).toBe(200);
    expect((await checkNotificationReadiness(db, original.id)).ready).toBe(false);
    expect(await db.prepare("SELECT count(*) n FROM customer_identities WHERE customer_id = ? AND kind = 'verified_telegram'").bind(original.id).first("n")).toBe(1);
  });

  it("a buyer who signed in with Google answers one question; a taken chat and /stop are said plainly", async () => {
    const owner = await customer("google"), second = await customer("second");
    const link = async (token: string) => (await (await browser(`${api}/pair/start`, token, {})).json() as { start_payload: string }).start_payload;
    const inquiry = await submitCustomInquiry(db, { customerId: owner.id, intentKey: "request_from_google", originHost: "browser", description: "Кисти" });
    if (!inquiry.ok) throw new Error(inquiry.errorCode);
    await webhook(startBody(1, 5577, `/start ${await link(owner.token)}`, "ru"));
    expect(calls[0]?.body.text).toBe("Вы оставили заказ в HSK AI SHOP. Прислать цену сюда?");
    expect((await checkNotificationReadiness(db, owner.id)).ready).toBe(false);
    const yes = calls[0]?.body.reply_markup?.inline_keyboard[0]?.[0]?.callback_data ?? "";
    await webhook(callback(2, 9999, yes, 5577));
    expect((await checkNotificationReadiness(db, owner.id)).ready).toBe(false);
    await webhook(callback(3, 5577, yes));
    expect(calls.at(-1)?.body.text).toContain("Ваш заказ принят");
    expect((await checkNotificationReadiness(db, owner.id)).activeBinding?.channel).toBe("telegram");
    expect(await db.prepare("SELECT count(*) n FROM customer_identities WHERE customer_id = ? AND kind = 'verified_telegram'").bind(owner.id).first("n")).toBe(0);
    // Pressing the answer once more finds a spent link.
    await webhook(callback(4, 5577, yes));
    expect(calls.at(-1)?.body.text).toContain("Ссылка устарела");

    // Another account of the same person, in the same chat.
    const other = async (n: number) => { await webhook(startBody(n, 5577, `/start ${await link(second.token)}`, "ru")); await webhook(callback(n + 1, 5577, calls.at(-1)?.body.reply_markup?.inline_keyboard[0]?.[0]?.callback_data ?? "")); };
    await other(5);
    expect(calls.at(-1)?.body.text).toContain("/stop");
    await webhook(startBody(7, 5577, "/stop", "ru"));
    expect(calls.at(-1)?.body.text).toContain("Больше не будем писать");
    expect((await checkNotificationReadiness(db, owner.id)).ready).toBe(false);
    await other(8);
    expect((await checkNotificationReadiness(db, second.id)).ready).toBe(true);
    // No request of its own to name.
    expect(calls.at(-1)?.body.text).toBe("Готово. Уведомления о заказах придут сюда.");
    await webhook(startBody(10, 777, "/stop", "ru"));
    expect(calls.at(-1)?.body.text).toContain("Добро пожаловать");
  });

  it("locally revokes only the customer's stored Shop destination during bot configuration loss", async () => {
    const owner = await customer("offline-binding", 4511);
    const other = await customer("other-binding");
    const pair = await browser(`${api}/pair/start`, owner.token, {});
    expect(pair.status).toBe(201);
    const { start_payload } = await pair.json() as { start_payload: string };
    await webhook(startBody(1, 4511, `/start ${start_payload}`));
    const initial = await checkNotificationReadiness(db, owner.id);
    expect(initial.ready && initial.activeBinding?.channel).toBe("telegram");
    const inquiry = await submitCustomInquiry(db, {
      customerId: owner.id, intentKey: "existing_shop_inquiry_no_bot", originHost: "browser",
      description: "Fixture existing owned inquiry",
    });
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) throw new Error("fixture requires an existing inquiry");

    calls.length = 0;
    const noBot = testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN: ORIGIN });
    const offline = (path: string, token: string, body?: object, origin = ORIGIN) =>
      browser(path, token, body, origin, noBot);
    expect((await offline(`${api}/pair/start`, owner.token, {})).status).toBe(403);

    const owned = await offline(`${api}/binding`, owner.token);
    expect(owned.status).toBe(200);
    expect(owned.headers.get("Cache-Control")).toBe("no-store");
    expect(await owned.json()).toEqual({ binding_revision: 1 });
    const nothing = await offline(`${api}/binding`, other.token);
    expect(await nothing.json()).toEqual({ binding_revision: null });
    expect((await offline(`${api}/binding`, "")).status).toBe(401);
    const original = { binding_revision: 1 };
    expect((await offline(`${api}/binding/revoke`, other.token, original)).status).toBe(409);
    expect((await offline(`${api}/binding/revoke`, owner.token, original, "https://other.example")).status).toBe(403);
    expect((await offline(`${api}/binding/revoke`, owner.token, { binding_revision: 2 })).status).toBe(409);
    expect((await checkNotificationReadiness(db, owner.id)).ready).toBe(true);
    const revoked = await offline(`${api}/binding/revoke`, owner.token, original);
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ status: "revoked" });
    expect((await offline(`${api}/binding/revoke`, owner.token, original)).status).toBe(409);
    expect(await (await offline(`${api}/binding`, owner.token)).json()).toEqual({ binding_revision: null });

    const after = await checkNotificationReadiness(db, owner.id);
    expect(after).toMatchObject({ ready: false, bindingRevision: 2 });
    expect(await db.prepare("SELECT status, revocation_reason FROM customer_notification_bindings WHERE customer_id = ?")
      .bind(owner.id).first()).toEqual({ status: "revoked", revocation_reason: "customer_requested" });
    expect(await db.prepare("SELECT count(*) n FROM customer_identities WHERE customer_id = ? AND kind = 'verified_telegram'")
      .bind(owner.id).first("n")).toBe(1);
    const history = await offline("/api/v1/customer/orders/custom-requests", owner.token);
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({ requests: [{ public_ref: inquiry.order.orderRef }] });
    expect(await db.prepare("SELECT count(*) n FROM orders").first("n")).toBe(1);
    expect(await db.prepare("SELECT count(*) n FROM shop_bot_pair_challenges").first("n")).toBe(1);
    expect(calls).toHaveLength(0);
  });

  it("dispatches one redacted notice; opt-out/rebind cannot replay to a new destination, blocked and unknown preserve Inbox", async () => {
    const owner = await customer("dispatch", 9401);
    const response = await browser(`${api}/pair/start`, owner.token, {});
    const { start_payload } = await response.json() as { start_payload: string };
    await webhook(startBody(1, 9401, `/start ${start_payload}`));
    const data = calls[0]?.body.reply_markup?.inline_keyboard[0]?.[0]?.callback_data ?? "";
    await webhook(callback(2, 9401, data));
    calls.length = 0;
    const settings = { token: TOKEN, webhookSecret: SECRET, username: USERNAME };
    const ready = { operationKey: "dispatch_fixture_quote_01", actor: "fixture", eventType: "quote.ready" as const,
      customerId: owner.id, resourceType: "quote" as const, resourceId: "private_fixture_reference", targetRoute: "/orders/fixture" };
    const first = await emitCommittedCustomerNotification(db, ready);
    const replay = await emitCommittedCustomerNotification(db, ready);
    expect(replay.externalDispatchId).toBe(first.externalDispatchId);
    expect(replay.externalPlanned).toBe(false);
    expect((await dispatchShopBotNotifications(db, settings, ORIGIN)).sent).toBe(1);
    expect((await dispatchShopBotNotifications(db, settings, ORIGIN)).sent).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body.chat_id).toBe("9401");
    expect(JSON.stringify(calls[0]?.body)).not.toContain("private_fixture_reference");
    // What happened and one button, inside Telegram for a buyer it already knows.
    expect(calls[0]?.body.text).toBe("Нархи фармоиши шумо тайёр аст.");
    expect(calls[0]?.body.reply_markup?.inline_keyboard).toEqual([[{ text: "Дидан", web_app: { url: `${ORIGIN}/orders?tab=requests` } }]]);

    const unknown = await emitCommittedCustomerNotification(db, { ...ready, operationKey: "dispatch_fixture_quote_02" });
    const interrupted = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline fixture"));
    expect((await dispatchShopBotNotifications(db, settings, ORIGIN, { fetch: interrupted })).unknown).toBe(1);
    expect((await dispatchShopBotNotifications(db, settings, ORIGIN, { fetch: interrupted })).sent).toBe(0);
    expect(interrupted).toHaveBeenCalledTimes(1);
    expect(await db.prepare("SELECT state FROM dispatch_deliveries WHERE id = ?").bind(unknown.externalDispatchId).first("state")).toBe("UNKNOWN");

    await emitCommittedCustomerNotification(db, { ...ready, operationKey: "dispatch_fixture_quote_03" });
    const blocked = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: false, error_code: 403 }, { status: 403 }));
    expect((await dispatchShopBotNotifications(db, settings, ORIGIN, { fetch: blocked })).failed).toBe(1);
    expect((await checkNotificationReadiness(db, owner.id)).ready).toBe(false);
    expect(await getUnreadBellCount(db, owner.id)).toBe(3);

    const rebinding = await browser(`${api}/pair/start`, owner.token, {});
    const next = await rebinding.json() as { start_payload: string };
    calls.length = 0;
    await webhook(startBody(3, 9401, `/start ${next.start_payload}`));
    await webhook(callback(4, 9401, calls[0]?.body.reply_markup?.inline_keyboard[0]?.[0]?.callback_data ?? ""));
    expect((await checkNotificationReadiness(db, owner.id)).ready).toBe(true);
    const after = await emitCommittedCustomerNotification(db, ready);
    expect(after.externalDispatchId).toBe(first.externalDispatchId);
    expect(after.externalPlanned).toBe(false);
    expect((await dispatchShopBotNotifications(db, settings, ORIGIN)).sent).toBe(0);
  });

  it("uses a winning verified quote as the scheduled Inbox/Telegram source, stopped by one word", async () => {
    const owner = await customer("quote", 9602);
    const response = await browser(`${api}/pair/start`, owner.token, {});
    const { start_payload } = await response.json() as { start_payload: string };
    await webhook(startBody(1, 9602, `/start ${start_payload}`, "tj"));
    await webhook(callback(2, 9602, calls[0]?.body.reply_markup?.inline_keyboard[0]?.[0]?.callback_data ?? ""));
    const inquiry = await submitCustomInquiry(db, {
      customerId: owner.id, intentKey: "shop_bot_real_quote_fixture", originHost: "browser",
      description: "Дафтари хушнависӣ", quantity: 1,
    });
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) throw new Error("fixture requires a verified destination");
    const quote = await issueQuoteVersion(db, {
      orderId: inquiry.order.id, actorType: "owner", actorId: "fixture-owner",
      operationKey: "shop_bot_quote_notice_verified_fixture",
      sourceEvidenceRef: "fixture-listing-reference", sourceUnitCostMinor: 1900,
      sourceCurrency: "CNY", costVerified: true, quotedTotalTjsMinor: 4900,
    });
    expect(quote.ok).toBe(true);
    calls.length = 0;
    const controller = { scheduledTime: Date.now(), cron: "* * * * *", noRetry() {} } as ScheduledController;
    await app.scheduled(controller, { ...env, SHOP_TELEGRAM_NOTICES_FROM: "off" } as unknown as Env);
    expect(calls).toHaveLength(0);
    expect(await getUnreadBellCount(db, owner.id)).toBe(0);

    const activeEnv = env as unknown as Env;
    await app.scheduled(controller, activeEnv);
    await app.scheduled(controller, activeEnv);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body.chat_id).toBe("9602");
    expect(await getUnreadBellCount(db, owner.id)).toBe(1);
    expect(await db.prepare("SELECT state FROM dispatch_deliveries").first("state")).toBe("SENT");
    expect((await browser("/api/v1/customer/inbox", owner.token)).status).toBe(200);
  });

  it("checks signed Mini App launch at the Worker and refuses any unresolved existing owner", async () => {
    const alias="a".repeat(64);
    const mapped=await resolveOrCreateLocalOwner(db,{
      issuerSub:"shop_mini",verifiedTelegramSub:alias,revocationEpoch:1,accountStatus:"active",
      activeShopCustomerId:null,explicitSwitchConfirmed:false,acknowledgementsAccepted:true,
      termsVersion:"2026-12-17",privacyVersion:"2026-12-17",
    });
    if (!mapped.customerId) throw new Error("test account missing");
    const ownerToken=(await issueCredential(db,{kind:"customer",ref:mapped.customerId,ttlSeconds:3600})).token;
    const other=await customer("browser");
    const productionOrigin="https://shop.hskai.app";
    const productionToken="12345678"+":"+"X".repeat(40);
    const prod=testEnvBindings({
      SHOP_ENV:"production",SHOP_ORIGIN:productionOrigin,SHOP_DB:db,SHOP_MEDIA:{get:async()=>null},
      ASSETS:{fetch:async()=>new Response("shell")},RELEASE_FLAGS:JSON.stringify({"customer.signin":true}),
      SHOP_TELEGRAM_BOT_TOKEN:productionToken,SHOP_TELEGRAM_WEBHOOK_SECRET:SECRET,SHOP_TELEGRAM_BOT_USERNAME:USERNAME,
      SHOP_CUSTOMER_ISSUER:"https://parent.hskai.example",SHOP_CUSTOMER_CLIENT_ID:"fixture-shop-client",
      SHOP_CUSTOMER_AUDIENCE:"fixture-shop-audience",SHOP_CUSTOMER_CLIENT_CREDENTIAL:"fixture-".repeat(6),
      SHOP_CUSTOMER_SIGNING_KID:"fixture-kid",SHOP_CUSTOMER_SIGNING_PUBLIC_KEY:"A".repeat(43),
    });
    const init=async (id=9993,token=productionToken)=>{
      const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id}),
        query_id:crypto.randomUUID(),start_param:"orders"});
      p.set("hash",await computeTelegramWebAppHash(p,token));
      return p;
    };
    const path="/api/v1/auth/miniapp/launch";
    // Legacy/no-signin configuration cannot preserve the cookie of an
    // unresolved existing account and cannot issue any fresh session.
    expect((await browser(path,ownerToken,{init_data:(await init(9993,TOKEN)).toString()})).status).toBe(409);
    let unavailable=false;
    const parent=vi.fn(async (input:string|URL|Request, options?:RequestInit)=>{
      expect(String(input)).toBe("https://parent.hskai.example/oauth/shop-telegram-subject");
      if (unavailable) return new Response(null,{status:503});
      const id=JSON.parse(String(options?.body)).telegram_id;
      return Response.json({subject:id==="9993"?alias:"b".repeat(64)});
    });
    vi.stubGlobal("fetch",parent);
    const post=(token:string|null,proof:URLSearchParams,extraCookie="")=>app.request(productionOrigin+path,{
      method:"POST",headers:{Origin:productionOrigin,"Content-Type":"application/json",
        ...(token||extraCookie?{Cookie:[token?`${CUSTOMER_SESSION_COOKIE}=${token}`:"",extraCookie].filter(Boolean).join("; ")}:{})},
      body:JSON.stringify({init_data:proof.toString()}),
    },prod);
    const mismatch=await post(other.token,await init());
    expect(mismatch.status).toBe(409);expect(mismatch.headers.get("Set-Cookie")).toBeNull();
    expect((await post(ownerToken,await init(9994))).status).toBe(409);
    unavailable=true;
    const outage=await post(ownerToken,await init());
    expect(outage.status).toBe(409);expect(outage.headers.get("Set-Cookie")).toBeNull();
    expect(await (await post(null,await init())).json()).toEqual({authenticated:false,destination:"/orders"});
    unavailable=false;
    const own=await init();
    const launched=await post(ownerToken,own);
    expect(launched.status).toBe(200);
    expect(launched.headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(await launched.json()).toEqual({authenticated:true,destination:"/orders"});
    own.sort();
    expect((await post(ownerToken,own)).status).toBe(401);
    const logout=await app.request(productionOrigin+"/api/v1/auth/logout",{
      method:"POST",headers:{Origin:productionOrigin,Cookie:`${CUSTOMER_SESSION_COOKIE}=${ownerToken}`},
    },prod);
    expect(logout.headers.getSetCookie().some(v=>v.startsWith("shop_signed_out=1;")&&v.includes("HttpOnly"))).toBe(true);
    expect(await (await post(null,await init(),"shop_signed_out=1")).json()).toEqual({authenticated:false,destination:"/orders"});
  });

  it("keeps a paired buyer's question as a support case and tells anyone else where to write", async () => {
    const paired = await customer("support_chat", 7001);
    await db.batch([
      db.prepare(`INSERT INTO customer_notification_bindings (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash,status,verified_at,binding_revision)
        VALUES ('nb_support_chat_1',?1,'telegram',?2,'telegram_private_chat','fixture','fixture_hash_123456789','active',?3,1)`)
        .bind(paired.id, await hashNotificationDestination("telegram", "7001"), new Date().toISOString()),
    ]);
    const cases = () => db.prepare("SELECT customer_id, channel, message FROM support_cases").all().then((r) => r.results);
    expect((await webhook(startBody(901, 7001, "Мол кай мерасад?"))).status).toBe(200);
    expect(calls.at(-1)?.body.text).toContain("Паёми шумо сабт шуд");
    expect((await webhook(startBody(901, 7001, "Мол кай мерасад?"))).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(await cases()).toEqual([{ customer_id: paired.id, channel: "telegram", message: "Мол кай мерасад?" }]);
    expect((await webhook(startBody(902, 7002, "Здравствуйте", "ru"))).status).toBe(200);
    expect(calls.at(-1)?.body.text).toContain("войдите в магазин");
    expect(calls.at(-1)?.body.reply_markup?.inline_keyboard[0]?.[0]?.url).toBe(`${ORIGIN}/ru/support`);
    // Group chats stay silent, and an unknown command opens the menu.
    await webhook(startBody(903, -7003, "Салом", "tg", "group"));
    expect(calls).toHaveLength(2);
    expect(await cases()).toHaveLength(1);
    const session = await browser("/api/v1/auth/session", "");
    expect(await session.json()).toMatchObject({ telegram_contact: `https://t.me/${USERNAME}` });
  });
});

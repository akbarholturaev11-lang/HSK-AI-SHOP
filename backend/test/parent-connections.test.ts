// The two HSK AI connections that open only from production settings:
// customer sign-in (PLAN §3A) and the owner bridge (step 4.5).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { AUTH_TX_COOKIE, CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { CURRENT_LEGAL_DOCS } from "../src/auth/terms";
import { createTelegramClient } from "../src/bot/telegram";
import { computeTelegramWebAppHash } from "../src/bot/launch";
import { CUSTOMER_SIGN_IN_FLAG, SHOP_PRODUCTION_ORIGIN, validateEnv } from "../src/env";
import { app } from "../src/index";
import { applyMigrations, localStack, testEnvBindings } from "./helpers";

const PARENT = "https://parent.hskai.example";
const KID = "synthetic-parent-key";
const CREDENTIAL = "synthetic-client-credential-fixture";
const docs = { terms_version: CURRENT_LEGAL_DOCS.termsVersion, privacy_version: CURRENT_LEGAL_DOCS.privacyVersion };

let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;
let privateKey: CryptoKey;
let publicKey = "";

beforeAll(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  const pair = await generateKeyPair("Ed25519", { extractable: true });
  privateKey = pair.privateKey;
  publicKey = (await exportJWK(pair.publicKey)).x ?? "";
});
afterAll(() => mf.dispose());

const production = (over: Record<string, unknown> = {}) => Object.fromEntries(Object.entries(testEnvBindings({
  SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN, SHOP_DB: db, SHOP_MEDIA: media,
  ASSETS: { fetch: () => Promise.resolve(new Response("shell")) },
  RELEASE_FLAGS: JSON.stringify({ "catalog.laklak": true, [CUSTOMER_SIGN_IN_FLAG]: true }),
  SHOP_CUSTOMER_ISSUER: PARENT, SHOP_CUSTOMER_CLIENT_ID: "hsk-ai-shop", SHOP_CUSTOMER_AUDIENCE: "hsk-ai-shop-customers",
  SHOP_CUSTOMER_CLIENT_CREDENTIAL: CREDENTIAL, SHOP_CUSTOMER_SIGNING_KID: KID, SHOP_CUSTOMER_SIGNING_PUBLIC_KEY: publicKey,
  ...over,
})).filter(([, value]) => value !== undefined));

const call = (bindings: Record<string, unknown>, path: string, init: RequestInit = {}) =>
  app.request(SHOP_PRODUCTION_ORIGIN + path, init, bindings);
const start = (bindings: Record<string, unknown>, body: object) => call(bindings, "/api/v1/auth/start", {
  method: "POST", headers: { Origin: SHOP_PRODUCTION_ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const cookieOf = (res: Response, name: string) =>
  res.headers.getSetCookie().find((line) => line.startsWith(name + "="))?.split(";")[0] ?? "";

// Stands in for HSK AI's POST /oauth/token.
function parentToken(nonce: string, sub: string, method: "google" | "existing_session" | "telegram" = "google", alias: string | null = null) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    const iat = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({
      iss: PARENT, sub, aud: "hsk-ai-shop-customers", azp: "hsk-ai-shop", purpose: "shop_customer_signin", scope: "openid",
      nonce, iat, exp: iat + 300, authTime: iat - 5, revocationEpoch: 1, accountStatus: "active",
      hasLearnerProfile: false, verifiedMethod: method, verifiedTelegramSub: alias,
    }).setProtectedHeader({ alg: "EdDSA", kid: KID, typ: "JWT" }).sign(privateKey);
    return Response.json({ id_token: token, token_type: "Bearer", expires_in: 300 });
  });
}

async function begin(bindings: Record<string, unknown>, body: object) {
  const res = await start(bindings, body);
  expect(res.status).toBe(200);
  const url = new URL((await res.json<{ authorization_url: string }>()).authorization_url);
  return { url, cookie: cookieOf(res, AUTH_TX_COOKIE), state: url.searchParams.get("state") ?? "", nonce: url.searchParams.get("nonce") ?? "" };
}
const comeBack = (bindings: Record<string, unknown>, state: string, cookie: string, extra = "") =>
  call(bindings, `/api/v1/auth/callback?state=${state}&code=${"c".repeat(43)}${extra}`, { headers: { Accept: "text/html", Cookie: cookie } });

describe("customer sign-in opens from the validated settings only", () => {
  it.each<[string, Record<string, unknown>]>([
    ["the switch is absent", { RELEASE_FLAGS: '{"catalog.laklak":true}' }],
    ["the switch is off", { RELEASE_FLAGS: `{"catalog.laklak":true,"${CUSTOMER_SIGN_IN_FLAG}":false}` }],
    ["the issuer is missing", { SHOP_CUSTOMER_ISSUER: undefined }],
    ["the issuer is not https", { SHOP_CUSTOMER_ISSUER: "http://localhost:9" }],
    ["the issuer is the Shop", { SHOP_CUSTOMER_ISSUER: SHOP_PRODUCTION_ORIGIN }],
    ["the issuer has a path", { SHOP_CUSTOMER_ISSUER: PARENT + "/oauth" }],
    ["the client is damaged", { SHOP_CUSTOMER_CLIENT_ID: "a b" }],
    ["the audience is missing", { SHOP_CUSTOMER_AUDIENCE: undefined }],
    ["the credential is missing", { SHOP_CUSTOMER_CLIENT_CREDENTIAL: undefined }],
    ["the credential is short", { SHOP_CUSTOMER_CLIENT_CREDENTIAL: "short" }],
    ["the key id is missing", { SHOP_CUSTOMER_SIGNING_KID: undefined }],
    ["the key is damaged", { SHOP_CUSTOMER_SIGNING_PUBLIC_KEY: "short" }],
  ])("stays closed when %s, and the store keeps working", async (_name, over) => {
    const bindings = production(over);
    expect(validateEnv(bindings).customerSignIn).toBeNull();
    expect((await start(bindings, { method_hint: "google" })).status).toBe(403);
    expect(await (await call(bindings, "/api/v1/auth/session")).json()).toEqual({ authenticated: false });
    expect((await call(bindings, "/api/v1/catalog/home")).status).toBe(200);
  });

  it("signs a first-time buyer in and returns to the page they came from", async () => {
    const bindings = production();
    expect(validateEnv(bindings)).toMatchObject({ releaseFlags: {}, guestShopLaklak: true });
    expect(await (await call(bindings, "/api/v1/auth/session")).json()).toEqual({ authenticated: false, sign_in: docs });
    const flow = await begin(bindings, { method_hint: "telegram", return_path: "/ru/favorites", acknowledgements_accepted: true, ...docs });
    expect(flow.url.origin + flow.url.pathname).toBe(PARENT + "/oauth/authorize");
    expect(Object.fromEntries(flow.url.searchParams)).toMatchObject({
      client_id: "hsk-ai-shop", redirect_uri: SHOP_PRODUCTION_ORIGIN + "/api/v1/auth/callback", scope: "openid",
      method_hint: "telegram", code_challenge_method: "S256",
    });
    const send = parentToken(flow.nonce, "sub_first_buyer", "telegram", "b".repeat(64));
    try {
      const res = await comeBack(bindings, flow.state, flow.cookie);
      expect([res.status, res.headers.get("Location")]).toEqual([303, "/ru/favorites?auth=complete"]);
      expect(String(send.mock.calls[0]?.[0])).toBe(PARENT + "/oauth/token");
      // "error" would throw in the Workers runtime.
      expect(send.mock.calls[0]?.[1]?.redirect).toBe("manual");
      const session = await call(bindings, "/api/v1/auth/session", { headers: { Cookie: cookieOf(res, CUSTOMER_SESSION_COOKIE) } });
      expect(await session.json()).toMatchObject({ authenticated: true, acknowledgements_accepted: true, status: "active" });
    } finally { send.mockRestore(); }
  });

  it("rejects linked Telegram alias disclosure on Google/existing-session and requires a scoped alias on Telegram", async () => {
    for (const [method, alias] of [["google", "a".repeat(64)], ["existing_session", "a".repeat(64)], ["telegram",null]] as const) {
      const flow=await begin(production(),{method_hint:method==="existing_session"?"google":method,acknowledgements_accepted:true,...docs});
      const send=parentToken(flow.nonce,"sub_privacy_denied_"+method,method,alias);
      try {
        const res=await comeBack(production(),flow.state,flow.cookie);
        expect(res.headers.get("Location")).toBe("/auth?auth=failed");
        expect(cookieOf(res,CUSTOMER_SESSION_COOKIE)).toBe("");
      } finally {send.mockRestore();}
    }
  });

  it("uses one owner for Google then explicit Telegram then verified Shop Mini App without duplicate accounts", async () => {
    // Non-routable synthetic token built in test only.
    const botToken="12345678"+":"+"X".repeat(40);
    const bindings=production({SHOP_TELEGRAM_BOT_TOKEN:botToken,SHOP_TELEGRAM_WEBHOOK_SECRET:"s".repeat(32),SHOP_TELEGRAM_BOT_USERNAME:"fixture_shop_bot"});
    const alias="d".repeat(64), sub="sub_roundtrip_buyer";
    const before=await db.prepare("SELECT COUNT(*) AS n FROM customers").first<{n:number}>();
    let owner="";
    for (const method of ["google","telegram"] as const) {
      const flow=await begin(bindings,{method_hint:method,acknowledgements_accepted:true,...docs});
      const send=parentToken(flow.nonce,sub,method,method==="telegram"?alias:null);
      try {
        const res=await comeBack(bindings,flow.state,flow.cookie);
        expect(res.status).toBe(303);
        const session=await call(bindings,"/api/v1/auth/session",{headers:{Cookie:cookieOf(res,CUSTOMER_SESSION_COOKIE)}});
        const data=await session.json<{customer_id:string,authenticated:boolean}>();
        expect(data.authenticated).toBe(true);
        if (owner) expect(data.customer_id).toBe(owner);
        owner=data.customer_id;
      } finally {send.mockRestore();}
    }
    expect(await db.prepare("SELECT COUNT(*) AS n FROM customers").first()).toEqual({n:(before?.n??0)+1});
    expect(await db.prepare("SELECT subject FROM customer_identities WHERE customer_id = ? AND kind='verified_telegram'").bind(owner).first()).toEqual({subject:alias});
    const params=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),query_id:"roundtrip",user:JSON.stringify({id:717001})});
    params.set("hash",await computeTelegramWebAppHash(params,botToken));
    const send=vi.spyOn(globalThis,"fetch").mockImplementation(async () => Response.json({subject:alias}));
    const launch=(initData:string)=>call(bindings,"/api/v1/auth/miniapp/launch",{
      method:"POST",headers:{Origin:SHOP_PRODUCTION_ORIGIN,"Content-Type":"application/json"},
      body:JSON.stringify({init_data:initData}),
    });
    try {
      const tampered=await launch(params.toString().replace("717001","717002"));
      expect(tampered.status).toBe(401);
      expect(send).not.toHaveBeenCalled();
      const res=await launch(params.toString());
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({authenticated:true});
      expect(send).toHaveBeenCalledTimes(1);
      const [url,init]=send.mock.calls[0]??[];
      expect(String(url)).toBe(PARENT+"/oauth/shop-telegram-subject");
      expect(init?.redirect).toBe("manual");
      expect(init?.body).toBe(JSON.stringify({purpose:"shop_telegram_subject",telegram_id:"717001"}));
      expect(new Headers(init?.headers).get("Authorization")).toBe("Basic "+btoa("hsk-ai-shop:"+CREDENTIAL));
      const session=await call(bindings,"/api/v1/auth/session",{headers:{Cookie:cookieOf(res,CUSTOMER_SESSION_COOKIE)}});
      expect(await session.json()).toMatchObject({authenticated:true,customer_id:owner});
      expect((await launch(params.toString())).status).toBe(401);
      expect(send).toHaveBeenCalledTimes(1);
    } finally {send.mockRestore();}
  });

  it("refuses an acceptance of other document versions before any transaction exists", async () => {
    const count = () => db.prepare("SELECT COUNT(*) AS n FROM customer_auth_transactions").first<{ n: number }>();
    const before = await count();
    for (const body of [{ ...docs, terms_version: "2020-01-01" }, { terms_version: docs.terms_version }, {}]) {
      expect((await start(production(), { method_hint: "google", acknowledgements_accepted: true, ...body })).status).toBe(409);
    }
    expect(await count()).toEqual(before);
  });

  it("a failed browser sign-in returns to the sign-in page with a reason only", async () => {
    const bindings = production();
    const flow = await begin(bindings, { method_hint: "google", return_path: "/ru/orders" });
    const send = parentToken(flow.nonce, "sub_without_documents");
    try {
      const undocumented = await comeBack(bindings, flow.state, flow.cookie);
      expect([undocumented.status, undocumented.headers.get("Location")]).toEqual([303, "/ru/auth?auth=documents"]);
      expect(cookieOf(undocumented, CUSTOMER_SESSION_COOKIE)).toBe("");
      const replayed = await comeBack(bindings, flow.state, flow.cookie);
      expect(replayed.headers.get("Location")).toBe("/ru/auth?auth=failed");
      expect(send).toHaveBeenCalledTimes(1);
      // The person cancelled, or the parent sent no code back.
      const cancelled = await call(bindings, "/api/v1/auth/callback?error=access_denied", { headers: { Accept: "text/html" } });
      expect([cancelled.status, cancelled.headers.get("Location")]).toEqual([303, "/auth?auth=failed"]);
      expect(cancelled.headers.get("Referrer-Policy")).toBe("no-referrer");
      const api = await call(bindings, "/api/v1/auth/callback?error=access_denied", { headers: { Accept: "application/json" } });
      expect(api.status).toBe(400);
    } finally { send.mockRestore(); }
  });

  it("clears day-old sign-in transactions, and only those", async () => {
    await db.prepare("UPDATE customer_auth_transactions SET expires_at = '2026-01-01T00:00:00.000Z'").run();
    await begin(production(), { method_hint: "google" });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM customer_auth_transactions").first()).toEqual({ n: 1 });
    await begin(production(), { method_hint: "google" });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM customer_auth_transactions").first()).toEqual({ n: 2 });
  });
});

describe("the owner bridge in production", () => {
  const bridge = { PARENT_ADMIN_ORIGIN: PARENT, PARENT_BRIDGE_PUBLIC_KEY: "A".repeat(43) };
  const exchange = (bindings: Record<string, unknown>) => call(bindings, "/api/v1/owner-bridge", {
    method: "POST", headers: { Origin: PARENT, "Content-Type": "application/json" }, body: JSON.stringify({ assertion: "a.b.c" }),
  });

  it("answers only the parent admin when both settings are valid", async () => {
    expect(validateEnv(production(bridge)).bridge).toMatchObject({ parentOrigin: PARENT });
    expect((await exchange(production(bridge))).status).toBe(401);
  });

  it.each<[string, Record<string, unknown>]>([
    ["nothing is set", {}],
    ["the key is missing", { PARENT_ADMIN_ORIGIN: PARENT }],
    ["the address is missing", { PARENT_BRIDGE_PUBLIC_KEY: "A".repeat(43) }],
    ["the key is damaged", { ...bridge, PARENT_BRIDGE_PUBLIC_KEY: "short" }],
    ["the address is not https", { ...bridge, PARENT_ADMIN_ORIGIN: "http://localhost:9" }],
    ["the address is the Shop", { ...bridge, PARENT_ADMIN_ORIGIN: SHOP_PRODUCTION_ORIGIN }],
  ])("stays closed when %s, and the store keeps working", async (_name, over) => {
    expect(validateEnv(production(over)).bridge).toBeNull();
    expect((await exchange(production(over))).status).toBe(404);
    expect((await call(production(over), "/api/v1/catalog/home")).status).toBe(200);
  });
});

it("the Telegram client never asks the Workers runtime for an unsupported redirect mode", async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ ok: true, result: { message_id: 7 } }));
  await expect(createTelegramClient("test-shop-fixture", request).sendMessage("1", "x")).resolves.toEqual({ status: "sent", messageId: 7 });
  expect(request.mock.calls[0]?.[1]?.redirect).toBe("manual");
  const moved = vi.fn<typeof fetch>(async () => new Response(null, { status: 302, headers: { Location: "https://elsewhere.example" } }));
  await expect(createTelegramClient("test-shop-fixture", moved).sendMessage("1", "x")).resolves.toEqual({ status: "unknown" });
});

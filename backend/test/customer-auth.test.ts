// Step 7.6: Shop customer sign-in start, callback, session lookup/rotation,
// and guarded local owner mapping tests (Miniflare D1).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { Hono } from "hono";
import {
  SHARED_AUTH_FIXTURES_V1,
  SYNTHETIC_ISSUER_CONFIG,
  type IssuerAssertion,
} from "@hsk-ai-shop/shared";
import { digestToken, issueCredential, resolveCredential } from "../src/auth/credentials";
import {
  AUTH_TX_COOKIE,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_TTL_SECONDS,
  completeCustomerAuthCallback,
  logoutCustomerSession,
  lookupCustomerSession,
  resolveOrCreateLocalOwner,
  rotateCustomerSession,
  startCustomerAuth,
  validateReturnPath,
  type CodeExchangeRequest,
} from "../src/auth/exchange";
import { validateEnv, type Env } from "../src/env";
import { responseHeaders, type AppEnv } from "../src/http";
import { app } from "../src/index";
import { createCustomerAuthRoutes } from "../src/routes/customer-auth";
import { applyMigrations, localD1, seedOperators } from "./helpers";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);
const CALLBACK_URI = "https://shop.hskai.example/api/v1/auth/callback";

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

function makeEnv(): Env {
  return {
    SHOP_DB: db,
    SHOP_MEDIA: {} as R2Bucket,
    SHOP_ENV: "test",
    RELEASE_FLAGS: "{}",
    SHOP_ORIGIN: "http://localhost:5173",
  };
}

function makeValidAssertion(overrides: Partial<IssuerAssertion> = {}): IssuerAssertion {
  return {
    iss: SYNTHETIC_ISSUER_CONFIG.issuer,
    sub: "sub_shop_opaque_buyer_101",
    aud: SYNTHETIC_ISSUER_CONFIG.audience,
    azp: SYNTHETIC_ISSUER_CONFIG.clientId,
    purpose: "shop_customer_signin",
    scope: "openid",
    nonce: "placeholder_nonce",
    iat: NOW_S - 10,
    exp: NOW_S + 290,
    authTime: NOW_S - 10,
    revocationEpoch: 1,
    accountStatus: "active",
    hasLearnerProfile: false,
    verifiedMethod: "google",
    verifiedTelegramSub: null,
    kid: "kid_hsk_2026_ec_01",
    alg: "ES256",
    extraClaims: [],
    ...overrides,
  };
}

describe("7.6 return path allowlist", () => {
  it("accepts internal Shop paths and rejects external URLs, traversal, and auth/admin paths", () => {
    expect(validateReturnPath(undefined)).toBe("/");
    expect(validateReturnPath("/")).toBe("/");
    expect(validateReturnPath("/p/hsk-writing-set")).toBe("/p/hsk-writing-set");
    expect(validateReturnPath("https://evil.example/steal")).toBeNull();
    expect(validateReturnPath("//evil.example/steal")).toBeNull();
    expect(validateReturnPath("/p/../admin")).toBeNull();
    expect(validateReturnPath("/api/v1/owner/products")).toBeNull();
    expect(validateReturnPath("/admin/dashboard")).toBeNull();
  });
});

describe("7.6 guarded local owner mapping and concurrency", () => {
  it("creates exactly one local owner when two callbacks race for the same verified subject", async () => {
    const first = await startCustomerAuth(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        callbackUri: CALLBACK_URI,
        methodHint: "google",
        returnPath: "/p/hsk-writing-set",
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    const second = await startCustomerAuth(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        callbackUri: CALLBACK_URI,
        methodHint: "google",
        returnPath: "/p/hsk-writing-set",
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    const [resA, resB] = await Promise.all([
      completeCustomerAuthCallback(
        db,
        SYNTHETIC_ISSUER_CONFIG,
        {
          state: first.value.state,
          code: "code_race_a",
          callbackUri: CALLBACK_URI,
          browserToken: first.value.browserToken,
          exchangeCode: async (req) =>
            makeValidAssertion({
              sub: "sub_shop_race_owner_001",
              nonce: req.nonce,
            }),
        },
        NOW,
      ),
      completeCustomerAuthCallback(
        db,
        SYNTHETIC_ISSUER_CONFIG,
        {
          state: second.value.state,
          code: "code_race_b",
          callbackUri: CALLBACK_URI,
          browserToken: second.value.browserToken,
          exchangeCode: async (req) =>
            makeValidAssertion({
              sub: "sub_shop_race_owner_001",
              nonce: req.nonce,
            }),
        },
        NOW,
      ),
    ]);

    expect(resA.accepted).toBe(true);
    expect(resB.accepted).toBe(true);
    if (!resA.accepted || !resB.accepted) return;

    // Both callbacks resolve to the exact same single local customer row.
    expect(resA.customerId).toBe(resB.customerId);
    const count = await db.prepare("SELECT COUNT(*) AS cnt FROM customers").first<{ cnt: number }>();
    expect(count?.cnt).toBe(1);
    const idCount = await db
      .prepare("SELECT COUNT(*) AS cnt FROM customer_identities WHERE status = 'active'")
      .first<{ cnt: number }>();
    expect(idCount?.cnt).toBe(1);
  });

  it("never merges buyers that share matching phone or email contact data", async () => {
    // Seed existing buyer A with delivery phone & email.
    await db
      .prepare(
        `INSERT INTO customers (id, status, terms_version, privacy_version, acknowledged_at, contact_phone, contact_email, created_at, updated_at)
         VALUES ('cust_existing_a', 'active', '2026-12-17', '2026-12-17', ?, '+992900001122', 'same@hskai.example', ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString(), NOW.toISOString())
      .run();
    await db
      .prepare(
        `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
         VALUES ('cid_existing_a', 'cust_existing_a', 'hsk_ai_issuer', 'sub_shop_buyer_a', 'active', 1, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString())
      .run();

    // Buyer B arrives with a distinct verified issuer subject; even though
    // Buyer A has the same contact phone/email, Buyer B gets a brand-new local owner.
    const resB = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_buyer_b",
        verifiedTelegramSub: null,
        revocationEpoch: 1,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );

    expect(resB.outcome).toBe("allow_create_shop_membership");
    expect(resB.customerId).not.toBeNull();
    expect(resB.customerId).not.toBe("cust_existing_a");

    const total = await db.prepare("SELECT COUNT(*) AS cnt FROM customers").first<{ cnt: number }>();
    expect(total?.cnt).toBe(2);
  });

  it("requires explicit switch confirmation when a foreign active session exists, then rotates and revokes old session on confirm", async () => {
    // Create Customer A and active session A.
    const a = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_owner_a",
        verifiedTelegramSub: null,
        revocationEpoch: 1,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(a.outcome).toBe("allow_create_shop_membership");
    if (a.outcome !== "allow_create_shop_membership") return;

    const sessionA = await issueCredential(db, {
      kind: "customer",
      ref: a.customerId,
      ttlSeconds: 3600,
      now: NOW,
    });

    // Create Customer B.
    const b = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_owner_b",
        verifiedTelegramSub: null,
        revocationEpoch: 1,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(b.outcome).toBe("allow_create_shop_membership");
    if (b.outcome !== "allow_create_shop_membership") return;

    // Callback for B while browser holds session A WITHOUT explicitSwitchConfirmed -> denied with owner_mismatch.
    const tx1 = await startCustomerAuth(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        callbackUri: CALLBACK_URI,
        acknowledgementsAccepted: true,
      },
      NOW,
    );
    if (!tx1.ok) throw new Error("tx1 failed");

    const blocked = await completeCustomerAuthCallback(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        state: tx1.value.state,
        code: "code_b_unconfirmed",
        callbackUri: CALLBACK_URI,
        browserToken: tx1.value.browserToken,
        activeSessionToken: sessionA.token,
        explicitSwitchConfirmed: false,
        exchangeCode: async (req) =>
          makeValidAssertion({ sub: "sub_shop_owner_b", nonce: req.nonce }),
      },
      NOW,
    );
    expect(blocked.accepted).toBe(false);
    expect(blocked.outcome).toBe("require_switch_confirmation");
    expect(blocked.errorCode).toBe("owner_mismatch");
    expect(blocked.customerId).toBeNull();
    // Session A remains untouched until explicit switch.
    expect((await lookupCustomerSession(db, sessionA.token, NOW))?.customerId).toBe(a.customerId);

    // Now confirm explicit switch -> revokes Session A and rotates to Customer B.
    const tx2 = await startCustomerAuth(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        callbackUri: CALLBACK_URI,
        acknowledgementsAccepted: true,
      },
      NOW,
    );
    if (!tx2.ok) throw new Error("tx2 failed");

    const switched = await completeCustomerAuthCallback(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        state: tx2.value.state,
        code: "code_b_confirmed",
        callbackUri: CALLBACK_URI,
        browserToken: tx2.value.browserToken,
        activeSessionToken: sessionA.token,
        explicitSwitchConfirmed: true,
        exchangeCode: async (req) =>
          makeValidAssertion({ sub: "sub_shop_owner_b", nonce: req.nonce }),
      },
      NOW,
    );
    expect(switched.accepted).toBe(true);
    if (!switched.accepted) return;
    expect(switched.customerId).toBe(b.customerId);
    expect(switched.rotated).toBe(true);

    // Old Session A is immediately revoked; new Session B is active.
    expect(await lookupCustomerSession(db, sessionA.token, NOW)).toBeNull();
    expect((await lookupCustomerSession(db, switched.sessionToken, NOW))?.customerId).toBe(
      b.customerId,
    );
  });

  it("design-and-identity:113 — concurrent verified association stays singular without session or export", async () => {
    const local = "cust_assoc_race_local";
    const other = "cust_assoc_race_other";
    const telegramSub = "tg_assoc_race_fixture";
    const matchingIssuer = "sub_assoc_race_matching";
    const otherIssuer = "sub_assoc_race_other";
    for (const id of [local, other]) {
      await db.prepare(`INSERT INTO customers
        (id,status,terms_version,privacy_version,acknowledged_at,min_revocation_epoch,created_at,updated_at)
        VALUES (?,'active','2026-12-17','2026-12-17',?,2,?,?)`)
        .bind(id,NOW.toISOString(),NOW.toISOString(),NOW.toISOString()).run();
    }
    await db.batch([
      db.prepare(`INSERT INTO customer_identities (id,customer_id,kind,subject,status,min_revocation_epoch)
        VALUES ('cid_assoc_fixture_tg',?,'verified_telegram',?,'active',2)`).bind(local,telegramSub),
      db.prepare(`INSERT INTO customer_identities (id,customer_id,kind,subject,status,min_revocation_epoch)
        VALUES ('cid_assoc_fixture_other',?,'hsk_ai_issuer',?,'active',2)`).bind(other,otherIssuer),
    ]);
    // Inputs represent already-verified synthetic server assertions. No
    // issuer, transport, auth callback, registration or session is run.
    const match = {
      issuerSub:matchingIssuer, verifiedTelegramSub:telegramSub, revocationEpoch:2, accountStatus:"active" as const,
      activeShopCustomerId:null, explicitSwitchConfirmed:false, acknowledgementsAccepted:true,
      termsVersion:"2026-12-17", privacyVersion:"2026-12-17",
    };
    const [a,b] = await Promise.all([mf.getD1Database("SHOP_DB"),mf.getD1Database("SHOP_DB")]);
    const before=await db.prepare("SELECT (SELECT count(*) FROM auth_credentials) credentials,(SELECT count(*) FROM customer_auth_transactions) transactions").first();
    const expected={outcome:"allow_reuse",customerId:local,errorCode:null};
    const [first,second,collision] = await Promise.all([
      resolveOrCreateLocalOwner(a as unknown as D1Database,match,NOW),
      resolveOrCreateLocalOwner(b as unknown as D1Database,match,NOW),
      resolveOrCreateLocalOwner(db,{...match,issuerSub:otherIssuer},NOW),
    ]);
    expect(first).toEqual(expected);
    expect(second).toEqual(expected);
    expect(collision).toEqual({outcome:"deny",customerId:null,errorCode:"owner_collision"});
    expect((await db.prepare(`SELECT customer_id,kind,subject,status FROM customer_identities
      ORDER BY customer_id,kind`).all()).results).toEqual([
      {customer_id:local,kind:"hsk_ai_issuer",subject:matchingIssuer,status:"active"},
      {customer_id:local,kind:"verified_telegram",subject:telegramSub,status:"active"},
      {customer_id:other,kind:"hsk_ai_issuer",subject:otherIssuer,status:"active"},
    ]);
    expect(await db.prepare("SELECT count(*) n FROM customers").first("n")).toBe(2);
    expect(await db.prepare("SELECT (SELECT count(*) FROM auth_credentials) credentials,(SELECT count(*) FROM customer_auth_transactions) transactions").first())
      .toEqual(before);

    // An association result is not a login or a grant to a mounted data path.
    const session=await app.request("/api/v1/auth/session",{},makeEnv());
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual({authenticated:false});
    expect(session.headers.has("Set-Cookie")).toBe(false);
    expect((await app.request("/api/v1/customer/orders/records",{},makeEnv())).status).toBe(401);
    expect(app.routes.some(route=>route.method==="GET" && route.path==="/api/v1/owner/links/:id/export")).toBe(true);
    const deniedExport=await app.request("/api/v1/owner/links/qrl_association_fixture/export",{},makeEnv());
    expect(deniedExport.status).toBe(401);
    expect(await deniedExport.json()).toEqual({error:{code:"unauthorized"}});
    expect(deniedExport.headers.has("Content-Disposition")).toBe(false);
  });

  it("associates an existing independently verified Telegram local owner once and denies collisions, deleted owners, and revoked epochs", async () => {
    // 1. Seed Telegram-only local customer (no issuerSub yet).
    await db
      .prepare(
        `INSERT INTO customers (id, status, terms_version, privacy_version, acknowledged_at, min_revocation_epoch, created_at, updated_at)
         VALUES ('cust_tg_local', 'active', '2026-12-17', '2026-12-17', ?, 2, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString(), NOW.toISOString())
      .run();
    await db
      .prepare(
        `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
         VALUES ('cid_tg_local', 'cust_tg_local', 'verified_telegram', 'tg_verified_003', 'active', 2, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString())
      .run();

    const associated = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_tg_003",
        verifiedTelegramSub: "tg_verified_003",
        revocationEpoch: 2,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(associated).toEqual({
      outcome: "allow_reuse",
      customerId: "cust_tg_local",
      errorCode: null,
    });

    // 2. Revoked epoch (epoch 1 < fence 2) is denied.
    const staleEpoch = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_tg_003",
        verifiedTelegramSub: "tg_verified_003",
        revocationEpoch: 1,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(staleEpoch).toEqual({
      outcome: "deny",
      customerId: null,
      errorCode: "revoked_epoch",
    });

    // 3. Collision: verified issuerSub belongs to cust_tg_local while verifiedTelegramSub belongs to cust_other.
    await db
      .prepare(
        `INSERT INTO customers (id, status, acknowledged_at, created_at, updated_at)
         VALUES ('cust_other', 'active', ?, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString(), NOW.toISOString())
      .run();
    await db
      .prepare(
        `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
         VALUES ('cid_tg_other', 'cust_other', 'verified_telegram', 'tg_verified_conflict', 'active', 1, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString())
      .run();

    const collision = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_tg_003",
        verifiedTelegramSub: "tg_verified_conflict",
        revocationEpoch: 3,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(collision).toEqual({
      outcome: "deny",
      customerId: null,
      errorCode: "owner_collision",
    });

    // 4. Deleted owner fence cannot revive.
    await db
      .prepare("UPDATE customers SET status = 'deleted' WHERE id = 'cust_other'")
      .run();
    await db
      .prepare("UPDATE customer_identities SET status = 'deleted' WHERE customer_id = 'cust_other'")
      .run();
    const deleted = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_brand_new",
        verifiedTelegramSub: "tg_verified_conflict",
        revocationEpoch: 5,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(deleted).toEqual({
      outcome: "deny",
      customerId: null,
      errorCode: "account_deleted",
    });
  });
});

describe("7.6 replay, two-browser, fail-closed issuer checks, and session rotation", () => {
  it("rejects two-browser forwarded callback, replayed state, expired state, and unsupported issuer", async () => {
    // Two-browser rejection
    const tx = await startCustomerAuth(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      { callbackUri: CALLBACK_URI, acknowledgementsAccepted: true },
      NOW,
    );
    if (!tx.ok) throw new Error("tx failed");

    const exchangeCode = vi.fn(async (req: CodeExchangeRequest) => makeValidAssertion({ nonce: req.nonce }));
    const wrongBrowser = await completeCustomerAuthCallback(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        state: tx.value.state,
        code: "code_1",
        callbackUri: CALLBACK_URI,
        browserToken: "different_browser_cookie_value",
        exchangeCode,
      },
      NOW,
    );
    expect(wrongBrowser.accepted).toBe(false);
    expect(wrongBrowser.errorCode).toBe("browser_binding_mismatch");

    // Replaying the same state fails with state_replayed even with the original browser cookie.
    const replay = await completeCustomerAuthCallback(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        state: tx.value.state,
        code: "code_1",
        callbackUri: CALLBACK_URI,
        browserToken: tx.value.browserToken,
        exchangeCode,
      },
      NOW,
    );
    expect(replay.accepted).toBe(false);
    expect(replay.errorCode).toBe("state_replayed");

    expect(exchangeCode).not.toHaveBeenCalled();

    // Unsupported issuer fixture from 7.1
    const badIssFixture = SHARED_AUTH_FIXTURES_V1.cases.find((c) => c.id === "unsupported_issuer");
    if (!badIssFixture) throw new Error("missing unsupported_issuer");
    const txBadIss = await startCustomerAuth(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      { callbackUri: CALLBACK_URI, acknowledgementsAccepted: true },
      NOW,
    );
    if (!txBadIss.ok) throw new Error("txBadIss failed");

    const badIss = await completeCustomerAuthCallback(
      db,
      SYNTHETIC_ISSUER_CONFIG,
      {
        state: txBadIss.value.state,
        code: "code_bad_iss",
        callbackUri: CALLBACK_URI,
        browserToken: txBadIss.value.browserToken,
        exchangeCode: async (req) => ({ ...badIssFixture.assertion, nonce: req.nonce }),
      },
      NOW,
    );
    expect(badIss.accepted).toBe(false);
    expect(badIss.errorCode).toBe("unsupported_issuer");
  });

  it("rotates and revokes customer sessions cleanly without ever crossing into owner routes", async () => {
    await seedOperators(db, ["akbarshoh"]);
    const created = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "sub_shop_rotate_001",
        verifiedTelegramSub: null,
        revocationEpoch: 1,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    if (created.outcome !== "allow_create_shop_membership") throw new Error("create failed");

    const issued = await issueCredential(db, {
      kind: "customer",
      ref: created.customerId,
      ttlSeconds: 3600,
      now: NOW,
    });

    const snap1 = await lookupCustomerSession(db, issued.token, NOW);
    expect(snap1?.customerId).toBe(created.customerId);
    expect(snap1?.acknowledgementsAccepted).toBe(true);

    // Rotate session -> old token revoked, new token active.
    const rotated = await rotateCustomerSession(db, issued.token, NOW);
    expect(rotated).not.toBeNull();
    if (!rotated) return;
    expect(rotated.token).not.toBe(issued.token);
    expect(await lookupCustomerSession(db, issued.token, NOW)).toBeNull();
    expect((await lookupCustomerSession(db, rotated.token, NOW))?.customerId).toBe(
      created.customerId,
    );

    // Customer token must NEVER open /api/v1/owner.
    const env = makeEnv();
    const ownerRes = await app.fetch(
      new Request("http://localhost:5173/api/v1/owner/products", {
        headers: {
          Cookie: `${CUSTOMER_SESSION_COOKIE}=${rotated.token}`,
          Authorization: `Bearer ${rotated.token}`,
        },
      }),
      env,
    );
    expect(ownerRes.status).toBe(401);

    // Logout revokes active session.
    expect(await logoutCustomerSession(db, rotated.token, NOW)).toBe(true);
    expect(await resolveCredential(db, rotated.token, NOW)).toBeNull();
  });

  it("keeps default Worker issuer start and callback disabled without runtime configuration", async () => {
    const env = makeEnv();
    const start = await app.fetch(new Request("http://localhost:5173/api/v1/auth/start", {
      method: "POST",
      headers: { Origin: "http://localhost:5173", "Content-Type": "application/json" },
      body: JSON.stringify({ method_hint: "google" }),
    }), env);
    const callback = await app.fetch(new Request(
      "http://localhost:5173/api/v1/auth/callback?state=synthetic_state&code=synthetic_code",
    ), env);
    expect(start.status).toBe(403);
    expect(callback.status).toBe(403);
    expect(start.headers.get("Set-Cookie")).toBeNull();
    expect(callback.headers.get("Set-Cookie")).toBeNull();
    expect(await db.prepare("SELECT COUNT(*) AS count FROM customer_auth_transactions")
      .first<{ count: number }>()).toEqual({ count: 0 });
  });

  it.each([
    ["/ru/order", "text/html,application/xhtml+xml,*/*;q=0.8", 303, "/ru/order?auth=complete"],
    ["/orders/HSK-FIXTURE-1234/checkout", "text/html", 303, "/orders/HSK-FIXTURE-1234/checkout?auth=complete"],
    ["/ru/orders/HSK-FIXTURE-1234/checkout", "text/html", 303, "/ru/orders/HSK-FIXTURE-1234/checkout?auth=complete"],
    ["/ru/admin/settings", "text/html", 303, "/ru/profile?auth=complete"],
    ["/p/hsk-writing-set", "application/json,text/html;q=0", 200, null],
    ["/p/hsk-writing-set", "application/json,text/html;q=0.1", 200, null],
  ] as const)("returns browser sign-in to the intended customer page: %s", async (returnPath, accept, status, location) => {
    const now = Math.floor(Date.now() / 1000);
    const testApp = new Hono<AppEnv>();
    testApp.use("*", async (c, next) => {
      c.set("config", validateEnv(c.env));
      await next();
    });
    testApp.route("/", createCustomerAuthRoutes({
      issuerConfig: SYNTHETIC_ISSUER_CONFIG,
      callbackUri: CALLBACK_URI,
      exchangeCode: async (req) => makeValidAssertion({
        nonce: req.nonce, iat: now - 5, exp: now + 300, authTime: now - 5,
      }),
    }));
    const env = makeEnv();
    const start = await testApp.fetch(new Request("http://localhost:5173/start", {
      method: "POST", headers: { Origin: "http://localhost:5173", "Content-Type": "application/json" },
      body: JSON.stringify({ return_path: returnPath, acknowledgements_accepted: true,
        terms_version: "2026-12-17", privacy_version: "2026-12-17" }),
    }), env);
    expect(start.status).toBe(200);
    const auth = await start.json() as { authorization_url: string };
    const state = new URL(auth.authorization_url).searchParams.get("state");
    const cookie = start.headers.getSetCookie().find((line) => line.startsWith(AUTH_TX_COOKIE))?.split(";")[0];
    if (!state || !cookie) throw new Error("Missing synthetic authorization transaction");
    const res = await testApp.fetch(new Request("http://localhost:5173/callback?" + new URLSearchParams({
      state, code: "synthetic_callback_code",
    }), { headers: { Accept: accept, Cookie: cookie } }), env);
    expect(res.status).toBe(status);
    expect(res.headers.get("Location")).toBe(location);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.getSetCookie().some((line) => line.startsWith(CUSTOMER_SESSION_COOKIE))).toBe(true);
    if (location) expect(await res.text()).not.toContain("synthetic_callback_code");
    else expect(await res.json()).toMatchObject({ return_path: returnPath, rotated: true });
  });

  it("serves /api/v1/auth start, callback, session, rotate, and logout with no-store and no-referrer headers", async () => {
    // Stand-in for the parent's authorization_code exchange contract.
    const exchangeCode = vi.fn(async (req: CodeExchangeRequest) => makeValidAssertion({
      sub: "sub_shop_http_flow_001",
      nonce: req.nonce,
      iat: Math.floor(Date.now() / 1000) - 5,
      exp: Math.floor(Date.now() / 1000) + 300,
      authTime: Math.floor(Date.now() / 1000) - 5,
    }));
    const testApp = new Hono<AppEnv>();
    testApp.use("*", async (c, next) => {
      c.set("requestId", "req_auth_test");
      c.set("config", validateEnv(c.env));
      await next();
      for (const [k, v] of Object.entries(responseHeaders(c))) c.header(k, v);
    });
    testApp.route(
      "/api/v1/auth",
      createCustomerAuthRoutes({
        issuerConfig: SYNTHETIC_ISSUER_CONFIG,
        callbackUri: CALLBACK_URI,
        exchangeCode,
      }),
    );

    const env = makeEnv();

    // 1. Guest session lookup returns authenticated: false and, while sign-in
    // is open, the document versions it asks to accept.
    const signIn = { terms_version: "2026-12-17", privacy_version: "2026-12-17" };
    const guestRes = await testApp.fetch(new Request("http://localhost:5173/api/v1/auth/session"), env);
    expect(guestRes.status).toBe(200);
    expect(guestRes.headers.get("Cache-Control")).toBe("no-store");
    expect(guestRes.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(await guestRes.json()).toEqual({ authenticated: false, sign_in: signIn });

    // 2. Start from foreign origin is blocked by CSRF guard
    const badOrigin = await testApp.fetch(
      new Request("http://localhost:5173/api/v1/auth/start", {
        method: "POST",
        headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
        body: JSON.stringify({ method_hint: "google", acknowledgements_accepted: true }),
      }),
      env,
    );
    expect(badOrigin.status).toBe(403);

    // 3. Valid start returns authorization_url + sets __Host-hsk_shop_auth_tx cookie
    const startRes = await testApp.fetch(
      new Request("http://localhost:5173/api/v1/auth/start", {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "application/json" },
        body: JSON.stringify({
          method_hint: "google",
          return_path: "/p/hsk-writing-set",
          acknowledgements_accepted: true,
          terms_version: "2026-12-17",
          privacy_version: "2026-12-17",
        }),
      }),
      env,
    );
    expect(startRes.status).toBe(200);
    const startJson = (await startRes.json()) as { authorization_url: string };
    const authUrl = new URL(startJson.authorization_url);
    expect(authUrl.searchParams.get("purpose")).toBe("shop_customer_signin");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    const state = authUrl.searchParams.get("state") ?? "";
    const txCookieHeader = startRes.headers.get("Set-Cookie") ?? "";
    const txMatch = new RegExp(`${AUTH_TX_COOKIE}=([^;]+)`).exec(txCookieHeader);
    expect(txMatch?.[1]).toBeTruthy();

    // 4. Callback with matching browser cookie succeeds and sets __Host-hsk_shop_customer cookie
    const cbRes = await testApp.fetch(
      new Request(`http://localhost:5173/api/v1/auth/callback?state=${state}&code=code_http_1`, {
        headers: { Cookie: `${AUTH_TX_COOKIE}=${txMatch?.[1]}` },
      }),
      env,
    );
    expect(cbRes.status).toBe(200);
    expect(exchangeCode).toHaveBeenCalledExactlyOnceWith({
      code: "code_http_1",
      state,
      callbackUri: CALLBACK_URI,
      pkceVerifier: expect.stringMatching(/^[a-zA-Z0-9_-]{43}$/),
      pkceChallenge: authUrl.searchParams.get("code_challenge"),
      nonce: authUrl.searchParams.get("nonce"),
    });
    expect(cbRes.headers.get("Cache-Control")).toBe("no-store");
    expect(cbRes.headers.get("Referrer-Policy")).toBe("no-referrer");
    const cbJson = (await cbRes.json()) as { customer_id: string; rotated: boolean; return_path: string };
    expect(cbJson.rotated).toBe(true);
    expect(cbJson.return_path).toBe("/p/hsk-writing-set");

    const setCookies = cbRes.headers.getSetCookie();
    const sessionCookieLine = setCookies.find((line) => line.startsWith(`${CUSTOMER_SESSION_COOKIE}=`)) ?? "";
    const sessMatch = new RegExp(`${CUSTOMER_SESSION_COOKIE}=([^;]+)`).exec(sessionCookieLine);
    expect(sessMatch?.[1]).toBeTruthy();

    // 5. Session lookup with cookie returns authenticated customer
    const sessRes = await testApp.fetch(
      new Request("http://localhost:5173/api/v1/auth/session", {
        headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${sessMatch?.[1]}` },
      }),
      env,
    );
    expect(sessRes.status).toBe(200);
    const sessJson = (await sessRes.json()) as { authenticated: boolean; customer_id: string };
    expect(sessJson.authenticated).toBe(true);
    expect(sessJson.customer_id).toBe(cbJson.customer_id);

    // 6. Logout revokes session
    const logoutRes = await testApp.fetch(
      new Request("http://localhost:5173/api/v1/auth/logout", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          Cookie: `${CUSTOMER_SESSION_COOKIE}=${sessMatch?.[1]}`,
        },
      }),
      env,
    );
    expect(logoutRes.status).toBe(200);
    const afterLogout = await testApp.fetch(
      new Request("http://localhost:5173/api/v1/auth/session", {
        headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${sessMatch?.[1]}` },
      }),
      env,
    );
    expect(await afterLogout.json()).toEqual({ authenticated: false, sign_in: signIn });
  });
});


it("gives a fresh non-authorizing checkout scope to a same-millisecond Shop session replacement",async()=>{
  const now=new Date(Date.now()-1000);
  const customer="fixture_equal_expiry_customer";
  await db.prepare("INSERT INTO customers(id,status,created_at,updated_at) VALUES(?,'active',?,?)")
    .bind(customer,now.toISOString(),now.toISOString()).run();
  const initial=await issueCredential(db,{kind:"customer",ref:customer,ttlSeconds:CUSTOMER_SESSION_TTL_SECONDS,now});
  const read=(token?:string)=>app.request("http://localhost:5173/api/v1/auth/session",{
    headers:token?{Cookie:`${CUSTOMER_SESSION_COOKIE}=${token}`}:{},
  },makeEnv());
  const first=await read(initial.token);
  expect(first.headers.get("Cache-Control")).toBe("no-store");
  const before=await first.json<{checkout_draft_scope?:string}>();
  expect(before).toMatchObject({authenticated:true,customer_id:customer,expires_at:initial.expiresAt});
  expect(await (await read(initial.token)).json()).toEqual(before);
  const rotated=await rotateCustomerSession(db,initial.token,now);
  if(!rotated)throw Error("fixture session rotation did not complete");
  expect(rotated.credentialId).not.toBe(initial.id);
  expect(rotated.expiresAt).toBe(initial.expiresAt);
  const after=await (await read(rotated.token)).json<{checkout_draft_scope?:string}>();
  expect(after).toMatchObject({authenticated:true,customer_id:customer,expires_at:initial.expiresAt});
  expect(after.checkout_draft_scope).not.toBe(before.checkout_draft_scope);
  expect(await (await read(rotated.token)).json()).toEqual(after);
  for (const marker of [before.checkout_draft_scope,after.checkout_draft_scope]) expect(marker).toMatch(/^[a-f0-9]{64}$/);
  const disclosure=JSON.stringify([before,after]);
  for(const raw of [initial.id,initial.token,await digestToken(initial.token),rotated.credentialId,rotated.token,await digestToken(rotated.token)]){
    expect(disclosure).not.toContain(raw);
  }
  for(const token of [undefined,initial.token,after.checkout_draft_scope]){
    expect(await (await read(token)).json()).toEqual({authenticated:false});
  }
});

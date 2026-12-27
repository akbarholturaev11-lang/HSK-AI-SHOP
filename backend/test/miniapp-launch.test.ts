// Step 7.9: Shop Telegram Mini App launch verification, wrong-bot rejection,
// expiry, replay protection, untrusted client identity rejection, and shared
// local owner history tests (Miniflare D1).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import {
  computeTelegramWebAppHash,
  parseMiniAppStartParam,
  verifyMiniAppLaunch,
} from "../src/bot/launch";
import { lookupCustomerSession } from "../src/auth/exchange";
import { applyMigrations, localD1 } from "./helpers";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);
// Synthetic non-live test secrets (do not match Telegram bot token regex).
const SHOP_BOT_SECRET = "synthetic_shop_bot_secret_for_tests_only";
const PARENT_BOT_SECRET = "synthetic_parent_learning_bot_secret_only";
const SHOP_ALIAS = "a".repeat(64);

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

async function buildSignedInitData(
  fields: Record<string, string>,
  botSecret: string,
): Promise<string> {
  const params = new URLSearchParams(fields);
  const hash = await computeTelegramWebAppHash(params, botSecret);
  params.set("hash", hash);
  return params.toString();
}

describe("7.9 Mini App start_param destination allowlist", () => {
  it("maps approved destinations and falls back to / for unsafe or arbitrary paths", () => {
    expect(parseMiniAppStartParam("p_hsk-writing-set")).toBe("/p/hsk-writing-set");
    expect(parseMiniAppStartParam("orders")).toBe("/orders");
    expect(parseMiniAppStartParam("inbox")).toBe("/notifications");
    expect(parseMiniAppStartParam("order")).toBe("/order");
    expect(parseMiniAppStartParam("favorites")).toBe("/favorites");
    expect(parseMiniAppStartParam("https://evil.example/steal")).toBe("/");
    expect(parseMiniAppStartParam("p_../admin")).toBe("/");
    expect(parseMiniAppStartParam("p_BAD_SLUG!")).toBe("/");
  });
});

describe("7.9 Shop Mini App launch verification", () => {
  it("resolves the same local owner history for a valid Shop bot launch and restores the approved destination", async () => {
    await db
      .prepare(
        `INSERT INTO customers (id, status, terms_version, privacy_version, acknowledged_at, created_at, updated_at)
         VALUES ('cust_shared_owner_79', 'active', '2026-12-17', '2026-12-17', ?, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString(), NOW.toISOString())
      .run();
    await db
      .prepare(
        `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
         VALUES ('cid_tg_79', 'cust_shared_owner_79', 'verified_telegram', ?, 'active', 1, ?, ?)`,
      )
      .bind(SHOP_ALIAS, NOW.toISOString(), NOW.toISOString())
      .run();

    const initData = await buildSignedInitData(
      {
        auth_date: String(NOW_S - 10),
        query_id: "AAE_test_query_1",
        start_param: "p_hsk-writing-set",
        user: JSON.stringify({ id: 998877, first_name: "Test" }),
      },
      SHOP_BOT_SECRET,
    );

    const resolveTelegramSubject = vi.fn(async () => SHOP_ALIAS);
    const res = await verifyMiniAppLaunch(
      db,
      { rawInitData: initData, shopBotSecret: SHOP_BOT_SECRET, resolveTelegramSubject },
      NOW,
    );
    expect(res.ok).toBe(true);
    expect(res.authenticated).toBe(true);
    if (!res.ok || !res.authenticated) return;

    expect(res.customerId).toBe("cust_shared_owner_79");
    expect(resolveTelegramSubject).toHaveBeenCalledExactlyOnceWith("998877");
    expect(res.destination).toBe("/p/hsk-writing-set");

    // Session works through the exact same Shop session resolver as web.
    const snap = await lookupCustomerSession(db, res.sessionToken, NOW);
    expect(snap?.customerId).toBe("cust_shared_owner_79");

    // Replaying the exact same initData fails closed with launch_replayed.
    const replay = await verifyMiniAppLaunch(
      db,
      { rawInitData: initData, shopBotSecret: SHOP_BOT_SECRET, resolveTelegramSubject },
      NOW,
    );
    expect(resolveTelegramSubject).toHaveBeenCalledTimes(1);
    expect(replay.ok).toBe(false);
    expect(replay.authenticated).toBe(false);
    expect(replay.customerId).toBeNull();
    expect(replay.errorCode).toBe("launch_replayed");
  });

  it("does not reuse a raw legacy subject or create a second owner if the confidential resolver is unavailable", async () => {
    await db.prepare(`INSERT INTO customers (id,status,acknowledged_at,created_at,updated_at)
      VALUES ('legacy_owner','active',?,?,?)`).bind(NOW.toISOString(),NOW.toISOString(),NOW.toISOString()).run();
    await db.prepare(`INSERT INTO customer_identities (id,customer_id,kind,subject,status,min_revocation_epoch,created_at,updated_at)
      VALUES ('legacy_identity','legacy_owner','verified_telegram','tg_verified_334455','active',1,?,?)`).bind(NOW.toISOString(),NOW.toISOString()).run();
    for (const [i,resolver] of [
      [1, undefined], [2, async () => "tg_verified_334455"], [3, async () => { throw Error("offline"); }],
      [4, async () => SHOP_ALIAS],
    ] as const) {
      const initData=await buildSignedInitData({auth_date:String(NOW_S-5),query_id:`guest_${i}`,user:JSON.stringify({id:334455})},SHOP_BOT_SECRET);
      const result=await verifyMiniAppLaunch(db,{rawInitData:initData,shopBotSecret:SHOP_BOT_SECRET,...(resolver?{resolveTelegramSubject:resolver}:{})},NOW);
      expect(result.ok).toBe(true);
      expect(result.authenticated).toBe(false);
    }
    expect(await db.prepare("SELECT COUNT(*) AS n FROM customers").first()).toEqual({n:1});
  });

  it("rejects wrong bot (parent HSK AI bot), expired launch, future skew, and forged/tampered user IDs without exposing private fields", async () => {
    // 1. Signed with parent learning bot secret -> invalid_bot_signature
    const wrongBotData = await buildSignedInitData(
      {
        auth_date: String(NOW_S - 5),
        user: JSON.stringify({ id: 998877 }),
      },
      PARENT_BOT_SECRET,
    );
    const wrongBot = await verifyMiniAppLaunch(
      db,
      { rawInitData: wrongBotData, shopBotSecret: SHOP_BOT_SECRET },
      NOW,
    );
    expect(wrongBot.ok).toBe(false);
    expect(wrongBot.authenticated).toBe(false);
    expect(wrongBot.customerId).toBeNull();
    expect(wrongBot.errorCode).toBe("invalid_bot_signature");

    // 2. Expired auth_date (> 300s old) -> launch_expired
    const expiredData = await buildSignedInitData(
      {
        auth_date: String(NOW_S - 305),
        user: JSON.stringify({ id: 998877 }),
      },
      SHOP_BOT_SECRET,
    );
    const expired = await verifyMiniAppLaunch(
      db,
      { rawInitData: expiredData, shopBotSecret: SHOP_BOT_SECRET },
      NOW,
    );
    expect(expired.ok).toBe(false);
    expect(expired.errorCode).toBe("launch_expired");

    // 3. Future skew (> 30s ahead) -> clock_skew_exceeded
    const futureData = await buildSignedInitData(
      {
        auth_date: String(NOW_S + 45),
        user: JSON.stringify({ id: 998877 }),
      },
      SHOP_BOT_SECRET,
    );
    const future = await verifyMiniAppLaunch(
      db,
      { rawInitData: futureData, shopBotSecret: SHOP_BOT_SECRET },
      NOW,
    );
    expect(future.ok).toBe(false);
    expect(future.errorCode).toBe("clock_skew_exceeded");

    // 4. Tampered user ID (untrusted client identity swap) -> invalid_bot_signature
    const tampered = expiredData.replace("998877", "111111");
    const tamperedRes = await verifyMiniAppLaunch(
      db,
      { rawInitData: tampered, shopBotSecret: SHOP_BOT_SECRET },
      NOW,
    );
    expect(tamperedRes.ok).toBe(false);
    expect(tamperedRes.errorCode).toBe("invalid_bot_signature");
  });

  it("creates no customer on public launch for an unknown user and respects explicit sign-out", async () => {
    const unknownInit = await buildSignedInitData(
      {
        auth_date: String(NOW_S - 5),
        start_param: "p_hsk-writing-set",
        user: JSON.stringify({ id: 554433 }),
      },
      SHOP_BOT_SECRET,
    );
    const pub = await verifyMiniAppLaunch(
      db,
      { rawInitData: unknownInit, shopBotSecret: SHOP_BOT_SECRET },
      NOW,
    );
    expect(pub.ok).toBe(true);
    expect(pub.authenticated).toBe(false);
    expect(pub.customerId).toBeNull();
    expect(pub.destination).toBe("/p/hsk-writing-set");
    const count = await db.prepare("SELECT COUNT(*) AS cnt FROM customers").first<{ cnt: number }>();
    expect(count?.cnt).toBe(0);

    // Seed known user, then launch with respectSignedOut: true -> stays signed out.
    await db
      .prepare(
        `INSERT INTO customers (id, status, acknowledged_at, created_at, updated_at)
         VALUES ('cust_signed_out', 'active', ?, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString(), NOW.toISOString())
      .run();
    await db
      .prepare(
        `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
         VALUES ('cid_so', 'cust_signed_out', 'verified_telegram', 'tg_verified_667788', 'active', 1, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString())
      .run();

    const signedOutInit = await buildSignedInitData(
      {
        auth_date: String(NOW_S - 4),
        start_param: "orders",
        user: JSON.stringify({ id: 667788 }),
      },
      SHOP_BOT_SECRET,
    );
    const so = await verifyMiniAppLaunch(
      db,
      {
        rawInitData: signedOutInit,
        shopBotSecret: SHOP_BOT_SECRET,
        respectSignedOut: true,
      },
      NOW,
    );
    expect(so.ok).toBe(true);
    expect(so.authenticated).toBe(false);
    expect(so.signedOutPreserved).toBe(true);
    expect(so.customerId).toBeNull();
  });
});

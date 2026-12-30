import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { setFeedbackEnabled, runAbandonmentFeedbackTurn } from "../src/feedback";
import { submitCustomInquiry } from "../src/inquiry";
import {
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { issueQuoteVersion, processDueExpiredQuotes } from "../src/quotes";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import { SHOP_PRODUCTION_ORIGIN } from "../src/env";

let mf: Miniflare;
let db: D1Database;

// 2026-12-19T06:00:00Z = 11:00 Asia/Dushanbe (daytime, outside quiet hours 22:00-09:00)
const BASE_NOW = new Date("2026-12-19T06:00:00.000Z");
const SOURCE_PROOF = "ev_g1_verified_supplier01";
const BRIDGE_KEY = "A".repeat(43);

async function seedEvidence(id: string) {
  await db
    .prepare(
      `INSERT INTO evidence_objects
         (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key)
       VALUES (?, 'supplier_document', 'owner', 'op_owner', 'application/pdf', 64, ?, ?, ?)`,
    )
    .bind(id, "a".repeat(64), `evidence/${id}`, `op_${id}`)
    .run();
}

async function seedCustomerWithTelegram(
  customerId: string,
  chatId: string,
  opts: { promoConsent: boolean; locale?: "tj" | "ru" },
  now = BASE_NOW,
) {
  const iso = now.toISOString();
  await db
    .prepare(
      `INSERT INTO customers
         (id, status, terms_version, privacy_version, acknowledged_at, min_revocation_epoch, created_at, updated_at)
       VALUES (?, 'active', 'terms-v1', 'privacy-v1', ?, 0, ?, ?)`,
    )
    .bind(customerId, iso, iso, iso)
    .run();

  await db
    .prepare(
      `INSERT INTO customer_settings
         (customer_id, locale, promotional_notifications_enabled, order_notifications_enabled, updated_at)
       VALUES (?, ?, ?, 1, ?)`,
    )
    .bind(customerId, opts.locale ?? "tj", opts.promoConsent ? 1 : 0, iso)
    .run();

  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "telegram",
      destinationKey: `tg:${chatId}`,
      evidenceRef: `ev_pair_${customerId}`,
      evidenceProof: `proof_${customerId}`,
    },
    now,
  );
  if (!staged.staged) throw new Error(`stage failed: ${staged.errorCode}`);

  const verified = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `ver_${customerId}`,
      verificationProof: `vproof_${customerId}`,
    },
    now,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);

  const digest = chatId.padEnd(64, "0").slice(0, 64);
  await db
    .prepare(
      `INSERT INTO shop_bot_pair_challenges
         (id, customer_id, purpose, mode, start_token_digest, expected_revision,
          status, telegram_user_id, telegram_chat_id, destination_key,
          pending_binding_id, consent_confirmed, created_at, expires_at, consumed_at)
       VALUES (?, ?, 'shop_delivery_pair', 'same_telegram_owner', ?, 0,
               'confirmed', ?, ?, ?, ?, 1, ?, '2099-01-01T00:00:00.000Z', ?)`,
    )
    .bind(`bpr_${customerId}`, customerId, digest, chatId, chatId, `tg:${chatId}`, staged.bindingId, iso, iso)
    .run();
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["op_owner"]);
  await seedEvidence(SOURCE_PROOF);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("Group 1: Quote expiry Cron turn (9.4)", () => {
  it("processes overdue unpaid quotes in batch, respects auto_renew ON/OFF, and is idempotent", async () => {
    await seedCustomerWithTelegram("cust_exp_off", "100001", { promoConsent: false });
    await seedCustomerWithTelegram("cust_exp_on", "100002", { promoConsent: false });
    await seedCustomerWithTelegram("cust_fresh", "100003", { promoConsent: false });

    const inq1 = await submitCustomInquiry(
      db,
      { customerId: "cust_exp_off", intentKey: "ik_exp_off", originHost: "browser", description: "HSK 1", quantity: 1 },
      BASE_NOW,
    );
    const inq2 = await submitCustomInquiry(
      db,
      { customerId: "cust_exp_on", intentKey: "ik_exp_on", originHost: "browser", description: "HSK 2", quantity: 1 },
      BASE_NOW,
    );
    const inq3 = await submitCustomInquiry(
      db,
      { customerId: "cust_fresh", intentKey: "ik_fresh", originHost: "browser", description: "HSK 3", quantity: 1 },
      BASE_NOW,
    );
    if (!inq1.ok || !inq2.ok || !inq3.ok) throw new Error("inquiry seed failed");

    const q1 = await issueQuoteVersion(db, {
      orderId: inq1.order.id,
      actorType: "owner",
      actorId: "op_owner",
      operationKey: "op_g1_quote_off",
      sourceEvidenceRef: SOURCE_PROOF,
      sourceUnitCostMinor: 2000,
      sourceCurrency: "CNY",
      costVerified: true,
      quotedTotalTjsMinor: 9000,
      expiryHours: 1,
      autoRenew: false,
      now: BASE_NOW,
    });
    const q2 = await issueQuoteVersion(db, {
      orderId: inq2.order.id,
      actorType: "owner",
      actorId: "op_owner",
      operationKey: "op_g1_quote_on",
      sourceEvidenceRef: SOURCE_PROOF,
      sourceUnitCostMinor: 2000,
      sourceCurrency: "CNY",
      costVerified: true,
      quotedTotalTjsMinor: 9500,
      expiryHours: 1,
      autoRenew: true,
      now: BASE_NOW,
    });
    const q3 = await issueQuoteVersion(db, {
      orderId: inq3.order.id,
      actorType: "owner",
      actorId: "op_owner",
      operationKey: "op_g1_quote_fresh",
      sourceEvidenceRef: SOURCE_PROOF,
      sourceUnitCostMinor: 2000,
      sourceCurrency: "CNY",
      costVerified: true,
      quotedTotalTjsMinor: 9900,
      expiryHours: 24,
      autoRenew: false,
      now: BASE_NOW,
    });
    expect([q1.ok, q2.ok, q3.ok]).toEqual([true, true, true]);

    const afterTwoHours = new Date(BASE_NOW.getTime() + 2 * 3_600_000);
    const first = await processDueExpiredQuotes(db, afterTwoHours);
    expect(first).toEqual({ checked: 2, expired: 1, renewed: 1, held: 0 });

    const o1 = await db.prepare("SELECT order_status FROM orders WHERE id = ?").bind(inq1.order.id).first<{ order_status: string }>();
    const o2 = await db.prepare("SELECT order_status, active_quote_revision FROM orders WHERE id = ?").bind(inq2.order.id).first<{ order_status: string; active_quote_revision: number }>();
    const o3 = await db.prepare("SELECT order_status FROM orders WHERE id = ?").bind(inq3.order.id).first<{ order_status: string }>();
    expect(o1?.order_status).toBe("expired");
    expect(o2).toEqual({ order_status: "quote_ready", active_quote_revision: 2 });
    expect(o3?.order_status).toBe("quote_ready");

    // Second tick at the same time is a clean no-op.
    const second = await processDueExpiredQuotes(db, afterTwoHours);
    expect(second).toEqual({ checked: 0, expired: 0, renewed: 0, held: 0 });
  });
});

describe("Group 1: Abandonment feedback Cron turn (16.5)", () => {
  const telegram = {
    token: "test-shop-feedback-token-01",
    webhookSecret: "s".repeat(32),
    username: "hskaishoptestbot",
  };

  it("stays strictly silent when disabled, and when enabled opens & sends once only to opted-in customers", async () => {
    await seedCustomerWithTelegram("cust_fb_yes", "200001", { promoConsent: true, locale: "ru" });
    await seedCustomerWithTelegram("cust_fb_no", "200002", { promoConsent: false, locale: "tj" });

    const inqYes = await submitCustomInquiry(
      db,
      { customerId: "cust_fb_yes", intentKey: "ik_fb_yes", originHost: "browser", description: "HSK 4", quantity: 1 },
      BASE_NOW,
    );
    const inqNo = await submitCustomInquiry(
      db,
      { customerId: "cust_fb_no", intentKey: "ik_fb_no", originHost: "browser", description: "HSK 4", quantity: 1 },
      BASE_NOW,
    );
    if (!inqYes.ok || !inqNo.ok) throw new Error("inquiry seed failed");

    for (const [idx, orderId] of [inqYes.order.id, inqNo.order.id].entries()) {
      await issueQuoteVersion(db, {
        orderId,
        actorType: "owner",
        actorId: "op_owner",
        operationKey: `op_fb_q_${idx}`,
        sourceEvidenceRef: SOURCE_PROOF,
        sourceUnitCostMinor: 2000,
        sourceCurrency: "CNY",
        costVerified: true,
        quotedTotalTjsMinor: 10000,
        expiryHours: 1,
        autoRenew: false,
        now: BASE_NOW,
      });
    }

    // Expire both quotes at BASE_NOW + 1h05m.
    const expiredAt = new Date(BASE_NOW.getTime() + 65 * 60_000);
    await processDueExpiredQuotes(db, expiredAt);

    const sentCalls: Array<{ chat_id: string; text: string }> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as { chat_id: string; text: string };
      sentCalls.push(payload);
      return new Response(JSON.stringify({ ok: true, result: { message_id: 900 + sentCalls.length } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    // 1. Feature OFF by default -> zero opens, zero sends.
    const win1 = new Date(expiredAt.getTime() + 6 * 60_000); // +6 min (inside 5–10 min window)
    const offRes = await runAbandonmentFeedbackTurn(db, telegram, { fetch: mockFetch, now: win1 });
    expect(offRes.skippedFeatureOff).toBe(true);
    expect(offRes.opened).toBe(0);
    expect(offRes.sent).toBe(0);
    expect(sentCalls).toHaveLength(0);

    // 2. Owner enables feedback.
    const { token } = await issueCredential(db, {
      kind: "owner",
      ref: "op_owner",
      ttlSeconds: 3600,
      scopes: [],
      now: BASE_NOW,
    });
    const owner = await resolveCredential(db, token, BASE_NOW);
    if (!owner) throw new Error("owner missing");
    await setFeedbackEnabled(db, owner, true, win1);

    // 3. Inside 5–10 min window: opens episode ONLY for opted-in customer and sends once in RU.
    const onRes = await runAbandonmentFeedbackTurn(db, telegram, { fetch: mockFetch, now: win1 });
    expect(onRes.skippedFeatureOff).toBe(false);
    expect(onRes.opened).toBe(1);
    expect(onRes.sent).toBe(1);
    expect(sentCalls).toHaveLength(1);
    expect(sentCalls[0]?.chat_id).toBe("200001");
    expect(sentCalls[0]?.text).toContain("Необязательный вопрос");

    // 4. Repeat inside same window -> no duplicate open, no duplicate send.
    const repeatRes = await runAbandonmentFeedbackTurn(db, telegram, { fetch: mockFetch, now: win1 });
    expect(repeatRes.opened).toBe(0);
    expect(repeatRes.sent).toBe(0);
    expect(sentCalls).toHaveLength(1);
  });
});

describe("Group 1: Standalone Shop admin closure redirect", () => {
  it("redirects operational /admin/* paths to HSK AI Admin Panel when admin.standalone_closed is ON, while keeping /admin/settings and /admin/enroll open", async () => {
    const mediaStub = { get: async () => null } as unknown as R2Bucket;
    const env = testEnvBindings({
      SHOP_DB: db,
      SHOP_MEDIA: mediaStub,
      SHOP_ENV: "production",
      SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN,
      ASSETS: {
        fetch: async () => new Response("<!doctype html><html><head></head><body><div id='root'></div></body></html>", { status: 200 }),
      },
      PARENT_ADMIN_ORIGIN: "https://hskai.app",
      PARENT_BRIDGE_PUBLIC_KEY: BRIDGE_KEY,
      RELEASE_FLAGS: JSON.stringify({ "admin.standalone_closed": true }),
    });

    for (const closedPath of ["/admin", "/admin/", "/admin/overview", "/admin/products", "/admin/finance", "/ru/admin/orders"]) {
      const res = await app.request(closedPath, { method: "GET" }, env);
      expect(res.status, closedPath).toBe(302);
      expect(res.headers.get("Location"), closedPath).toBe("https://hskai.app/admin/");
      expect(res.headers.get("Cache-Control"), closedPath).toContain("no-store");
      expect(res.headers.get("X-Robots-Tag"), closedPath).toContain("noindex");
    }

    for (const openPath of ["/admin/settings", "/admin/settings/", "/admin/enroll", "/ru/admin/settings"]) {
      const res = await app.request(openPath, { method: "GET" }, env);
      expect(res.status, openPath).toBe(200);
    }

    // Without bridge configured, standalone admin does not lock the owner out.
    const noBridgeEnv = testEnvBindings({
      SHOP_DB: db,
      SHOP_MEDIA: mediaStub,
      SHOP_ENV: "production",
      SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN,
      ASSETS: {
        fetch: async () => new Response("<!doctype html><html><head></head><body></body></html>", { status: 200 }),
      },
      RELEASE_FLAGS: JSON.stringify({ "admin.standalone_closed": true }),
    });
    const fallback = await app.request("/admin/products", { method: "GET" }, noBridgeEnv);
    expect(fallback.status).toBe(200);
  });
});

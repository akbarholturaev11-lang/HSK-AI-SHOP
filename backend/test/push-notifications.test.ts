// Step 7.14: Web Push subscription registration, provider acceptance stays
// pending, wrong device & replay fail, 410 invalidates binding and suppresses
// stale recipients, and no secrets in lock-screen previews (Miniflare D1).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential } from "../src/auth/credentials";
import {
  checkNotificationReadiness,
  createNotificationEligibilityGuard,
  encodeBoundRecipient,
} from "../src/notifications/channels";
import {
  buildSafePushPreviewPayload,
  confirmPushDeviceReceipt,
  handlePushDeliveryStatus,
  recordPushProviderAcceptance,
  registerPushSubscription,
} from "../src/notifications/push";
import { runDispatch, type Delivery, type Sender } from "../src/outbox/dispatch";
import { applyMigrations, localD1 } from "./helpers";

const NOW = new Date("2026-12-18T17:00:00.000Z");
const VALID_P256DH = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";
const VALID_AUTH = "tBHItJI5svbpez7KI4CCXg";
const VALID_ENDPOINT = "https://device.push.example.test/send/eXampleSubscriptionToken001";

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

async function seedCustomer(id: string): Promise<string> {
  const nowIso = NOW.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (id, status, terms_version, privacy_version, acknowledged_at, created_at, updated_at)
       VALUES (?, 'active', '2026-12-17', '2026-12-17', ?, ?, ?)`,
    )
    .bind(id, nowIso, nowIso, nowIso)
    .run();
  const cred = await issueCredential(db, {
    kind: "customer",
    ref: id,
    ttlSeconds: 3600,
    now: NOW,
  });
  return cred.token;
}

describe("7.14 Web Push subscription, device receipt, 410 invalidation and preview safety", () => {
  it("rejects insecure or unapproved endpoints and never stores raw push keys in D1", async () => {
    const token = await seedCustomer("cust_push_val");

    const httpEndpoint = await registerPushSubscription(
      db,
      {
        sessionToken: token,
        deviceId: "device-android-001",
        subscription: {
          endpoint: "http://device.push.example.test/send/insecure",
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        },
      },
      NOW,
    );
    expect(httpEndpoint.ok).toBe(false);
    if (!httpEndpoint.ok) expect(httpEndpoint.errorCode).toBe("invalid_endpoint");

    const badHost = await registerPushSubscription(
      db,
      {
        sessionToken: token,
        deviceId: "device-android-001",
        subscription: {
          endpoint: "https://unapproved.example.invalid/push/123",
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        },
      },
      NOW,
    );
    expect(badHost.ok).toBe(false);
    if (!badHost.ok) expect(badHost.errorCode).toBe("unapproved_push_host");

    const registered = await registerPushSubscription(
      db,
      {
        sessionToken: token,
        deviceId: "device-android-001",
        subscription: {
          endpoint: VALID_ENDPOINT,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        },
      },
      NOW,
    );
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;

    // Verify raw endpoint URL and raw p256dh/auth keys are NOT stored in plaintext.
    const row = await db
      .prepare("SELECT * FROM web_push_subscriptions WHERE id = ?")
      .bind(registered.subscriptionId)
      .first<Record<string, unknown>>();
    const serialized = JSON.stringify(row);
    expect(serialized).not.toContain(VALID_P256DH);
    expect(serialized).not.toContain(VALID_AUTH);
    expect(serialized).not.toContain(VALID_ENDPOINT);
  });

  it("keeps permission and provider acceptance pending; rejects wrong device and replay; activates on bound device receipt", async () => {
    const token = await seedCustomer("cust_push_01");
    const otherToken = await seedCustomer("cust_push_02");

    const reg = await registerPushSubscription(
      db,
      {
        sessionToken: token,
        deviceId: "device-pixel-8-abc",
        subscription: {
          endpoint: VALID_ENDPOINT,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        },
      },
      NOW,
    );
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;
    expect(reg.status).toBe("pending");

    // Provider accepting test push (HTTP 201) STILL keeps readiness FALSE (pending).
    const accepted = await recordPushProviderAcceptance(db, reg.subscriptionId, NOW);
    expect(accepted.recorded).toBe(true);
    expect(accepted.status).toBe("pending");

    const stillPending = await checkNotificationReadiness(db, "cust_push_01");
    expect(stillPending.ready).toBe(false);

    // Wrong device fails.
    const wrongDevice = await confirmPushDeviceReceipt(
      db,
      {
        sessionToken: token,
        receiptToken: reg.receiptToken,
        deviceId: "device-other-phone-999",
        confirmationMode: "device_receipt",
      },
      NOW,
    );
    expect(wrongDevice.ok).toBe(false);
    if (!wrongDevice.ok) expect(wrongDevice.errorCode).toBe("wrong_device");

    // Wrong owner fails.
    const wrongOwner = await confirmPushDeviceReceipt(
      db,
      {
        sessionToken: otherToken,
        receiptToken: reg.receiptToken,
        deviceId: "device-pixel-8-abc",
        confirmationMode: "device_receipt",
      },
      NOW,
    );
    expect(wrongOwner.ok).toBe(false);
    if (!wrongOwner.ok) expect(wrongOwner.errorCode).toBe("owner_mismatch");

    // Exact bound device + one-use receipt activates Web Push readiness.
    const confirmed = await confirmPushDeviceReceipt(
      db,
      {
        sessionToken: token,
        receiptToken: reg.receiptToken,
        deviceId: "device-pixel-8-abc",
        confirmationMode: "verified_tap",
      },
      NOW,
    );
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.bindingRevision).toBe(1);

    const ready = await checkNotificationReadiness(db, "cust_push_01");
    expect(ready.ready).toBe(true);
    expect(ready.activeBinding?.channel).toBe("web");

    // Replaying the one-use receipt token fails.
    const replayed = await confirmPushDeviceReceipt(
      db,
      {
        sessionToken: token,
        receiptToken: reg.receiptToken,
        deviceId: "device-pixel-8-abc",
        confirmationMode: "device_receipt",
      },
      NOW,
    );
    expect(replayed.ok).toBe(false);
    if (!replayed.ok) expect(replayed.errorCode).toBe("receipt_replayed");
  });

  it("invalidates the binding on HTTP 410 and suppresses stale queued recipients in dispatch", async () => {
    const token = await seedCustomer("cust_push_410");
    const reg = await registerPushSubscription(
      db,
      {
        sessionToken: token,
        deviceId: "device-iphone-16-pwa",
        subscription: {
          endpoint: "https://ios.push.example.test/send/QExampleToken410",
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        },
      },
      NOW,
    );
    if (!reg.ok) throw new Error("register failed");

    const confirmed = await confirmPushDeviceReceipt(
      db,
      {
        sessionToken: token,
        receiptToken: reg.receiptToken,
        deviceId: "device-iphone-16-pwa",
        confirmationMode: "device_receipt",
      },
      NOW,
    );
    if (!confirmed.ok) throw new Error("confirm failed");

    const boundRecipient = encodeBoundRecipient({
      customerId: "cust_push_410",
      bindingId: confirmed.activeBindingId,
      bindingRevision: confirmed.bindingRevision,
      destinationKey: confirmed.destinationKey,
    });

    // Queue a delivery for the active web push binding.
    const nowIso = NOW.toISOString();
    await db
      .prepare(
        `INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
         VALUES ('op_push_410_event_001', 'customer:cust_push_410', 'order.notify', 'h410', 'order', 'ord_410', 0, 1)`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO outbox_events (id, operation_key, event_type, resource_type, resource_id, payload, created_at)
         VALUES (201, 'op_push_410_event_001', 'shop.pause_changed', 'order', 'ord_410', ?, ?)`,
      )
      .bind(JSON.stringify({ customer_id: "cust_push_410" }), nowIso)
      .run();

    // Provider returns HTTP 410 Gone -> invalidates subscription and bumps guard revision.
    const gone = await handlePushDeliveryStatus(
      db,
      {
        customerId: "cust_push_410",
        bindingId: confirmed.activeBindingId,
        httpStatus: 410,
      },
      NOW,
    );
    expect(gone.invalidated).toBe(true);
    expect(gone.bindingRevision).toBe(2);

    const readinessAfter410 = await checkNotificationReadiness(db, "cust_push_410");
    expect(readinessAfter410.ready).toBe(false);

    // Queued delivery for the invalidated binding is suppressed and NEVER sent.
    const sent: Delivery[] = [];
    const mockWebSender: Sender = {
      async send(d) {
        sent.push(d);
        return { status: "sent", receipt: "wp_ok" };
      },
      async lookup() {
        return { status: "not_sent" };
      },
    };

    const summary = await runDispatch(db, {
      now: NOW,
      senders: { web: mockWebSender },
      resolvers: {
        "shop.pause_changed": () => [{ recipient: boundRecipient, channel: "web" }],
      },
      eligible: createNotificationEligibilityGuard(db),
    });
    expect(summary.suppressed).toBe(1);
    expect(summary.sent).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("produces secret-free lock-screen preview payloads in TJ and RU with zero Uzbek chars", () => {
    const tj = buildSafePushPreviewPayload({
      locale: "tj",
      kind: "payment_update",
      eventTag: "evt_001",
    });
    const ru = buildSafePushPreviewPayload({
      locale: "ru",
      kind: "verification_test",
      eventTag: "verify_001",
    });

    expect(tj.title).toBe("HSK AI Shop");
    expect(tj.body).not.toMatch(/wpr_|BPC-|\+992|TJS|token|secret/i);
    expect(tj.body).not.toMatch(/[ўЎʻʼ]/);

    expect(ru.title).toBe("HSK AI Shop");
    expect(ru.body).not.toMatch(/wpr_|BPC-|\+992|TJS|token|secret/i);
    expect(ru.body).not.toMatch(/[ўЎʻʼ]/);
  });
});

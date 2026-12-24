// Step 8.3: Backend Miniflare D1 tests for committed customer notification
// events mapped via one outbox to C14.4 Inbox and B01.2 / Web Push dispatch,
// independent read/bell state, blocked-bot resilience, and protected open targets.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import { resolveOrCreateLocalOwner } from "../src/auth/exchange";
import {
  createNotificationEligibilityGuard,
  hashNotificationDestination,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { runDispatch } from "../src/outbox/dispatch";
import {
  buildB012BotNotificationPayload,
  emitCommittedCustomerNotification,
  getUnreadBellCount,
  listInboxNotifications,
  markInboxNotificationsRead,
  resolveInboxNotificationTarget,
} from "../src/notifications/events";

const T0 = new Date("2026-12-19T10:00:00.000Z");
const T1 = new Date("2026-12-19T10:05:00.000Z");

async function seedCustomer(db: D1Database, sub: string) {
  const owner = await resolveOrCreateLocalOwner(
    db,
    {
      issuerSub: sub,
      verifiedTelegramSub: null,
      revocationEpoch: 1,
      accountStatus: "active",
      activeShopCustomerId: null,
      explicitSwitchConfirmed: false,
      acknowledgementsAccepted: true,
      termsVersion: "2026-12-17",
      privacyVersion: "2026-12-17",
    },
    T0,
  );
  if (owner.customerId === null) throw new Error("failed to seed customer");
  return owner.customerId;
}

async function bindTelegramChat(db: D1Database, customerId: string, chatId: string) {
  const dest = await hashNotificationDestination("telegram", `chat:${chatId}`);
  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "telegram",
      destinationKey: dest,
      evidenceRef: `tg_chat:${chatId}`,
      evidenceProof: `proof:${chatId}`,
    },
    T0,
  );
  if (!staged.staged) throw new Error("failed to stage telegram binding");
  const switched = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `tg_ok:${chatId}`,
      verificationProof: `tg_ok_proof:${chatId}`,
    },
    T0,
  );
  if (!switched.switched) throw new Error("failed to switch telegram binding");
  return switched;
}

describe("8.3 Committed notification events, C14.4 Inbox, and B01.2 outbox dispatch", () => {
  let mf: Miniflare | undefined;
  let db: D1Database;

  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
  });

  afterEach(async () => {
    await mf?.dispose();
  });

  it("produces one Inbox entry and at most one selected external dispatch per ready quote, and stays idempotent on retry", async () => {
    const customerId = await seedCustomer(db, "hsk_sub_83_quote");
    await bindTelegramChat(db, customerId, "7770001");

    const first = await emitCommittedCustomerNotification(
      db,
      {
        operationKey: "op_quote_ready_0001",
        actor: "owner:1",
        eventType: "quote.ready",
        customerId,
        resourceType: "quote",
        resourceId: "qt_1001",
        targetRoute: "/checkout/qt_1001",
      },
      T0,
    );

    expect(first.ok).toBe(true);
    expect(first.inboxCreated).toBe(true);
    expect(first.externalPlanned).toBe(true);
    expect(first.externalChannel).toBe("telegram");

    // Replaying the exact same committed event creates zero duplicate Inbox or dispatch rows.
    const replay = await emitCommittedCustomerNotification(
      db,
      {
        operationKey: "op_quote_ready_0001",
        actor: "owner:1",
        eventType: "quote.ready",
        customerId,
        resourceType: "quote",
        resourceId: "qt_1001",
        targetRoute: "/checkout/qt_1001",
      },
      T1,
    );
    expect(replay.ok).toBe(true);
    expect(replay.inboxCreated).toBe(false);
    expect(replay.inboxNotificationId).toBe(first.inboxNotificationId);
    expect(replay.externalPlanned).toBe(false);
    expect(replay.externalDispatchId).toBe(first.externalDispatchId);

    const inboxCount = await db
      .prepare("SELECT COUNT(*) AS n FROM customer_inbox_notifications WHERE customer_id = ?")
      .bind(customerId)
      .first<{ n: number }>();
    const dispatchCount = await db
      .prepare("SELECT COUNT(*) AS n FROM dispatch_deliveries WHERE event_id = ?")
      .bind(first.outboxEventId)
      .first<{ n: number }>();
    expect(inboxCount?.n).toBe(1);
    expect(dispatchCount?.n).toBe(1);
    expect(await getUnreadBellCount(db, customerId)).toBe(1);
  });

  it("keeps Inbox intact and unread when Telegram bot is blocked AND does not infer read on successful Telegram send", async () => {
    const customerA = await seedCustomer(db, "hsk_sub_83_blocked");
    await bindTelegramChat(db, customerA, "7770002");

    const emittedBlocked = await emitCommittedCustomerNotification(
      db,
      {
        operationKey: "op_quote_blocked_0002",
        actor: "owner:1",
        eventType: "quote.ready",
        customerId: customerA,
        resourceType: "quote",
        resourceId: "qt_1002",
        targetRoute: "/checkout/qt_1002",
      },
      T0,
    );
    expect(emittedBlocked.ok).toBe(true);

    // Run dispatch where Telegram returns permanent bot_blocked failure.
    const blockedSummary = await runDispatch(db, {
      now: T0,
      eligible: createNotificationEligibilityGuard(db),
      senders: {
        telegram: {
          send: async () => ({ status: "failed", code: "bot_blocked" }),
          lookup: async () => ({ status: "not_sent" }),
        },
      },
    });
    expect(blockedSummary.failed).toBe(1);

    // Inbox entry is NOT erased and NOT marked read; bell count stays 1.
    const inboxA = await listInboxNotifications(db, { customerId: customerA });
    expect(inboxA.unreadCount).toBe(1);
    expect(inboxA.items).toHaveLength(1);
    expect(inboxA.items[0]?.unread).toBe(true);
    expect(inboxA.items[0]?.externalDeliveryState).toBe("FAILED");

    // Now verify that even when Telegram SUCCEEDS, Inbox is still NOT marked read.
    const customerB = await seedCustomer(db, "hsk_sub_83_sent");
    await bindTelegramChat(db, customerB, "7770003");
    const emittedSent = await emitCommittedCustomerNotification(
      db,
      {
        operationKey: "op_funds_ok_000003",
        actor: "owner:1",
        eventType: "funds.confirmed",
        customerId: customerB,
        resourceType: "order",
        resourceId: "ord_2003",
        targetRoute: "/orders/ord_2003",
      },
      T0,
    );
    expect(emittedSent.ok).toBe(true);

    const sentSummary = await runDispatch(db, {
      now: T0,
      eligible: createNotificationEligibilityGuard(db),
      senders: {
        telegram: {
          send: async () => ({ status: "sent", receipt: "tg_msg_9911" }),
          lookup: async () => ({ status: "sent", receipt: "tg_msg_9911" }),
        },
      },
    });
    expect(sentSummary.sent).toBe(1);

    const inboxB = await listInboxNotifications(db, { customerId: customerB });
    expect(inboxB.unreadCount).toBe(1);
    expect(inboxB.items[0]?.unread).toBe(true);
    expect(inboxB.items[0]?.externalDeliveryState).toBe("SENT");

    // Only explicit authorized Inbox read updates read state and bell count.
    expect(await markInboxNotificationsRead(db, { customerId: customerB, only: emittedSent.inboxNotificationId ?? "" }, T1)).toBe(0);
    expect(await getUnreadBellCount(db, customerB)).toBe(0);
  });

  it("respects promotional opt-in default OFF, supports category filters & mark-all-read, and protects destinations on open", async () => {
    const ownerA = await seedCustomer(db, "hsk_sub_83_owner_a");
    const ownerB = await seedCustomer(db, "hsk_sub_83_owner_b");
    await bindTelegramChat(db, ownerA, "7770004");

    // Promotional offer with default OFF -> Inbox entry created, NO external dispatch planned.
    const promo = await emitCommittedCustomerNotification(
      db,
      {
        operationKey: "op_offer_avail_0004",
        actor: "catalog:1",
        eventType: "offer.available",
        customerId: ownerA,
        resourceType: "product",
        resourceId: "prod_hsk2",
        targetRoute: "/products/prod_hsk2",
      },
      T0,
    );
    expect(promo.ok).toBe(true);
    expect(promo.inboxCreated).toBe(true);
    expect(promo.externalPlanned).toBe(false);

    // Order event -> Inbox entry AND external Telegram dispatch planned.
    const orderEvt = await emitCommittedCustomerNotification(
      db,
      {
        operationKey: "op_order_ready_0005",
        actor: "logistics:1",
        eventType: "order.ready_for_pickup",
        customerId: ownerA,
        resourceType: "order",
        resourceId: "ord_3005",
        targetRoute: "/orders/ord_3005",
      },
      T0,
    );
    expect(orderEvt.externalPlanned).toBe(true);

    // Filter tabs work cleanly.
    const ordersOnly = await listInboxNotifications(db, { customerId: ownerA, filter: "orders" });
    const offersOnly = await listInboxNotifications(db, { customerId: ownerA, filter: "offers" });
    expect(ordersOnly.items).toHaveLength(1);
    expect(offersOnly.items).toHaveLength(1);
    expect(ordersOnly.unreadCount).toBe(2);

    // Owner B cannot open Owner A's notification destination.
    const crossOpen = await resolveInboxNotificationTarget(db, {
      customerId: ownerB,
      notificationId: orderEvt.inboxNotificationId ?? "",
    });
    expect(crossOpen.ok).toBe(false);
    expect(crossOpen.errorCode).toBe("forbidden");
    expect(crossOpen.targetRoute).toBeNull();

    // Missing target safely recovers to /orders instead of failing.
    const missingRecovery = await resolveInboxNotificationTarget(db, {
      customerId: ownerA,
      notificationId: orderEvt.inboxNotificationId ?? "",
      verifyTargetExists: () => false,
    });
    expect(missingRecovery.ok).toBe(true);
    expect(missingRecovery.recovered).toBe(true);
    expect(missingRecovery.recoveryReason).toBe("missing_target");
    expect(missingRecovery.targetRoute).toBe("/orders");

    // Mark all read clears bell count to 0.
    const newest = (await listInboxNotifications(db, { customerId: ownerA })).items[0]?.id ?? "";
    expect(await markInboxNotificationsRead(db, { customerId: ownerB, through: newest }, T1)).toBeNull();
    expect(await markInboxNotificationsRead(db, { customerId: ownerA, through: newest }, T1)).toBe(0);

    // Opting in to promotional notifications allows external dispatch on the next offer event.
    await db.prepare(`INSERT INTO customer_settings (customer_id, id, locale, promotional_notifications_enabled, order_notifications_enabled, updated_at)
      VALUES (?1, ?1, 'tj', 1, 1, ?2)`).bind(ownerA, T1.toISOString()).run();
    const promoOptedIn = await emitCommittedCustomerNotification(
      db,
      {
        operationKey: "op_offer_avail_0006",
        actor: "catalog:1",
        eventType: "offer.available",
        customerId: ownerA,
        resourceType: "product",
        resourceId: "prod_hsk3",
        targetRoute: "/products/prod_hsk3",
      },
      T1,
    );
    expect(promoOptedIn.externalPlanned).toBe(true);

    // B01.2 bot payload is localized and redacted.
    const botPayload = buildB012BotNotificationPayload({
      locale: "tj",
      eventType: "quote.ready",
      resourceId: "qt_1001",
      targetRoute: "/checkout/qt_1001",
    });
    expect(botPayload.redacted).toBe(true);
    expect(botPayload.authorizedPath).toBe("/checkout/qt_1001");
    expect(/[ўЎʻʼ]/.test(botPayload.title + botPayload.previewBody)).toBe(false);
  });
});

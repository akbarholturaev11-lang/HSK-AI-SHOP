// Step 8.4: Backend Miniflare D1 tests for B01.1 bot /start menu, callback
// ownership/expiry/replay guards, duplicate webhook suppression, public FAQ,
// and owner-scoped web fallback support cases.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import { resolveOrCreateLocalOwner } from "../src/auth/exchange";
import {
  hashNotificationDestination,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import {
  buildB011StartMenu,
  createWebSupportCase,
  getPublicSupportFaq,
  handleBotCallbackUpdate,
  issueOwnerScopedBotCallback,
  listCustomerSupportCases,
} from "../src/bot/menu";

const T0 = new Date("2026-12-19T10:00:00.000Z");
const T1 = new Date("2026-12-19T10:05:00.000Z");
const T_EXPIRED = new Date("2026-12-19T11:00:00.000Z");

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
}

describe("8.4 B01.1 Bot menu, callback ownership/dedupe, and C15.5 web support", () => {
  let mf: Miniflare | undefined;
  let db: D1Database;

  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
  });

  afterEach(async () => {
    await mf?.dispose();
  });

  it("builds localized B01.1 /start menu routing to shared web workflows and exposes public FAQ in TJ and RU", () => {
    const tjMenu = buildB011StartMenu("tj", "https://shop.hskai.example");
    const ruMenu = buildB011StartMenu("ru", "https://shop.hskai.example/");

    expect(tjMenu.duplicatesCatalogOrCheckout).toBe(false);
    expect(tjMenu.buttons.map((b) => b.id)).toEqual([
      "open_store",
      "my_orders",
      "order_product",
      "support",
      "settings",
    ]);
    expect(tjMenu.buttons[0]?.url).toBe("https://shop.hskai.example/");
    expect(ruMenu.buttons[1]?.url).toBe("https://shop.hskai.example/ru/orders");

    const faqTj = getPublicSupportFaq("tj");
    const faqRu = getPublicSupportFaq("ru");
    expect(faqTj.length).toBeGreaterThanOrEqual(3);
    expect(faqRu.length).toBeGreaterThanOrEqual(3);
    expect(/[ўЎʻʼ]/.test(JSON.stringify({ tjMenu, ruMenu, faqTj, faqRu }))).toBe(false);
  });

  it("blocks another owner opening an old keyboard callback (zero order leak), dedupes duplicate webhooks, and enforces expiry/replay", async () => {
    const ownerA = await seedCustomer(db, "hsk_sub_84_a");
    const ownerB = await seedCustomer(db, "hsk_sub_84_b");
    await bindTelegramChat(db, ownerA, "840001");
    await bindTelegramChat(db, ownerB, "840002");

    // Issue short-lived callback for Owner A's private order.
    const issued = await issueOwnerScopedBotCallback(
      db,
      {
        customerId: ownerA,
        action: "open_order",
        targetRoute: "/orders/ord_secret_84",
        resourceId: "ord_secret_84",
        ttlSeconds: 600,
      },
      T0,
    );
    expect(issued.ok).toBe(true);
    const token = issued.token ?? "";

    // Owner B opens Owner A's old keyboard callback -> denied, ZERO order leak.
    const hijack = await handleBotCallbackUpdate(
      db,
      {
        updateId: "upd_84_hijack_1",
        telegramChatId: "840002",
        callbackToken: token,
      },
      T1,
    );
    expect(hijack.ok).toBe(false);
    expect(hijack.outcome).toBe("owner_mismatch_denied");
    expect(hijack.disclosedResourceId).toBeNull();
    expect(hijack.destinationRoute).toBe("/support");
    expect(hijack.mutatedCaseOrPayment).toBe(false);

    // Owner A opens the same valid callback -> authorized once.
    const valid = await handleBotCallbackUpdate(
      db,
      {
        updateId: "upd_84_valid_2",
        telegramChatId: "840001",
        callbackToken: token,
      },
      T1,
    );
    expect(valid.ok).toBe(true);
    expect(valid.outcome).toBe("authorized");
    expect(valid.destinationRoute).toBe("/orders/ord_secret_84");
    expect(valid.disclosedResourceId).toBe("ord_secret_84");

    // Duplicate webhook with the exact same updateId -> ignored with zero side effects.
    const dup = await handleBotCallbackUpdate(
      db,
      {
        updateId: "upd_84_valid_2",
        telegramChatId: "840001",
        callbackToken: token,
      },
      T1,
    );
    expect(dup.duplicate).toBe(true);
    expect(dup.outcome).toBe("duplicate_ignored");
    expect(dup.disclosedResourceId).toBeNull();
    expect(dup.mutatedCaseOrPayment).toBe(false);

    // Replaying the consumed token under a new updateId is rejected.
    const replay = await handleBotCallbackUpdate(
      db,
      {
        updateId: "upd_84_replay_3",
        telegramChatId: "840001",
        callbackToken: token,
      },
      T1,
    );
    expect(replay.ok).toBe(false);
    expect(replay.outcome).toBe("replayed_token");
    expect(replay.disclosedResourceId).toBeNull();

    // Expired callback recovers safely to /orders without disclosing order ID.
    const expiring = await issueOwnerScopedBotCallback(
      db,
      {
        customerId: ownerA,
        action: "open_order",
        targetRoute: "/orders/ord_old_84",
        resourceId: "ord_old_84",
        ttlSeconds: 300,
      },
      T0,
    );
    const expiredRes = await handleBotCallbackUpdate(
      db,
      {
        updateId: "upd_84_expired_4",
        telegramChatId: "840001",
        callbackToken: expiring.token ?? "",
      },
      T_EXPIRED,
    );
    expect(expiredRes.ok).toBe(false);
    expect(expiredRes.outcome).toBe("expired_retry_web");
    expect(expiredRes.destinationRoute).toBe("/orders");
    expect(expiredRes.disclosedResourceId).toBeNull();

    // Confirm zero support cases were created by webhook callbacks.
    const caseCount = await db
      .prepare("SELECT COUNT(*) AS n FROM support_cases")
      .first<{ n: number }>();
    expect(caseCount?.n).toBe(0);
  });

  it("provides owner-scoped web support cases without Telegram and deduplicates retries", async () => {
    const ownerA = await seedCustomer(db, "hsk_sub_84_web_a");
    const ownerB = await seedCustomer(db, "hsk_sub_84_web_b");

    // Owner A has NO Telegram binding at all -> still creates a web support case.
    const first = await createWebSupportCase(
      db,
      {
        customerId: ownerA,
        operationKey: "sup_op_key_84_001",
        orderRef: "ord_web_1",
        channel: "web",
        subject: "Савол оид ба интиқол",
        message: "Лутфан маълумоти нуқтаи гирифтанро аниқ кунед.",
      },
      T0,
    );
    expect(first.ok).toBe(true);
    expect(first.created).toBe(true);
    expect(first.supportCase?.excludeFromPublicAnalytics).toBe(true);

    // Retrying with the same operationKey creates NO duplicate case.
    const retry = await createWebSupportCase(
      db,
      {
        customerId: ownerA,
        operationKey: "sup_op_key_84_001",
        orderRef: "ord_web_1",
        channel: "web",
        subject: "Савол оид ба интиқол",
        message: "Лутфан маълумоти нуқтаи гирифтанро аниқ кунед.",
      },
      T1,
    );
    expect(retry.ok).toBe(true);
    expect(retry.created).toBe(false);
    expect(retry.supportCase?.id).toBe(first.supportCase?.id);

    // Owner A sees their case; Owner B sees zero cases.
    expect(await listCustomerSupportCases(db, ownerA)).toHaveLength(1);
    expect(await listCustomerSupportCases(db, ownerB)).toEqual([]);
  });
});

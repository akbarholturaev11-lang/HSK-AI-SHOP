// Step 7.12: B01.3 private Shop bot chat pairing tests (Miniflare D1).
// Verifies:
// - Explicit consent, same-owner proof, and confirmation without adding a login method.
// - Separate one-use return code for Google-only owners confirmed in the original
//   signed-in Shop context.
// - Rejection of plain /start, non-private chat, occupied chat, replay, wrong owner,
//   and sign-in codes used for delivery.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential } from "../src/auth/credentials";
import {
  confirmGoogleOnlyPairCode,
  handleBotPairUpdate,
  startBotChatPairing,
} from "../src/bot/pair";
import { checkNotificationReadiness } from "../src/notifications/channels";
import { applyMigrations, localD1 } from "./helpers";

const NOW = new Date("2026-12-18T16:00:00.000Z");

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

async function seedCustomerWithIdentity(
  customerId: string,
  identity: { kind: "hsk_ai_issuer" | "verified_telegram"; subject: string },
) {
  const nowIso = NOW.toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO customers (id, status, terms_version, privacy_version, acknowledged_at, created_at, updated_at)
         VALUES (?, 'active', '2026-12-17', '2026-12-17', ?, ?, ?)`,
      )
      .bind(customerId, nowIso, nowIso, nowIso),
    db
      .prepare(
        `INSERT INTO customer_identities (id, customer_id, kind, subject, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', ?, ?)`,
      )
      .bind(`cid_${customerId}`, customerId, identity.kind, identity.subject, nowIso, nowIso),
  ]);
  const cred = await issueCredential(db, {
    kind: "customer",
    ref: customerId,
    ttlSeconds: 3600,
    now: NOW,
  });
  return cred.token;
}

describe("7.12 B01.3 private Shop chat pairing", () => {
  it("pairs a same-owner Telegram customer with explicit consent and rejects replay and wrong owner", async () => {
    const token = await seedCustomerWithIdentity("cust_tg_pair", {
      kind: "verified_telegram",
      subject: "tg_verified_555001",
    });

    const started = await startBotChatPairing(db, { sessionToken: token }, NOW);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.mode).toBe("same_telegram_owner");

    // Different Telegram user cannot hijack the challenge.
    const wrongOwner = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "999999",
        telegramChatId: "999999",
        startPayload: started.startPayload,
        explicitConsent: true,
      },
      NOW,
    );
    expect(wrongOwner.ok).toBe(false);
    if (!wrongOwner.ok) expect(wrongOwner.errorCode).toBe("owner_mismatch");

    // Missing explicit consent is rejected.
    const noConsent = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "555001",
        telegramChatId: "555001",
        startPayload: started.startPayload,
        explicitConsent: false,
      },
      NOW,
    );
    expect(noConsent.ok).toBe(false);
    if (!noConsent.ok) expect(noConsent.errorCode).toBe("explicit_consent_required");

    // Same verified Telegram owner + explicit consent succeeds.
    const paired = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "555001",
        telegramChatId: "555001",
        startPayload: started.startPayload,
        explicitConsent: true,
      },
      NOW,
    );
    expect(paired.ok).toBe(true);
    if (!paired.ok || paired.status !== "confirmed") return;
    expect(paired.bindingRevision).toBe(1);

    const readiness = await checkNotificationReadiness(db, "cust_tg_pair");
    expect(readiness.ready).toBe(true);
    expect(readiness.activeBinding?.channel).toBe("telegram");

    // Replaying the same start payload fails.
    const replayed = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "555001",
        telegramChatId: "555001",
        startPayload: started.startPayload,
        explicitConsent: true,
      },
      NOW,
    );
    expect(replayed.ok).toBe(false);
    if (!replayed.ok) expect(replayed.errorCode).toBe("challenge_replayed");
  });

  it("pairs a Google-only owner via a separate one-use return code without adding a Telegram login method", async () => {
    const googleToken = await seedCustomerWithIdentity("cust_google_only", {
      kind: "hsk_ai_issuer",
      subject: "hsk_google_sub_001",
    });
    const otherToken = await seedCustomerWithIdentity("cust_other_google", {
      kind: "hsk_ai_issuer",
      subject: "hsk_google_sub_002",
    });

    const started = await startBotChatPairing(db, { sessionToken: googleToken }, NOW);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.mode).toBe("google_only_return_code");

    // Bot receives private chat consent and returns a one-use code; NOT active yet.
    const botStep = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "777001",
        telegramChatId: "777001",
        startPayload: started.startPayload,
        explicitConsent: true,
      },
      NOW,
    );
    expect(botStep.ok).toBe(true);
    if (!botStep.ok || botStep.status !== "awaiting_return_code") return;
    expect(botStep.returnCode).toMatch(/^BPC-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Before code confirmation in the original signed-in Shop context, readiness is still false.
    const beforeConfirm = await checkNotificationReadiness(db, "cust_google_only");
    expect(beforeConfirm.ready).toBe(false);

    // Another signed-in customer cannot use this return code.
    const wrongBrowser = await confirmGoogleOnlyPairCode(
      db,
      { sessionToken: otherToken, returnCode: botStep.returnCode },
      NOW,
    );
    expect(wrongBrowser.ok).toBe(false);
    if (!wrongBrowser.ok) expect(wrongBrowser.errorCode).toBe("owner_mismatch");

    // Original signed-in Google-only owner confirms the return code -> destination active.
    const confirmed = await confirmGoogleOnlyPairCode(
      db,
      { sessionToken: googleToken, returnCode: botStep.returnCode },
      NOW,
    );
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.bindingRevision).toBe(1);

    const readiness = await checkNotificationReadiness(db, "cust_google_only");
    expect(readiness.ready).toBe(true);
    expect(readiness.activeBinding?.channel).toBe("telegram");

    // CRITICAL: Confirmed delivery destination NEVER adds a Telegram login method.
    const identities = await db
      .prepare("SELECT kind FROM customer_identities WHERE customer_id = ?")
      .bind("cust_google_only")
      .all<{ kind: string }>();
    expect(identities.results).toEqual([{ kind: "hsk_ai_issuer" }]);

    // Replaying the one-use return code fails.
    const replayCode = await confirmGoogleOnlyPairCode(
      db,
      { sessionToken: googleToken, returnCode: botStep.returnCode },
      NOW,
    );
    expect(replayCode.ok).toBe(false);
    if (!replayCode.ok) expect(replayCode.errorCode).toBe("challenge_replayed");
  });

  it("rejects plain /start, non-private chats, occupied chats, and sign-in codes used for delivery", async () => {
    const owner1Token = await seedCustomerWithIdentity("cust_occ_1", {
      kind: "verified_telegram",
      subject: "tg_verified_888111",
    });
    const owner2Token = await seedCustomerWithIdentity("cust_occ_2", {
      kind: "hsk_ai_issuer",
      subject: "hsk_occ_2",
    });

    // Plain /start (empty payload) is rejected.
    const plainStart = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "888111",
        telegramChatId: "888111",
        startPayload: "",
        explicitConsent: true,
      },
      NOW,
    );
    expect(plainStart.ok).toBe(false);
    if (!plainStart.ok) expect(plainStart.errorCode).toBe("plain_start_rejected");

    // Group chat is rejected.
    const groupChat = await handleBotPairUpdate(
      db,
      {
        chatType: "group",
        telegramUserId: "888111",
        telegramChatId: "888111",
        startPayload: "pair_0123456789abcdef0123456789abcdef",
        explicitConsent: true,
      },
      NOW,
    );
    expect(groupChat.ok).toBe(false);
    if (!groupChat.ok) expect(groupChat.errorCode).toBe("private_chat_required");

    // Sign-in code passed to bot pair handler OR Google-only confirmation is rejected.
    const signinInBot = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "888111",
        telegramChatId: "888111",
        startPayload: "signin_abcdef1234567890",
        explicitConsent: true,
      },
      NOW,
    );
    expect(signinInBot.ok).toBe(false);
    if (!signinInBot.ok) expect(signinInBot.errorCode).toBe("signin_code_not_allowed");

    const signinInConfirm = await confirmGoogleOnlyPairCode(
      db,
      { sessionToken: owner2Token, returnCode: "login_abcdef123456" },
      NOW,
    );
    expect(signinInConfirm.ok).toBe(false);
    if (!signinInConfirm.ok) expect(signinInConfirm.errorCode).toBe("signin_code_not_allowed");

    // Owner 1 legitimately pairs chat 888111.
    const s1 = await startBotChatPairing(db, { sessionToken: owner1Token }, NOW);
    if (!s1.ok) throw new Error("s1 failed");
    const p1 = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "888111",
        telegramChatId: "888111",
        startPayload: s1.startPayload,
        explicitConsent: true,
      },
      NOW,
    );
    expect(p1.ok).toBe(true);

    // Owner 2 attempts to pair the SAME occupied chat 888111 -> rejected with chat_occupied.
    const s2 = await startBotChatPairing(db, { sessionToken: owner2Token }, NOW);
    if (!s2.ok) throw new Error("s2 failed");
    const p2 = await handleBotPairUpdate(
      db,
      {
        chatType: "private",
        telegramUserId: "888111",
        telegramChatId: "888111",
        startPayload: s2.startPayload,
        explicitConsent: true,
      },
      NOW,
    );
    expect(p2.ok).toBe(false);
    if (!p2.ok) expect(p2.errorCode).toBe("chat_occupied");
  });
});

import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { canAccessRestrictedService, listOpenAccountObligations, registerAccountObligation, requestAccountDeletion } from "../src/account/deletion";
import type { Principal } from "../src/auth/policy";
import {
  dispatchDueFeedbackAttempts,
  getFeedbackConfig,
  getFeedbackEpisode,
  openAbandonmentEpisode,
  recordCustomerNeedInsight,
  recordFeedbackReply,
  setFeedbackEnabled,
  type FeedbackSendRequest,
  type FeedbackSender,
} from "../src/feedback";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";

let mf: Miniflare;
let db: D1Database;

// 2026-12-19T06:00:00Z = 11:00 Asia/Dushanbe (daytime, outside quiet hours 22:00-09:00)
const T0 = new Date("2026-12-19T06:00:00.000Z");

async function makeOwner(): Promise<Principal> {
  const { token } = await issueCredential(db, {
    kind: "owner",
    ref: "op_owner",
    ttlSeconds: 86400 * 30,
    scopes: [],
    now: new Date(T0.getTime() - 60_000),
  });
  const principal = await resolveCredential(db, token, T0);
  if (principal === null) throw new Error("failed to resolve owner");
  return principal;
}

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["op_owner"]);
});

afterEach(async () => {
  await mf.dispose();
});

describe("16.5 Bounded neutral abandonment feedback episodes (S12.03b, S12.03c)", () => {
  it("defaults OFF, rejects guests/LakLak/unconsented/pending-payment abandonments, and never resets an episode on retry", async () => {
    const owner = await makeOwner();

    // 1. Strictly OFF by default
    const cfg0 = await getFeedbackConfig(db);
    expect(cfg0.enabled).toBe(false);

    const blockedOff = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_checkout_0001",
      customerId: "cust_verified_01",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      feedbackConsent: true,
      abandonedAt: T0,
    });
    expect(blockedOff).toEqual({ outcome: "ineligible", reason: "feature_disabled" });

    // Enable by owner
    const cfg1 = await setFeedbackEnabled(db, owner, true, T0);
    expect(cfg1?.enabled).toBe(true);

    // Reject guest, LakLak click, missing consent, pending/uncertain payment
    expect(
      await openAbandonmentEpisode(db, {
        abandonmentRef: "abn_guest_0001",
        customerId: null,
        isGuest: true,
        purchaseKind: "direct_purchase",
        channel: "web_inbox",
        feedbackConsent: true,
        abandonedAt: T0,
      }),
    ).toEqual({ outcome: "ineligible", reason: "guest_not_allowed" });

    expect(
      await openAbandonmentEpisode(db, {
        abandonmentRef: "abn_laklak_0001",
        customerId: "cust_verified_01",
        isGuest: false,
        purchaseKind: "laklak_click",
        channel: "telegram",
        feedbackConsent: true,
        abandonedAt: T0,
      }),
    ).toEqual({ outcome: "ineligible", reason: "not_direct_purchase" });

    expect(
      await openAbandonmentEpisode(db, {
        abandonmentRef: "abn_noconsent_0001",
        customerId: "cust_verified_01",
        isGuest: false,
        purchaseKind: "direct_purchase",
        channel: "telegram",
        feedbackConsent: false,
        abandonedAt: T0,
      }),
    ).toEqual({ outcome: "ineligible", reason: "missing_consent" });

    expect(
      await openAbandonmentEpisode(db, {
        abandonmentRef: "abn_paypend_0001",
        customerId: "cust_verified_01",
        isGuest: false,
        purchaseKind: "direct_purchase",
        channel: "telegram",
        feedbackConsent: true,
        hasPendingOrUncertainPayment: true,
        abandonedAt: T0,
      }),
    ).toEqual({ outcome: "ineligible", reason: "payment_pending_or_uncertain" });

    // Eligible direct-purchase abandonment opens with 3 windows (5-10 min, 2-3 h, 24 h) and 48 h cap
    const opened = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_direct_0001",
      customerId: "cust_verified_01",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      locale: "tg",
      feedbackConsent: true,
      abandonedAt: T0,
    });
    expect(opened.outcome).toBe("created");
    if (opened.outcome !== "created") return;
    expect(opened.episode.attempts).toHaveLength(3);
    expect(opened.episode.attempts[0]?.windowStart).toBe(new Date(T0.getTime() + 5 * 60_000).toISOString());
    expect(opened.episode.attempts[0]?.windowEnd).toBe(new Date(T0.getTime() + 10 * 60_000).toISOString());
    expect(opened.episode.attempts[1]?.windowStart).toBe(new Date(T0.getTime() + 2 * 3_600_000).toISOString());
    expect(opened.episode.attempts[1]?.windowEnd).toBe(new Date(T0.getTime() + 3 * 3_600_000).toISOString());
    expect(opened.episode.attempts[2]?.windowStart).toBe(new Date(T0.getTime() + 24 * 3_600_000).toISOString());
    expect(opened.episode.expiresAt).toBe(new Date(T0.getTime() + 48 * 3_600_000).toISOString());

    // Retry 3 hours later with same abandonmentRef NEVER resets abandonedAt or duplicates episode
    const retried = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_direct_0001",
      customerId: "cust_verified_01",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      feedbackConsent: true,
      abandonedAt: new Date(T0.getTime() + 3 * 3_600_000),
    });
    expect(retried.outcome).toBe("existing_episode");
    if (retried.outcome === "existing_episode") {
      expect(retried.episode.id).toBe(opened.episode.id);
      expect(retried.episode.abandonedAt).toBe(T0.toISOString());
    }
  });

  it("enforces 5-10 min, 2-3 h, and 24 h windows with max 3 attempts in 48 h, and never bursts after a missed window", async () => {
    const owner = await makeOwner();
    await setFeedbackEnabled(db, owner, true, T0);

    const opened = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_windows_0002",
      customerId: "cust_verified_02",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      locale: "ru",
      feedbackConsent: true,
      abandonedAt: T0,
    });
    if (opened.outcome !== "created") throw new Error("expected episode");

    const sentSlots: number[] = [];
    const sender: FeedbackSender = {
      async send(req: FeedbackSendRequest) {
        sentSlots.push(req.windowSlot);
        return { status: "sent", receiptRef: `fb_rcpt_${req.windowSlot}` };
      },
    };

    // At +3 min (before 5-10 min window): nothing sent
    const r0 = await dispatchDueFeedbackAttempts(db, { sender, now: new Date(T0.getTime() + 3 * 60_000) });
    expect(r0.sent).toBe(0);

    // Suppose we MISS window 1 completely and wake up at +2h30m (inside window 2):
    // Window 1 MUST become MISSED_EXPIRED, and ONLY window 2 is sent (NO burst!)
    const r2 = await dispatchDueFeedbackAttempts(db, { sender, now: new Date(T0.getTime() + 150 * 60_000) });
    expect(r2.missedExpired).toBe(1);
    expect(r2.sent).toBe(1);
    expect(sentSlots).toEqual([2]);

    // Calling dispatch again inside window 2 does NOT double-send
    const r2Dup = await dispatchDueFeedbackAttempts(db, { sender, now: new Date(T0.getTime() + 155 * 60_000) });
    expect(r2Dup.sent).toBe(0);

    // At +24h15m (inside window 3, daytime 11:15 Dushanbe): sends window 3
    const r3 = await dispatchDueFeedbackAttempts(db, {
      sender,
      now: new Date(T0.getTime() + 24 * 3_600_000 + 15 * 60_000),
    });
    expect(r3.sent).toBe(1);
    expect(sentSlots).toEqual([2, 3]);

    // Verify window 1 is MISSED_EXPIRED and total sent <= 3
    const ep = await getFeedbackEpisode(db, opened.episode.id);
    expect(ep?.attempts[0]?.state).toBe("MISSED_EXPIRED");
    expect(ep?.attempts[1]?.state).toBe("SENT");
    expect(ep?.attempts[2]?.state).toBe("SENT");
    expect(ep?.attemptsSent).toBe(2);
  });

  it("security-privacy:55 — stops selected outreach when verified deletion lands during eligibility", async () => {
    const owner = await makeOwner();
    await setFeedbackEnabled(db, owner, true, T0);
    const deleting = "cust_deleted_mid_feedback";
    const control = "cust_feedback_control";
    for (const id of [deleting, control]) {
      await db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?,'active',0,?,?)")
        .bind(id, T0.toISOString(), T0.toISOString()).run();
    }
    const kept = await registerAccountObligation(db, {
      customerId: deleting, kind: "pending_refund", refId: "fixture-existing-refund-obligation",
    }, T0);
    const create = (customerId: string, abandonedAt: Date) => openAbandonmentEpisode(db, {
      abandonmentRef: `abn_race_${customerId}`, customerId, isGuest: false, purchaseKind: "direct_purchase",
      channel: "web_inbox", locale: "ru", feedbackConsent: true, abandonedAt,
    });
    const first = await create(deleting, T0);
    const second = await create(control, new Date(T0.getTime() + 1000));
    if (first.outcome !== "created" || second.outcome !== "created") throw new Error("fixture episodes missing");

    let signalSelected: () => void = () => undefined;
    let resumeSelection: () => void = () => undefined;
    const selected = new Promise<void>((resolve) => { signalSelected = resolve; });
    const resumed = new Promise<void>((resolve) => { resumeSelection = resolve; });
    const sentTo: string[] = [];
    const now = new Date(T0.getTime() + 7 * 60_000);
    const sender: FeedbackSender = { async send(request) {
      sentTo.push(request.customerId);
      return { status: "sent", receiptRef: "synthetic-local-sender-only" };
    } };
    const tick = dispatchDueFeedbackAttempts(db, { sender, now, checkLiveEligibility: async episode => {
      if (episode.id === first.episode.id) {
        signalSelected();
        await resumed;
      }
      return {};
    } });
    try {
      await Promise.race([selected, tick.then(() => { throw new Error("fixture did not reach awaited selection"); })]);
      const deletion = await requestAccountDeletion(db, { customerId: deleting }, now);
      expect(deletion).toMatchObject({ ok: true, status: "pending_obligations", canStartNewActivity: false,
        canAccessRestrictedService: true, openObligations: [kept], parentAccountUntouched: true, parentProUntouched: true });
    } finally {
      resumeSelection();
    }

    expect(await tick).toMatchObject({ sent: 1, suppressed: 1 });
    expect(sentTo).toEqual([control]);
    const held = await getFeedbackEpisode(db, first.episode.id);
    expect(held).toMatchObject({ state: "SUPPRESSED", stopReason: "account_deleted", attemptsSent: 0 });
    expect(held?.attempts).toHaveLength(3);
    expect(held?.attempts.every(attempt => attempt.state === "SUPPRESSED" &&
      attempt.providerReceiptRef === null && attempt.sentAt === null)).toBe(true);
    expect(await getFeedbackEpisode(db, second.episode.id)).toMatchObject({ attemptsSent: 1 });
    expect(await listOpenAccountObligations(db, deleting)).toEqual([kept]);
    expect(await canAccessRestrictedService(db, deleting)).toEqual({ allowed: true, status: "restricted", minimalRecoveryOnly: true });
    expect(await dispatchDueFeedbackAttempts(db, { sender, now })).toMatchObject({ sent: 0 });
    expect(sentTo).toEqual([control]);

    // In the other ordering, the unrelated buyer's first fake delivery
    // already committed. Deletion leaves that real earlier result intact,
    // but a newly due window can no longer reach the sender.
    const prior = await getFeedbackEpisode(db, second.episode.id);
    expect(prior?.attempts[0]).toMatchObject({ state: "SENT", providerReceiptRef: "synthetic-local-sender-only" });
    const later = new Date(T0.getTime() + 130 * 60_000);
    const retained = await registerAccountObligation(db, {
      customerId: control, kind: "active_order", refId: "fixture-existing-order",
    }, now);
    expect(await requestAccountDeletion(db, { customerId: control }, later)).toMatchObject({
      ok: true, status: "pending_obligations", openObligations: [retained], canAccessRestrictedService: true,
    });
    expect(await dispatchDueFeedbackAttempts(db, { sender, now: later })).toMatchObject({ sent: 0, suppressed: 1 });
    expect(sentTo).toEqual([control]);
    const persisted = await getFeedbackEpisode(db, second.episode.id);
    expect(persisted).toMatchObject({ state: "SUPPRESSED", stopReason: "account_deleted", attemptsSent: 1 });
    expect(persisted?.attempts[0]).toEqual(prior?.attempts[0]);
    expect(persisted?.attempts.slice(1).map(attempt => attempt.state)).toEqual(["SUPPRESSED", "SUPPRESSED"]);
    expect(await listOpenAccountObligations(db, control)).toEqual([retained]);
  });

  it("suppresses remaining attempts after reply, completion, opt-out, or account deletion, and enforces S12.03c insight limitations", async () => {
    const owner = await makeOwner();
    await setFeedbackEnabled(db, owner, true, T0);

    const sent: number[] = [];
    const sender: FeedbackSender = {
      async send(req: FeedbackSendRequest) {
        sent.push(req.windowSlot);
        return { status: "sent", receiptRef: `rcpt_${req.episodeId}_${req.windowSlot}` };
      },
    };

    // Case A: Reply after window 1 suppresses windows 2 and 3
    const epA = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_reply_0003",
      customerId: "cust_reply_03",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "web_inbox",
      feedbackConsent: true,
      abandonedAt: T0,
    });
    if (epA.outcome !== "created") throw new Error("expected epA");

    await dispatchDueFeedbackAttempts(db, { sender, now: new Date(T0.getTime() + 7 * 60_000) });
    expect(sent).toEqual([1]);

    const replied = await recordFeedbackReply(db, {
      episodeId: epA.episode.id,
      replyCategory: "delivery_time",
      replyNote: "Нужно было быстрее",
      now: new Date(T0.getTime() + 20 * 60_000),
    });
    expect(replied?.state).toBe("COMPLETED");
    expect(replied?.stopReason).toBe("replied");
    expect(replied?.attempts[1]?.state).toBe("SUPPRESSED");
    expect(replied?.attempts[2]?.state).toBe("SUPPRESSED");

    // Window 2 tick sends 0 for epA
    const tick2 = await dispatchDueFeedbackAttempts(db, { sender, now: new Date(T0.getTime() + 130 * 60_000) });
    expect(tick2.sent).toBe(0);

    // Case B: Live opt-out or completed purchase suppresses immediately before send
    const epB = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_optout_0004",
      customerId: "cust_optout_04",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      feedbackConsent: true,
      abandonedAt: T0,
    });
    if (epB.outcome !== "created") throw new Error("expected epB");

    const tickOptOut = await dispatchDueFeedbackAttempts(db, {
      sender,
      now: new Date(T0.getTime() + 7 * 60_000),
      checkLiveEligibility: () => ({ optedOut: true }),
    });
    expect(tickOptOut.sent).toBe(0);
    expect(tickOptOut.suppressed).toBe(1);
    const epBAfter = await getFeedbackEpisode(db, epB.episode.id);
    expect(epBAfter?.state).toBe("SUPPRESSED");
    expect(epBAfter?.stopReason).toBe("opted_out");

    // Case C: S12.03c evidence-based customer needs requires limitations on small sample and never auto-changes price/budget
    const missingLimit = await recordCustomerNeedInsight(db, owner, {
      evidenceKind: "voluntary_motivation",
      topic: "delivery_eta_clarity",
      summary: "3 buyers asked about Dushanbe delivery time.",
      sampleSize: 3,
      now: T0,
    });
    expect(missingLimit).toEqual({ outcome: "limitations_required" });

    const recordedInsight = await recordCustomerNeedInsight(db, owner, {
      evidenceKind: "voluntary_motivation",
      topic: "delivery_eta_clarity",
      summary: "3 buyers asked about Dushanbe delivery time.",
      sampleSize: 3,
      limitationsNote: "Small sample (n=3); descriptive only, no causal inference.",
      proposedAction: "Clarify delivery ETA copy on product cards (no automatic price change).",
      now: T0,
    });
    expect(recordedInsight.outcome).toBe("created");
    if (recordedInsight.outcome === "created") {
      expect(recordedInsight.insight.isSmallSample).toBe(true);
      expect(recordedInsight.insight.autoChangeApplied).toBe(false);
    }

    // HTTP read routes list recorded insights & episodes without leaking raw customer_id
    const liveOwner = await issueCredential(db, { kind: "owner", ref: "op_owner", ttlSeconds: 3600 });
    const env = testEnvBindings({ SHOP_DB: db });
    const headers = { Cookie: `${OWNER_COOKIE}=${liveOwner.token}`, Origin: "http://localhost:5173" };

    const insRes = await app.request("/api/v1/owner/feedback/insights", { headers }, env);
    expect(insRes.status).toBe(200);
    expect(((await insRes.json()) as { insights: Array<{ topic: string }> }).insights).toMatchObject([
      { topic: "delivery_eta_clarity" },
    ]);

    const epRes = await app.request("/api/v1/owner/feedback/episodes", { headers }, env);
    expect(epRes.status).toBe(200);
    const epBody = (await epRes.json()) as { episodes: Array<Record<string, unknown>> };
    expect(epBody.episodes.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(epBody)).not.toContain("cust_reply_03");
  });
});

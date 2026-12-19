import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordCanonicalEvent } from "../src/analytics";
import {
  acknowledgeOwnerAlert,
  emitOwnerAlert,
  generateDeterministicReport,
  recordResourceQuotaCheck,
  registerOwnerTelegramChannel,
  resolveOwnerAlert,
  retryOwnerAlertDelivery,
} from "../src/reports";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;

const DAY_START = "2026-12-19T00:00:00.000Z";
const DAY_END = "2026-12-20T00:00:00.000Z";
// 15:00 Asia/Dushanbe (UTC+5) -> 10:00 UTC (outside quiet hours 22:00-09:00)
const DAYTIME_UTC = new Date("2026-12-19T10:00:00.000Z");
// 23:30 Asia/Dushanbe (UTC+5) -> 18:30 UTC (inside quiet hours 22:00-09:00)
const QUIET_HOURS_UTC = new Date("2026-12-19T18:30:00.000Z");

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

describe("16.7 Deterministic reports, quotas & owner Telegram-only alerts (S16.02a, S16.03a, S16.04a)", () => {
  it("generates factual daily/weekly/monthly reports even when AI is unavailable or throws, keeping missing net as null", async () => {
    await recordCanonicalEvent(db, {
      eventKind: "external_click",
      cohortDomain: "shop_commerce",
      surface: "laklak_external",
      direction: "laklak_local",
      dedupeScope: "campaign",
      dedupeKey: "ext_click_laklak_01",
      observedAt: "2026-12-19T08:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_hsk_book_01",
      amountTjsMinor: 15000,
      agencyFeeTjsMinor: 0,
      observedAt: "2026-12-19T09:00:00.000Z",
    });

    const quota = await recordResourceQuotaCheck(db, {
      resourceKind: "d1_storage",
      measuredValue: 425,
      limitValue: 500,
      unit: "MB",
      proposedRemedy: "Archive old outbox rows or approve paid D1 tier",
      estimatedUpgradeCostUsd: 5,
      now: DAYTIME_UTC,
    });
    expect(quota.status).toBe("warning");
    expect(quota.utilizationPct).toBe(85);
    expect(quota.ownerApprovalRequired).toBe(true);
    expect(quota.autoSpendApplied).toBe(false);

    // AI summarizer throws -> factual report MUST still succeed with aiSummaryStatus = "unavailable"
    const daily = await generateDeterministicReport(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      aiSummarizer: async () => {
        throw new Error("AI provider timeout");
      },
      now: DAYTIME_UTC,
    });

    expect(daily.aiSummaryStatus).toBe("unavailable");
    expect(daily.aiSummaryText).toBeNull();
    expect(daily.completeness).toBe("partial");
    expect(daily.missingSources).toContain("financial_cost_ledger");
    expect(daily.facts.sales.verifiedSalesCount).toBe(1);
    expect(daily.facts.sales.externalClicks).toBe(1);
    expect(daily.facts.sales.verifiedRevenueTjsMinor).toBe(15000);
    expect(daily.facts.sales.netContributionTjsMinor).toBeNull();
    expect(daily.facts.operations.quotaWarnings).toBe(1);

    // Weekly report with complete financial inputs calculates net accurately
    const weekly = await generateDeterministicReport(db, {
      grain: "weekly",
      periodKey: "2026-W51",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      financialInputsComplete: true,
      knownCostsTjsMinor: 9000,
      now: DAYTIME_UTC,
    });
    expect(weekly.completeness).toBe("complete");
    expect(weekly.facts.sales.netContributionTjsMinor).toBe(6000);
  });

  it("enforces Telegram-only owner alerts (rejects customer Push/Inbox), dedupe/cooldown, and quiet hours", async () => {
    await registerOwnerTelegramChannel(db, {
      ownerRef: "op_owner",
      telegramChatId: "tg_owner_chat_999",
      now: DAYTIME_UTC,
    });

    // Reject customer Push or Inbox for owner alerts
    const pushRejected = await emitOwnerAlert(db, {
      ownerRef: "op_owner",
      channel: "web_push",
      dedupeKey: "alert_push_0001",
      category: "payment_exception",
      severity: "critical",
      title: "Payment mismatch",
      summary: "Unmatched receipt requires review.",
      canonicalActionPath: "/admin/payments/ord_1",
      now: DAYTIME_UTC,
    });
    expect(pushRejected.outcome).toBe("rejected");
    if (pushRejected.outcome === "rejected") {
      expect(pushRejected.reason).toBe("non_telegram_channel_forbidden");
    }

    const inboxRejected = await emitOwnerAlert(db, {
      ownerRef: "op_owner",
      channel: "web_inbox",
      dedupeKey: "alert_inbox_0001",
      category: "payment_exception",
      severity: "critical",
      title: "Payment mismatch",
      summary: "Unmatched receipt requires review.",
      canonicalActionPath: "/admin/payments/ord_1",
      now: DAYTIME_UTC,
    });
    expect(inboxRejected.outcome).toBe("rejected");

    // Routine alert during quiet hours (23:30 Dushanbe) -> deferred
    let sentCalls = 0;
    const deferred = await emitOwnerAlert(db, {
      ownerRef: "op_owner",
      dedupeKey: "digest_routine_0001",
      category: "report_digest",
      severity: "routine",
      title: "Daily summary ready",
      summary: "Daily factual report is ready.",
      canonicalActionPath: "/admin/reports/daily",
      sender: async () => {
        sentCalls += 1;
        return { status: "sent", providerMessageId: "tg_msg_1" };
      },
      now: QUIET_HOURS_UTC,
    });
    expect(deferred.outcome).toBe("deferred_quiet_hours");
    expect(sentCalls).toBe(0);

    // Critical alert during quiet hours -> delivered immediately, and duplicate within cooldown is suppressed
    const sent = await emitOwnerAlert(db, {
      ownerRef: "op_owner",
      dedupeKey: "payment_crit_ord_42",
      category: "payment_exception",
      severity: "critical",
      title: "Late payment received",
      summary: "Payment received after quote expiry.",
      canonicalActionPath: "/admin/orders/ord_42",
      cooldownMinutes: 60,
      sender: async () => {
        sentCalls += 1;
        return { status: "sent", providerMessageId: "tg_msg_42" };
      },
      now: QUIET_HOURS_UTC,
    });
    expect(sent.outcome).toBe("sent");
    expect(sentCalls).toBe(1);

    const dup = await emitOwnerAlert(db, {
      ownerRef: "op_owner",
      dedupeKey: "payment_crit_ord_42",
      category: "payment_exception",
      severity: "critical",
      title: "Late payment received",
      summary: "Duplicate trigger within cooldown.",
      canonicalActionPath: "/admin/orders/ord_42",
      cooldownMinutes: 60,
      sender: async () => {
        sentCalls += 1;
        return { status: "sent", providerMessageId: "tg_msg_dup" };
      },
      now: new Date(QUIET_HOURS_UTC.getTime() + 10 * 60_000),
    });
    expect(dup.outcome).toBe("suppressed_cooldown");
    expect(sentCalls).toBe(1);
  });

  it("enforces acknowledged != resolved and blocks repeated sends after UNKNOWN Telegram delivery", async () => {
    await registerOwnerTelegramChannel(db, {
      ownerRef: "op_owner",
      telegramChatId: "tg_owner_chat_999",
      now: DAYTIME_UTC,
    });

    let unknownSendAttempts = 0;
    const unknownAlert = await emitOwnerAlert(db, {
      ownerRef: "op_owner",
      dedupeKey: "quota_unknown_d1_01",
      category: "quota_limit",
      severity: "material",
      title: "D1 storage at 85%",
      summary: "Storage approaching free tier limit.",
      canonicalActionPath: "/admin/alerts/quotas",
      sender: async () => {
        unknownSendAttempts += 1;
        return { status: "unknown", error: "telegram_gateway_timeout_after_request" };
      },
      now: DAYTIME_UTC,
    });
    expect(unknownAlert.outcome).toBe("unknown_delivery");
    expect(unknownSendAttempts).toBe(1);

    if (unknownAlert.outcome !== "unknown_delivery") throw new Error("expected unknown_delivery");

    // Retrying an UNKNOWN delivery MUST be blocked (no repeated unknown sends)
    const retryRes = await retryOwnerAlertDelivery(db, {
      alertId: unknownAlert.alert.id,
      ownerRef: "op_owner",
      sender: async () => {
        unknownSendAttempts += 1;
        return { status: "sent", providerMessageId: "should_never_happen" };
      },
      now: new Date(DAYTIME_UTC.getTime() + 5 * 60_000),
    });
    expect(retryRes.outcome).toBe("blocked_unknown_no_resend");
    expect(unknownSendAttempts).toBe(1);

    // Acknowledge != Resolved
    const acked = await acknowledgeOwnerAlert(db, unknownAlert.alert.id, "owner:op_owner", DAYTIME_UTC);
    expect(acked?.state).toBe("ACKNOWLEDGED");
    expect(acked?.isResolved).toBe(false);

    // Canonical resolution marks RESOLVED
    const resolved = await resolveOwnerAlert(db, unknownAlert.alert.id, "owner:op_owner", DAYTIME_UTC);
    expect(resolved?.state).toBe("RESOLVED");
    expect(resolved?.isResolved).toBe(true);
  });
});

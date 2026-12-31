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
import { issueCredential } from "../src/auth/credentials";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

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

it("shows only authorized stored alert and report metadata with independent delivery and resolution", async () => {
  const path = "/api/v1/owner/operations/history";
  const env = testEnvBindings({ SHOP_DB: db });
  const owner = await issueCredential(db, { kind: "owner", ref: "op_owner", ttlSeconds: 3600 });
  const agent = await issueCredential(db, { kind: "agent", ref: "op_agent", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
  const get = (view: string, token?: string) => app.request(`${path}?view=${view}`, {
    headers: token ? { Cookie: `${OWNER_COOKIE}=${token}` } : {},
  }, env);
  expect((await get("important")).status).toBe(401);
  expect((await get("important", agent.token)).status).toBe(403);
  expect((await get("changes", owner.token)).status).toBe(400);
  const statement = db.prepare(`INSERT INTO owner_alerts
    (id,dedupe_key,category,severity,channel,title,summary,canonical_action_path,evidence_ref,state,delivery_status,cooldown_until,created_at,updated_at)
    VALUES (?,?,?,?, 'telegram','Private fixture text','Private fixture details',?,'fixture-private-ref',?,?,?, ?, ?)`);
  await statement.bind("alt_fixture_agent", "event_fixture_agent", "job_failure", "critical", "/admin/catalog-jobs", "ACKNOWLEDGED", "UNKNOWN", DAY_END, DAY_START, DAY_START).run();
  await statement.bind("alt_fixture_report", "event_fixture_report", "report_digest", "routine", "/admin/unused", "RESOLVED", "SENT", DAY_END, DAY_START, DAY_START).run();
  const critical = await get("important", owner.token);
  expect(critical.headers.get("Cache-Control")).toBe("no-store");
  const body = await critical.text();
  expect(body).not.toMatch(/Private fixture|fixture-private-ref/);
  expect(JSON.parse(body)).toEqual({kind: "alerts", items: [{
    id: "alt_fixture_agent", revision: 1, category: "job_failure", severity: "critical", channel: "telegram", state: "ACKNOWLEDGED", delivery_status: "UNKNOWN",
    created_at: DAY_START, action_path: "/admin/catalog-jobs",
  }]});
  const all = await (await get("telegram", owner.token)).json();
  expect(all).toMatchObject({kind:"alerts", items: expect.arrayContaining([expect.objectContaining({category:"report_digest",state:"RESOLVED", delivery_status:"SENT", action_path:null})])});
  expect(await (await get("agent", owner.token)).json()).toEqual(JSON.parse(body));
  await generateDeterministicReport(db, { grain: "daily", periodKey: "2026-12-19", periodStart: DAY_START, periodEnd: DAY_END, now: DAYTIME_UTC });
  expect(await (await get("reports", owner.token)).json()).toMatchObject({ kind:"reports", items:[{ grain:"daily",period_key:"2026-12-19",telegram_delivery_status:"NOT_SCHEDULED" }] });
  await recordResourceQuotaCheck(db, { resourceKind:"d1_reads", measuredValue: 50, limitValue: 100, unit:"reads", now: DAYTIME_UTC });
  await recordResourceQuotaCheck(db, { resourceKind:"d1_reads", measuredValue: 0, limitValue: 100, unit:"reads", now: new Date(+DAYTIME_UTC + 1000) });
  expect(await (await get("quotas", owner.token)).json()).toMatchObject({kind:"quotas", items:[{resource_kind:"d1_reads", utilization_pct:0,status:"ok"}]});
});

it("acknowledges and resolves the exact owner alert without changing delivery or sending anything", async () => {
  const alertId = "alt_fixture_watch_case";
  const stamp = new Date().toISOString();
  await db.prepare(`INSERT INTO owner_alerts (
    id,dedupe_key,category,severity,channel,title,summary,canonical_action_path,state,cooldown_until,delivery_status,
    delivery_attempts,created_at,updated_at
  ) VALUES (?,'fixture_alert_key','payment_exception','critical','telegram','Payment review','Fixture data only','/admin/payments','OPEN',?,'UNKNOWN',1,?,?)`)
    .bind(alertId, stamp, stamp, stamp).run();
  await seedOperators(db, ["fixture_alert_owner"]);
  const owner = await issueCredential(db, { kind: "owner", ref: "fixture_alert_owner", ttlSeconds: 900 });
  const env = testEnvBindings({ SHOP_DB: db });
  const get = () => app.request("/api/v1/owner/operations/history?view=all", { headers: {
    Cookie: `${OWNER_COOKIE}=${owner.token}`,
  } }, env);
  const decision = (kind: string, rev: number, key: string) => app.request(`/api/v1/owner/reports/alerts/${alertId}/${kind}`, {
    method: "POST", headers: { Cookie: `${OWNER_COOKIE}=${owner.token}`, Origin: "http://localhost:5173",
      "Idempotency-Key": key, "Content-Type": "application/json" }, body: JSON.stringify({ expected_revision: rev }),
  }, env);
  const key = "alert_review_fixture_ack_01";
  expect((await decision("resolve", 1, "alert_review_no_ack_01")).status).toBe(409);
  const acks = await Promise.all([decision("acknowledge", 1, key), decision("acknowledge", 1, key)]);
  for (const ack of acks) expect(await ack.json()).toEqual({ state: "ACKNOWLEDGED", revision: 2 });
  expect((await decision("resolve", 1, key)).status).toBe(409);
  expect(await (await get()).json()).toMatchObject({ items: [{ id: alertId, revision: 2, state: "ACKNOWLEDGED", delivery_status: "UNKNOWN" }] });
  expect(await (await decision("resolve", 2, "alert_review_fixture_res_01")).json()).toEqual({ state: "RESOLVED", revision: 3 });
  expect((await decision("acknowledge", 3, "alert_review_resolved_cannot")).status).toBe(409);
  expect(await db.prepare("SELECT delivery_status,delivery_attempts,provider_message_id FROM owner_alerts WHERE id = ?").bind(alertId).first()).toEqual({
    delivery_status: "UNKNOWN", delivery_attempts: 1, provider_message_id: null,
  });
  expect(await db.prepare("SELECT count(*) AS n FROM audit_events WHERE resource_id = ?").bind(alertId).first()).toEqual({ n: 2 });
});

it("reads owner Telegram alert channel with masked chat_hint and lists saved experiments via HTTP", async () => {
  await seedOperators(db, ["owner_channel_reader"]);
  const owner = await issueCredential(db, { kind: "owner", ref: "owner_channel_reader", ttlSeconds: 900 });
  const env = testEnvBindings({ SHOP_DB: db });
  const headers = {
    Cookie: `${OWNER_COOKIE}=${owner.token}`,
    Origin: "http://localhost:5173",
    "Content-Type": "application/json",
  };

  const before = await app.request("/api/v1/owner/reports/telegram-channel", { headers }, env);
  expect(before.status).toBe(200);
  expect(await before.json()).toEqual({ channel: null });

  const save = await app.request(
    "/api/v1/owner/reports/telegram-channel",
    {
      method: "POST",
      headers,
      body: JSON.stringify({ telegramChatId: "1234567890", quietStartHourLocal: 23, quietEndHourLocal: 8 }),
    },
    env,
  );
  expect(save.status).toBe(200);

  const after = await app.request("/api/v1/owner/reports/telegram-channel", { headers }, env);
  expect(after.status).toBe(200);
  const afterBody = (await after.json()) as {
    channel: { chat_hint: string; quiet_start_hour_local: number; quiet_end_hour_local: number };
  };
  expect(afterBody.channel).toMatchObject({
    chat_hint: "***7890",
    quiet_start_hour_local: 23,
    quiet_end_hour_local: 8,
  });
  expect(JSON.stringify(afterBody)).not.toContain("1234567890");

  const exps = await app.request("/api/v1/owner/reports/experiments", { headers }, env);
  expect(exps.status).toBe(200);
  expect(await exps.json()).toEqual({ experiments: [] });
});

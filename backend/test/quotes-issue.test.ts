// Step 9.3: A03.2 verified quote draft & issuance D1 tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import {
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { projectCommittedShopOrderNotices } from "../src/notifications/order-projector";
import { getUnreadBellCount } from "../src/notifications/events";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { submitCustomInquiry } from "../src/inquiry";
import {
  getQuoteDraftForOrder,
  issueQuoteVersion,
  listQuoteVersionsForOrder,
  saveQuoteDraft,
} from "../src/quotes";
import { getOrderIntentForCustomer, listOrderMaterialEventsForCustomer } from "../src/orders";

let mf: Miniflare;
let db: D1Database;

const BASE_NOW = new Date("2026-12-19T08:00:00.000Z");

async function seedReachableCustomer(customerId: string, destinationKey: string): Promise<void> {
  const nowIso = BASE_NOW.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (
         id, status, terms_version, privacy_version, acknowledged_at,
         min_revocation_epoch, created_at, updated_at
       ) VALUES (?, 'active', 'terms-v1', 'privacy-v1', ?, 0, ?, ?)`,
    )
    .bind(customerId, nowIso, nowIso, nowIso)
    .run();

  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "telegram",
      destinationKey,
      evidenceRef: `ev_${destinationKey}`,
      evidenceProof: `proof_${destinationKey}`,
    },
    BASE_NOW,
  );
  if (!staged.staged) throw new Error(`stage failed: ${staged.errorCode}`);
  const verified = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `ver_${destinationKey}`,
      verificationProof: `vproof_${destinationKey}`,
    },
    BASE_NOW,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.3 A03.2 Verified quote draft and issuance", () => {
  it("blocks issue on unverified cost and denies agent issuance, leaving zero quote versions", async () => {
    await seedReachableCustomer("cust_q93_01", "tg_q93_01");
    const inquiry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_q93_01",
        intentKey: "iq_q93_unverified_01",
        originHost: "browser",
        description: "Китоби HSK 4",
        quantity: 2,
      },
      new Date("2026-12-19T09:00:00.000Z"),
    );
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;

    // Agent cannot issue a quote directly.
    const agentAttempt = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "agent",
      actorId: "agent_runner_1",
      operationKey: "op_q93_agent_issue",
      sourceEvidenceRef: "ev_sup_01",
      sourceUnitCostMinor: 4500,
      sourceCurrency: "CNY",
      costVerified: true,
      quotedTotalTjsMinor: 25000,
    });
    expect(agentAttempt.ok).toBe(false);
    if (!agentAttempt.ok) {
      expect(agentAttempt.outcome).toBe("forbidden_actor");
    }

    // Owner attempting to issue with unverified cost stays pending_evidence.
    const pendingRes = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_unverified_try",
      sourceEvidenceRef: "ev_sup_01",
      sourceUnitCostMinor: 4500,
      sourceCurrency: "CNY",
      costVerified: false,
      quotedTotalTjsMinor: 25000,
      now: new Date("2026-12-19T09:30:00.000Z"),
    });
    expect(pendingRes.ok).toBe(false);
    if (!pendingRes.ok && pendingRes.outcome === "pending_evidence") {
      expect(pendingRes.pendingReasons).toContain("unverified_cost");
      expect(pendingRes.draft.status).toBe("pending_evidence");
    }

    const versions = await listQuoteVersionsForOrder(db, inquiry.order.id);
    expect(versions).toHaveLength(0);
    const loaded = await getOrderIntentForCustomer(db, "cust_q93_01", inquiry.order.id);
    expect(loaded?.order.activeQuoteRevision).toBe(0);
    expect(loaded?.order.paymentState).toBe("not_started");
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ?").bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(0);
  });

  it("lets owner resume a partial draft after runner loss and creates a new version on material change without spending", async () => {
    await seedReachableCustomer("cust_q93_02", "tg_q93_02");
    const inquiry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_q93_02",
        intentKey: "iq_q93_partial_02",
        originHost: "miniapp",
        description: "Дафтари хушнависӣ",
        quantity: 3,
      },
      new Date("2026-12-19T09:00:00.000Z"),
    );
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;

    // 1. Agent runner saves partial draft before losing lease.
    const partial = await saveQuoteDraft(db, {
      orderId: inquiry.order.id,
      jobId: "job_quote_runner_1",
      actorType: "agent",
      actorId: "agent_runner_1",
      operationKey: "op_q93_partial_draft",
      sourceEvidenceRef: "ev_pdd_screenshot_01",
      sourceUnitCostMinor: 1200,
      sourceCurrency: "CNY",
      costVerified: false,
      now: new Date("2026-12-19T09:15:00.000Z"),
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.draft.status).toBe("pending_evidence");
    expect(partial.draft.channel).toBe("custom_inquiry");
    expect(partial.draft.contractModel).toBe("wakalah_agency");
    expect(partial.draft.quantity).toBe(3);

    // 2. Owner loads the exact same partial draft and issues v1.
    const loadedDraft = await getQuoteDraftForOrder(db, inquiry.order.id);
    expect(loadedDraft?.id).toBe(partial.draft.id);

    const v1 = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      draftId: partial.draft.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_issue_v1",
      costVerified: true,
      shippingEstimateTjsMinor: 4000,
      serviceFeeTjsMinor: 2500,
      quotedTotalTjsMinor: 18500,
      expiryHours: 24,
      autoRenew: true,
      now: new Date("2026-12-19T10:00:00.000Z"),
    });
    expect(v1.ok).toBe(true);
    if (!v1.ok) return;
    expect(v1.outcome).toBe("issued");
    expect(v1.quote.quoteRevision).toBe(1);
    expect(v1.quote.sourceEvidenceRef).toBe("ev_pdd_screenshot_01");
    expect(v1.quote.quotedTotalTjsMinor).toBe(18500);
    expect(v1.quote.expiresAt).toBe("2026-12-20T10:00:00.000Z");

    // 3. Idempotent retry replays v1 cleanly.
    const replayV1 = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_issue_v1",
      now: new Date("2026-12-19T10:01:00.000Z"),
    });
    expect(replayV1.ok).toBe(true);
    if (replayV1.ok) {
      expect(replayV1.outcome).toBe("replayed");
      expect(replayV1.quote.id).toBe(v1.quote.id);
    }

    const checkAt = new Date("2026-12-19T10:02:00.000Z");
    expect(await projectCommittedShopOrderNotices(db, checkAt, BASE_NOW.toISOString())).toEqual({ projected: 1, withheld: 0 });
    expect(await projectCommittedShopOrderNotices(db, checkAt, BASE_NOW.toISOString())).toEqual({ projected: 0, withheld: 0 });
    expect(await getUnreadBellCount(db, "cust_q93_02")).toBe(1);
    expect(await getUnreadBellCount(db, "cust_other")).toBe(0);
    expect(await db.prepare(
      "SELECT count(*) n FROM dispatch_deliveries d JOIN outbox_events e ON e.id = d.event_id WHERE e.event_type = 'quote.ready'",
    ).first("n")).toBe(1);

    // 4. Material change issues v2 without spending or mutating payment_state.
    const v2 = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_issue_v2",
      sourceEvidenceRef: "ev_pdd_screenshot_02",
      sourceUnitCostMinor: 1350,
      sourceCurrency: "CNY",
      costVerified: true,
      shippingEstimateTjsMinor: 4000,
      serviceFeeTjsMinor: 2500,
      quotedTotalTjsMinor: 19900,
      materialChangeReason: "Supplier updated unit cost",
      now: new Date("2026-12-19T11:00:00.000Z"),
    });
    expect(v2.ok).toBe(true);
    if (!v2.ok) return;
    expect(v2.quote.quoteRevision).toBe(2);
    expect(v2.quote.supersedesQuoteId).toBe(v1.quote.id);

    const versions = await listQuoteVersionsForOrder(db, inquiry.order.id);
    expect(versions).toHaveLength(2);
    expect(versions[0]?.quoteRevision).toBe(2);
    expect(versions[0]?.status).toBe("issued");
    expect(versions[1]?.quoteRevision).toBe(1);
    expect(versions[1]?.status).toBe("superseded");

    const updatedOrder = await getOrderIntentForCustomer(db, "cust_q93_02", inquiry.order.id);
    expect(updatedOrder?.order.activeQuoteRevision).toBe(2);
    expect(updatedOrder?.order.quotedTotalTjsMinor).toBe(19900);
    expect(updatedOrder?.order.paymentState).toBe("not_started");

    const events = await listOrderMaterialEventsForCustomer(db, "cust_q93_02", inquiry.order.id);
    expect(events.map((e) => e.eventType)).toEqual([
      "order_intent_created",
      "quote_issued",
      "quote_reissued",
    ]);
  });
});

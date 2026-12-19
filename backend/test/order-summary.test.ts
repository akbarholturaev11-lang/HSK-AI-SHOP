// Step 9.6: C08.1-C08.4 order summary projections D1 tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import {
  revokeNotificationBinding,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { submitCustomInquiry } from "../src/inquiry";
import { getCustomerOrderSummary, listCustomerOrderSummaries } from "../src/orders";

let mf: Miniflare;
let db: D1Database;

const BASE_NOW = new Date("2026-12-19T08:00:00.000Z");

async function seedReachableCustomer(customerId: string): Promise<{ bindingId: string; rev: number }> {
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
      destinationKey: `tg_${customerId}`,
      evidenceRef: `ev_${customerId}`,
      evidenceProof: `proof_${customerId}`,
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
      verificationEvidenceRef: `ver_${customerId}`,
      verificationProof: `vproof_${customerId}`,
    },
    BASE_NOW,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);
  return { bindingId: staged.bindingId, rev: verified.bindingRevision };
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.6 C08.1-C08.4 Verified order summary projections", () => {
  it("never completes an order on partial receipt, keeps unknown ETA unknown, and prioritizes pending case without hiding actual payment", async () => {
    const customerId = "cust_c08_01";
    await seedReachableCustomer(customerId);

    const inquiry = await submitCustomInquiry(
      db,
      {
        customerId,
        intentKey: "iq_c08_partial_01",
        originHost: "browser",
        description: "Маҷмӯи китобҳои HSK 3",
        quantity: 2,
      },
      new Date("2026-12-19T09:00:00.000Z"),
    );
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;

    // Simulate verified payment and premature completed header while only 1 of 2 units received.
    await db
      .prepare(
        `UPDATE orders
         SET order_status = 'completed',
             payment_state = 'verified_paid',
             quoted_total_tjs_minor = 20000,
             logistics_state = 'in_transit'
         WHERE id = ?`,
      )
      .bind(inquiry.order.id)
      .run();

    // 1. Partial receipt (1/2) MUST NOT complete the order and stays in Active tab.
    const partialRes = await getCustomerOrderSummary(db, customerId, inquiry.order.id, {
      receivedQty: 1,
      verifiedPaidTjsMinor: 20000,
      verifiedEtaIso: null,
    });
    expect(partialRes).not.toBeNull();
    expect(partialRes?.summary.isPartialReceipt).toBe(true);
    expect(partialRes?.summary.isCompleted).toBe(false);
    expect(partialRes?.summary.tab).toBe("active");
    expect(partialRes?.summary.headlinePriority).toBe("partial_receipt");
    expect(partialRes?.summary.eta).toEqual({ status: "unknown", isoDate: null });

    // 2. Pending case outranks routine progress AND partial receipt, without hiding actual payment.
    const caseRes = await getCustomerOrderSummary(db, customerId, inquiry.order.id, {
      receivedQty: 1,
      verifiedPaidTjsMinor: 20000,
      pendingCase: {
        caseId: "case_96_01",
        kind: "dispute",
        status: "under_review",
        summary: "Китоби дуюм намерасад",
      },
    });
    expect(caseRes?.summary.headlinePriority).toBe("pending_case");
    expect(caseRes?.summary.pendingCase?.caseId).toBe("case_96_01");
    expect(caseRes?.summary.paymentFact.paymentState).toBe("verified_paid");
    expect(caseRes?.summary.paymentFact.verifiedPaidTjsMinor).toBe(20000);
  });

  it("preserves Active/Requests/History tabs and surfaces lost channel repair without gating existing orders", async () => {
    const customerId = "cust_c08_02";
    const { rev } = await seedReachableCustomer(customerId);

    // Request tab item (custom inquiry)
    const reqOrder = await submitCustomInquiry(
      db,
      {
        customerId,
        intentKey: "iq_c08_req_01",
        originHost: "browser",
        description: "Қалами хушнависӣ",
        quantity: 1,
      },
      new Date("2026-12-19T09:00:00.000Z"),
    );
    expect(reqOrder.ok).toBe(true);
    if (!reqOrder.ok) return;

    // History tab item (fully received + completed)
    const histOrder = await submitCustomInquiry(
      db,
      {
        customerId,
        intentKey: "iq_c08_hist_01",
        originHost: "miniapp",
        description: "Луғати Чинӣ-Тоҷикӣ",
        quantity: 1,
      },
      new Date("2026-12-19T09:05:00.000Z"),
    );
    expect(histOrder.ok).toBe(true);
    if (!histOrder.ok) return;

    await db
      .prepare(
        `UPDATE orders
         SET order_status = 'completed',
             payment_state = 'verified_paid',
             logistics_state = 'received'
         WHERE id = ?`,
      )
      .bind(histOrder.order.id)
      .run();

    // Revoke notification channel -> existing orders MUST remain readable with channelNeedsRepair = true.
    const revoked = await revokeNotificationBinding(
      db,
      {
        customerId,
        expectedRevision: rev,
        reason: "user_revoked",
      },
      new Date("2026-12-19T09:10:00.000Z"),
    );
    expect(revoked.revoked).toBe(true);

    const list = await listCustomerOrderSummaries(db, customerId);
    expect(list.channelNeedsRepair).toBe(true);
    expect(list.requests.map((o) => o.orderId)).toEqual([reqOrder.order.id]);
    expect(list.history.map((o) => o.orderId)).toEqual([histOrder.order.id]);
    expect(list.history[0]?.isCompleted).toBe(true);
  });
});

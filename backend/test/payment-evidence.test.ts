// Step 9.7: C07.1-C07.3 & C15.1-C15.4 Private payment receipt upload,
// deduplication, lost-Push resilience, and P4 instruction gate D1 tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import {
  revokeNotificationBinding,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { submitCustomInquiry } from "../src/inquiry";
import { getOrderIntentForCustomer } from "../src/orders";
import {
  listCustomerPaymentReceipts,
  resolvePaymentInstructions,
  submitPaymentReceipt,
} from "../src/payments";

let mf: Miniflare;
let db: D1Database;

const BASE_NOW = new Date("2026-12-19T08:00:00.000Z");

async function seedCustomerAndChannel(customerId: string): Promise<number> {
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
      channel: "web",
      destinationKey: `wp_${customerId}`,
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
  return verified.bindingRevision;
}

async function seedPrivateEvidence(evidenceId: string, ownerCustomerId: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO evidence_objects (
         id, kind, owner_kind, owner_ref, content_type, byte_size, sha256,
         object_key, created_at, revision, last_operation_key
       ) VALUES (?, 'payment_receipt', 'customer', ?, 'image/jpeg', 4096, ?, ?, ?, 1, 'op_seed_pay_ev1')`,
    )
    .bind(
      evidenceId,
      ownerCustomerId,
      "b".repeat(64),
      `evidence/${evidenceId}.jpg`,
      BASE_NOW.toISOString(),
    )
    .run();
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.7 Private payment receipt submission & P4 instruction gate", () => {
  it("returns no payment instructions when P4 gate is unavailable", () => {
    const unavailable = resolvePaymentInstructions({
      gateAvailable: false,
      verifiedInstruction: {
        receivingMethodId: "rm_alif_01",
        receivingRevision: 1,
        methodLabel: "Alif",
        recipientName: "HSK AI SHOP",
        accountMasked: "**** 1234",
        referenceCode: "HSK-97",
        amountDueTjsMinor: 15000,
        currency: "TJS",
        expiresAt: "2026-12-20T10:00:00.000Z",
      },
    });
    expect(unavailable).toEqual({
      available: false,
      instruction: null,
      reason: "p4_gate_unavailable",
    });

    const available = resolvePaymentInstructions({
      gateAvailable: true,
      verifiedInstruction: {
        receivingMethodId: "rm_alif_01",
        receivingRevision: 2,
        methodLabel: "Alif",
        recipientName: "HSK AI SHOP",
        accountMasked: "**** 1234",
        referenceCode: "HSK-97",
        amountDueTjsMinor: 15000,
        currency: "TJS",
        expiresAt: "2026-12-20T10:00:00.000Z",
      },
    });
    expect(available.available).toBe(true);
    expect(available.instruction?.receivingRevision).toBe(2);
  });

  it("deduplicates duplicate receipt uploads to one pending_review without payment recognition, blocks foreign evidence, and survives Push loss", async () => {
    const rev = await seedCustomerAndChannel("cust_p97_01");
    await seedCustomerAndChannel("cust_p97_other");
    await seedPrivateEvidence("ev_rcpt_owned_01", "cust_p97_01");
    await seedPrivateEvidence("ev_rcpt_foreign1", "cust_p97_other");

    const inquiry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_p97_01",
        intentKey: "iq_p97_00001",
        originHost: "browser",
        description: "Китоби HSK 6",
        quantity: 1,
      },
      new Date("2026-12-19T09:00:00.000Z"),
    );
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;

    // Lose Web Push (revoke notification channel) BEFORE uploading receipt.
    const revoked = await revokeNotificationBinding(
      db,
      { customerId: "cust_p97_01", expectedRevision: rev, reason: "push_expired" },
      new Date("2026-12-19T09:10:00.000Z"),
    );
    expect(revoked.revoked).toBe(true);

    // Foreign evidence is rejected with zero writes.
    const foreignAttempt = await submitPaymentReceipt(db, {
      orderId: inquiry.order.id,
      customerId: "cust_p97_01",
      evidenceId: "ev_rcpt_foreign1",
      receivingMethodId: "rm_alif_01",
      receivingRevision: 2,
      operationKey: "op_p97_foreign_01",
    });
    expect(foreignAttempt.ok).toBe(false);
    if (!foreignAttempt.ok) expect(foreignAttempt.outcome).toBe("foreign_evidence");

    // Upload owned receipt TWICE (even with different operation keys) while Push is lost.
    const first = await submitPaymentReceipt(db, {
      orderId: inquiry.order.id,
      customerId: "cust_p97_01",
      evidenceId: "ev_rcpt_owned_01",
      receivingMethodId: "rm_alif_01",
      receivingRevision: 2,
      claimedAmountTjsMinor: 15000,
      operationKey: "op_p97_upload_01",
      now: new Date("2026-12-19T09:15:00.000Z"),
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.outcome).toBe("created");
    expect(first.receipt.status).toBe("pending_review");
    expect(first.receipt.receivingRevision).toBe(2);
    expect(first.paymentRecognized).toBe(false);

    const second = await submitPaymentReceipt(db, {
      orderId: inquiry.order.id,
      customerId: "cust_p97_01",
      evidenceId: "ev_rcpt_owned_01",
      receivingMethodId: "rm_alif_01",
      receivingRevision: 2,
      claimedAmountTjsMinor: 15000,
      operationKey: "op_p97_upload_02",
      now: new Date("2026-12-19T09:16:00.000Z"),
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.outcome).toBe("replayed");
    expect(second.receipt.id).toBe(first.receipt.id);
    expect(second.paymentRecognized).toBe(false);

    // Exactly ONE pending_review row exists, and order payment_state is pending_verification (NOT verified_paid).
    const history = await listCustomerPaymentReceipts(db, "cust_p97_01");
    expect(history).toHaveLength(1);
    expect(history[0]?.status).toBe("pending_review");

    const orderAfter = await getOrderIntentForCustomer(db, "cust_p97_01", inquiry.order.id);
    expect(orderAfter?.order.paymentState).toBe("pending_verification");
  });
});

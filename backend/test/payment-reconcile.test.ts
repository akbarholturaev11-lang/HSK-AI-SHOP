// Step 10.7. Owner-only A06.2 actual bank evidence reconciliation tests
// (PLAN S08.02a, S08.02b; Actual funds verification).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { updateFinanceSettings } from "../src/finance/capacity";
import { postLedgerEntry } from "../src/finance/ledger";
import { getPayableIntention } from "../src/finance/reserve";
import {
  createReceivingMethod,
  issuePaymentInstruction,
  submitCustomerReceipt,
} from "../src/payments/instructions";
import {
  flagAmbiguousReceipt,
  getInstructionReconciliationSummary,
  reconcileActualBankReceipt,
  rejectReceiptSubmission,
  settleExcessRefund,
} from "../src/payments/reconcile";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let seq = 0;
let poolRev = 1;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

const NOW_ISO = "2026-12-19T10:00:00.000Z";
const DEADLINE_ISO = "2027-01-05T18:00:00.000Z";
const EXPIRES_ISO = "2026-12-19T14:00:00.000Z";
const RECEIVED_ON_TIME = "2026-12-19T11:30:00.000Z";
const RECEIVED_LATE = "2026-12-19T16:45:00.000Z";
const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "e".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedCapacityAndMethod(): Promise<string> {
  const ev = await seedEvidence("cap_rec");
  const cash = await postLedgerEntry(db, owner, {
    key: key("cash"),
    direction: "shared_unallocated",
    sourceKind: "bank_receipt",
    sourceRef: "bank_seed_reconcile",
    category: "cash",
    signedAmountMinor: 5000_00,
    currency: "TJS",
    isCashMovement: true,
    effectiveAt: NOW_ISO,
    evidenceRef: ev,
  });
  expect(cash.outcome).toBe("applied");

  const fin = await updateFinanceSettings(db, owner, {
    key: key("fin"),
    expectedVersion: 0,
    budgetTjsMinor: 5000_00,
    protectedReserveTjsMinor: 500_00,
    minMarginBps: 2000,
    targetMarginBps: 3000,
    effectiveAt: NOW_ISO,
  });
  expect(fin.outcome).toBe("applied");

  const rm = await createReceivingMethod(db, owner, {
    key: key("rm"),
    bankName: "Alif Bank",
    recipientName: "Akbarshoh Kholturaev",
    accountOrCard: "20202972000000012345",
    active: true,
    verified: true,
  });
  expect(rm.outcome).toBe("applied");
  if (rm.outcome !== "applied") throw new Error("failed to create receiving method");
  return rm.id;
}

async function issueOrder(orderRef: string, amountMinor: number): Promise<{
  instructionId: string;
  intentionId: string;
}> {
  const res = await issuePaymentInstruction(db, owner, {
    key: key(`issue_${orderRef}`),
    screenCode: "C06",
    orderRef,
    expectedPoolRevision: poolRev,
    consentAccepted: true,
    eligible: true,
    isFungibleSpecifiedGoods: true,
    exactAmountTjsMinor: amountMinor,
    destinationLocalityId: "loc_dushanbe",
    deliveryDeadlineAt: DEADLINE_ISO,
    hasActiveNotificationChannel: true,
    totalExposureTjsMinor: 50_00,
    expiresAt: EXPIRES_ISO,
  });
  expect(res.outcome).toBe("issued");
  if (res.outcome !== "issued") throw new Error("expected issued");
  poolRev = res.poolRevision;
  return { instructionId: res.instruction.id, intentionId: res.instruction.intention_id };
}

beforeEach(async () => {
  seq = 0;
  poolRev = 1;
  const ctx = await localD1();
  mf = ctx.mf;
  db = ctx.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  const agentCred = await issueCredential(db, { kind: "agent", ref: "agent_1", ttlSeconds: 3600 });
  const o = await resolveCredential(db, ownerCred.token);
  const a = await resolveCredential(db, agentCred.token);
  if (!o || !a) throw new Error("failed to resolve credentials");
  owner = o;
  agent = a;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 10.7 A06.2 owner-only actual bank evidence reconciliation", () => {
  it("preserves 70 with 30 shortfall on 100 due, records excess 10 separately on 110 verified, and prevents duplicate evidence from inflating totals", async () => {
    await seedCapacityAndMethod();

    // Case 1: 100 TJS due, 70 TJS verified -> preserve 70 with 30 difference, never form Salam debt.
    const ordShort = await issueOrder("ORD_100_SHORT", 100_00);
    const partial = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordShort.instructionId,
      bankReference: "ALIF-TXN-70-001",
      currency: "TJS",
      amountMinor: 70_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("rec_70"),
    });
    expect(partial.outcome).toBe("applied");
    if (partial.outcome !== "applied") return;
    expect(partial.reconciliationStatus).toBe("partial_shortfall");
    expect(partial.confirmedTotalMinor).toBe(70_00);
    expect(partial.appliedToIntentMinor).toBe(70_00);
    expect(partial.shortfallMinor).toBe(30_00);
    expect(partial.excessMinor).toBe(0);
    expect(partial.intentSettled).toBe(false);
    expect(partial.salamFormed).toBe(false);
    expect(partial.procurementAuthorized).toBe(false);

    // Linked intention funds_certainty is protected ('actual_received').
    const shortIntention = await getPayableIntention(db, ordShort.intentionId);
    expect(shortIntention?.funds_certainty).toBe("actual_received");

    // Duplicate evidence with the SAME bank reference cannot increase the confirmed total!
    const dupSameIntent = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordShort.instructionId,
      bankReference: "ALIF-TXN-70-001",
      currency: "TJS",
      amountMinor: 70_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("rec_70_dup"),
    });
    expect(dupSameIntent.outcome).toBe("duplicate_bank_reference");

    // Supplemental 30 TJS with a NEW distinct transfer settles only when supplementalApproved = true.
    const supp = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordShort.instructionId,
      bankReference: "ALIF-TXN-30-002",
      currency: "TJS",
      amountMinor: 30_00,
      receivedAt: RECEIVED_ON_TIME,
      supplementalApproved: true,
      operationKey: key("rec_30_supp"),
    });
    expect(supp.outcome).toBe("applied");
    if (supp.outcome === "applied") {
      expect(supp.confirmedTotalMinor).toBe(100_00);
      expect(supp.shortfallMinor).toBe(0);
      expect(supp.excessMinor).toBe(0);
      expect(supp.intentSettled).toBe(true);
    }

    // Case 2: 100 TJS due, 110 TJS verified -> excess 10 recorded separately as manual refund liability.
    const ordExcess = await issueOrder("ORD_100_EXCESS", 100_00);
    const over = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordExcess.instructionId,
      bankReference: "ALIF-TXN-110-003",
      currency: "TJS",
      amountMinor: 110_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("rec_110"),
    });
    expect(over.outcome).toBe("applied");
    if (over.outcome !== "applied") return;
    expect(over.reconciliationStatus).toBe("excess_overpaid");
    expect(over.appliedToIntentMinor).toBe(100_00);
    expect(over.shortfallMinor).toBe(0);
    expect(over.excessMinor).toBe(10_00);
    expect(over.excessLiabilityId).toBeTruthy();

    const summaryBefore = await getInstructionReconciliationSummary(db, ordExcess.instructionId);
    expect(summaryBefore?.pendingExcessRefundMinor).toBe(10_00);
    expect(summaryBefore?.excessLiabilities).toHaveLength(1);
    expect(summaryBefore?.excessLiabilities[0]?.status).toBe("pending_manual_refund");

    // Owner manually settles the excess refund liability.
    const settled = await settleExcessRefund(db, owner, {
      liabilityId: over.excessLiabilityId ?? "",
      refundEvidenceRef: "ev_refund_bank_slip_10tjs",
      expectedRevision: 1,
      operationKey: key("settle_10"),
    });
    expect(settled.outcome).toBe("applied");

    const summaryAfter = await getInstructionReconciliationSummary(db, ordExcess.instructionId);
    expect(summaryAfter?.pendingExcessRefundMinor).toBe(0);
    expect(summaryAfter?.excessLiabilities[0]?.status).toBe("refunded_manually");
  }, 15_000);

  it("ensures one bank transaction never settles two intents, holds ambiguous claims without demanding repeat payment, and blocks non-owner & currency mismatch", async () => {
    await seedCapacityAndMethod();

    const ordA = await issueOrder("ORD_150_A", 150_00);
    const ordB = await issueOrder("ORD_150_B", 150_00);

    // Non-owner is strictly forbidden.
    const nonOwner = await reconcileActualBankReceipt(db, agent, {
      instructionId: ordA.instructionId,
      bankReference: "ALIF-TXN-150-SHARED",
      currency: "TJS",
      amountMinor: 150_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("agent_try"),
    });
    expect(nonOwner.outcome).toBe("forbidden");

    // Currency mismatch is rejected.
    const badCurrency = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordA.instructionId,
      bankReference: "ALIF-TXN-150-USD",
      currency: "USD",
      amountMinor: 150_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("bad_ccy"),
    });
    expect(badCurrency.outcome).toBe("currency_mismatch");

    // Unique bank transfer settles ORD_150_A.
    const winA = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordA.instructionId,
      bankReference: "ALIF-TXN-150-SHARED",
      currency: "TJS",
      amountMinor: 150_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("rec_a"),
    });
    expect(winA.outcome).toBe("applied");

    // Same bank transaction CANNOT settle ORD_150_B!
    const tryB = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordB.instructionId,
      bankReference: "ALIF-TXN-150-SHARED",
      currency: "TJS",
      amountMinor: 150_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("rec_b_reuse"),
    });
    expect(tryB).toMatchObject({
      outcome: "duplicate_bank_reference",
      existingInstructionId: ordA.instructionId,
    });

    const sumB = await getInstructionReconciliationSummary(db, ordB.instructionId);
    expect(sumB?.confirmedTotalMinor).toBe(0);
    expect(sumB?.paymentState).toBe("awaiting_transfer");

    // Ambiguous claim: two intents claim the same unverified 150 TJS transfer -> held, never demands repeat payment.
    const ordC = await issueOrder("ORD_150_C", 150_00);
    const ordD = await issueOrder("ORD_150_D", 150_00);
    const amb = await flagAmbiguousReceipt(db, owner, {
      bankReference: "ALIF-TXN-150-AMBIGUOUS",
      currency: "TJS",
      amountMinor: 150_00,
      claimingInstructionIds: [ordC.instructionId, ordD.instructionId],
      operationKey: key("flag_amb"),
    });
    expect(amb.outcome).toBe("applied");
    if (amb.outcome === "applied") {
      expect(amb.repeatPaymentDemanded).toBe(false);
    }

    // Attempting to settle while held ambiguous is blocked.
    const blockedAmb = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordC.instructionId,
      bankReference: "ALIF-TXN-150-AMBIGUOUS",
      currency: "TJS",
      amountMinor: 150_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("try_amb"),
    });
    expect(blockedAmb.outcome).toBe("held_ambiguous");
  }, 15_000);

  it("handles rejected screenshots without cancelling or blocking later bank confirmation, and preserves late verified funds", async () => {
    await seedCapacityAndMethod();

    // 1. Rejected screenshot -> later confirmed by bank.
    const ordRej = await issueOrder("ORD_REJ_LATER_OK", 120_00);
    const sub = await submitCustomerReceipt(db, owner, {
      key: key("sub_blurry"),
      instructionId: ordRej.instructionId,
      evidenceRef: await seedEvidence("blurry_01"),
      receiptFingerprint: "sha256_blurry_receipt_01",
      submittedBy: "cust_1",
    });
    expect(sub.outcome).toBe("recorded");
    if (sub.outcome !== "recorded") return;

    const rej = await rejectReceiptSubmission(db, owner, {
      receiptSubmissionId: sub.submissionId,
      reasonCode: "not_found_in_bank_yet",
      operationKey: key("rej_blurry"),
    });
    expect(rej.outcome).toBe("applied");
    if (rej.outcome !== "applied") return;
    expect(rej.cancelled).toBe(false);
    expect(rej.proofOfNoFunds).toBe(false);
    expect(rej.procurementAuthorized).toBe(false);
    expect(UZBEK_RE.test(rej.resubmissionGuidanceTj)).toBe(false);
    expect(UZBEK_RE.test(rej.resubmissionGuidanceRu)).toBe(false);

    // Bank later confirms the actual transfer -> records ONE true transaction cleanly.
    const laterConfirmed = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordRej.instructionId,
      bankReference: "ALIF-TXN-120-LATER-OK",
      currency: "TJS",
      amountMinor: 120_00,
      receivedAt: RECEIVED_ON_TIME,
      operationKey: key("rec_after_rej"),
    });
    expect(laterConfirmed.outcome).toBe("applied");
    if (laterConfirmed.outcome === "applied") {
      expect(laterConfirmed.reconciliationStatus).toBe("exact");
      expect(laterConfirmed.confirmedTotalMinor).toBe(120_00);
      expect(laterConfirmed.intentSettled).toBe(true);
    }

    // 2. Late actual bank receipt arriving after expires_at -> preserved as liability, never auto-forms Salam.
    const ordLate = await issueOrder("ORD_LATE_90", 90_00);
    const lateRec = await reconcileActualBankReceipt(db, owner, {
      instructionId: ordLate.instructionId,
      bankReference: "ALIF-TXN-90-LATE",
      currency: "TJS",
      amountMinor: 90_00,
      receivedAt: RECEIVED_LATE,
      operationKey: key("rec_late"),
    });
    expect(lateRec.outcome).toBe("applied");
    if (lateRec.outcome === "applied") {
      expect(lateRec.isLate).toBe(true);
      expect(lateRec.reconciliationStatus).toBe("late_preserved");
      expect(lateRec.confirmedTotalMinor).toBe(90_00);
      expect(lateRec.intentSettled).toBe(false);
      expect(lateRec.salamFormed).toBe(false);
      expect(lateRec.procurementAuthorized).toBe(false);
    }
    const lateIntention = await getPayableIntention(db, ordLate.intentionId);
    expect(lateIntention?.funds_certainty).toBe("actual_received");
  }, 15_000);
});

// Step 10.6. Versioned lawful receiving methods, C06/C07 manual payment
// instruction issuer, pre-issue rechecks, atomic reserve coupling, and
// idempotent private receipt submission tests (PLAN S08.01a, S08.01b, S01.03).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { computeAvailableCapacity, updateFinanceSettings } from "../src/finance/capacity";
import { postLedgerEntry } from "../src/finance/ledger";
import { getPayableIntention } from "../src/finance/reserve";
import {
  createReceivingMethod,
  getPaymentInstruction,
  getReceivingMethodHistory,
  issuePaymentInstruction,
  submitCustomerReceipt,
  updateReceivingMethod,
} from "../src/payments/instructions";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let seq = 0;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

const NOW_ISO = "2026-12-19T10:00:00.000Z";
const DEADLINE_ISO = "2027-01-05T18:00:00.000Z";
const EXPIRES_ISO = "2026-12-19T14:00:00.000Z";

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "f".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedFreeCapacity(budget: number, reserve: number): Promise<void> {
  const ev = await seedEvidence("cap_pay");
  const cash = await postLedgerEntry(db, owner, {
    key: key("cash"),
    direction: "shared_unallocated",
    sourceKind: "bank_receipt",
    sourceRef: "bank_seed_pay",
    category: "cash",
    signedAmountMinor: budget,
    currency: "TJS",
    isCashMovement: true,
    effectiveAt: NOW_ISO,
    evidenceRef: ev,
  });
  expect(cash.outcome).toBe("applied");

  const fin = await updateFinanceSettings(db, owner, {
    key: key("fin"),
    expectedVersion: 0,
    budgetTjsMinor: budget,
    protectedReserveTjsMinor: reserve,
    minMarginBps: 2000,
    targetMarginBps: 3000,
    effectiveAt: NOW_ISO,
  });
  expect(fin.outcome).toBe("applied");
}

beforeEach(async () => {
  seq = 0;
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const ownerTok = await issueCredential(db, {
    kind: "owner",
    ref: "akbarshoh",
    ttlSeconds: 3600 * 24,
    scopes: [],
  });
  const agentTok = await issueCredential(db, {
    kind: "agent",
    ref: "ops_bot",
    ttlSeconds: 3600 * 24,
    scopes: ["catalog.write"],
  });
  const o = await resolveCredential(db, ownerTok.token);
  const a = await resolveCredential(db, agentTok.token);
  if (!o || !a) throw new Error("failed to issue test credentials");
  owner = o;
  agent = a;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 10.6 versioned receiving methods and C06/C07 manual payment instructions", () => {
  it("rotates and deactivates receiving methods while keeping historical instructions immutable and traceable, and rejects PIN/CVV", async () => {
    await seedFreeCapacity(10_000, 2_000);
    const snap0 = await computeAvailableCapacity(db);

    // Non-owner cannot create receiving methods
    const denied = await createReceivingMethod(db, agent, {
      key: key("rm_denied"),
      bankName: "Alif Bank",
      recipientName: "HSK AI Shop",
      accountOrCard: "5058 2700 0000 1111",
    });
    expect(denied).toEqual({ outcome: "forbidden" });

    // Rejects PIN/CVV/password in any field
    const secretRejected = await createReceivingMethod(db, owner, {
      key: key("rm_cvv"),
      bankName: "Alif Bank",
      recipientName: "HSK AI Shop",
      accountOrCard: "5058 2700 0000 1111 CVV 999",
    });
    expect(secretRejected).toEqual({ outcome: "invalid", reason: "forbidden_credential_field" });

    // Create v1 active verified receiving method
    const rm1 = await createReceivingMethod(db, owner, {
      key: key("rm_v1"),
      bankName: "Alif Bank",
      recipientName: "Akbarshoh Merchant",
      accountOrCard: "5058 2700 0000 1111",
      active: true,
      verified: true,
    });
    expect(rm1.outcome).toBe("applied");
    if (rm1.outcome !== "applied") return;

    // Issue C06 instruction on v1
    const inst1 = await issuePaymentInstruction(db, owner, {
      key: key("pin_1"),
      screenCode: "C06",
      orderRef: "ord_salam_100",
      expectedPoolRevision: snap0.pool_revision,
      consentAccepted: true,
      eligible: true,
      isFungibleSpecifiedGoods: true,
      exactAmountTjsMinor: 5000,
      destinationLocalityId: "loc_dushanbe",
      deliveryDeadlineAt: DEADLINE_ISO,
      hasActiveNotificationChannel: true,
      totalExposureTjsMinor: 3500,
      expiresAt: EXPIRES_ISO,
    });
    expect(inst1.outcome).toBe("issued");
    if (inst1.outcome !== "issued") return;
    expect(inst1.bankApiRequired).toBe(false);
    expect(inst1.instruction.receiving_method_version).toBe(1);
    expect(inst1.instruction.snap_account_or_card).toBe("5058 2700 0000 1111");
    expect(inst1.instruction.salam_formed).toBe(0);
    expect(inst1.instruction.procurement_authorized).toBe(0);

    // Rotate account to v2, then deactivate on v3
    const rot = await updateReceivingMethod(db, owner, {
      key: key("rm_v2"),
      receivingMethodId: rm1.id,
      expectedRevision: 1,
      accountOrCard: "5058 2700 0000 2222",
    });
    expect(rot.outcome).toBe("applied");

    const deact = await updateReceivingMethod(db, owner, {
      key: key("rm_v3"),
      receivingMethodId: rm1.id,
      expectedRevision: 2,
      active: false,
    });
    expect(deact.outcome).toBe("applied");

    // Version history has all 3 append-only snapshots
    const history = await getReceivingMethodHistory(db, rm1.id);
    expect(history).toHaveLength(3);
    expect(history.map((h) => h.account_or_card)).toEqual([
      "5058 2700 0000 1111",
      "5058 2700 0000 2222",
      "5058 2700 0000 2222",
    ]);

    // Historical instruction STILL holds v1 immutable account
    const historical = await getPaymentInstruction(db, inst1.instruction.id);
    expect(historical?.receiving_method_version).toBe(1);
    expect(historical?.snap_account_or_card).toBe("5058 2700 0000 1111");

    // DB trigger blocks mutating historical receiving snapshot
    await expect(
      db
        .prepare("UPDATE payment_instructions SET snap_account_or_card = '0000' WHERE id = ?")
        .bind(inst1.instruction.id)
        .run(),
    ).rejects.toThrow(/immutable/i);

    // New instruction is blocked because no active verified receiving method remains
    const snap1 = await computeAvailableCapacity(db);
    const blockedNoMethod = await issuePaymentInstruction(db, owner, {
      key: key("pin_2"),
      screenCode: "C06",
      orderRef: "ord_salam_101",
      expectedPoolRevision: snap1.pool_revision,
      consentAccepted: true,
      eligible: true,
      isFungibleSpecifiedGoods: true,
      exactAmountTjsMinor: 2000,
      destinationLocalityId: "loc_dushanbe",
      deliveryDeadlineAt: DEADLINE_ISO,
      hasActiveNotificationChannel: true,
      totalExposureTjsMinor: 1500,
      expiresAt: EXPIRES_ISO,
    });
    expect(blockedNoMethod).toMatchObject({
      outcome: "blocked",
      reason: "no_active_verified_receiving_method",
      payableDetailsEmitted: false,
    });
  });

  it("emits no payable details on losing reserve or failed pre-issue rechecks (consent, channel, ineligible Salam subject)", async () => {
    // Free capacity = 500
    await seedFreeCapacity(700, 200);
    await createReceivingMethod(db, owner, {
      key: key("rm_active"),
      bankName: "Dushanbe City",
      recipientName: "HSK AI Merchant",
      accountOrCard: "9762 0000 1234 5678",
    });

    const snap0 = await computeAvailableCapacity(db);

    // Missing consent -> blocked, no payable details
    const noConsent = await issuePaymentInstruction(db, owner, {
      key: key("no_consent"),
      screenCode: "C06",
      orderRef: "ord_nc",
      expectedPoolRevision: snap0.pool_revision,
      consentAccepted: false,
      eligible: true,
      isFungibleSpecifiedGoods: true,
      exactAmountTjsMinor: 300,
      destinationLocalityId: "loc_dushanbe",
      deliveryDeadlineAt: DEADLINE_ISO,
      hasActiveNotificationChannel: true,
      totalExposureTjsMinor: 200,
      expiresAt: EXPIRES_ISO,
    });
    expect(noConsent).toMatchObject({ outcome: "blocked", reason: "missing_consent", payableDetailsEmitted: false });

    // Missing active channel -> blocked
    const noChan = await issuePaymentInstruction(db, owner, {
      key: key("no_chan"),
      screenCode: "C06",
      orderRef: "ord_nch",
      expectedPoolRevision: snap0.pool_revision,
      consentAccepted: true,
      eligible: true,
      isFungibleSpecifiedGoods: true,
      exactAmountTjsMinor: 300,
      destinationLocalityId: "loc_dushanbe",
      deliveryDeadlineAt: DEADLINE_ISO,
      hasActiveNotificationChannel: false,
      totalExposureTjsMinor: 200,
      expiresAt: EXPIRES_ISO,
    });
    expect(noChan).toMatchObject({ outcome: "blocked", reason: "missing_active_channel", payableDetailsEmitted: false });

    // Specific identified supplier item is not eligible Salam (S01.03) -> blocked
    const badSalam = await issuePaymentInstruction(db, owner, {
      key: key("bad_salam"),
      screenCode: "C06",
      orderRef: "ord_specific",
      expectedPoolRevision: snap0.pool_revision,
      consentAccepted: true,
      eligible: true,
      isFungibleSpecifiedGoods: false,
      exactAmountTjsMinor: 300,
      destinationLocalityId: "loc_dushanbe",
      deliveryDeadlineAt: DEADLINE_ISO,
      hasActiveNotificationChannel: true,
      totalExposureTjsMinor: 200,
      expiresAt: EXPIRES_ISO,
    });
    expect(badSalam).toMatchObject({
      outcome: "blocked",
      reason: "ineligible_salam_subject",
      payableDetailsEmitted: false,
    });

    // Losing reserve (exposure 600 > 500 free) -> emits NO payable details
    const losingReserve = await issuePaymentInstruction(db, owner, {
      key: key("lose_res"),
      screenCode: "C06",
      orderRef: "ord_too_big",
      expectedPoolRevision: snap0.pool_revision,
      consentAccepted: true,
      eligible: true,
      isFungibleSpecifiedGoods: true,
      exactAmountTjsMinor: 900,
      destinationLocalityId: "loc_dushanbe",
      deliveryDeadlineAt: DEADLINE_ISO,
      hasActiveNotificationChannel: true,
      totalExposureTjsMinor: 600,
      expiresAt: EXPIRES_ISO,
    });
    expect(losingReserve).toMatchObject({
      outcome: "blocked",
      reason: "reserve_failed",
      payableDetailsEmitted: false,
    });
  });

  it("deduplicates duplicate receipt upload after timeout into one pending intent, never marks paid or forms Salam, and protects uncertain funds", async () => {
    await seedFreeCapacity(5_000, 1_000);
    await createReceivingMethod(db, owner, {
      key: key("rm_rcpt"),
      bankName: "Alif Bank",
      recipientName: "HSK AI Merchant",
      accountOrCard: "5058 2700 8888 9999",
    });
    const evReceipt = await seedEvidence("cust_rcpt");
    const snap0 = await computeAvailableCapacity(db);

    const issued = await issuePaymentInstruction(db, owner, {
      key: key("pin_rcpt"),
      screenCode: "C06",
      orderRef: "ord_rcpt_01",
      expectedPoolRevision: snap0.pool_revision,
      consentAccepted: true,
      eligible: true,
      isFungibleSpecifiedGoods: true,
      exactAmountTjsMinor: 2500,
      destinationLocalityId: "loc_dushanbe",
      deliveryDeadlineAt: DEADLINE_ISO,
      hasActiveNotificationChannel: true,
      totalExposureTjsMinor: 1800,
      expiresAt: EXPIRES_ISO,
    });
    expect(issued.outcome).toBe("issued");
    if (issued.outcome !== "issued") return;

    // Customer uploads receipt once
    const sub1 = await submitCustomerReceipt(db, owner, {
      key: key("sub_1"),
      instructionId: issued.instruction.id,
      evidenceRef: evReceipt,
      receiptFingerprint: "sha256_receipt_same_file_001",
      submittedBy: "cust_001",
    });
    expect(sub1).toMatchObject({
      outcome: "recorded",
      status: "pending_owner_verification",
      paid: false,
      salamFormed: false,
      procurementAuthorized: false,
    });

    // Customer uploads the exact same receipt again after timeout with a new key -> deduplicated!
    const sub2 = await submitCustomerReceipt(db, owner, {
      key: key("sub_2_retry"),
      instructionId: issued.instruction.id,
      evidenceRef: evReceipt,
      receiptFingerprint: "sha256_receipt_same_file_001",
      submittedBy: "cust_001",
    });
    expect(sub2).toMatchObject({
      outcome: "deduplicated",
      status: "pending_owner_verification",
      paid: false,
      salamFormed: false,
      procurementAuthorized: false,
    });

    // Verify instruction is NOT paid, Salam is NOT formed, procurement is NOT authorized
    const instAfter = await getPaymentInstruction(db, issued.instruction.id);
    expect(instAfter?.payment_state).toBe("receipt_submitted_pending_owner");
    expect(instAfter?.salam_formed).toBe(0);
    expect(instAfter?.procurement_authorized).toBe(0);

    // Linked intention is marked 'uncertain' so expiry cannot release capacity
    const intention = await getPayableIntention(db, issued.instruction.intention_id);
    expect(intention?.funds_certainty).toBe("uncertain");
  });
});

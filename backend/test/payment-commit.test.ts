// Step 10.8. Atomic matched-receipt commit to ledger + outbox, and single-task
// procurement preparation guard tests (PLAN S08.02a, S01.03).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { updateFinanceSettings } from "../src/finance/capacity";
import { postLedgerEntry } from "../src/finance/ledger";
import {
  commitMatchedReceipt,
  getProcurementTaskByInstruction,
  getReceiptCommitByTxId,
} from "../src/payments/commit";
import {
  createReceivingMethod,
  getPaymentInstruction,
  issuePaymentInstruction,
} from "../src/payments/instructions";
import { reconcileActualBankReceipt } from "../src/payments/reconcile";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { projectCommittedShopOrderNotices } from "../src/notifications/order-projector";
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

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "c".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedCapacityAndMethod(): Promise<void> {
  const ev = await seedEvidence("cap_cmt");
  const cash = await postLedgerEntry(db, owner, {
    key: key("cash"),
    direction: "shared_unallocated",
    sourceKind: "bank_receipt",
    sourceRef: "bank_seed_commit",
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
}

async function issueAndReconcile(
  orderRef: string,
  dueMinor: number,
  paidMinor: number,
  bankRef: string,
): Promise<{ instructionId: string; txId: string }> {
  const issued = await issuePaymentInstruction(db, owner, {
    key: key(`issue_${orderRef}`),
    screenCode: "C06",
    orderRef,
    expectedPoolRevision: poolRev,
    consentAccepted: true,
    eligible: true,
    isFungibleSpecifiedGoods: true,
    exactAmountTjsMinor: dueMinor,
    destinationLocalityId: "loc_dushanbe",
    deliveryDeadlineAt: DEADLINE_ISO,
    hasActiveNotificationChannel: true,
    totalExposureTjsMinor: 50_00,
    expiresAt: EXPIRES_ISO,
  });
  expect(issued.outcome).toBe("issued");
  if (issued.outcome !== "issued") throw new Error("expected issued");
  poolRev = issued.poolRevision;

  const rec = await reconcileActualBankReceipt(db, owner, {
    instructionId: issued.instruction.id,
    bankReference: bankRef,
    currency: "TJS",
    amountMinor: paidMinor,
    receivedAt: RECEIVED_ON_TIME,
    operationKey: key(`rec_${orderRef}`),
  });
  expect(rec.outcome).toBe("applied");
  if (rec.outcome !== "applied") throw new Error("expected reconciled");
  return { instructionId: issued.instruction.id, txId: rec.txId };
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

describe("Step 10.8 matched-receipt ledger/outbox commit and procurement task guard", () => {
  it("records exactly one ledger set, one outbox notification, and one ready procurement task under concurrent owner double-confirmations with zero automated spend", async () => {
    await seedCapacityAndMethod();
    const ev = await seedEvidence("bank_slip_ok");
    const { instructionId, txId } = await issueAndReconcile(
      "ORD_COMMIT_OK",
      150_00,
      150_00,
      "ALIF-TXN-150-COMMIT",
    );

    // Non-owner cannot commit.
    const denied = await commitMatchedReceipt(db, agent, {
      bankTxId: txId,
      contractKind: "salam",
      evidenceRef: ev,
      effectiveAt: RECEIVED_ON_TIME,
      itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
      salamFormation: {
        fungibleSpecifiedGoods: true,
        notSpecificIdentifiedSupplierItem: true,
        fixedTotalAndDefinitePlaceDeadline: true,
        qualifiedReviewedSequenceComplete: true,
      },
      readinessChecks: { sourceVerified: true, spendCheckPassed: true, cancellationCheckPassed: true },
      operationKey: key("agent_commit"),
    });
    expect(denied.outcome).toBe("forbidden");

    // Concurrent double-click by owner with two different operation keys!
    const [r1, r2] = await Promise.all([
      commitMatchedReceipt(db, owner, {
        bankTxId: txId,
        contractKind: "salam",
        evidenceRef: ev,
        effectiveAt: RECEIVED_ON_TIME,
        itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
        salamFormation: {
          fungibleSpecifiedGoods: true,
          notSpecificIdentifiedSupplierItem: true,
          fixedTotalAndDefinitePlaceDeadline: true,
          qualifiedReviewedSequenceComplete: true,
        },
        readinessChecks: { sourceVerified: true, spendCheckPassed: true, cancellationCheckPassed: true },
        operationKey: key("commit_race_1"),
      }),
      commitMatchedReceipt(db, owner, {
        bankTxId: txId,
        contractKind: "salam",
        evidenceRef: ev,
        effectiveAt: RECEIVED_ON_TIME,
        itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
        salamFormation: {
          fungibleSpecifiedGoods: true,
          notSpecificIdentifiedSupplierItem: true,
          fixedTotalAndDefinitePlaceDeadline: true,
          qualifiedReviewedSequenceComplete: true,
        },
        readinessChecks: { sourceVerified: true, spendCheckPassed: true, cancellationCheckPassed: true },
        operationKey: key("commit_race_2"),
      }),
    ]);

    const outcomes = [r1.outcome, r2.outcome].sort();
    expect(outcomes).toEqual(["already_committed", "applied"]);

    const winner = r1.outcome === "applied" ? r1 : r2;
    expect(winner.outcome).toBe("applied");
    if (winner.outcome !== "applied") return;
    expect(winner.fundsProtected).toBe(true);
    expect(winner.outboxFundsNotified).toBe(true);
    expect(winner.procurementTaskCreated).toBe(true);
    expect(winner.procurementTaskStatus).toBe("ready_to_purchase");
    expect(winner.automatedSpendExecuted).toBe(false);

    // Exactly ONE commit row, ONE cash + ONE liability ledger entry, ONE funds_confirmed outbox event, ONE task!
    const commits = await db
      .prepare("SELECT COUNT(*) AS n FROM payment_receipt_commits WHERE bank_tx_id = ?")
      .bind(txId)
      .first<{ n: number }>();
    expect(commits?.n).toBe(1);

    const ledgerRows = await db
      .prepare("SELECT category, signed_amount_minor FROM ledger_entries WHERE source_ref = ? ORDER BY category")
      .bind(txId)
      .all<{ category: string; signed_amount_minor: number }>();
    expect(ledgerRows.results).toEqual([
      { category: "cash", signed_amount_minor: 150_00 },
      { category: "customer_advance_liability", signed_amount_minor: 150_00 },
    ]);

    const outboxFunds = await db
      .prepare("SELECT COUNT(*) AS n FROM outbox_events WHERE event_type = 'payment.funds_confirmed'")
      .first<{ n: number }>();
    expect(outboxFunds?.n).toBe(1);
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ?").bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(1);
    // This legacy instruction fixture has no canonical Shop order/customer, so
    // the verified bank receipt must not fabricate a recipient or a message.
    expect(await projectCommittedShopOrderNotices(db, new Date(), "2026-12-19T00:00:00.000Z")).toEqual({ projected: 0, withheld: 1 });
    expect(await db.prepare("SELECT count(*) n FROM customer_inbox_notifications").first("n")).toBe(0);

    const task = await getProcurementTaskByInstruction(db, instructionId);
    expect(task?.status).toBe("ready_to_purchase");
    expect(task?.automated_spend_allowed).toBe(0);

    const inst = await getPaymentInstruction(db, instructionId);
    expect(inst?.salam_formed).toBe(1);
    expect(inst?.procurement_authorized).toBe(0);
  }, 15_000);

  it("protects verified funds in ledger & outbox WITHOUT creating a procurement task when Salam formation, item eligibility, or full funds are missing", async () => {
    await seedCapacityAndMethod();
    const ev = await seedEvidence("bank_slip_hold");

    // 1. Verified full funds but Salam formation sequence NOT completed -> funds protected, NO task, salam_formed = 0.
    const noForm = await issueAndReconcile("ORD_NO_FORM", 100_00, 100_00, "ALIF-TXN-NO-FORM");
    const resNoForm = await commitMatchedReceipt(db, owner, {
      bankTxId: noForm.txId,
      contractKind: "salam",
      evidenceRef: ev,
      effectiveAt: RECEIVED_ON_TIME,
      itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
      salamFormation: {
        fungibleSpecifiedGoods: true,
        notSpecificIdentifiedSupplierItem: true,
        fixedTotalAndDefinitePlaceDeadline: true,
        qualifiedReviewedSequenceComplete: false,
      },
      readinessChecks: { sourceVerified: true, spendCheckPassed: true, cancellationCheckPassed: true },
      operationKey: key("cmt_no_form"),
    });
    expect(resNoForm.outcome).toBe("applied");
    if (resNoForm.outcome === "applied") {
      expect(resNoForm.fundsProtected).toBe(true);
      expect(resNoForm.procurementTaskCreated).toBe(false);
      expect(resNoForm.blockReason).toBe("missing_salam_formation");
      expect(resNoForm.automatedSpendExecuted).toBe(false);
    }
    expect(await getProcurementTaskByInstruction(db, noForm.instructionId)).toBeNull();
    expect((await getPaymentInstruction(db, noForm.instructionId))?.salam_formed).toBe(0);

    // 2. Partial verified funds (70 of 100) -> funds protected in ledger, NO procurement task.
    const partial = await issueAndReconcile("ORD_PARTIAL_70", 100_00, 70_00, "ALIF-TXN-PART-70");
    const resPartial = await commitMatchedReceipt(db, owner, {
      bankTxId: partial.txId,
      contractKind: "salam",
      evidenceRef: ev,
      effectiveAt: RECEIVED_ON_TIME,
      itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
      salamFormation: {
        fungibleSpecifiedGoods: true,
        notSpecificIdentifiedSupplierItem: true,
        fixedTotalAndDefinitePlaceDeadline: true,
        qualifiedReviewedSequenceComplete: true,
      },
      operationKey: key("cmt_partial"),
    });
    expect(resPartial.outcome).toBe("applied");
    if (resPartial.outcome === "applied") {
      expect(resPartial.fundsProtected).toBe(true);
      expect(resPartial.procurementTaskCreated).toBe(false);
      expect(resPartial.blockReason).toBe("insufficient_funds_shortfall");
    }

    // 3. Unverified installment / customer-owned listing blocks item eligibility -> NO procurement task.
    const blockedItem = await issueAndReconcile("ORD_BLOCKED_ITEM", 120_00, 120_00, "ALIF-TXN-BLK-120");
    const resBlocked = await commitMatchedReceipt(db, owner, {
      bankTxId: blockedItem.txId,
      contractKind: "custom_agency",
      evidenceRef: ev,
      effectiveAt: RECEIVED_ON_TIME,
      itemEligibility: {
        halalAndPermitted: true,
        noRibaDeceptionOrPaidChance: true,
        unverifiedInstallmentOrCustomerOwned: true,
      },
      customAuthority: {
        disclosedPurchasingAgency: true,
        principalOwnedGoods: true,
        agreedFeeAndAuthorizedScope: true,
        noHiddenSpreadOrSubstitution: true,
      },
      operationKey: key("cmt_blocked_item"),
    });
    expect(resBlocked.outcome).toBe("applied");
    if (resBlocked.outcome === "applied") {
      expect(resBlocked.fundsProtected).toBe(true);
      expect(resBlocked.procurementTaskCreated).toBe(false);
      expect(resBlocked.blockReason).toBe("item_halal_or_eligibility_blocked");
    }
  }, 15_000);

  it("handles Custom agency excess refund ledger entry and keeps task prepared_pending_checks when source/spend checks are incomplete", async () => {
    await seedCapacityAndMethod();
    const ev = await seedEvidence("bank_slip_cust");
    const { instructionId, txId } = await issueAndReconcile(
      "ORD_CUSTOM_110",
      100_00,
      110_00,
      "ALIF-TXN-CUSTOM-110",
    );

    const res = await commitMatchedReceipt(db, owner, {
      bankTxId: txId,
      contractKind: "custom_agency",
      evidenceRef: ev,
      effectiveAt: RECEIVED_ON_TIME,
      itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
      customAuthority: {
        disclosedPurchasingAgency: true,
        principalOwnedGoods: true,
        agreedFeeAndAuthorizedScope: true,
        noHiddenSpreadOrSubstitution: true,
      },
      // Source not yet verified -> task is prepared_pending_checks (NOT ready_to_purchase).
      readinessChecks: { sourceVerified: false, spendCheckPassed: true, cancellationCheckPassed: true },
      operationKey: key("cmt_custom_110"),
    });
    expect(res.outcome).toBe("applied");
    if (res.outcome !== "applied") return;
    expect(res.ledgerExcessEntryId).toBeTruthy();
    expect(res.procurementTaskCreated).toBe(true);
    expect(res.procurementTaskStatus).toBe("prepared_pending_checks");

    // Verify 3 ledger rows: cash (110), agency_principal_liability (100), refund_liability (10).
    const rows = await db
      .prepare("SELECT category, signed_amount_minor FROM ledger_entries WHERE source_ref = ? ORDER BY category")
      .bind(txId)
      .all<{ category: string; signed_amount_minor: number }>();
    expect(rows.results).toEqual([
      { category: "agency_principal_liability", signed_amount_minor: 100_00 },
      { category: "cash", signed_amount_minor: 110_00 },
      { category: "refund_liability", signed_amount_minor: 10_00 },
    ]);

    const commitRow = await getReceiptCommitByTxId(db, txId);
    expect(commitRow?.automated_spend_executed).toBe(0);
    const task = await getProcurementTaskByInstruction(db, instructionId);
    expect(task?.status).toBe("prepared_pending_checks");
  }, 15_000);
});

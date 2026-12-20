// Step 12.4. A06.3 Protected refund destination versions, 12.2/12.3 entitlement payouts,
// approval != payout, changed destination review guard, duplicate transfer evidence guard,
// unknown transfer reconciliation, and automatic deletion workflow notification tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { registerAccountObligation, requestAccountDeletion } from "../src/account";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { resolveOrCreateLocalOwner } from "../src/auth/exchange";
import type { Principal } from "../src/auth/policy";
import { reconcileAgencySettlement } from "../src/cases/agency";
import { computeSalamRescission } from "../src/cases/salam";
import {
  approveRefundIntent,
  confirmManualTransfer,
  initiateManualTransfer,
  markTransferFailed,
  markTransferUnknown,
  registerRefundDestination,
  reviewRefundDestination,
} from "../src/refunds";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let customer: Principal;
let customerId: string;

const T0 = new Date("2026-12-19T10:00:00.000Z");

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);

  const seeded = await resolveOrCreateLocalOwner(
    db,
    {
      issuerSub: "sub_refund_cust_1",
      verifiedTelegramSub: null,
      revocationEpoch: 1,
      accountStatus: "active",
      activeShopCustomerId: null,
      explicitSwitchConfirmed: false,
      acknowledgementsAccepted: true,
      termsVersion: "2026-12-17",
      privacyVersion: "2026-12-17",
    },
    T0,
  );
  if (seeded.customerId === null) throw new Error("failed to seed customer");
  customerId = seeded.customerId;

  const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  const custCred = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600 });
  const o = await resolveCredential(db, ownerCred.token);
  const c = await resolveCredential(db, custCred.token);
  if (!o || !c) throw new Error("failed to resolve credentials");
  owner = o;
  customer = c;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("Step 12.4 — A06.3 Refund payout execution & destination versioning", () => {
  it("enforces approval != payout, requires review on changed destination, blocks duplicate evidence, and notifies deletion workflow when obligations end", async () => {
    const caseId = "cs_salam_refund_01";

    // Register pending refund obligation + customer deletion request (stays pending_obligations)
    await registerAccountObligation(db, { customerId, kind: "pending_refund", refId: caseId }, T0);
    const delReq = await requestAccountDeletion(db, { customerId }, T0);
    expect(delReq.ok).toBe(true);
    if (delReq.ok) expect(delReq.status).toBe("pending_obligations");

    // 1. Customer registers destination v1 (rejects secrets like CVV/PIN)
    const badSecret = await registerRefundDestination(db, customer, {
      key: "k_rf_bad_0000000000000001",
      caseId,
      customerId,
      bankName: "Alif Bank",
      recipientName: "Ali",
      accountOrCard: "4111222233334444 CVV 123",
    });
    expect(badSecret).toEqual({ outcome: "invalid", reason: "forbidden_secret_in_destination" });

    const dst1 = await registerRefundDestination(db, customer, {
      key: "k_rf_dst1_000000000000002",
      caseId,
      customerId,
      bankName: "Alif Bank",
      recipientName: "Ali",
      accountOrCard: "4111222233334444",
    });
    expect(dst1.outcome).toBe("applied");
    if (dst1.outcome !== "applied") return;
    expect(dst1.destination.version).toBe(1);
    expect(dst1.destination.review_status).toBe("pending_review");
    expect(dst1.destination.masked_destination).toBe("************4444");

    // Compute Salam 12.2 entitlement: 10000 capital - 3000 prior = 7000 remaining
    const salam = computeSalamRescission({
      scope: "full",
      rescissionStatus: "approved",
      originalCapitalMinor: 10000,
      priorRefundsMinor: 3000,
      currency: "TJS",
    });
    if (salam.outcome !== "ok") throw new Error("unexpected");

    // Unreviewed destination blocks approval
    const blockedApprove = await approveRefundIntent(db, owner, {
      key: "k_rf_app_blk_000000000003",
      caseId,
      customerId,
      destinationVersion: 1,
      entitlement: salam.entitlement,
    });
    expect(blockedApprove).toEqual({ outcome: "blocked", reason: "destination_review_required" });

    // Owner approves destination v1
    const rev1 = await reviewRefundDestination(db, owner, {
      key: "k_rf_rev1_000000000000004",
      destinationId: dst1.destination.id,
      expectedRevision: dst1.destination.revision,
      decision: "approved",
      reviewedAt: "2026-12-19T10:05:00.000Z",
    });
    expect(rev1.outcome).toBe("applied");

    // Owner approves refund intent -> approved_pending (Approval is NOT payout!)
    const approved = await approveRefundIntent(db, owner, {
      key: "k_rf_app1_000000000000005",
      caseId,
      customerId,
      destinationVersion: 1,
      entitlement: salam.entitlement,
    });
    expect(approved.outcome).toBe("applied");
    if (approved.outcome !== "applied") return;
    expect(approved.paid).toBe(false);
    expect(approved.intent.status).toBe("approved_pending");
    expect(approved.intent.amount_minor).toBe(7000);

    // Direct confirm without initiating transfer is blocked
    const directConfirm = await confirmManualTransfer(db, owner, {
      key: "k_rf_dir_0000000000000006",
      intentId: approved.intent.id,
      expectedRevision: approved.intent.revision,
      transferEvidenceRef: "bank-tx-001",
      occurredAt: "2026-12-19T10:10:00.000Z",
    });
    expect(directConfirm).toEqual({ outcome: "blocked", reason: "transfer_must_be_initiated_first" });
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ?").bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(0);

    // Customer changes destination -> v2 enters pending_review; initiating transfer with v1 is BLOCKED
    const dst2 = await registerRefundDestination(db, customer, {
      key: "k_rf_dst2_000000000000007",
      caseId,
      customerId,
      bankName: "DCity",
      recipientName: "Ali",
      accountOrCard: "5200111122229999",
    });
    expect(dst2.outcome).toBe("applied");
    if (dst2.outcome !== "applied") return;
    expect(dst2.destination.version).toBe(2);

    const blockedInit = await initiateManualTransfer(db, owner, {
      key: "k_rf_init_blk_00000000008",
      intentId: approved.intent.id,
      expectedRevision: approved.intent.revision,
      destinationVersion: 1,
    });
    expect(blockedInit).toEqual({ outcome: "blocked", reason: "destination_changed_review_required" });

    // Owner reviews and approves destination v2 -> transfer can now proceed
    const rev2 = await reviewRefundDestination(db, owner, {
      key: "k_rf_rev2_000000000000009",
      destinationId: dst2.destination.id,
      expectedRevision: dst2.destination.revision,
      decision: "approved",
      reviewedAt: "2026-12-19T10:15:00.000Z",
    });
    expect(rev2.outcome).toBe("applied");

    const initiated = await initiateManualTransfer(db, owner, {
      key: "k_rf_init2_00000000000010",
      intentId: approved.intent.id,
      expectedRevision: approved.intent.revision,
      destinationVersion: 2,
    });
    expect(initiated.outcome).toBe("applied");
    if (initiated.outcome !== "applied") return;
    expect(initiated.intent.status).toBe("transfer_in_progress");

    // Confirm manual transfer with evidence + obligationsEnded=true -> notifies deletion workflow
    const confirmed = await confirmManualTransfer(db, owner, {
      key: "k_rf_conf_000000000000011",
      intentId: initiated.intent.id,
      expectedRevision: initiated.intent.revision,
      transferEvidenceRef: "bank-tx-unique-7000",
      occurredAt: "2026-12-19T10:20:00.000Z",
      obligationsEnded: true,
    });
    expect(confirmed.outcome).toBe("applied");
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ? AND json_extract(payload, '$.kind') = 'refund_completed'").bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(1);
    if (confirmed.outcome !== "applied") return;
    expect(confirmed.intent.status).toBe("verified_refund");
    expect(confirmed.deletionNotification?.resolved).toBe(true);
    expect(confirmed.deletionNotification?.autoCompletedDeletion).toBe(true);

    // Duplicate transfer evidence posts ONCE
    const dup = await confirmManualTransfer(db, owner, {
      key: "k_rf_dup_0000000000000012",
      intentId: confirmed.intent.id,
      expectedRevision: confirmed.intent.revision,
      transferEvidenceRef: "bank-tx-unique-7000",
      occurredAt: "2026-12-19T10:25:00.000Z",
    });
    expect(dup).toEqual({ outcome: "duplicate_evidence", existingIntentId: confirmed.intent.id });
  });

  it("pays undisputed Custom agency 12.3 amounts independently and reconciles unknown transfer effects", async () => {
    const caseId = "cs_agency_refund_02";
    const dst = await registerRefundDestination(db, customer, {
      key: "k_ag_dst_0000000000000001",
      caseId,
      customerId,
      bankName: "Eskhata",
      recipientName: "Ali",
      accountOrCard: "4000111122227777",
    });
    if (dst.outcome !== "applied") throw new Error("unexpected");
    await reviewRefundDestination(db, owner, {
      key: "k_ag_rev_0000000000000002",
      destinationId: dst.destination.id,
      expectedRevision: dst.destination.revision,
      decision: "approved",
      reviewedAt: "2026-12-19T11:00:00.000Z",
    });

    const agency = reconcileAgencySettlement({
      entrustedPrincipalMinor: 10000,
      authorizedExpensesMinor: 4000,
      agreedFeeMinor: 500,
      successfulPurchaseVerified: true,
      priorRefundsMinor: 0,
      uncertainPurchaseMinor: 2000, // held separately, does not block undisputed 3500
      currency: "TJS",
    });
    if (agency.outcome !== "ok") throw new Error("unexpected");

    const approved = await approveRefundIntent(db, owner, {
      key: "k_ag_app_0000000000000003",
      caseId,
      customerId,
      destinationVersion: 1,
      entitlement: agency.entitlement,
    });
    expect(approved.outcome).toBe("applied");
    if (approved.outcome !== "applied") return;
    expect(approved.intent.amount_minor).toBe(3500);
    expect(approved.intent.disputed_held_minor).toBe(2000);

    const init1 = await initiateManualTransfer(db, owner, {
      key: "k_ag_init_000000000000004",
      intentId: approved.intent.id,
      expectedRevision: approved.intent.revision,
      destinationVersion: 1,
    });
    if (init1.outcome !== "applied") throw new Error("unexpected");

    // Ambiguous bank response -> unknown_reconciling blocks blind retry
    const unk = await markTransferUnknown(db, owner, {
      key: "k_ag_unk_0000000000000005",
      intentId: init1.intent.id,
      expectedRevision: init1.intent.revision,
    });
    expect(unk.outcome).toBe("applied");
    if (unk.outcome !== "applied") return;
    expect(unk.intent.status).toBe("unknown_reconciling");

    const blindRetry = await initiateManualTransfer(db, owner, {
      key: "k_ag_rtry_000000000000006",
      intentId: unk.intent.id,
      expectedRevision: unk.intent.revision,
      destinationVersion: 1,
    });
    expect(blindRetry).toEqual({ outcome: "blocked", reason: "reconcile_unknown_transfer_first" });

    // Verified failure -> allows safe retry
    const failed = await markTransferFailed(db, owner, {
      key: "k_ag_fail_000000000000007",
      intentId: unk.intent.id,
      expectedRevision: unk.intent.revision,
    });
    expect(failed.outcome).toBe("applied");
    if (failed.outcome !== "applied") return;
    expect(failed.intent.status).toBe("failed");

    const retry = await initiateManualTransfer(db, owner, {
      key: "k_ag_init2_00000000000008",
      intentId: failed.intent.id,
      expectedRevision: failed.intent.revision,
      destinationVersion: 1,
    });
    expect(retry.outcome).toBe("applied");
    if (retry.outcome !== "applied") return;
    expect(retry.intent.attempt_count).toBe(2);
  });
});

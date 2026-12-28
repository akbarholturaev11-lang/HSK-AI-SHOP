// Step 11.1. A03.3 exact source comparison/revalidation, owner-only manual
// purchase, timeout-unknown guard, cancellation race, and agency fee / unused
// principal reconciliation tests (PLAN S09.01a, S09.02a, S01.04, S07.03a).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { computeAvailableCapacity, updateFinanceSettings } from "../src/finance/capacity";
import { postLedgerEntry } from "../src/finance/ledger";
import { commitMatchedReceipt } from "../src/payments/commit";
import { createReceivingMethod, issuePaymentInstruction } from "../src/payments/instructions";
import { reconcileActualBankReceipt } from "../src/payments/reconcile";
import { assignLocalityCoverage, createCarrierService, createLocality } from "../src/carriers";
import { stagePendingNotificationBinding, verifyAndSwitchNotificationDestination } from "../src/notifications/channels";
import { acceptQuoteVersion, issueQuoteVersion } from "../src/quotes";
import { submitCustomInquiry } from "../src/inquiry/submit";
import {
  cancelBeforePurchase,
  confirmActualPurchase,
  getProcurementPurchaseState,
  prepareOrRevalidateSource,
  recordPurchaseTimeoutUnknown,
  startOwnerPurchase,
} from "../src/procurement";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let ownerToken: string;
let seq = 0;
let poolRev = 1;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

const NOW_ISO = "2026-12-19T10:00:00.000Z";
const DEADLINE_ISO = "2027-01-05T18:00:00.000Z";
const EXPIRES_ISO = "2026-12-19T14:00:00.000Z";
const RECEIVED_ISO = "2026-12-19T11:30:00.000Z";
const PURCHASED_ISO = "2026-12-19T12:15:00.000Z";

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "a".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

// These tests begin *after* separate procurement release approval. Build an
// ordinary review-only C07 with a synthetic verified bank receipt; arrange
// the already-reviewed task in test D1 only. Production does not promote it.
async function seedReviewedCustomTask(tag: string, amountMinor: number): Promise<string> {
  const customerId = `synthetic_${tag}`;
  const now = new Date();
  const stamp = now.toISOString();
  const termsEvidence = "ev_custom_terms_fixture";
  const bankEvidence = "ev_custom_bank_fixture";
  for (const [id, kind] of [[termsEvidence, "supplier_document"], [bankEvidence, "payment_receipt"]]) {
    await db.prepare(`INSERT INTO evidence_objects
      (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,?,'owner',?,'image/png',10,?,?,'test_setup')`)
      .bind(id, kind, owner.ref, "c".repeat(64), `evidence/${id}`).run();
  }
  await db.prepare(`INSERT INTO customers (id,status,terms_version,privacy_version,acknowledged_at)
    VALUES (?,'active','fixture','fixture',?)`).bind(customerId, stamp).run();
  const staged = await stagePendingNotificationBinding(db, {
    customerId, channel: "telegram", destinationKey: "fixture-procurement", evidenceRef: "fixture-chat", evidenceProof: "synthetic-evidence",
  }, now);
  if (!staged.staged) throw new Error(staged.errorCode);
  const binding = await verifyAndSwitchNotificationDestination(db, {
    customerId, pendingBindingId: staged.bindingId, expectedRevision: 0,
    verificationEvidenceRef: "fixture-chat-confirmed", verificationProof: "synthetic-confirmation",
  }, now);
  if (!binding.switched) throw new Error(binding.errorCode);
  const order = await submitCustomInquiry(db, {
    customerId, intentKey: key("custom_order"), originHost: "browser",
    description: "Synthetic downstream procurement fixture", expectedNotificationRevision: binding.bindingRevision,
  }, now);
  if (!order.ok) throw new Error(order.errorCode);
  const { id: orderId, orderRef } = order.order;

  const carrier = await createCarrierService(db, owner, {
    key: key("carrier"), providerCode: "fixture_carrier", providerName: "Fixture Carrier",
    serviceMode: "ordinary", priority: 100, status: "active", billingBasis: "flat_parcel", tariffRateMinor: 100,
    tariffCurrency: "TJS", etaMinDays: 2, etaMaxDays: 4, pickupWarehouseAddress: "Fixture hub",
    pickupContact: "Fixture only", evidenceRef: termsEvidence,
  });
  const locality = await createLocality(db, owner, {
    key: key("locality"), code: "fixture_locality", nameTj: "Маҳаллӣ", nameRu: "Место", regionType: "city",
  });
  if (carrier.outcome !== "applied" || locality.outcome !== "applied") throw new Error("fixture route absent");
  const coverage = await assignLocalityCoverage(db, owner, {
    key: key("coverage"), carrierServiceId: carrier.id, localityId: locality.id,
    pickupPointName: "Fixture hub", pickupPointAddress: "Fixture address",
  });
  if (coverage.outcome !== "applied") throw new Error(coverage.outcome);
  const quote = await issueQuoteVersion(db, {
    orderId, actorType: "owner", actorId: owner.ref, sourceEvidenceRef: termsEvidence, sourceUnitCostMinor: 6900,
    sourceCurrency: "TJS", halalEligible: true, shippingEstimateTjsMinor: 100, serviceFeeTjsMinor: 3000,
    quotedTotalTjsMinor: amountMinor, costVerified: true, operationKey: key("quote"), now,
  });
  if (!quote.ok) throw new Error(quote.outcome);
  expect((await acceptQuoteVersion(db, { orderId, quoteId: quote.quote.id, customerId, operationKey: key("accept"), now })).outcome)
    .toBe("accepted");

  const projected = await app.request("/api/v1/owner/custom-commerce/quotes", {
    headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}` },
  }, testEnvBindings({ SHOP_DB: db }));
  expect(projected.status).toBe(200);
  const rawQuote = await projected.text();
  expect(rawQuote).not.toContain(termsEvidence);
  expect(JSON.parse(rawQuote)).toMatchObject({ items: [{
    order_ref: orderRef, quote_status: "accepted", quote_revision: 1, currency: "TJS",
    total_minor: amountMinor, source_unit_cost_minor: 6900, source_currency: "TJS",
    shipping_estimate_tjs_minor: 100, service_fee_tjs_minor: 3000,
  }] });
  const issued = await issuePaymentInstruction(db, owner, {
    key: key("actual_c07"), screenCode: "C07", orderRef, expectedPoolRevision: (await computeAvailableCapacity(db)).pool_revision,
    consentAccepted: true, eligible: true, exactAmountTjsMinor: amountMinor, destinationLocalityId: locality.id,
    deliveryDeadlineAt: new Date(+now + 5 * 86400000).toISOString(), hasActiveNotificationChannel: true,
    totalExposureTjsMinor: amountMinor - 3000, expiresAt: quote.quote.expiresAt,
    customAgreement: { quoteId: quote.quote.id, carrierId: carrier.id, carrierVersion: carrier.version, termsEvidenceRef: termsEvidence },
  });
  if (issued.outcome !== "issued") throw new Error(`expected synthetic C07 instruction: ${issued.outcome}`);
  const receivedAt = new Date().toISOString();
  const rec = await reconcileActualBankReceipt(db, owner, {
    instructionId: issued.instruction.id, bankReference: `FIXTURE-${orderRef}`, currency: "TJS", amountMinor, receivedAt,
    customBankProof: { evidenceRef: bankEvidence, orderRef, receivingMethodId: issued.instruction.receiving_method_id,
      receivingMethodVersion: issued.instruction.receiving_method_version },
    operationKey: key("match_actual"),
  });
  if (rec.outcome !== "applied") throw new Error(rec.outcome);
  const commitment = await commitMatchedReceipt(db, owner, {
    bankTxId: rec.txId, contractKind: "custom_agency", evidenceRef: bankEvidence, effectiveAt: receivedAt,
    itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
    customAuthority: { disclosedPurchasingAgency: true, principalOwnedGoods: true,
      agreedFeeAndAuthorizedScope: true, noHiddenSpreadOrSubstitution: true },
    readinessChecks: { sourceVerified: true, spendCheckPassed: true, cancellationCheckPassed: true },
    operationKey: key("commit_actual"),
  });
  if (commitment.outcome !== "applied" || !commitment.procurementTaskId) throw new Error(commitment.outcome);
  expect(commitment.procurementTaskStatus).toBe("prepared_pending_checks");
  await db.prepare("UPDATE procurement_preparation_tasks SET status = 'ready_to_purchase' WHERE id = ?")
    .bind(commitment.procurementTaskId).run();
  return commitment.procurementTaskId;
}

async function seedReadyTask(orderRef: string, amountMinor: number, contractKind: "salam" | "custom_agency"): Promise<string> {
  if (contractKind === "custom_agency") return seedReviewedCustomTask(orderRef, amountMinor);
  const ev = await seedEvidence(`ev_${orderRef}`);
  const issued = await issuePaymentInstruction(db, owner, {
    key: key(`iss_${orderRef}`),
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
  expect(issued.outcome).toBe("issued");
  if (issued.outcome !== "issued") throw new Error("expected issued");
  poolRev = issued.poolRevision;

  const rec = await reconcileActualBankReceipt(db, owner, {
    instructionId: issued.instruction.id,
    bankReference: `ALIF-${orderRef}`,
    currency: "TJS",
    amountMinor,
    receivedAt: RECEIVED_ISO,
    operationKey: key(`rec_${orderRef}`),
  });
  expect(rec.outcome).toBe("applied");
  if (rec.outcome !== "applied") throw new Error("expected reconciled");

  const cmt = await commitMatchedReceipt(db, owner, {
    bankTxId: rec.txId,
    contractKind,
    evidenceRef: ev,
    effectiveAt: RECEIVED_ISO,
    itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
    salamFormation: {
      fungibleSpecifiedGoods: true, notSpecificIdentifiedSupplierItem: true,
      fixedTotalAndDefinitePlaceDeadline: true, qualifiedReviewedSequenceComplete: true,
    },
    readinessChecks: { sourceVerified: true, spendCheckPassed: true, cancellationCheckPassed: true },
    operationKey: key(`cmt_${orderRef}`),
  });
  expect(cmt.outcome).toBe("applied");
  if (cmt.outcome !== "applied" || !cmt.procurementTaskId) throw new Error("expected ready task");
  return cmt.procurementTaskId;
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
  ownerToken = ownerCred.token;
  const o = await resolveCredential(db, ownerCred.token);
  const a = await resolveCredential(db, agentCred.token);
  if (!o || !a) throw new Error("failed to resolve credentials");
  owner = o;
  agent = a;

  const evCap = await seedEvidence("cap_proc");
  await postLedgerEntry(db, owner, {
    key: key("cash"),
    direction: "shared_unallocated",
    sourceKind: "bank_receipt",
    sourceRef: "bank_seed_proc",
    category: "cash",
    signedAmountMinor: 5000_00,
    currency: "TJS",
    isCashMovement: true,
    effectiveAt: NOW_ISO,
    evidenceRef: evCap,
  });
  await updateFinanceSettings(db, owner, {
    key: key("fin"),
    expectedVersion: 0,
    budgetTjsMinor: 5000_00,
    protectedReserveTjsMinor: 500_00,
    minMarginBps: 2000,
    targetMarginBps: 3000,
    effectiveAt: NOW_ISO,
  });
  await createReceivingMethod(db, owner, {
    key: key("rm"),
    bankName: "Alif Bank",
    recipientName: "Akbarshoh Kholturaev",
    accountOrCard: "20202972000000012345",
    active: true,
    verified: true,
  });
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 11.1 A03.3 source comparison, owner-only manual purchase, timeout guard & agency fee reconciliation", () => {
  it("allows agent to prepare exact source without extra loops, blocks agent spend or silent substitution, and computes 30 fee + 10 unused principal on 100/30/70/60", async () => {
    const taskId = await seedReadyTask("ORD_CUSTOM_100", 100_00, "custom_agency");
    const evSrc = await seedEvidence("src_1688");
    const evSlip = await seedEvidence("slip_1688");

    const badSub = await prepareOrRevalidateSource(db, agent, {
      taskId,
      supplierPlatform: "1688",
      sourceUrl: "supplier://1688/offer/111",
      authorizedVariantSpec: "HSK3 Workbook 2026 Ed",
      exactVariantSpec: "HSK2 Workbook Old Ed",
      quantity: 1,
      unitCostMinor: 60_00,
      currency: "TJS",
      evidenceRef: evSrc,
      operationKey: key("bad_sub"),
    });
    expect(badSub.outcome).toBe("substitution_blocked");

    const goodSrc = await prepareOrRevalidateSource(db, agent, {
      taskId,
      supplierPlatform: "1688",
      sourceUrl: "supplier://1688/offer/222",
      authorizedVariantSpec: "HSK3 Workbook 2026 Ed",
      exactVariantSpec: "HSK3 Workbook 2026 Ed",
      quantity: 1,
      unitCostMinor: 60_00,
      currency: "TJS",
      isPrimary: true,
      evidenceRef: evSrc,
      operationKey: key("good_src"),
    });
    expect(goodSrc.outcome).toBe("applied");
    if (goodSrc.outcome !== "applied") return;

    const agentBuy = await startOwnerPurchase(db, agent, {
      taskId,
      sourceId: goodSrc.sourceId,
      approvedCeilingMinor: 70_00,
      approvedCurrency: "TJS",
      cargoInstructions: "Ship to Yiwu warehouse #2, code HSK-100",
      totalCustomerPaidMinor: 100_00,
      agreedFeeMinor: 30_00,
      authorizedPrincipalMinor: 70_00,
      operationKey: key("agent_buy"),
    });
    expect(agentBuy.outcome).toBe("forbidden");

    const started = await startOwnerPurchase(db, owner, {
      taskId,
      sourceId: goodSrc.sourceId,
      approvedCeilingMinor: 70_00,
      approvedCurrency: "TJS",
      cargoInstructions: "Ship to Yiwu warehouse #2, code HSK-100",
      totalCustomerPaidMinor: 100_00,
      agreedFeeMinor: 30_00,
      authorizedPrincipalMinor: 70_00,
      operationKey: key("owner_buy"),
    });
    expect(started.outcome).toBe("applied");
    if (started.outcome !== "applied") return;

    const confirmed = await confirmActualPurchase(db, owner, {
      attemptId: started.attemptId,
      expectedRevision: started.revision,
      externalOrderId: "1688-ORD-998877",
      actualCostMinor: 60_00,
      actualCurrency: "TJS",
      actualQuantity: 1,
      purchasedAt: PURCHASED_ISO,
      evidenceRef: evSlip,
      operationKey: key("confirm_buy"),
    });
    expect(confirmed.outcome).toBe("applied");
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ? AND json_extract(payload, '$.kind') = 'purchased'").bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(1);
    if (confirmed.outcome !== "applied") return;
    expect(confirmed.feeEarnedMinor).toBe(30_00);
    expect(confirmed.unusedPrincipalOwedMinor).toBe(10_00);
    expect(confirmed.externalOrderId).toBe("1688-ORD-998877");
  }, 15_000);

  it("keeps a timed-out purchase in outcome_unknown blocking any second buy, and reconciles cleanly when late confirmation arrives", async () => {
    const taskId = await seedReadyTask("ORD_TIMEOUT_SALAM", 150_00, "salam");
    const evSrc = await seedEvidence("src_tb");
    const evSlip = await seedEvidence("slip_tb");

    const src = await prepareOrRevalidateSource(db, owner, {
      taskId,
      supplierPlatform: "taobao",
      sourceUrl: "supplier://taobao/item/555",
      authorizedVariantSpec: "USB-C Cable 2m Black",
      exactVariantSpec: "USB-C Cable 2m Black",
      quantity: 2,
      unitCostMinor: 40_00,
      currency: "CNY",
      isPrimary: true,
      evidenceRef: evSrc,
      operationKey: key("tb_src"),
    });
    expect(src.outcome).toBe("applied");
    if (src.outcome !== "applied") return;

    const buyFrom = async () => ((await (await app.request("/api/v1/owner/custom-commerce/purchases", { headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}` } },
      testEnvBindings({ SHOP_DB: db }))).json()) as { items: { source_url: string | null }[] }).items[0]?.source_url;
    expect(await buyFrom()).toMatch(/^supplier:\/\//);
    const started = await startOwnerPurchase(db, owner, {
      taskId,
      sourceId: src.sourceId,
      approvedCeilingMinor: 80_00,
      approvedCurrency: "CNY",
      cargoInstructions: "Yiwu cargo bay A",
      operationKey: key("tb_start"),
    });
    expect(started.outcome).toBe("applied");
    if (started.outcome !== "applied") return;

    const unk = await recordPurchaseTimeoutUnknown(db, owner, {
      attemptId: started.attemptId,
      expectedRevision: started.revision,
      operationKey: key("tb_unk"),
    });
    expect(unk.outcome).toBe("applied");
    if (unk.outcome !== "applied") return;

    const path = "/api/v1/owner/custom-commerce/purchases";
    const env = testEnvBindings({ SHOP_DB: db });
    expect((await app.request(path, {}, env)).status).toBe(401);
    const read = await app.request(path, { headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}` } }, env);
    expect(read.status).toBe(200);
    const raw = await read.text();
    expect(raw).not.toContain("supplier://");
    expect(raw).not.toContain("Yiwu cargo bay");
    expect(raw).not.toContain(evSrc);
    expect(JSON.parse(raw)).toMatchObject({ items: [{
      order_ref: "ORD_TIMEOUT_SALAM", task_status: "ready_to_purchase", supplier_platform: "taobao", quantity: 2,
      attempt_status: "outcome_unknown", approved_ceiling_minor: 8000, approved_currency: "CNY",
      actual_cost_minor: null, purchased_at: null,
    }] });
    const exactHeader={headers:{Cookie:`${OWNER_COOKIE}=${ownerToken}`}};
    expect(await (await app.request(path+"?record=ORD_TIMEOUT_SALAM",exactHeader,env)).json()).toEqual(JSON.parse(raw));
    expect(await (await app.request(path+"?record=ORD_OTHER",exactHeader,env)).json()).toEqual({items:[]});
    expect((await app.request(path+"?record=ORD_OTHER&record=ORD_TIMEOUT_SALAM",exactHeader,env)).status).toBe(400);
    const secondBuy = await startOwnerPurchase(db, owner, {
      taskId,
      sourceId: src.sourceId,
      approvedCeilingMinor: 80_00,
      approvedCurrency: "CNY",
      cargoInstructions: "Yiwu cargo bay A",
      operationKey: key("tb_second_try"),
    });
    expect(secondBuy).toEqual({
      outcome: "blocked_unknown_outcome",
      existingAttemptId: started.attemptId,
    });

    const lateOk = await confirmActualPurchase(db, owner, {
      attemptId: started.attemptId,
      expectedRevision: unk.revision,
      externalOrderId: "TB-LATE-443322",
      actualCostMinor: 85_00,
      actualCurrency: "CNY",
      actualQuantity: 2,
      purchasedAt: PURCHASED_ISO,
      evidenceRef: evSlip,
      operationKey: key("tb_late_ok"),
    });
    expect(lateOk.outcome).toBe("applied");
    if (lateOk.outcome === "applied") {
      expect(lateOk.priceDiscrepancyMinor).toBe(5_00);
    }
  }, 15_000);

  it("resolves a concurrent cancellation vs purchase confirmation race cleanly and returns all 100 TJS with 0 fee if cancelled before purchase", async () => {
    const taskId = await seedReadyTask("ORD_RACE_CANCEL", 100_00, "custom_agency");
    const evSrc = await seedEvidence("src_pdd");
    const evSlip = await seedEvidence("slip_pdd");

    const src = await prepareOrRevalidateSource(db, owner, {
      taskId,
      supplierPlatform: "pinduoduo",
      sourceUrl: "supplier://pdd/goods/777",
      authorizedVariantSpec: "Desk Lamp White",
      exactVariantSpec: "Desk Lamp White",
      quantity: 1,
      unitCostMinor: 70_00,
      currency: "TJS",
      isPrimary: true,
      evidenceRef: evSrc,
      operationKey: key("pdd_src"),
    });
    expect(src.outcome).toBe("applied");
    if (src.outcome !== "applied") return;

    const started = await startOwnerPurchase(db, owner, {
      taskId,
      sourceId: src.sourceId,
      approvedCeilingMinor: 70_00,
      approvedCurrency: "TJS",
      cargoInstructions: "Urumqi hub",
      totalCustomerPaidMinor: 100_00,
      agreedFeeMinor: 30_00,
      authorizedPrincipalMinor: 70_00,
      operationKey: key("pdd_start"),
    });
    expect(started.outcome).toBe("applied");
    if (started.outcome !== "applied") return;

    const [cancelRes, confirmRes] = await Promise.all([
      cancelBeforePurchase(db, owner, {
        attemptId: started.attemptId,
        expectedRevision: started.revision,
        operationKey: key("race_cancel"),
      }),
      confirmActualPurchase(db, owner, {
        attemptId: started.attemptId,
        expectedRevision: started.revision,
        externalOrderId: "PDD-RACE-1",
        actualCostMinor: 65_00,
        actualCurrency: "TJS",
        actualQuantity: 1,
        purchasedAt: PURCHASED_ISO,
        evidenceRef: evSlip,
        operationKey: key("race_confirm"),
      }),
    ]);

    const appliedCount = [cancelRes.outcome, confirmRes.outcome].filter((o) => o === "applied").length;
    expect(appliedCount).toBe(1);

    const state = await getProcurementPurchaseState(db, taskId);
    expect(state.attempts).toHaveLength(1);
    const finalAttempt = state.attempts[0];
    if (finalAttempt?.status === "cancelled_before_purchase") {
      expect(finalAttempt.fee_earned_minor).toBe(0);
      expect(finalAttempt.unused_principal_owed_minor).toBe(100_00);
    } else {
      expect(finalAttempt?.status).toBe("confirmed_purchased");
      expect(finalAttempt?.fee_earned_minor).toBe(30_00);
      expect(finalAttempt?.unused_principal_owed_minor).toBe(5_00);
    }
  }, 15_000);
});

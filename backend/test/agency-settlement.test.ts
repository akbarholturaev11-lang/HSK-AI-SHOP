// Step 12.3. Custom agency settlement reconciliation, custody/title boundaries,
// and per-unit supplier-return Route A cutoff tests (S08.03a, S09.04a).
import { describe, expect, it } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { completeCaseRefund, openReturnCase } from "../src/cases";
import {
  evaluateAgencyRouteACutoff,
  reconcileAgencySettlement,
  reconcileAgencySettlementForCase,
} from "../src/cases/agency";
import { applyMigrations, localD1, seedOperators } from "./helpers";

describe("Step 12.3 — Custom agency settlement & per-unit Route A cutoff", () => {
  it("reconciles authorized expense, earned fee, unused principal, deduplicated supplier recovery, and isolates uncertain purchase", () => {
    const res = reconcileAgencySettlement({
      entrustedPrincipalMinor: 1000,
      authorizedExpensesMinor: 400,
      agreedFeeMinor: 50,
      successfulPurchaseVerified: true,
      priorRefundsMinor: 100,
      currency: "TJS",
      supplierRecoveries: [
        { evidenceRef: "sup-ref-001", amountMinor: 150 },
        { evidenceRef: "sup-ref-001", amountMinor: 150 }, // duplicate evidence ignored
      ],
      uncertainPurchaseMinor: 200,
      hasUnsoldPrincipalGoods: true,
    });

    expect(res.outcome).toBe("ok");
    if (res.outcome !== "ok") return;
    // unusedPrincipal = 1000 - 400 - 50 - 200 = 350
    // supplierRecovery = 150 (counted once)
    // grossUndisputed = 350 + 150 = 500; minus priorRefunds 100 => 400 undisputed due
    expect(res.entitlement.earnedFeeMinor).toBe(50);
    expect(res.entitlement.unusedPrincipalMinor).toBe(350);
    expect(res.entitlement.supplierRecoveryMinor).toBe(150);
    expect(res.entitlement.duplicateRecoveriesIgnored).toBe(1);
    expect(res.entitlement.undisputedRefundDueMinor).toBe(400);
    expect(res.entitlement.pendingReconciliationMinor).toBe(200);
    expect(res.entitlement.principalRetainsTitle).toBe(true);
    expect(res.entitlement.eligibleForShopStock).toBe(false);
    expect(res.entitlement.noInventedRevenue).toBe(true);
    expect(res.entitlement.noArbitraryFullFeeRetention).toBe(true);
  });

  it("denies arbitrary fee retention when successful purchase is not verified", () => {
    const res = reconcileAgencySettlement({
      entrustedPrincipalMinor: 500,
      authorizedExpensesMinor: 0,
      agreedFeeMinor: 50,
      successfulPurchaseVerified: false,
      priorRefundsMinor: 0,
    });

    expect(res.outcome).toBe("ok");
    if (res.outcome !== "ok") return;
    expect(res.entitlement.earnedFeeMinor).toBe(0);
    expect(res.entitlement.unusedPrincipalMinor).toBe(500);
    expect(res.entitlement.undisputedRefundDueMinor).toBe(500);
  });

  it("keeps Route A open on booking alone, closes it per unit at carrier acceptance with no override, and preserves statutory remedies", () => {
    const res = evaluateAgencyRouteACutoff({
      principalAuthorized: true,
      supplierReturnFeasible: true,
      units: [
        { unitId: "u-booked", custodyState: "booked" },
        { unitId: "u-accepted", custodyState: "carrier_accepted" },
        { unitId: "u-arrived", custodyState: "arrived_unreleased" },
        { unitId: "u-pending", custodyState: "booked", pendingReturnOutcomeUnknown: true },
      ],
    });

    expect(res.eligibleUnitIds).toEqual(["u-booked"]);
    expect(res.deniedAcceptedUnitIds).toEqual(["u-accepted", "u-arrived"]);
    expect(res.pendingReconcileUnitIds).toEqual(["u-pending"]);
    expect(res.statutoryRemediesPreserved).toBe(true);
    expect(res.unsoldGoodsBecomeShopStock).toBe(false);

    const booked = res.units.find((u) => u.unitId === "u-booked");
    const accepted = res.units.find((u) => u.unitId === "u-accepted");
    const pending = res.units.find((u) => u.unitId === "u-pending");
    expect(booked?.decision).toBe("eligible_route_a");
    expect(booked?.hideRouteA).toBe(false);
    expect(accepted?.decision).toBe("denied_after_carrier_acceptance");
    expect(accepted?.hideRouteA).toBe(true);
    expect(accepted?.overrideAllowed).toBe(false);
    expect(accepted?.statutoryRemediesPreserved).toBe(true);
    expect(accepted?.eligibleForShopStock).toBe(false);
    expect(pending?.decision).toBe("reconcile_pending_first");
  });

  it("reconciles agency entitlement directly from a D1 return case and blocks Salam cases", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      await seedOperators(db, ["akbarshoh"]);

      const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
      const custCred = await issueCredential(db, { kind: "customer", ref: "cust_ag_01", ttlSeconds: 3600 });
      const owner = await resolveCredential(db, ownerCred.token);
      const customer = await resolveCredential(db, custCred.token);
      if (!owner || !customer) throw new Error("failed to resolve credentials");

      const opened = await openReturnCase(db, customer, {
        key: "k_ag_case_000000000000000001",
        orderRef: "ord-custom-300",
        itemRef: "item-1",
        issueKey: "partial-cancel",
        authorizedCustomerRef: customer.ref,
        contractKind: "custom_agency",
        formed: true,
        purchased: true,
        custodyState: "in_transit",
        reasonCode: "other_lawful_remedy",
        quantity: 2,
        eligibleAmountMinor: 10000,
        currency: "TJS",
        evidenceRef: "ev-ag-1",
      });
      expect(opened.outcome).toBe("applied");
      if (opened.outcome !== "applied") return;

      const partialRefund = await completeCaseRefund(db, owner, {
        key: "k_ag_ref_0000000000000000002",
        caseId: opened.caseView.caseId,
        expectedRevision: opened.caseView.revision,
        amountMinor: 1000,
        transferEvidenceRef: "bank-tx-1000",
        occurredAt: "2026-12-19T13:00:00.000Z",
      });
      expect(partialRefund.outcome).toBe("applied");

      const fromCase = await reconcileAgencySettlementForCase(db, opened.caseView.caseId, {
        authorizedExpensesMinor: 5000,
        agreedFeeMinor: 500,
        successfulPurchaseVerified: true,
        supplierRecoveries: [{ evidenceRef: "sup-tx-9", amountMinor: 1500 }],
      });
      expect(fromCase.outcome).toBe("ok");
      if (fromCase.outcome !== "ok") return;
      // unused = 10000 - 5000 - 500 = 4500; + recovery 1500 = 6000; - prior 1000 = 5000
      expect(fromCase.entitlement.undisputedRefundDueMinor).toBe(5000);
      expect(fromCase.entitlement.eligibleForShopStock).toBe(false);

      const salamCase = await openReturnCase(db, customer, {
        key: "k_sal_case_00000000000000003",
        orderRef: "ord-salam-400",
        itemRef: "item-1",
        issueKey: "delay",
        authorizedCustomerRef: customer.ref,
        contractKind: "salam",
        formed: true,
        purchased: true,
        custodyState: "in_transit",
        reasonCode: "delay_or_non_delivery",
        quantity: 1,
        eligibleAmountMinor: 4000,
        evidenceRef: "ev-sal-1",
      });
      expect(salamCase.outcome).toBe("applied");
      if (salamCase.outcome !== "applied") return;

      const blocked = await reconcileAgencySettlementForCase(db, salamCase.caseView.caseId, {
        authorizedExpensesMinor: 0,
        agreedFeeMinor: 0,
        successfulPurchaseVerified: true,
      });
      expect(blocked).toEqual({ outcome: "blocked", reason: "case_is_not_custom_agency" });
    } finally {
      await mf.dispose();
    }
  });
});

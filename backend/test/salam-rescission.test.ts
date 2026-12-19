// Step 12.2. Approved Salam rescission calculation, agreed-price retention after formation,
// and buyer remedy protection tests (S08.03a, S01.05).
import { describe, expect, it } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { completeCaseRefund, openReturnCase } from "../src/cases";
import {
  computeSalamRescission,
  computeSalamRescissionForCase,
  evaluateSalamBuyerRemedy,
} from "../src/cases/salam";
import { applyMigrations, localD1, seedOperators } from "./helpers";

describe("Step 12.2 — Salam rescission calculation & buyer remedies", () => {
  it("computes full valid rescission: 100 capital with 30 prior refund leaves 70 and never deducts seller costs", () => {
    const res = computeSalamRescission({
      scope: "full",
      rescissionStatus: "approved",
      originalCapitalMinor: 100,
      priorRefundsMinor: 30,
      currency: "TJS",
      disallowedSellerCosts: {
        sellerFreightMinor: 15,
        supplierCostMinor: 40,
        resaleLossMinor: 25,
        lostMarginMinor: 10,
        capitalLockMinor: 5,
      },
      hasPendingSellerResale: true,
      hasUnrelatedDispute: true,
    });

    expect(res.outcome).toBe("ok");
    if (res.outcome !== "ok") return;
    expect(res.entitlement.refundableRemainingMinor).toBe(70);
    expect(res.entitlement.allocatedCapitalMinor).toBe(100);
    expect(res.entitlement.preservedCapitalMinor).toBe(0);
    expect(res.entitlement.disallowedDeductionsIgnoredMinor).toBe(95);
    expect(res.entitlement.agreedPriceRetained).toBe(true);
    expect(res.entitlement.repricingAllowed).toBe(false);
    expect(res.entitlement.deliveryObligationContinues).toBe(false);
    expect(res.entitlement.waitsForResale).toBe(false);
    expect(res.entitlement.blockedByUnrelatedDispute).toBe(false);
    expect(res.entitlement.noAutomaticForfeiture).toBe(true);
  });

  it("computes partial lawful rescission from verified agreed allocation and preserves remaining obligation", () => {
    const missingEvidence = computeSalamRescission({
      scope: "partial",
      rescissionStatus: "approved",
      originalCapitalMinor: 100,
      priorRefundsMinor: 0,
      verifiedAllocatedCapitalMinor: 60,
    });
    expect(missingEvidence).toEqual({
      outcome: "invalid",
      reason: "verified_partial_allocation_required",
    });

    const partial = computeSalamRescission({
      scope: "partial",
      rescissionStatus: "approved",
      originalCapitalMinor: 100,
      priorRefundsMinor: 10,
      verifiedAllocatedCapitalMinor: 60,
      allocationEvidenceRef: "contract-alloc-v1",
      disallowedSellerCosts: { sellerFreightMinor: 12, resaleLossMinor: 8 },
    });
    expect(partial.outcome).toBe("ok");
    if (partial.outcome !== "ok") return;
    expect(partial.entitlement.refundableRemainingMinor).toBe(50);
    expect(partial.entitlement.preservedCapitalMinor).toBe(40);
    expect(partial.entitlement.deliveryObligationContinues).toBe(true);
    expect(partial.entitlement.disallowedDeductionsIgnoredMinor).toBe(20);
  });

  it("keeps delivery obligation unchanged when Salam rescission is not established or declined", () => {
    const res = computeSalamRescission({
      scope: "full",
      rescissionStatus: "not_established",
      originalCapitalMinor: 100,
      priorRefundsMinor: 0,
    });
    expect(res.outcome).toBe("ok");
    if (res.outcome !== "ok") return;
    expect(res.entitlement.refundableRemainingMinor).toBe(0);
    expect(res.entitlement.preservedCapitalMinor).toBe(100);
    expect(res.entitlement.deliveryObligationContinues).toBe(true);
    expect(res.entitlement.agreedPriceRetained).toBe(true);
    expect(res.entitlement.repricingAllowed).toBe(false);
  });

  it("protects buyer remedies on missed deadline, silence, tracking estimate, and supplier price increase", () => {
    const silenceRes = evaluateSalamBuyerRemedy({
      trigger: "missed_agreed_deadline",
      agreedPriceMinor: 10000,
      originalDeadlineIso: "2026-12-20T00:00:00Z",
      buyerChoice: "silence_no_response",
      carrierTrackingEstimateIso: "2026-12-30T00:00:00Z",
    });
    expect(silenceRes.outcome).toBe("ok");
    if (silenceRes.outcome !== "ok") return;
    expect(silenceRes.acceptanceInferred).toBe(false);
    expect(silenceRes.trackingEstimateOverridesDeadline).toBe(false);
    expect(silenceRes.buyerRemedyPreserved).toBe(true);
    expect(silenceRes.rescissionEligible).toBe(true);
    expect(silenceRes.originalDeadlineIso).toBe("2026-12-20T00:00:00Z");
    expect(silenceRes.revisedDeadlineIso).toBeNull();

    const noConsentRevised = evaluateSalamBuyerRemedy({
      trigger: "missed_agreed_deadline",
      agreedPriceMinor: 10000,
      originalDeadlineIso: "2026-12-20T00:00:00Z",
      buyerChoice: "mutually_agreed_revised_deadline",
      buyerExplicitConsent: false,
      revisedDeadlineIso: "2026-12-28T00:00:00Z",
    });
    expect(noConsentRevised).toEqual({
      outcome: "invalid",
      reason: "revised_deadline_requires_explicit_consent",
    });

    const agreedRevised = evaluateSalamBuyerRemedy({
      trigger: "missed_agreed_deadline",
      agreedPriceMinor: 10000,
      originalDeadlineIso: "2026-12-20T00:00:00Z",
      buyerChoice: "mutually_agreed_revised_deadline",
      buyerExplicitConsent: true,
      revisedDeadlineIso: "2026-12-28T00:00:00Z",
    });
    expect(agreedRevised.outcome).toBe("ok");
    if (agreedRevised.outcome !== "ok") return;
    expect(agreedRevised.originalDeadlineIso).toBe("2026-12-20T00:00:00Z");
    expect(agreedRevised.revisedDeadlineIso).toBe("2026-12-28T00:00:00Z");
    expect(agreedRevised.rightsPreservedOnFurtherFailure).toBe(true);
    expect(agreedRevised.agreedPriceRetained).toBe(true);

    const priceHike = evaluateSalamBuyerRemedy({
      trigger: "supplier_price_increase",
      agreedPriceMinor: 10000,
      originalDeadlineIso: "2026-12-20T00:00:00Z",
      buyerChoice: "wait_for_delivery",
    });
    expect(priceHike.outcome).toBe("ok");
    if (priceHike.outcome !== "ok") return;
    expect(priceHike.agreedPriceRetained).toBe(true);
    expect(priceHike.repricingAllowed).toBe(false);
    expect(priceHike.noForcedWaiver).toBe(true);
  });

  it("computes remaining Salam entitlement directly from a D1 return case with prior partial refund", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      await seedOperators(db, ["akbarshoh"]);

      const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
      const custCred = await issueCredential(db, { kind: "customer", ref: "cust_salam_01", ttlSeconds: 3600 });
      const owner = await resolveCredential(db, ownerCred.token);
      const customer = await resolveCredential(db, custCred.token);
      if (!owner || !customer) throw new Error("failed to resolve credentials");

      const opened = await openReturnCase(db, customer, {
        key: "k_salam_case_0000000000000001",
        orderRef: "ord-salam-100",
        itemRef: "item-1",
        issueKey: "missed-deadline",
        authorizedCustomerRef: customer.ref,
        contractKind: "salam",
        formed: true,
        purchased: true,
        custodyState: "in_transit",
        reasonCode: "delay_or_non_delivery",
        quantity: 1,
        eligibleAmountMinor: 10000,
        currency: "TJS",
        evidenceRef: "ev-delay-1",
      });
      expect(opened.outcome).toBe("applied");
      if (opened.outcome !== "applied") return;

      const partialRefund = await completeCaseRefund(db, owner, {
        key: "k_salam_ref_0000000000000002",
        caseId: opened.caseView.caseId,
        expectedRevision: opened.caseView.revision,
        amountMinor: 3000,
        transferEvidenceRef: "bank-tx-3000",
        occurredAt: "2026-12-19T12:00:00.000Z",
      });
      expect(partialRefund.outcome).toBe("applied");

      const fromCase = await computeSalamRescissionForCase(db, opened.caseView.caseId, {
        disallowedSellerCosts: { sellerFreightMinor: 1500, resaleLossMinor: 2000 },
      });
      expect(fromCase.outcome).toBe("ok");
      if (fromCase.outcome !== "ok") return;
      expect(fromCase.entitlement.refundableRemainingMinor).toBe(7000);
      expect(fromCase.entitlement.disallowedDeductionsIgnoredMinor).toBe(3500);

      // Non-Salam (custom_agency) case is blocked from Salam rescission
      const agencyCase = await openReturnCase(db, customer, {
        key: "k_agency_case_000000000000003",
        orderRef: "ord-agency-200",
        itemRef: "item-2",
        issueKey: "cancel",
        authorizedCustomerRef: customer.ref,
        contractKind: "custom_agency",
        formed: true,
        purchased: false,
        custodyState: "pre_purchase",
        reasonCode: "cancel_before_purchase",
        quantity: 1,
        eligibleAmountMinor: 5000,
        evidenceUnavailable: true,
      });
      expect(agencyCase.outcome).toBe("applied");
      if (agencyCase.outcome !== "applied") return;

      const blocked = await computeSalamRescissionForCase(db, agencyCase.caseView.caseId);
      expect(blocked).toEqual({ outcome: "blocked", reason: "case_is_not_salam" });
    } finally {
      await mf.dispose();
    }
  });
});

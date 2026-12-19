// Step 12.5. Separate voluntary buyout (Route B) ceiling, eligibility gates,
// exact owner offer, independent principal consent, and separate manual payment tests.
import { describe, expect, it } from "vitest";
import {
  computeBuyoutCeiling,
  createBuyoutOffer,
  evaluateVoluntaryBuyout,
  reconcileBuyoutSettlement,
  recordPrincipalBuyoutConsent,
} from "../src/cases/buyout";

describe("Step 12.5 — Voluntary buyout (Route B) ceiling, consent & separate settlement", () => {
  it("computes synthetic ceiling: R=100 C=20 target=30% min=20% => target 50, ceiling 60 (and R=150 C=30 => 75 / 90)", () => {
    const c1 = computeBuyoutCeiling({
      supportedRevenueMinor: 100,
      supportedCostsMinor: 20,
      targetMarginBps: 3000,
      minimumMarginBps: 2000,
    });
    expect(c1.outcome).toBe("ok");
    if (c1.outcome !== "ok") return;
    expect(c1.ceiling.targetPriceMinor).toBe(50);
    expect(c1.ceiling.ceilingPriceMinor).toBe(60);

    const c2 = computeBuyoutCeiling({
      supportedRevenueMinor: 150,
      supportedCostsMinor: 30,
      targetMarginBps: 3000,
      minimumMarginBps: 2000,
    });
    expect(c2.outcome).toBe("ok");
    if (c2.outcome !== "ok") return;
    expect(c2.ceiling.targetPriceMinor).toBe(75);
    expect(c2.ceiling.ceilingPriceMinor).toBe(90);

    // Rounds ceiling down & rejects nonpositive ceiling
    const rounded = computeBuyoutCeiling({
      supportedRevenueMinor: 101,
      supportedCostsMinor: 20,
      targetMarginBps: 3000,
      minimumMarginBps: 2000,
    });
    expect(rounded.outcome).toBe("ok");
    if (rounded.outcome === "ok") {
      expect(rounded.ceiling.ceilingPriceMinor).toBe(60); // floor(80.8) - 20 = 60
    }

    const nonPositive = computeBuyoutCeiling({
      supportedRevenueMinor: 50,
      supportedCostsMinor: 45,
      targetMarginBps: 3000,
      minimumMarginBps: 2000,
    });
    expect(nonPositive).toEqual({ outcome: "ineligible", reason: "nonpositive_buyout_ceiling" });
  });

  it("blocks buyout and inventory when resale route or title/qabd is missing, or when customer declines", () => {
    const noRoute = evaluateVoluntaryBuyout({
      caseId: "cs_b_01",
      goodsLawfulAndEligible: true,
      principalTitleAndQabdVerified: true,
      transferable: true,
      conditionVerified: true,
      approvedResaleRoute: false,
      laklakEligible: false,
      credibleDemandVerified: true,
      expensesSupported: true,
      availableCapacityMinor: 500,
      economics: {
        supportedRevenueMinor: 100,
        supportedCostsMinor: 20,
        targetMarginBps: 3000,
        minimumMarginBps: 2000,
      },
    });
    expect(noRoute.outcome).toBe("ineligible");
    if (noRoute.outcome !== "ineligible") return;
    expect(noRoute.reasons).toContain("no_approved_resale_route");
    expect(noRoute.reasons).toContain("not_laklak_eligible");
    expect(noRoute.eligibleForShopInventory).toBe(false);
    expect(noRoute.customerRetainsTitle).toBe(true);
    expect(noRoute.customerOwnedResaleServiceOffered).toBe(false);

    // Eligible evaluation + owner offer + customer declines => no buyout or inventory
    const eligible = evaluateVoluntaryBuyout({
      caseId: "cs_b_02",
      goodsLawfulAndEligible: true,
      principalTitleAndQabdVerified: true,
      transferable: true,
      conditionVerified: true,
      approvedResaleRoute: true,
      laklakEligible: true,
      credibleDemandVerified: true,
      expensesSupported: true,
      availableCapacityMinor: 500,
      economics: {
        supportedRevenueMinor: 100,
        supportedCostsMinor: 20,
        targetMarginBps: 3000,
        minimumMarginBps: 2000,
      },
    });
    expect(eligible.outcome).toBe("eligible");
    if (eligible.outcome !== "eligible") return;

    const tooHigh = createBuyoutOffer({
      evaluation: eligible,
      ownerRef: "akbarshoh",
      offeredPriceMinor: 61, // exceeds ceiling 60
      selfDealingDisclosureText: "Shop buys directly as principal; voluntary offer.",
      offeredAt: "2026-12-19T14:00:00.000Z",
    });
    expect(tooHigh).toEqual({ outcome: "invalid", reason: "offer_exceeds_buyout_ceiling_or_capacity" });

    const offerRes = createBuyoutOffer({
      evaluation: eligible,
      ownerRef: "akbarshoh",
      offeredPriceMinor: 55,
      selfDealingDisclosureText: "Shop buys directly as principal; voluntary offer.",
      offeredAt: "2026-12-19T14:00:00.000Z",
    });
    expect(offerRes.outcome).toBe("ok");
    if (offerRes.outcome !== "ok") return;

    const declined = recordPrincipalBuyoutConsent({
      offer: offerRes.offer,
      principalRef: "cust_01",
      accepted: false,
      selfDealingDisclosureAcknowledged: true,
      decidedAt: "2026-12-19T14:10:00.000Z",
    });
    expect(declined.outcome).toBe("declined");
    if (declined.outcome !== "declined") return;
    expect(declined.buyoutConcluded).toBe(false);
    expect(declined.customerRetainsTitle).toBe(true);
    expect(declined.eligibleForShopInventory).toBe(false);
  });

  it("handles separate acceptance and manual external settlement (unconfirmed stays open; two distinct transfers surface excess)", () => {
    const eligible = evaluateVoluntaryBuyout({
      caseId: "cs_b_03",
      goodsLawfulAndEligible: true,
      principalTitleAndQabdVerified: true,
      transferable: true,
      conditionVerified: true,
      approvedResaleRoute: true,
      laklakEligible: true,
      credibleDemandVerified: true,
      expensesSupported: true,
      availableCapacityMinor: 500,
      economics: {
        supportedRevenueMinor: 100,
        supportedCostsMinor: 20,
        targetMarginBps: 3000,
        minimumMarginBps: 2000,
      },
    });
    if (eligible.outcome !== "eligible") throw new Error("unexpected");

    const offerRes = createBuyoutOffer({
      evaluation: eligible,
      ownerRef: "akbarshoh",
      offeredPriceMinor: 50,
      selfDealingDisclosureText: "Shop buys directly as principal; voluntary offer.",
      offeredAt: "2026-12-19T14:00:00.000Z",
    });
    if (offerRes.outcome !== "ok") throw new Error("unexpected");

    const accepted = recordPrincipalBuyoutConsent({
      offer: offerRes.offer,
      principalRef: "cust_02",
      accepted: true,
      acceptedPriceMinor: 50,
      selfDealingDisclosureAcknowledged: true,
      decidedAt: "2026-12-19T14:05:00.000Z",
    });
    expect(accepted.outcome).toBe("accepted");
    if (accepted.outcome !== "accepted") return;
    expect(accepted.payableStatus).toBe("open_unpaid");
    expect(accepted.eligibleForShopInventory).toBe(false);

    // Unconfirmed transfer => payable remains open, not inventory
    const open = reconcileBuyoutSettlement({
      agreedPriceMinor: 50,
      actualTransfers: [],
      possessionAndInspectionVerified: true,
    });
    expect(open.outcome).toBe("ok");
    if (open.outcome !== "ok") return;
    expect(open.paid).toBe(false);
    expect(open.outstandingPayableMinor).toBe(50);
    expect(open.eligibleForShopInventory).toBe(false);

    // Two distinct actual transfers (50 + 50) + one duplicate ref => both distinct recorded, excess 50 surfaced
    const overpaid = reconcileBuyoutSettlement({
      agreedPriceMinor: 50,
      actualTransfers: [
        { transferEvidenceRef: "bank-b-001", amountMinor: 50, occurredAt: "2026-12-19T14:15:00.000Z" },
        { transferEvidenceRef: "bank-b-001", amountMinor: 50, occurredAt: "2026-12-19T14:15:00.000Z" },
        { transferEvidenceRef: "bank-b-002", amountMinor: 50, occurredAt: "2026-12-19T14:20:00.000Z" },
      ],
      possessionAndInspectionVerified: true,
    });
    expect(overpaid.outcome).toBe("ok");
    if (overpaid.outcome !== "ok") return;
    expect(overpaid.distinctTransfersRecorded).toBe(2);
    expect(overpaid.duplicateTransfersIgnored).toBe(1);
    expect(overpaid.totalSettledMinor).toBe(100);
    expect(overpaid.excessToReconcileInFinanceMinor).toBe(50);
    expect(overpaid.paid).toBe(true);
    expect(overpaid.eligibleForShopInventory).toBe(true);
    expect(overpaid.automaticPayoutUsed).toBe(false);
  });
});

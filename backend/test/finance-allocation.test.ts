// Step 14.1. Evidenced cost allocation in minor units, deterministic remainder,
// A06.4 unallocated exceptions, and Shop-owned lot contribution tests (S08.04a, S08.04f).
import { describe, expect, it } from "vitest";
import { allocateEvidencedCost, computeLotContribution } from "../src/finance/allocation";

describe("Step 14.1 — Evidenced cost allocation & lot economics", () => {
  it("allocates 101 over three equal units with deterministic remainder summing exactly to 101", () => {
    const res = allocateEvidencedCost({
      costId: "cost-freight-101",
      invoiceEvidenceRef: "inv-carrier-2026-01",
      totalAmountMinor: 101,
      billingBasis: "unit_count",
      basisApprovedByTariff: true,
      targets: [
        { targetId: "u-b", direction: "china_catalog", lotId: "lot-2", basisWeight: 1 },
        { targetId: "u-a", direction: "laklak", lotId: "lot-1", basisWeight: 1 },
        { targetId: "u-c", direction: "custom_agency", lotId: "lot-3", basisWeight: 1, isPrincipalExpense: true },
      ],
    });

    expect(res.status).toBe("allocated");
    if (res.status !== "allocated") return;
    expect(res.allocatedSumMinor).toBe(101);
    // Deterministic tie-break by targetId ASC: u-a=34, u-b=34, u-c=33
    const byId = Object.fromEntries(res.lines.map((l) => [l.targetId, l]));
    expect(byId["u-a"]?.allocatedMinor).toBe(34);
    expect(byId["u-b"]?.allocatedMinor).toBe(34);
    expect(byId["u-c"]?.allocatedMinor).toBe(33);
    expect(byId["u-a"]?.direction).toBe("laklak");
    expect(byId["u-a"]?.lotId).toBe("lot-1");
    expect(byId["u-c"]?.isPrincipalExpense).toBe(true);
  });

  it("allocates proportional weights 1 and 2 for 30 TJS (3000 minor) => 1000 and 2000", () => {
    const res = allocateEvidencedCost({
      costId: "cost-weight-30",
      invoiceEvidenceRef: "inv-weight-30",
      totalAmountMinor: 3000,
      billingBasis: "actual_weight",
      basisApprovedByTariff: true,
      targets: [
        { targetId: "t1", direction: "china_catalog", lotId: "lot-a", basisWeight: 1 },
        { targetId: "t2", direction: "china_catalog", lotId: "lot-b", basisWeight: 2 },
      ],
    });
    expect(res.status).toBe("allocated");
    if (res.status !== "allocated") return;
    expect(res.lines.map((l) => l.allocatedMinor)).toEqual([1000, 2000]);
    expect(res.allocatedSumMinor).toBe(3000);
  });

  it("keeps missing invoice unknown and preserves unapproved basis as A06.4 exception", () => {
    const missingInv = allocateEvidencedCost({
      costId: "cost-no-inv",
      invoiceEvidenceRef: null,
      totalAmountMinor: 5000,
      billingBasis: "actual_weight",
      basisApprovedByTariff: true,
      targets: [{ targetId: "t1", direction: "laklak", basisWeight: 1 }],
    });
    expect(missingInv.status).toBe("unknown");
    if (missingInv.status !== "unknown") return;
    expect(missingInv.exception.forScreen).toBe("A06.4");
    expect(missingInv.exception.reason).toBe("missing_invoice_evidence");
    expect(missingInv.exception.forcedOverheadApplied).toBe(false);

    const unapproved = allocateEvidencedCost({
      costId: "cost-unapproved-basis",
      invoiceEvidenceRef: "inv-02",
      totalAmountMinor: 3000,
      billingBasis: "actual_weight",
      basisApprovedByTariff: false,
      targets: [{ targetId: "t1", direction: "china_catalog", basisWeight: 1 }],
    });
    expect(unapproved.status).toBe("unallocated_exception");
    if (unapproved.status !== "unallocated_exception") return;
    expect(unapproved.exception.forScreen).toBe("A06.4");
    expect(unapproved.exception.convertedToCustomerDebt).toBe(false);
  });

  it("computes Shop-owned lot contribution S-F-G+R (18 then 38 with verified Shop recovery) and deduplicates recovery", () => {
    const base = computeLotContribution({
      lotId: "lot-10",
      direction: "laklak",
      proceedsMinor: 12000,
      sellingCostsMinor: 1200,
      acquisitionCostMinor: 9000,
    });
    expect(base.contributionMinor).toBe(1800);
    expect(base.isNegativeMargin).toBe(false);

    const withRecovery = computeLotContribution({
      lotId: "lot-10",
      direction: "laklak",
      proceedsMinor: 12000,
      sellingCostsMinor: 1200,
      acquisitionCostMinor: 9000,
      recoveries: [
        { evidenceRef: "rec-claim-1", amountMinor: 2000 },
        { evidenceRef: "rec-claim-1", amountMinor: 2000 }, // duplicate ignored
      ],
    });
    expect(withRecovery.contributionMinor).toBe(3800);
    expect(withRecovery.duplicateRecoveriesIgnored).toBe(1);
    expect(withRecovery.originalCustomExpenseExcluded).toBe(true);
  });
});

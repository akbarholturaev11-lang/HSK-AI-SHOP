// Step 14.2. A06.1 Finance report, optional owner time (deducted once),
// unavailable metrics when denominator missing, and redacted safe exports tests.
import { describe, expect, it } from "vitest";
import type { Principal } from "../src/auth/policy";
import {
  buildA061FinanceReport,
  buildRedactedFinanceExport,
  sanitizeSpreadsheetCell,
} from "../src/finance/reports";

const OWNER: Principal = {
  kind: "owner",
  ref: "akbarshoh",
  credentialId: "c_owner",
  expiresAt: "2027-01-01T00:00:00.000Z",
  scopes: [],
};
const AGENT: Principal = {
  kind: "agent",
  ref: "ops-agent",
  credentialId: "c_agent",
  expiresAt: "2027-01-01T00:00:00.000Z",
  scopes: [],
};

describe("Step 14.2 — A06.1 Finance dashboard, owner time & redacted exports", () => {
  it("reduces economic profit by 60 for 2 hours at 30 ONLY when absent from costs, and returns null when denominator is missing", () => {
    const facts = [
      {
        id: "f1",
        direction: "china_catalog" as const,
        period: "week" as const,
        recognizedRevenueMinor: 200,
        recognizedCostMinor: 50,
        cashDeltaMinor: 180,
        liabilityDeltaMinor: 20,
        receivableDeltaMinor: 10,
        inventoryDeltaMinor: 40,
      },
    ];

    const absentFromCosts = buildA061FinanceReport({
      period: "week",
      channel: "china_aggregate",
      facts,
      ownerTime: { actualHours: 2, hourlyRateMinor: 30, alreadyIncludedInCosts: false },
      metrics: {
        marketingSpendMinor: 100,
        firstTimePayingCustomers: 0, // zero denominator => unavailable
        investmentDenominatorMinor: 0, // zero denominator => unavailable
      },
    });
    expect(absentFromCosts.netProfitMinor).toBe(150);
    expect(absentFromCosts.ownerTimeCostMinor).toBe(60);
    expect(absentFromCosts.ownerTimeDeductedMinor).toBe(60);
    expect(absentFromCosts.economicProfitMinor).toBe(90); // 150 - 60
    expect(absentFromCosts.cashBalanceMinor).toBe(180);
    expect(absentFromCosts.liabilitiesMinor).toBe(20);
    expect(absentFromCosts.receivablesMinor).toBe(10);
    expect(absentFromCosts.metrics.cacMinor).toBeNull();
    expect(absentFromCosts.metrics.roiBps).toBeNull();
    expect(absentFromCosts.metrics.breakEvenUnits).toBeNull();

    // Already included in costs => deducted 0 (no double deduction)
    const alreadyIncluded = buildA061FinanceReport({
      period: "week",
      channel: "china_aggregate",
      facts,
      ownerTime: { actualHours: 2, hourlyRateMinor: 30, alreadyIncludedInCosts: true },
    });
    expect(alreadyIncluded.ownerTimeDeductedMinor).toBe(0);
    expect(alreadyIncluded.economicProfitMinor).toBe(150);
  });

  it("marks report partial when any cost is unknown and redacts sensitive fields + formula injection in owner-only exports", () => {
    const report = buildA061FinanceReport({
      period: "month",
      channel: "laklak",
      facts: [
        {
          id: "f-unk",
          direction: "laklak",
          period: "month",
          recognizedRevenueMinor: 5000,
          recognizedCostMinor: null,
          cashDeltaMinor: 0,
          liabilityDeltaMinor: 0,
          receivableDeltaMinor: 5000,
          inventoryDeltaMinor: 0,
        },
      ],
    });
    expect(report.partial).toBe(true);
    expect(report.netProfitMinor).toBeNull();

    expect(buildRedactedFinanceExport(AGENT, report, [])).toEqual({ outcome: "forbidden" });

    const exported = buildRedactedFinanceExport(OWNER, report, [
      {
        factId: "f-unk",
        direction: "laklak",
        label: "=CMD|' /C calc'!A0",
        amountMinor: 5000,
        customerPhone: "+992900112233",
        privateDestination: "4111222233334444",
        email: "user@example.com",
      },
    ]);
    expect(exported.outcome).toBe("ok");
    if (exported.outcome !== "ok") return;
    expect(exported.rows[0]?.label).toBe("'=CMD|' /C calc'!A0");
    expect(exported.rows[0]?.sensitiveFieldsRedacted).toBe(true);
    expect("customerPhone" in (exported.rows[0] ?? {})).toBe(false);
    expect("privateDestination" in (exported.rows[0] ?? {})).toBe(false);
    expect(sanitizeSpreadsheetCell("+SUM(A1)")).toBe("'+SUM(A1)");
  });
});

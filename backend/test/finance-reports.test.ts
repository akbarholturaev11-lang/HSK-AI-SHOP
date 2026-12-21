// Step 14.2. A06.1 Finance report, optional owner time (deducted once),
// unavailable metrics when denominator missing, and redacted safe exports tests.
import { describe, expect, it } from "vitest";
import type { Principal } from "../src/auth/policy";
import {
  buildA061FinanceReport,
  buildRedactedFinanceExport,
  sanitizeSpreadsheetCell,
  type BuildA061ReportInput,
  type OwnerTimeInput,
  type VerifiedFinanceFact,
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

const sale: VerifiedFinanceFact = {id:"sale", direction:"laklak", period:"week", recognizedRevenueMinor:10000,
  recognizedCostMinor:6000, attributableVariableCostMinor:6000, cashDeltaMinor:8800,
  liabilityDeltaMinor:0, receivableDeltaMinor:0, inventoryDeltaMinor:0};
const overhead: VerifiedFinanceFact = {...sale,id:"overhead",recognizedRevenueMinor:0,recognizedCostMinor:2000,attributableVariableCostMinor:0};
const matchedOwnerTime: OwnerTimeInput = {actualHours:2,hourlyRateMinor:1000,matchedContributionScope:{period:"week",channel:"laklak"}};
const scoped: BuildA061ReportInput = {period:"week",channel:"laklak",facts:[sale,overhead],ownerTime:matchedOwnerTime};

describe("Step 14.2 — A06.1 Finance dashboard, owner time & redacted exports", () => {
  it("uses verified variable costs, not net profit, fixed overhead or the hourly rate",()=>{
    const r=buildA061FinanceReport(scoped);
    expect(r).toMatchObject({netProfitMinor:2000,economicProfitMinor:0,contributionPerOwnerHourMinor:2000});
    const time={...matchedOwnerTime,hourlyRateMinor:null,alreadyIncludedInCosts:true};
    expect(buildA061FinanceReport({...scoped,ownerTime:time})).toMatchObject({economicProfitMinor:null,contributionPerOwnerHourMinor:2000});
    expect(buildA061FinanceReport({...scoped,facts:[sale,{...overhead,recognizedCostMinor:null}]}))
      .toMatchObject({partial:true,netProfitMinor:null,contributionPerOwnerHourMinor:2000});
  });

  it("returns unknown without proved variable costs, matching actual time and a positive denominator",()=>{
    const time=matchedOwnerTime;
    const report=(input:Partial<BuildA061ReportInput>)=>buildA061FinanceReport({...scoped,...input}).contributionPerOwnerHourMinor;
    const legacy={...sale};
    delete legacy.attributableVariableCostMinor;
    expect(report({facts:[legacy,overhead]})).toBeNull();
    expect(report({facts:[{...sale,attributableVariableCostMinor:null},overhead]})).toBeNull();
    expect(report({facts:[]})).toBeNull();
    expect(report({currency:"USD"})).toBeNull();
    expect(report({ownerTime:{actualHours:2,hourlyRateMinor:1000}})).toBeNull();
    expect(report({ownerTime:{...time,matchedContributionScope:{period:"month",channel:"laklak"}}})).toBeNull();
    expect(report({ownerTime:{...time,matchedContributionScope:{period:"week",channel:"all"}}})).toBeNull();
    for(const actualHours of [null,0,-1,Infinity,NaN])expect(report({ownerTime:{...time,actualHours}})).toBeNull();
  });

  it("preserves signed and explicit-zero contribution, filters scope and counts one exact economic fact once",()=>{
    const report=(facts:VerifiedFinanceFact[])=>buildA061FinanceReport({...scoped,facts}).contributionPerOwnerHourMinor;
    const otherDirection: VerifiedFinanceFact={...sale,id:"other-direction",direction:"china_catalog",attributableVariableCostMinor:null};
    const otherPeriod: VerifiedFinanceFact={...sale,id:"other-period",period:"month",attributableVariableCostMinor:null};
    expect(report([sale,overhead,{...sale},otherDirection,otherPeriod])).toBe(2000);
    expect(report([sale,{...sale,attributableVariableCostMinor:5500},overhead])).toBeNull();
    expect(report([{...sale,recognizedRevenueMinor:5000},overhead])).toBe(-500);
    expect(report([{...sale,recognizedRevenueMinor:6000},overhead])).toBe(0);
  });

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

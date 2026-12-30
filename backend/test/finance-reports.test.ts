// Step 14.2. A06.1 Finance report, optional owner time (deducted once),
// unavailable metrics when denominator missing, and redacted safe exports tests.
import { describe, expect, it } from "vitest";
import { issueCredential } from "../src/auth/credentials";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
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

  it("exposes owner HTTP routes for D1 A06.1 Shop finance summary and redacted CSV export", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      await seedOperators(db, ["akbarshoh"]);
      const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
      const env = testEnvBindings({ SHOP_DB: db });
      const nowIso = new Date().toISOString();

      await db
        .prepare(
          `INSERT INTO evidence_objects
             (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key)
           VALUES ('ev_fin_proof_0000000000001', 'payment_receipt', 'owner', 'akbarshoh', 'image/webp', 120, ?, 'evidence/fin-1.webp', 'op_ev_fin_00000001')`,
        )
        .bind("a".repeat(64))
        .run();

      await db
        .prepare(
          `INSERT INTO ledger_entries
             (id, posting_key, direction, source_kind, source_ref, category, accounting_effect, signed_amount_minor,
              currency, entry_kind, is_cash_movement, evidence_ref, actor_ref, effective_at, revision, last_operation_key)
           VALUES
             ('led_fin_rev_00000000000001', 'pk_fin_rev_0001', 'custom_agency', 'agency_fee', 'ord_1', 'agency_fee_revenue', 'increase', 5000, 'TJS', 'original', 0, 'ev_fin_proof_0000000000001', 'owner:akbarshoh', ?, 1, 'op_fin_rev_000001'),
             ('led_fin_cost_0000000000001', 'pk_fin_cost_0001', 'custom_agency', 'operating_expense', 'ord_1', 'operating_expense', 'decrease', -1200, 'TJS', 'original', 1, 'ev_fin_proof_0000000000001', 'owner:akbarshoh', ?, 1, 'op_fin_cost_00001'),
             ('led_fin_cash_0000000000001', 'pk_fin_cash_0001', 'custom_agency', 'bank_receipt', 'ord_1', 'cash', 'increase', 15000, 'TJS', 'original', 1, 'ev_fin_proof_0000000000001', 'owner:akbarshoh', ?, 1, 'op_fin_cash_00001'),
             ('led_fin_liab_0000000000001', 'pk_fin_liab_0001', 'custom_agency', 'agency_principal', 'ord_1', 'agency_principal_liability', 'increase', 10000, 'TJS', 'original', 0, 'ev_fin_proof_0000000000001', 'owner:akbarshoh', ?, 1, 'op_fin_liab_00001')`,
        )
        .bind(nowIso, nowIso, nowIso, nowIso)
        .run();

      const headers = { Cookie: `${OWNER_COOKIE}=${ownerCred.token}`, Origin: "http://localhost:5173" };
      const sumRes = await app.request(
        "/api/v1/owner/finance/shop-summary?period=week&channel=custom_agency&currency=TJS",
        { headers },
        env,
      );
      expect(sumRes.status, await sumRes.clone().text()).toBe(200);
      const sumBody = (await sumRes.json()) as {
        unverified_proof_count: number;
        report: {
          factCount: number;
          partial: boolean;
          recognizedRevenueMinor: number;
          recognizedCostMinor: number;
          netProfitMinor: number;
          cashBalanceMinor: number;
          liabilitiesMinor: number;
        };
      };
      expect(sumBody.unverified_proof_count).toBe(0);
      expect(sumBody.report).toMatchObject({
        factCount: 4,
        partial: false,
        recognizedRevenueMinor: 5000,
        recognizedCostMinor: 1200,
        netProfitMinor: 3800,
        cashBalanceMinor: 15000,
        liabilitiesMinor: 10000,
      });

      const csvRes = await app.request(
        "/api/v1/owner/finance/export?period=week&channel=custom_agency&currency=TJS",
        { headers },
        env,
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get("content-type")).toContain("text/csv");
      expect(csvRes.headers.get("content-disposition")).toContain("shop-finance-week-custom_agency.csv");
      const csvText = await csvRes.text();
      expect(csvText).toContain("fact_id,direction,label,amount,amount_minor,currency,period,channel,partial");
      expect(csvText).toContain("led_fin_rev_00000000000001,custom_agency,agency_fee:agency_fee_revenue:original,50.00,5000,TJS,week,custom_agency,false");
    } finally {
      await mf.dispose();
    }
  });
});

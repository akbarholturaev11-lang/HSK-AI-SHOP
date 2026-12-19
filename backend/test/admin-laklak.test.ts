// Step 14.5. LakLak seller stock, actual sale, return, and payout reconciliation
// independently of China checkout (S11.02a, S11.04a, S08.04a, S07.04a).
import { describe, expect, it } from "vitest";
import { LakLakChannelReconciler } from "../src/admin/laklak";

describe("Step 14.5 — LakLak channel margin, lot-traceable returns & queue exceptions", () => {
  it("counts one sale + one payout as one sale (not two), traces return to original lot, and reconciles margin", () => {
    const rec = new LakLakChannelReconciler();

    // Seller stock: 2 units in lot-hsk1 @ 6_000 minor each
    const st = rec.recordSellerStock({
      lotId: "lot-hsk1",
      sku: "hsk1-book",
      qty: 2,
      unitCostMinor: 6_000,
      occurredAt: "2026-12-19T08:00:00.000Z",
    });
    expect(st.fallbackToChinaEligible).toBe(false);

    // 1 actual sale of 2 units @ 10_000 each = 20_000 gross, confirmed fee 2_000 => net receivable 18_000
    const s1 = rec.recordSale({
      saleKey: "ll-sale-1",
      sku: "hsk1-book",
      lotId: "lot-hsk1",
      qty: 2,
      grossAmountMinor: 20_000,
      feeAmountMinor: 2_000,
      period: "month",
      occurredAt: "2026-12-19T10:00:00.000Z",
    });
    expect(s1.outcome).toBe("recorded");
    if (s1.outcome === "recorded") {
      // Verified stock reached 0 => local stockout fallback eligible
      expect(s1.fallbackToChinaEligible).toBe(true);
    }

    // 1 payout settles 10_000 of the receivable (must NOT create a second sale)
    const p1 = rec.recordPayout({
      payoutKey: "ll-pay-1",
      netAmountMinor: 10_000,
      period: "month",
      occurredAt: "2026-12-20T12:00:00.000Z",
    });
    expect(p1.outcome).toBe("recorded");

    const mid = rec.getSummary("month");
    expect(mid.independentOfChinaCheckout).toBe(true);
    expect(mid.saleCount).toBe(1);
    expect(mid.payoutCount).toBe(1);
    expect(mid.report.recognizedRevenueMinor).toBe(20_000);
    // Cost = 12_000 COGS + 2_000 fee = 14_000 => net profit 6_000
    expect(mid.report.recognizedCostMinor).toBe(14_000);
    expect(mid.report.netProfitMinor).toBe(6_000);
    expect(mid.report.cashBalanceMinor).toBe(10_000);
    // Outstanding payout: 18_000 - 10_000 = 8_000
    expect(mid.outstandingPayoutMinor).toBe(8_000);

    // 1 return of 1 restockable unit traced directly back to original lot-hsk1
    const ret = rec.recordReturn({
      returnKey: "ll-ret-1",
      saleKey: "ll-sale-1",
      qty: 1,
      refundGrossMinor: 10_000,
      feeReversalMinor: 1_000,
      restockable: true,
      period: "month",
      occurredAt: "2026-12-21T09:00:00.000Z",
    });
    expect(ret.outcome).toBe("recorded");
    if (ret.outcome === "recorded") {
      expect(ret.record.originalLotId).toBe("lot-hsk1");
    }
    expect(rec.getLot("lot-hsk1")?.qtyOnHand).toBe(1);

    const final = rec.getSummary("month");
    expect(final.saleCount).toBe(1);
    expect(final.returnCount).toBe(1);
    expect(final.returnsTrace).toEqual([
      { returnKey: "ll-ret-1", saleKey: "ll-sale-1", originalLotId: "lot-hsk1", qty: 1 },
    ]);
    // Net revenue: 20_000 - 10_000 = 10_000; Net cost: 14_000 - (6_000 + 1_000) = 7_000 => profit 3_000
    expect(final.report.recognizedRevenueMinor).toBe(10_000);
    expect(final.report.recognizedCostMinor).toBe(7_000);
    expect(final.report.netProfitMinor).toBe(3_000);
    expect(final.profitStatus).toBe("reconciled");
  });

  it("keeps unsupported/unknown channel fee as unknown (never 0) and queues an owner exception", () => {
    const rec = new LakLakChannelReconciler();

    rec.recordSellerStock({
      lotId: "lot-cards",
      sku: "hsk2-cards",
      qty: 5,
      unitCostMinor: 3_000,
      occurredAt: "2026-12-19T08:00:00.000Z",
    });

    rec.recordSale({
      saleKey: "ll-sale-unknown-fee",
      sku: "hsk2-cards",
      lotId: "lot-cards",
      qty: 1,
      grossAmountMinor: 8_000,
      feeAmountMinor: null,
      period: "week",
      occurredAt: "2026-12-19T11:00:00.000Z",
    });

    const summary = rec.getSummary("week");
    expect(summary.hasUnknownFee).toBe(true);
    expect(summary.profitStatus).toBe("pending_unknown_fee");
    expect(summary.report.partial).toBe(true);
    expect(summary.report.recognizedCostMinor).toBeNull();
    expect(summary.report.netProfitMinor).toBeNull();
    expect(summary.outstandingPayoutMinor).toBeNull();

    // Exception surfaced in shared OwnerActionQueue
    const open = rec.queue.listOpen();
    expect(open).toHaveLength(1);
    expect(open[0]?.actionableId).toBe("laklak-fee:ll-sale-unknown-fee");
    expect(open[0]?.category).toBe("exception_reconcile");
  });
});

// Step 14.5. LakLak seller stock, actual sale, return, and payout reconciliation
// into channel margin (A06.1), owner queue exceptions (A03.1), and outstanding
// payout — completely independent of China checkout (S11.02a, S11.04a, S08.04a, S07.04a).
import {
  buildA061FinanceReport,
  type A061FinanceReport,
  type ReportPeriod,
  type VerifiedFinanceFact,
} from "../finance/reports";
import { computeLakLakReconciliationStatus, getLakLakReconciliationSummary } from "../laklak";
import { OwnerActionQueue } from "./queue";

export interface SellerStockLot {
  lotId: string;
  sku: string;
  qtyOnHand: number;
  unitCostMinor: number;
  updatedAt: string;
}

export interface LakLakSaleRecord {
  saleKey: string;
  sku: string;
  lotId: string;
  qty: number;
  grossAmountMinor: number;
  /** Null when channel fee is unsupported/unknown — never replaced with 0. */
  feeAmountMinor: number | null;
  unitCostMinor: number;
  period: ReportPeriod;
  occurredAt: string;
}

export interface LakLakReturnRecord {
  returnKey: string;
  saleKey: string;
  originalLotId: string;
  qty: number;
  refundGrossMinor: number;
  restockable: boolean;
  occurredAt: string;
}

export interface LakLakPayoutRecord {
  payoutKey: string;
  netAmountMinor: number;
  period: ReportPeriod;
  occurredAt: string;
}

export interface LakLakChannelSummary {
  readonly independentOfChinaCheckout: true;
  saleCount: number;
  returnCount: number;
  payoutCount: number;
  hasUnknownFee: boolean;
  profitStatus: "reconciled" | "pending_unknown_fee";
  /** Null when an unknown fee prevents exact outstanding payout calculation. */
  outstandingPayoutMinor: number | null;
  returnsTrace: ReadonlyArray<{ returnKey: string; saleKey: string; originalLotId: string; qty: number }>;
  report: A061FinanceReport;
}

export class LakLakChannelReconciler {
  readonly queue: OwnerActionQueue;
  private readonly lots = new Map<string, SellerStockLot>();
  private readonly sales = new Map<string, LakLakSaleRecord>();
  private readonly returns = new Map<string, LakLakReturnRecord>();
  private readonly payouts = new Map<string, LakLakPayoutRecord>();
  private readonly financeFacts: VerifiedFinanceFact[] = [];

  constructor(queue: OwnerActionQueue = new OwnerActionQueue()) {
    this.queue = queue;
  }

  /** Record or update verified seller stock for a Shop-owned lot. */
  recordSellerStock(input: {
    lotId: string;
    sku: string;
    qty: number;
    unitCostMinor: number;
    occurredAt: string;
  }): { lot: SellerStockLot; fallbackToChinaEligible: boolean } {
    const lot: SellerStockLot = {
      lotId: input.lotId,
      sku: input.sku,
      qtyOnHand: input.qty,
      unitCostMinor: input.unitCostMinor,
      updatedAt: input.occurredAt,
    };
    this.lots.set(input.lotId, lot);
    return { lot, fallbackToChinaEligible: input.qty === 0 };
  }

  /**
   * Reconcile an actual LakLak sale against its lot:
   * - Duplicate `saleKey` imports once.
   * - Unsupported/unknown fee (`feeAmountMinor: null`) keeps profit unknown
   *   (`recognizedCostMinor: null`) and queues an owner exception.
   */
  recordSale(input: {
    saleKey: string;
    sku: string;
    lotId: string;
    qty: number;
    grossAmountMinor: number;
    feeAmountMinor: number | null;
    period: ReportPeriod;
    occurredAt: string;
  }):
    | { outcome: "recorded"; sale: LakLakSaleRecord; fallbackToChinaEligible: boolean }
    | { outcome: "duplicate"; sale: LakLakSaleRecord }
    | { outcome: "lot_not_found" | "insufficient_stock" } {
    const existing = this.sales.get(input.saleKey);
    if (existing) return { outcome: "duplicate", sale: existing };

    const lot = this.lots.get(input.lotId);
    if (!lot) return { outcome: "lot_not_found" };
    if (input.qty <= 0 || input.qty > lot.qtyOnHand) return { outcome: "insufficient_stock" };

    lot.qtyOnHand -= input.qty;
    lot.updatedAt = input.occurredAt;

    const sale: LakLakSaleRecord = {
      saleKey: input.saleKey,
      sku: input.sku,
      lotId: input.lotId,
      qty: input.qty,
      grossAmountMinor: input.grossAmountMinor,
      feeAmountMinor: input.feeAmountMinor,
      unitCostMinor: lot.unitCostMinor,
      period: input.period,
      occurredAt: input.occurredAt,
    };
    this.sales.set(input.saleKey, sale);

    const cogsMinor = lot.unitCostMinor * input.qty;
    if (input.feeAmountMinor === null) {
      // Unsupported/unknown fee: never fabricate 0; mark cost unknown & enqueue exception
      this.financeFacts.push({
        id: `laklak:sale:${input.saleKey}`,
        direction: "laklak",
        period: input.period,
        recognizedRevenueMinor: input.grossAmountMinor,
        recognizedCostMinor: null,
        cashDeltaMinor: 0,
        liabilityDeltaMinor: 0,
        receivableDeltaMinor: input.grossAmountMinor,
        inventoryDeltaMinor: -cogsMinor,
      });
      this.queue.ingest({
        actionableId: `laklak-fee:${input.saleKey}`,
        category: "exception_reconcile",
        urgency: "high",
        occurredAt: input.occurredAt,
        title: `Verify LakLak fee for ${input.saleKey}`,
        domainHandlerId: "cases.resolve_exception",
        entityRef: input.saleKey,
      });
    } else {
      this.financeFacts.push({
        id: `laklak:sale:${input.saleKey}`,
        direction: "laklak",
        period: input.period,
        recognizedRevenueMinor: input.grossAmountMinor,
        recognizedCostMinor: cogsMinor + input.feeAmountMinor,
        cashDeltaMinor: 0,
        liabilityDeltaMinor: 0,
        receivableDeltaMinor: input.grossAmountMinor - input.feeAmountMinor,
        inventoryDeltaMinor: -cogsMinor,
      });
    }

    return {
      outcome: "recorded",
      sale,
      fallbackToChinaEligible: lot.qtyOnHand === 0,
    };
  }

  /**
   * Reconcile a marketplace return, preserving traceability to the original lot.
   */
  recordReturn(input: {
    returnKey: string;
    saleKey: string;
    qty: number;
    refundGrossMinor: number;
    feeReversalMinor?: number;
    restockable: boolean;
    period: ReportPeriod;
    occurredAt: string;
  }):
    | { outcome: "recorded"; record: LakLakReturnRecord }
    | { outcome: "duplicate"; record: LakLakReturnRecord }
    | { outcome: "sale_not_found" | "invalid_qty" } {
    const existing = this.returns.get(input.returnKey);
    if (existing) return { outcome: "duplicate", record: existing };

    const sale = this.sales.get(input.saleKey);
    if (!sale) return { outcome: "sale_not_found" };
    if (input.qty <= 0 || input.qty > sale.qty) return { outcome: "invalid_qty" };

    const lot = this.lots.get(sale.lotId);
    if (lot && input.restockable) {
      lot.qtyOnHand += input.qty;
      lot.updatedAt = input.occurredAt;
    }

    const record: LakLakReturnRecord = {
      returnKey: input.returnKey,
      saleKey: input.saleKey,
      originalLotId: sale.lotId,
      qty: input.qty,
      refundGrossMinor: input.refundGrossMinor,
      restockable: input.restockable,
      occurredAt: input.occurredAt,
    };
    this.returns.set(input.returnKey, record);

    const reversedCogs = input.restockable ? sale.unitCostMinor * input.qty : 0;
    const feeRev = input.feeReversalMinor ?? 0;

    this.financeFacts.push({
      id: `laklak:return:${input.returnKey}`,
      direction: "laklak",
      period: input.period,
      recognizedRevenueMinor: -input.refundGrossMinor,
      recognizedCostMinor: sale.feeAmountMinor === null ? null : -(reversedCogs + feeRev),
      cashDeltaMinor: 0,
      liabilityDeltaMinor: 0,
      receivableDeltaMinor: -(input.refundGrossMinor - feeRev),
      inventoryDeltaMinor: reversedCogs,
    });

    return { outcome: "recorded", record };
  }

  /**
   * Record a marketplace payout (settlement). Settles receivable into cash
   * WITHOUT creating a second sale or double-counting revenue.
   */
  recordPayout(input: {
    payoutKey: string;
    netAmountMinor: number;
    period: ReportPeriod;
    occurredAt: string;
  }): { outcome: "recorded" | "duplicate"; payout: LakLakPayoutRecord } {
    const existing = this.payouts.get(input.payoutKey);
    if (existing) return { outcome: "duplicate", payout: existing };

    const payout: LakLakPayoutRecord = {
      payoutKey: input.payoutKey,
      netAmountMinor: input.netAmountMinor,
      period: input.period,
      occurredAt: input.occurredAt,
    };
    this.payouts.set(input.payoutKey, payout);

    this.financeFacts.push({
      id: `laklak:payout:${input.payoutKey}`,
      direction: "laklak",
      period: input.period,
      recognizedRevenueMinor: 0,
      recognizedCostMinor: 0,
      cashDeltaMinor: input.netAmountMinor,
      liabilityDeltaMinor: 0,
      receivableDeltaMinor: -input.netAmountMinor,
      inventoryDeltaMinor: 0,
    });

    return { outcome: "recorded", payout };
  }

  getLot(lotId: string): SellerStockLot | undefined {
    return this.lots.get(lotId);
  }

  /** Reconciled LakLak channel summary + A06.1 report (independent of China checkout). */
  getSummary(period: ReportPeriod): LakLakChannelSummary {
    const report = buildA061FinanceReport({
      period,
      channel: "laklak",
      facts: this.financeFacts,
    });
    const status = computeLakLakReconciliationStatus(
      [...this.sales.values()].some((s) => s.feeAmountMinor === null),
      report.receivablesMinor,
    );

    return {
      independentOfChinaCheckout: true,
      saleCount: this.sales.size,
      returnCount: this.returns.size,
      payoutCount: this.payouts.size,
      hasUnknownFee: status.hasUnknownFee,
      profitStatus: status.profitStatus,
      outstandingPayoutMinor: status.receivableOutstandingMinor,
      returnsTrace: [...this.returns.values()].map((r) => ({
        returnKey: r.returnKey,
        saleKey: r.saleKey,
        originalLotId: r.originalLotId,
        qty: r.qty,
      })),
      report,
    };
  }
}

export type D1LakLakSummary = Omit<LakLakChannelSummary, "report" | "profitStatus"> & {
  profitStatus: LakLakChannelSummary["profitStatus"] | "pending_unverified_cost";
  report: Omit<A061FinanceReport, "recognizedRevenueMinor" | "receivablesMinor" | "inventoryValueMinor"> & {
    recognizedRevenueMinor: number | null;
    receivablesMinor: number | null;
    inventoryValueMinor: null;
  };
};

/**
 * Scoped A06.1 projection. Dates are supplied by the report's caller instead
 * of silently assigning every event to the requested period. Sale/return
 * evidence does not prove cost, a return-to-sale link or inventory valuation.
 */
export async function reconcileLakLakFromD1(
  db: D1Database,
  period: ReportPeriod,
  options: { from: Date; to: Date; sku?: string },
): Promise<D1LakLakSummary> {
  if (!Number.isFinite(+options.from) || !Number.isFinite(+options.to) || options.from >= options.to) {
    throw new Error("Invalid LakLak report window");
  }
  const [periodFacts, toDate] = await Promise.all([
    getLakLakReconciliationSummary(db, options.sku, options),
    // Payout can settle a sale from a previous report window. A SKU must not
    // claim unallocated channel payouts or report a fabricated exact balance.
    options.sku === undefined ? getLakLakReconciliationSummary(db, undefined, { to: options.to }) : null,
  ]);
  const report = buildA061FinanceReport({ period, channel: "laklak", facts: [] });
  const outstandingPayoutMinor = toDate?.receivableOutstandingMinor ?? null;
  return {
    independentOfChinaCheckout: true,
    saleCount: periodFacts.saleCount,
    returnCount: periodFacts.returnCount,
    payoutCount: periodFacts.settlementCount,
    hasUnknownFee: periodFacts.hasUnknownFee,
    profitStatus: periodFacts.hasUnknownFee ? "pending_unknown_fee" : "pending_unverified_cost",
    outstandingPayoutMinor,
    returnsTrace: [],
    report: {
      ...report,
      partial: true,
      recognizedRevenueMinor: periodFacts.hasUnknownAmount ? null : periodFacts.totalGrossSalesMinor - periodFacts.totalReturnsMinor,
      recognizedCostMinor: null,
      netProfitMinor: null,
      economicProfitMinor: null,
      receivablesMinor: outstandingPayoutMinor,
      inventoryValueMinor: null,
      cashBalanceMinor: periodFacts.totalSettlementsMinor,
      factCount: periodFacts.saleCount + periodFacts.returnCount + periodFacts.settlementCount,
    },
  };
}

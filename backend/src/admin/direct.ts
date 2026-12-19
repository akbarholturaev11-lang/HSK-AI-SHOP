// Step 14.4. Direct China order wiring into OwnerActionQueue (A03.1) and
// A06.1 finance projection, including scoped pause and owner manual takeover
// (S11.03a, S11.04a, S08.04a).
import type { Principal } from "../auth/policy";
import type { FinanceDirection } from "../finance/allocation";
import {
  buildA061FinanceReport,
  type A061FinanceReport,
  type FinanceMetricsInput,
  type OwnerTimeInput,
  type ReportChannelFilter,
  type ReportPeriod,
  type VerifiedFinanceFact,
} from "../finance/reports";
import { OwnerActionQueue, type ExecuteQueueActionResult } from "./queue";

export type DirectPauseScope = "new_china_orders" | "agent_automation";

export interface DirectOrderState {
  orderId: string;
  direction: Extract<FinanceDirection, "china_catalog" | "custom_agency">;
  period: ReportPeriod;
  orderedQty: number;
  handedOverQty: number;
  paidAmountMinor: number;
  receiptRef: string;
  purchased: boolean;
  purchaseRef: string | null;
  unitCostMinor: number | null;
  cancelledQty: number;
  refundedMinor: number;
  ownerTakeover: boolean;
  takeoverReason: string | null;
}

export interface ConfirmedReceiptInput {
  orderId: string;
  direction: Extract<FinanceDirection, "china_catalog" | "custom_agency">;
  period: ReportPeriod;
  orderedQty: number;
  paidAmountMinor: number;
  receiptRef: string;
  occurredAt: string;
}

export interface OwnerPurchaseInput {
  orderId: string;
  purchaseRef: string;
  totalCostMinor: number;
  occurredAt: string;
}

export interface PartialHandoverInput {
  orderId: string;
  handoverKey: string;
  qty: number;
  occurredAt: string;
}

export interface RefundRequestInput {
  orderId: string;
  refundId: string;
  cancelQty: number;
  refundAmountMinor: number;
  occurredAt: string;
}

export interface RefundPayoutInput {
  orderId: string;
  refundId: string;
  transferRef: string;
  occurredAt: string;
}

/**
 * Coordinates China direct-order facts across the single owner queue (A03.1)
 * and the append-only A06.1 finance projection.
 */
export class DirectChinaCoordinator {
  readonly queue: OwnerActionQueue;
  private readonly orders = new Map<string, DirectOrderState>();
  private readonly financeFacts: VerifiedFinanceFact[] = [];
  private readonly seenReceipts = new Set<string>();
  private readonly seenHandovers = new Set<string>();
  private readonly seenRefundTransfers = new Set<string>();
  private readonly pendingRefunds = new Map<
    string,
    { orderId: string; refundId: string; amountMinor: number; settled: boolean }
  >();
  private readonly pausedScopes = new Set<DirectPauseScope>();

  constructor(queue: OwnerActionQueue = new OwnerActionQueue()) {
    this.queue = queue;
  }

  /** Owner-only scoped pause (blocks new writes in scope; preserves existing obligations). */
  setScopePause(
    actor: Principal,
    scope: DirectPauseScope,
    paused: boolean,
  ): { ok: true; paused: boolean } | { ok: false; reason: "forbidden" } {
    if (actor.kind !== "owner") return { ok: false, reason: "forbidden" };
    if (paused) this.pausedScopes.add(scope);
    else this.pausedScopes.delete(scope);
    return { ok: true, paused };
  }

  isScopePaused(scope: DirectPauseScope): boolean {
    return this.pausedScopes.has(scope);
  }

  /** Owner manual takeover for an existing order (works even while scoped pause is active). */
  takeoverOrder(
    actor: Principal,
    orderId: string,
    reason: string,
  ): { ok: true; order: DirectOrderState } | { ok: false; reason: "forbidden" | "not_found" } {
    if (actor.kind !== "owner") return { ok: false, reason: "forbidden" };
    const order = this.orders.get(orderId);
    if (!order) return { ok: false, reason: "not_found" };
    order.ownerTakeover = true;
    order.takeoverReason = reason;
    return { ok: true, order };
  }

  /**
   * Wire a confirmed customer payment receipt:
   * - Blocked for brand-new orders if `new_china_orders` scope is paused.
   * - One paid order produces ONE actionable procurement task (`buy:<orderId>`).
   * - Appends immutable cash + liability fact (never earned revenue on receipt).
   */
  recordConfirmedReceipt(
    input: ConfirmedReceiptInput,
  ):
    | { outcome: "recorded"; order: DirectOrderState }
    | { outcome: "duplicate_receipt"; order: DirectOrderState }
    | { outcome: "scope_paused" } {
    const existing =
      this.orders.get(input.orderId) ??
      (this.seenReceipts.has(input.receiptRef)
        ? [...this.orders.values()].find((o) => o.receiptRef === input.receiptRef)
        : undefined);
    if (existing) {
      // Re-ingesting repeated event keeps a single deduplicated row in the queue
      this.queue.ingest({
        actionableId: `buy:${existing.orderId}`,
        category: "procurement_buy",
        urgency: "high",
        occurredAt: input.occurredAt,
        title: `Purchase ${existing.orderId}`,
        domainHandlerId: "procurement.record_purchase",
        entityRef: existing.orderId,
      });
      return { outcome: "duplicate_receipt", order: existing };
    }

    if (this.pausedScopes.has("new_china_orders")) {
      return { outcome: "scope_paused" };
    }

    const order: DirectOrderState = {
      orderId: input.orderId,
      direction: input.direction,
      period: input.period,
      orderedQty: input.orderedQty,
      handedOverQty: 0,
      paidAmountMinor: input.paidAmountMinor,
      receiptRef: input.receiptRef,
      purchased: false,
      purchaseRef: null,
      unitCostMinor: null,
      cancelledQty: 0,
      refundedMinor: 0,
      ownerTakeover: false,
      takeoverReason: null,
    };
    this.orders.set(input.orderId, order);
    this.seenReceipts.add(input.receiptRef);

    // Append-only cash advance fact (never erased on later refund/cancellation)
    this.financeFacts.push({
      id: `receipt:${input.orderId}:${input.receiptRef}`,
      direction: input.direction,
      period: input.period,
      recognizedRevenueMinor: 0,
      recognizedCostMinor: 0,
      cashDeltaMinor: input.paidAmountMinor,
      liabilityDeltaMinor: input.paidAmountMinor,
      receivableDeltaMinor: 0,
      inventoryDeltaMinor: 0,
    });

    this.queue.ingest({
      actionableId: `buy:${input.orderId}`,
      category: "procurement_buy",
      urgency: "high",
      occurredAt: input.occurredAt,
      title: `Purchase ${input.orderId}`,
      domainHandlerId: "procurement.record_purchase",
      entityRef: input.orderId,
    });

    return { outcome: "recorded", order };
  }

  /**
   * Execute manual owner purchase via the shared queue's canonical handler.
   * Rejects competing/duplicate purchases and orders already cancelled before buy.
   */
  async executeOwnerPurchase(
    actor: Principal,
    input: OwnerPurchaseInput,
  ): Promise<ExecuteQueueActionResult> {
    return this.queue.execute(
      `buy:${input.orderId}`,
      actor,
      "procurement.record_purchase",
      async () => {
        const order = this.orders.get(input.orderId);
        if (!order) return { ok: false, reason: "order_not_found" };
        if (order.purchased) return { ok: false, reason: "competing_purchase_rejected" };
        if (order.cancelledQty >= order.orderedQty) {
          return { ok: false, reason: "cancelled_before_purchase" };
        }

        order.purchased = true;
        order.purchaseRef = input.purchaseRef;
        order.unitCostMinor = Math.round(input.totalCostMinor / order.orderedQty);

        this.financeFacts.push({
          id: `purchase:${input.orderId}:${input.purchaseRef}`,
          direction: order.direction,
          period: order.period,
          recognizedRevenueMinor: 0,
          recognizedCostMinor: 0,
          cashDeltaMinor: -input.totalCostMinor,
          liabilityDeltaMinor: 0,
          receivableDeltaMinor: 0,
          inventoryDeltaMinor: input.totalCostMinor,
        });
        return { ok: true };
      },
      input.occurredAt,
    );
  }

  /**
   * Record physical handover (supports partial handover — only handed-over units
   * recognize revenue and cost; remaining units stay open).
   */
  recordHandover(
    actor: Principal,
    input: PartialHandoverInput,
  ):
    | { outcome: "recorded"; remainingQty: number }
    | { outcome: "duplicate" }
    | { outcome: "forbidden" | "invalid_qty" | "not_purchased" } {
    if (actor.kind !== "owner") return { outcome: "forbidden" };
    if (this.seenHandovers.has(input.handoverKey)) return { outcome: "duplicate" };

    const order = this.orders.get(input.orderId);
    if (!order || !order.purchased || order.unitCostMinor === null) {
      return { outcome: "not_purchased" };
    }
    const remainingBefore = order.orderedQty - order.handedOverQty - order.cancelledQty;
    if (input.qty <= 0 || input.qty > remainingBefore) {
      return { outcome: "invalid_qty" };
    }

    this.seenHandovers.add(input.handoverKey);
    order.handedOverQty += input.qty;

    const unitPriceMinor = Math.round(order.paidAmountMinor / order.orderedQty);
    const recognizedRevenue = unitPriceMinor * input.qty;
    const recognizedCost = order.unitCostMinor * input.qty;

    this.financeFacts.push({
      id: `handover:${input.orderId}:${input.handoverKey}`,
      direction: order.direction,
      period: order.period,
      recognizedRevenueMinor: recognizedRevenue,
      recognizedCostMinor: recognizedCost,
      cashDeltaMinor: 0,
      liabilityDeltaMinor: -recognizedRevenue,
      receivableDeltaMinor: 0,
      inventoryDeltaMinor: -recognizedCost,
    });

    return {
      outcome: "recorded",
      remainingQty: order.orderedQty - order.handedOverQty - order.cancelledQty,
    };
  }

  /**
   * Open a cancellation/refund obligation for unfulfilled units and enqueue ONE
   * critical refund payout item on the owner queue.
   */
  requestCancellationAndRefund(
    input: RefundRequestInput,
  ): { outcome: "queued"; actionableId: string } | { outcome: "rejected"; reason: string } {
    const order = this.orders.get(input.orderId);
    if (!order) return { outcome: "rejected", reason: "order_not_found" };

    const remainingOpen = order.orderedQty - order.handedOverQty - order.cancelledQty;
    if (input.cancelQty <= 0 || input.cancelQty > remainingOpen) {
      return { outcome: "rejected", reason: "invalid_cancel_qty" };
    }
    if (input.refundAmountMinor <= 0 || order.refundedMinor + input.refundAmountMinor > order.paidAmountMinor) {
      return { outcome: "rejected", reason: "refund_exceeds_paid" };
    }

    const key = `${input.orderId}:${input.refundId}`;
    if (this.pendingRefunds.has(key)) {
      return { outcome: "rejected", reason: "duplicate_refund_request" };
    }

    order.cancelledQty += input.cancelQty;
    this.pendingRefunds.set(key, {
      orderId: input.orderId,
      refundId: input.refundId,
      amountMinor: input.refundAmountMinor,
      settled: false,
    });

    const actionableId = `refund:${key}`;
    this.queue.ingest({
      actionableId,
      category: "exception_reconcile",
      urgency: "critical",
      occurredAt: input.occurredAt,
      title: `Refund ${input.orderId} (${input.refundId})`,
      domainHandlerId: "refunds.confirm_transfer",
      entityRef: key,
    });

    return { outcome: "queued", actionableId };
  }

  /**
   * Execute manual owner refund payout via the shared queue.
   * Settled obligation disappears from open queue WITHOUT erasing original cash receipt evidence.
   * Rejects duplicate transfer references or repeated execution.
   */
  async executeRefundPayout(
    actor: Principal,
    input: RefundPayoutInput,
  ): Promise<ExecuteQueueActionResult> {
    const key = `${input.orderId}:${input.refundId}`;
    const actionableId = `refund:${key}`;

    return this.queue.execute(
      actionableId,
      actor,
      "refunds.confirm_transfer",
      async () => {
        const order = this.orders.get(input.orderId);
        const refund = this.pendingRefunds.get(key);
        if (!order || !refund) return { ok: false, reason: "refund_not_found" };
        if (refund.settled || this.seenRefundTransfers.has(input.transferRef)) {
          return { ok: false, reason: "duplicate_refund_rejected" };
        }

        refund.settled = true;
        this.seenRefundTransfers.add(input.transferRef);
        order.refundedMinor += refund.amountMinor;

        // Append-only payout fact — original receipt fact remains untouched!
        this.financeFacts.push({
          id: `refund:${key}:${input.transferRef}`,
          direction: order.direction,
          period: order.period,
          recognizedRevenueMinor: 0,
          recognizedCostMinor: 0,
          cashDeltaMinor: -refund.amountMinor,
          liabilityDeltaMinor: -refund.amountMinor,
          receivableDeltaMinor: 0,
          inventoryDeltaMinor: 0,
        });

        return { ok: true };
      },
      input.occurredAt,
    );
  }

  getOrder(orderId: string): DirectOrderState | undefined {
    return this.orders.get(orderId);
  }

  /** Read-only view of all append-only financial facts (original cash evidence preserved). */
  getFinanceFacts(): readonly VerifiedFinanceFact[] {
    return this.financeFacts;
  }

  /** Build the A06.1 finance dashboard projection directly from recorded direct-order facts. */
  getFinanceReport(
    period: ReportPeriod,
    channel: ReportChannelFilter = "china_aggregate",
    opts?: { ownerTime?: OwnerTimeInput; metrics?: FinanceMetricsInput },
  ): A061FinanceReport {
    return buildA061FinanceReport({
      period,
      channel,
      facts: this.financeFacts,
      ...(opts?.ownerTime !== undefined ? { ownerTime: opts.ownerTime } : {}),
      ...(opts?.metrics !== undefined ? { metrics: opts.metrics } : {}),
    });
  }
}

// Step 14.4. China direct-order wiring into OwnerActionQueue (A03.1) and
// A06.1 finance projection, with scoped pause and manual takeover
// (S11.03a, S11.04a, S08.04a).
import { describe, expect, it } from "vitest";
import type { Principal } from "../src/auth/policy";
import { DirectChinaCoordinator } from "../src/admin/direct";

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

describe("Step 14.4 — China direct-order queue & finance wiring", () => {
  it("creates one actionable task per paid order, rejects competing purchase & duplicate refund, and preserves original cash evidence", async () => {
    const coord = new DirectChinaCoordinator();

    // 1. Confirmed receipt for 2 units @ 150 TJS = 300 TJS (30_000 minor)
    const r1 = coord.recordConfirmedReceipt({
      orderId: "ord-cn-1",
      direction: "china_catalog",
      period: "month",
      orderedQty: 2,
      paidAmountMinor: 30_000,
      receiptRef: "bank-tx-1001",
      occurredAt: "2026-12-19T08:00:00.000Z",
    });
    expect(r1.outcome).toBe("recorded");

    // Repeated receipt event for same order produces ONE actionable task (not two)
    const rDup = coord.recordConfirmedReceipt({
      orderId: "ord-cn-1",
      direction: "china_catalog",
      period: "month",
      orderedQty: 2,
      paidAmountMinor: 30_000,
      receiptRef: "bank-tx-1001",
      occurredAt: "2026-12-19T08:01:00.000Z",
    });
    expect(rDup.outcome).toBe("duplicate_receipt");
    expect(coord.queue.listOpen()).toHaveLength(1);
    expect(coord.queue.listOpen()[0]?.actionableId).toBe("buy:ord-cn-1");

    // Advance receipt increases cash & liability, NOT recognized revenue
    const afterReceipt = coord.getFinanceReport("month", "china_catalog");
    expect(afterReceipt.cashBalanceMinor).toBe(30_000);
    expect(afterReceipt.liabilitiesMinor).toBe(30_000);
    expect(afterReceipt.recognizedRevenueMinor).toBe(0);

    // 2. Owner purchase (2 units total cost 18_000 minor = 9_000/unit); agent blocked
    expect(
      await coord.executeOwnerPurchase(AGENT, {
        orderId: "ord-cn-1",
        purchaseRef: "1688-po-1",
        totalCostMinor: 18_000,
        occurredAt: "2026-12-19T09:00:00.000Z",
      }),
    ).toEqual({ outcome: "forbidden" });

    const p1 = await coord.executeOwnerPurchase(OWNER, {
      orderId: "ord-cn-1",
      purchaseRef: "1688-po-1",
      totalCostMinor: 18_000,
      occurredAt: "2026-12-19T09:05:00.000Z",
    });
    expect(p1.outcome).toBe("completed");
    expect(coord.queue.listOpen()).toHaveLength(0);

    // Competing second purchase attempt rejected cleanly
    const pCompeting = await coord.executeOwnerPurchase(OWNER, {
      orderId: "ord-cn-1",
      purchaseRef: "1688-po-2",
      totalCostMinor: 18_000,
      occurredAt: "2026-12-19T09:06:00.000Z",
    });
    expect(pCompeting.outcome).toBe("already_completed");

    // 3. Partial handover of 1 of 2 units recognizes half revenue (15_000) & half cost (9_000)
    const h1 = coord.recordHandover(OWNER, {
      orderId: "ord-cn-1",
      handoverKey: "ho-1",
      qty: 1,
      occurredAt: "2026-12-25T10:00:00.000Z",
    });
    expect(h1).toEqual({ outcome: "recorded", remainingQty: 1 });

    // 4. Cancel remaining 1 unit and enqueue refund (15_000 minor)
    const req = coord.requestCancellationAndRefund({
      orderId: "ord-cn-1",
      refundId: "rf-1",
      cancelQty: 1,
      refundAmountMinor: 15_000,
      occurredAt: "2026-12-26T10:00:00.000Z",
    });
    expect(req).toEqual({ outcome: "queued", actionableId: "refund:ord-cn-1:rf-1" });
    expect(coord.queue.listOpen()).toHaveLength(1);

    // Duplicate refund request rejected
    expect(
      coord.requestCancellationAndRefund({
        orderId: "ord-cn-1",
        refundId: "rf-1",
        cancelQty: 1,
        refundAmountMinor: 15_000,
        occurredAt: "2026-12-26T10:01:00.000Z",
      }),
    ).toEqual({ outcome: "rejected", reason: "invalid_cancel_qty" });

    // 5. Execute refund payout: settled obligation disappears from open queue
    const pay1 = await coord.executeRefundPayout(OWNER, {
      orderId: "ord-cn-1",
      refundId: "rf-1",
      transferRef: "bank-out-5001",
      occurredAt: "2026-12-26T12:00:00.000Z",
    });
    expect(pay1.outcome).toBe("completed");
    expect(coord.queue.listOpen()).toHaveLength(0);

    // Duplicate refund payout rejected
    const payDup = await coord.executeRefundPayout(OWNER, {
      orderId: "ord-cn-1",
      refundId: "rf-1",
      transferRef: "bank-out-5002",
      occurredAt: "2026-12-26T12:05:00.000Z",
    });
    expect(payDup.outcome).toBe("already_completed");

    // Original cash receipt evidence is preserved (append-only)
    const facts = coord.getFinanceFacts();
    expect(facts.some((f) => f.id === "receipt:ord-cn-1:bank-tx-1001" && f.cashDeltaMinor === 30_000)).toBe(
      true,
    );

    // Final A06.1 projection:
    // Cash: +30_000 - 18_000 - 15_000 = -3_000; Liability: 30_000 - 15_000 - 15_000 = 0
    // Recognized: rev 15_000, cost 9_000 => netProfit 6_000; Inventory remaining: 9_000
    const finalReport = coord.getFinanceReport("month", "china_catalog");
    expect(finalReport.recognizedRevenueMinor).toBe(15_000);
    expect(finalReport.recognizedCostMinor).toBe(9_000);
    expect(finalReport.netProfitMinor).toBe(6_000);
    expect(finalReport.liabilitiesMinor).toBe(0);
    expect(finalReport.inventoryValueMinor).toBe(9_000);
    expect(finalReport.cashBalanceMinor).toBe(-3_000);
  });

  it("enforces scoped pause on new China orders while allowing owner manual takeover on existing paid obligations", async () => {
    const coord = new DirectChinaCoordinator();

    // Existing paid order before pause
    coord.recordConfirmedReceipt({
      orderId: "ord-existing",
      direction: "custom_agency",
      period: "week",
      orderedQty: 1,
      paidAmountMinor: 20_000,
      receiptRef: "tx-existing",
      occurredAt: "2026-12-19T08:00:00.000Z",
    });

    // Non-owner cannot pause
    expect(coord.setScopePause(AGENT, "new_china_orders", true)).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(coord.setScopePause(OWNER, "new_china_orders", true)).toEqual({
      ok: true,
      paused: true,
    });

    // New China order is blocked while paused
    expect(
      coord.recordConfirmedReceipt({
        orderId: "ord-new-blocked",
        direction: "custom_agency",
        period: "week",
        orderedQty: 1,
        paidAmountMinor: 10_000,
        receiptRef: "tx-new",
        occurredAt: "2026-12-19T09:00:00.000Z",
      }),
    ).toEqual({ outcome: "scope_paused" });

    // Owner manual takeover continues existing paid obligation cleanly
    expect(coord.takeoverOrder(AGENT, "ord-existing", "agent_try")).toEqual({
      ok: false,
      reason: "forbidden",
    });
    const taken = coord.takeoverOrder(OWNER, "ord-existing", "supplier_rate_check");
    expect(taken.ok).toBe(true);
    if (taken.ok) {
      expect(taken.order.ownerTakeover).toBe(true);
      expect(taken.order.takeoverReason).toBe("supplier_rate_check");
    }

    const bought = await coord.executeOwnerPurchase(OWNER, {
      orderId: "ord-existing",
      purchaseRef: "po-takeover-1",
      totalCostMinor: 14_000,
      occurredAt: "2026-12-19T10:00:00.000Z",
    });
    expect(bought.outcome).toBe("completed");
    expect(coord.queue.listOpen()).toHaveLength(0);
  });
});

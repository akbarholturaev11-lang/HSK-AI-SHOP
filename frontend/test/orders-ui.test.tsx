// Step 9.6: C08.1-C08.4 Customer Orders screen UI tests.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { C08OrdersScreen, type C08OrderSummaryItem } from "../src/orders";

const UZBEK_RE = /[ўЎʻʼ]/;

const PARTIAL_AND_CASE_ORDER: C08OrderSummaryItem = {
  orderId: "ord_c08_01",
  orderRef: "HSK-20261219-O96A01",
  tab: "active",
  itemTitle: "Маҷмӯи китобҳои HSK 3",
  orderedQty: 2,
  receivedQty: 1,
  isPartialReceipt: true,
  isCompleted: false,
  headlinePriority: "pending_case",
  paymentFact: {
    paymentState: "verified_paid",
    verifiedPaidTjsMinor: 20000,
    quotedTotalTjsMinor: 20000,
  },
  procurementState: "purchased",
  logisticsState: "in_transit",
  eta: { status: "unknown", isoDate: null },
  pendingCase: {
    caseId: "case_96_01",
    kind: "dispute",
    status: "under_review",
    summary: "Китоби дуюм намерасад",
  },
};

describe("9.6 C08.1-C08.4 Orders UI", () => {
  it("renders tabs, non-blocking channel repair banner, pending case priority without hiding payment, partial receipt, and unknown ETA (TJ)", () => {
    const html = renderToString(
      <C08OrdersScreen
        locale="tj"
        activeTab="active"
        channelNeedsRepair
        activeOrders={[PARTIAL_AND_CASE_ORDER]}
        requestOrders={[]}
        historyOrders={[]}
      />,
    );

    expect(html).toContain('data-c08-orders-screen="true"');
    expect(html).toContain('data-c08-channel-repair="true"');
    expect(html).toContain('data-c08-tab="active"');
    expect(html).toContain('data-c08-tab="requests"');
    expect(html).toContain('data-c08-tab="history"');
    expect(html).toContain('data-c08-pending-case="true"');
    expect(html).toContain('data-c08-payment-fact="true"');
    expect(html).toContain("200.00 TJS");
    expect(html).toContain('data-c08-partial-receipt="true"');
    expect(html).toContain("(1/2)");
    expect(html).not.toContain('data-c08-completed-badge="true"');
    expect(html).toContain('data-c08-eta="unknown"');
    expect(UZBEK_RE.test(html)).toBe(false);
  });

  it("renders RU locale cleanly with zero Uzbek characters", () => {
    const html = renderToString(
      <C08OrdersScreen
        locale="ru"
        activeTab="requests"
        channelNeedsRepair={false}
        activeOrders={[]}
        requestOrders={[]}
        historyOrders={[]}
      />,
    );

    expect(html).toContain('data-c08-active-tab="requests"');
    expect(html).toContain('data-c08-empty="true"');
    expect(html).not.toContain('data-c08-channel-repair="true"');
    expect(UZBEK_RE.test(html)).toBe(false);
  });
});

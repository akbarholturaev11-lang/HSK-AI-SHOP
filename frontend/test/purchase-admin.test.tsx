// Step 11.1. A03.3 Exact source comparison & owner-only manual purchase UI tests (TJ + RU).
import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  A033ManualPurchase,
  PURCHASE_ADMIN_COPY,
  type PurchaseTaskView,
} from "../src/admin/purchase";

const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

const SAMPLE_TASKS: PurchaseTaskView[] = [
  {
    taskId: "pt_agency_100",
    orderRef: "ORD-AGENCY-100",
    contractKind: "custom_agency",
    exactVariant: "Blue Ceramic Kettle 1.5L",
    quantity: 1,
    approvedCeilingMinor: 70_00,
    ceilingCurrency: "TJS",
    cargoInstructions: "Yiwu Warehouse B -> Dushanbe",
    sources: [
      {
        id: "ps_1",
        supplierName: "1688 Factory A",
        sourceRef: "supplier://1688/offer/111",
        unitCostMinor: 60_00,
        currency: "TJS",
        revalidatedAt: "2026-12-19T12:00:00Z",
      },
    ],
    attemptStatus: "confirmed_purchased",
    externalOrderId: "EXT-1688-9001",
    actualCostMinor: 60_00,
    actualCurrency: "TJS",
    actualQty: 1,
    purchasedAt: "2026-12-19T12:15:00Z",
    hasPriceDiscrepancy: true,
    customerPaidTjsMinor: 100_00,
    agencyFeeEarnedTjsMinor: 30_00,
    unusedPrincipalOwedTjsMinor: 10_00,
  },
  {
    taskId: "pt_timeout_200",
    orderRef: "ORD-SALAM-200",
    contractKind: "salam",
    exactVariant: "USB-C Cable 2m Black",
    quantity: 5,
    approvedCeilingMinor: 120_00,
    ceilingCurrency: "CNY",
    cargoInstructions: "Guangzhou Cargo 7 -> Dushanbe",
    sources: [
      {
        id: "ps_2",
        supplierName: "Taobao Direct",
        sourceRef: "supplier://taobao/item/222",
        unitCostMinor: 24_00,
        currency: "CNY",
        revalidatedAt: "2026-12-19T12:05:00Z",
      },
    ],
    attemptStatus: "outcome_unknown",
  },
];

describe("Step 11.1 A03.3 Manual Purchase UI", () => {
  it("renders TJ and RU copy cleanly with zero Uzbek characters, showing 100/30/10 agency settlement and price discrepancy", () => {
    const htmlTj = renderToString(
      <A033ManualPurchase locale="tj" actorRole="owner" tasks={SAMPLE_TASKS} />,
    );
    const htmlRu = renderToString(
      <A033ManualPurchase locale="ru" actorRole="owner" tasks={SAMPLE_TASKS} />,
    );

    expect(htmlTj).not.toMatch(UZBEK_RE);
    expect(htmlRu).not.toMatch(UZBEK_RE);

    expect(htmlTj).toContain("EXT-1688-9001");
    expect(htmlTj).toContain("100.00 TJS");
    expect(htmlTj).toContain("30.00 TJS");
    expect(htmlTj).toContain("10.00 TJS");
    expect(htmlTj).toContain(PURCHASE_ADMIN_COPY.tj.discrepancyNote);

    expect(htmlRu).toContain("EXT-1688-9001");
    expect(htmlRu).toContain(PURCHASE_ADMIN_COPY.ru.timeoutUnknownBanner);
  });

  it("blocks second-buy button when attempt is outcome_unknown while keeping late-confirmation reconciliation available", () => {
    const html = renderToString(
      <A033ManualPurchase locale="ru" actorRole="owner" tasks={SAMPLE_TASKS.slice(1, 2)} />,
    );
    expect(html).toContain('data-status="outcome_unknown"');
    expect(html).not.toContain('data-action="start-purchase"');
    expect(html).toContain('data-action="confirm-purchase"');
  });

  it("allows agent to prepare/revalidate exact sources without blocking the screen, while hiding owner-only spend controls", () => {
    const htmlAgent = renderToString(
      <A033ManualPurchase locale="tj" actorRole="agent" tasks={SAMPLE_TASKS} />,
    );
    expect(htmlAgent).toContain(PURCHASE_ADMIN_COPY.tj.revalidateSourceButton);
    expect(htmlAgent).toContain(PURCHASE_ADMIN_COPY.tj.ownerSpendOnlyNote);
    expect(htmlAgent).not.toContain('data-testid="owner-purchase-controls"');
    expect(htmlAgent).not.toContain('data-action="start-purchase"');
  });
});

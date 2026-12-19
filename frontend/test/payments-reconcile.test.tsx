// Step 10.7. A06.2 Owner-only actual bank evidence reconciliation UI tests (TJ + RU).
import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  A062PaymentReconciliation,
  PAYMENTS_RECONCILE_COPY,
  type ReconciliationItemView,
} from "../src/admin/payments";

const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

const SAMPLE_ITEMS: ReconciliationItemView[] = [
  {
    instructionId: "pin_short_100",
    orderRef: "ORD-100-SHORT",
    currency: "TJS",
    expectedDueMinor: 100_00,
    confirmedTotalMinor: 70_00,
    shortfallMinor: 30_00,
    excessTotalMinor: 0,
    pendingExcessRefundMinor: 0,
    hasLateVerifiedFunds: false,
    hasRejectedReceipt: true,
    hasAmbiguousHold: false,
    receivingSnapshot: {
      version: 1,
      bankName: "Alif Bank",
      recipientName: "Akbarshoh Kholturaev",
      accountOrCard: "20202972000000012345",
    },
  },
  {
    instructionId: "pin_excess_110",
    orderRef: "ORD-100-EXCESS",
    currency: "TJS",
    expectedDueMinor: 100_00,
    confirmedTotalMinor: 110_00,
    shortfallMinor: 0,
    excessTotalMinor: 10_00,
    pendingExcessRefundMinor: 10_00,
    hasLateVerifiedFunds: true,
    hasRejectedReceipt: false,
    hasAmbiguousHold: true,
    receivingSnapshot: {
      version: 2,
      bankName: "Eskhata Bank",
      recipientName: "Akbarshoh Kholturaev",
      accountOrCard: "20202972000000099999",
    },
  },
];

describe("Step 10.7 A06.2 Payment Reconciliation UI", () => {
  it("renders TJ and RU copy cleanly with zero Uzbek characters, showing 70/100 shortfall, 110/100 excess refund liability, rejection & ambiguous safeguards", () => {
    const htmlTj = renderToString(
      <A062PaymentReconciliation locale="tj" isOwner={true} items={SAMPLE_ITEMS} />,
    );
    const htmlRu = renderToString(
      <A062PaymentReconciliation locale="ru" isOwner={true} items={SAMPLE_ITEMS} />,
    );

    expect(htmlTj).not.toMatch(UZBEK_RE);
    expect(htmlRu).not.toMatch(UZBEK_RE);

    expect(htmlTj).toContain("70.00 TJS");
    expect(htmlTj).toContain("30.00 TJS");
    expect(htmlTj).toContain(PAYMENTS_RECONCILE_COPY.tj.shortfallNote);

    expect(htmlRu).toContain("110.00 TJS");
    expect(htmlRu).toContain("10.00 TJS");
    expect(htmlRu).toContain(PAYMENTS_RECONCILE_COPY.ru.excessNote);

    expect(htmlRu).toContain("v2");
    expect(htmlRu).toContain(PAYMENTS_RECONCILE_COPY.ru.rejectedNote);
    expect(htmlRu).toContain(PAYMENTS_RECONCILE_COPY.ru.ambiguousNote);
    expect(htmlRu).toContain(PAYMENTS_RECONCILE_COPY.ru.lateNote);
  });

  it("blocks non-owner actors from viewing or acting on reconciliation controls", () => {
    const htmlBlocked = renderToString(
      <A062PaymentReconciliation locale="ru" isOwner={false} items={SAMPLE_ITEMS} />,
    );
    expect(htmlBlocked).toContain('data-owner-gate="blocked"');
    expect(htmlBlocked).toContain(PAYMENTS_RECONCILE_COPY.ru.ownerOnlyBlocked);
    expect(htmlBlocked).not.toContain("ORD-100-SHORT");
  });
});

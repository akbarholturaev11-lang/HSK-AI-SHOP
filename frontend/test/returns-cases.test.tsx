// Step 12.1. C10.1–C10.4 Customer returns/cancellation Active & History UI tests (TJ + RU).
import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  C10ReturnsView,
  RETURNS_UI_COPY,
  type ReturnCaseListItem,
} from "../src/returns";

const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

const SAMPLE_CASES: ReturnCaseListItem[] = [
  {
    caseId: "cs_active_001",
    orderRef: "ORD-CS-1",
    itemRef: "ITEM-1",
    quantity: 1,
    reasonCode: "defect_or_damaged",
    eligibleAmountMinor: 500_00,
    refundedMinor: 0,
    currency: "TJS",
    status: "active",
    supportAssisted: true,
    evidenceStatus: "unavailable_support_fallback",
  },
  {
    caseId: "cs_done_002",
    orderRef: "ORD-REF-3",
    itemRef: "ITEM-1",
    quantity: 1,
    reasonCode: "cancel_before_purchase",
    eligibleAmountMinor: 400_00,
    refundedMinor: 400_00,
    currency: "TJS",
    status: "refunded",
    supportAssisted: false,
    evidenceStatus: "provided",
  },
];

describe("Step 12.1 C10 Customer Returns & Cancellation UI", () => {
  it("renders TJ and RU Active/History views with zero Uzbek characters, support fallback without forced photo, and privacy guarantees", () => {
    const htmlTj = renderToString(<C10ReturnsView locale="tj" cases={SAMPLE_CASES} />);
    const htmlRu = renderToString(<C10ReturnsView locale="ru" cases={SAMPLE_CASES} />);

    expect(htmlTj).not.toMatch(UZBEK_RE);
    expect(htmlRu).not.toMatch(UZBEK_RE);

    expect(htmlTj).toContain('data-forced-photo="false"');
    expect(htmlTj).toContain('data-private-destination-redacted="true"');
    expect(htmlTj).toContain('data-support-fallback="true"');
    expect(htmlTj).toContain("cs_active_001");
    expect(htmlTj).toContain("cs_done_002");
    expect(htmlTj).toContain(RETURNS_UI_COPY.tj.supportFallbackNote);

    expect(htmlRu).toContain("500.00 TJS");
    expect(htmlRu).toContain("400.00 TJS");
    expect(htmlRu).toContain(RETURNS_UI_COPY.ru.transferEvidenceRequiredNote);
  });

  it("shows explicit notice when a LakLak order return is attempted via Shop", () => {
    const html = renderToString(
      <C10ReturnsView locale="ru" cases={[]} laklakOrderAttempted={true} />,
    );
    expect(html).toContain(RETURNS_UI_COPY.ru.laklakUnavailableNote);
  });
});

// Step 9.7: C07.1-C07.3 manual payment & C15.1-C15.4 payment history UI tests.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import {
  C07ManualPayment,
  C15PaymentHistory,
  type C07VerifiedInstruction,
  type C15ReceiptHistoryItem,
} from "../src/payments";

const UZBEK_RE = /[ўЎʻʼ]/;

const VERIFIED_INSTRUCTION: C07VerifiedInstruction = {
  receivingMethodId: "rm_alif_01",
  receivingRevision: 2,
  methodLabel: "Alif",
  recipientName: "HSK AI SHOP",
  accountMasked: "**** 1234",
  referenceCode: "HSK-20261219-P97",
  amountDueTjsMinor: 15000,
  currency: "TJS",
  expiresAt: "2026-12-20T10:00:00.000Z",
};

const SAMPLE_HISTORY: C15ReceiptHistoryItem[] = [
  {
    id: "prc_01",
    orderId: "ord_01",
    orderRef: "HSK-20261219-P97",
    evidenceId: "ev_rcpt_01",
    receivingRevision: 2,
    claimedAmountTjsMinor: 15000,
    status: "pending_review",
    createdAt: "2026-12-19T09:15:00.000Z",
  },
  {
    id: "prc_02",
    orderId: "ord_02",
    orderRef: "HSK-20261219-P98",
    evidenceId: "ev_rcpt_02",
    receivingRevision: 1,
    claimedAmountTjsMinor: 9000,
    status: "matched",
    isBuyout: true,
    createdAt: "2026-12-18T12:00:00.000Z",
  },
];

describe("9.7 C07 Manual payment & C15 Payment history UI", () => {
  it("hides instructions when P4 gate is unavailable and displays verified instructions + pending_review when available (TJ)", () => {
    const blockedHtml = renderToString(
      <C07ManualPayment
        locale="tj"
        orderId="ord_01"
        orderRef="HSK-20261219-P97"
        p4GateAvailable={false}
        instruction={VERIFIED_INSTRUCTION}
      />,
    );

    expect(blockedHtml).toContain('data-c07-gate-unavailable="true"');
    expect(blockedHtml).not.toContain('data-c07-instructions="true"');
    expect(blockedHtml).not.toContain("**** 1234");
    expect(UZBEK_RE.test(blockedHtml)).toBe(false);

    const activeHtml = renderToString(
      <C07ManualPayment
        locale="tj"
        orderId="ord_01"
        orderRef="HSK-20261219-P97"
        p4GateAvailable={true}
        instruction={VERIFIED_INSTRUCTION}
        uploadedReceiptStatus="pending_review"
        uploadedEvidenceId="ev_rcpt_01"
      />,
    );

    expect(activeHtml).toContain('data-c07-instructions="true"');
    expect(activeHtml).toContain('data-c07-receiving-revision="2"');
    expect(activeHtml).toContain("**** 1234");
    expect(activeHtml).toContain('data-c07-receipt-status="pending_review"');
    expect(activeHtml).toContain('data-c07-action="upload-receipt"');
    expect(UZBEK_RE.test(activeHtml)).toBe(false);
  });

  it("renders C15 private receipt history with filters and buyout badge cleanly in RU and TJ", () => {
    const ruAllHtml = renderToString(
      <C15PaymentHistory
        locale="ru"
        activeFilter="all"
        items={SAMPLE_HISTORY}
      />,
    );
    expect(ruAllHtml).toContain('data-c15-payment-history="true"');
    expect(ruAllHtml).toContain('data-c15-receipt="prc_01"');
    expect(ruAllHtml).toContain('data-c15-receipt="prc_02"');
    expect(ruAllHtml).toContain('data-c15-buyout="true"');
    expect(UZBEK_RE.test(ruAllHtml)).toBe(false);

    const tjPendingHtml = renderToString(
      <C15PaymentHistory
        locale="tj"
        activeFilter="pending_review"
        items={SAMPLE_HISTORY}
      />,
    );
    expect(tjPendingHtml).toContain('data-c15-receipt="prc_01"');
    expect(tjPendingHtml).not.toContain('data-c15-receipt="prc_02"');
    expect(UZBEK_RE.test(tjPendingHtml)).toBe(false);
  });
});

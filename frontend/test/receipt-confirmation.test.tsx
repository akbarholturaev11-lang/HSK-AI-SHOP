// Step 11.5. C09.3 Common per-unit receipt confirmation & storage notices UI tests (TJ + RU).
import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  C093ReceiptConfirmation,
  RECEIPT_CONFIRMATION_COPY,
  type ReceiptConfirmationView,
} from "../src/orders/receipt";

const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

const PARTIAL_VIEW: ReceiptConfirmationView = {
  orderRef: "ORD-REC-1",
  totalUnits: 2,
  receivedUnits: 1,
  disputedUnits: 0,
  status: "partially_received",
  reminder24hSent: true,
  attention72hSent: true,
  paidStorageStarted: true,
  storageExceptionOpen: false,
};

describe("Step 11.5 C09.3 Customer Receipt Confirmation UI", () => {
  it("renders TJ and RU copy with zero Uzbek characters, partial unit count open, no timer forfeiture, and direct-to-carrier storage note", () => {
    const htmlTj = renderToString(<C093ReceiptConfirmation locale="tj" receipt={PARTIAL_VIEW} />);
    const htmlRu = renderToString(<C093ReceiptConfirmation locale="ru" receipt={PARTIAL_VIEW} />);

    expect(htmlTj).not.toMatch(UZBEK_RE);
    expect(htmlRu).not.toMatch(UZBEK_RE);

    expect(htmlTj).toContain('data-timer-auto-complete="false"');
    expect(htmlTj).toContain('data-storage-shop-charge="false"');
    expect(htmlTj).toContain("1/2");
    expect(htmlTj).toContain(RECEIPT_CONFIRMATION_COPY.tj.partialHandoverNote);
    expect(htmlTj).toContain(RECEIPT_CONFIRMATION_COPY.tj.storageDirectCarrierNote);

    expect(htmlRu).toContain("1/2");
    expect(htmlRu).toContain(RECEIPT_CONFIRMATION_COPY.ru.noTimerForfeitureNote);
    expect(htmlRu).toContain(RECEIPT_CONFIRMATION_COPY.ru.attention72hNotice);
  });

  it("suppresses all reminder and storage notices once all units are received", () => {
    const html = renderToString(
      <C093ReceiptConfirmation
        locale="ru"
        receipt={{
          orderRef: "ORD-REC-DONE",
          totalUnits: 2,
          receivedUnits: 2,
          disputedUnits: 0,
          status: "received",
          reminder24hSent: true,
          attention72hSent: true,
          paidStorageStarted: true,
        }}
      />,
    );

    expect(html).toContain('data-notices-suppressed="true"');
    expect(html).toContain(RECEIPT_CONFIRMATION_COPY.ru.allReceivedLabel);
    expect(html).not.toContain(RECEIPT_CONFIRMATION_COPY.ru.reminder24hNotice);
    expect(html).not.toContain(RECEIPT_CONFIRMATION_COPY.ru.paidStorageStartedNotice);
  });

  it("surfaces storage exception notice while preserving lawful pickup rights", () => {
    const html = renderToString(
      <C093ReceiptConfirmation
        locale="tj"
        receipt={{
          orderRef: "ORD-STR-EX",
          totalUnits: 1,
          receivedUnits: 0,
          disputedUnits: 1,
          status: "open",
          storageExceptionOpen: true,
        }}
      />,
    );

    expect(html).toContain(RECEIPT_CONFIRMATION_COPY.tj.storageExceptionOpenNotice);
    expect(html).toContain('data-action="confirm-receipt"');
  });
});

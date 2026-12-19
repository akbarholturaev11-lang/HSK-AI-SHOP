// Step 11.5. C09.3 Common per-unit receipt confirmation, notices & storage responsibility view (TJ + RU).
import React from "react";
import { RECEIPT_CONFIRMATION_COPY, type ReceiptLocale } from "./copy";

export interface ReceiptConfirmationView {
  orderRef: string;
  totalUnits: number;
  receivedUnits: number;
  disputedUnits: number;
  status: "open" | "partially_received" | "received";
  reminder24hSent?: boolean;
  attention72hSent?: boolean;
  paidStorageStarted?: boolean;
  storageExceptionOpen?: boolean;
}

export interface C093ReceiptConfirmationProps {
  locale: ReceiptLocale;
  receipt: ReceiptConfirmationView;
}

export function C093ReceiptConfirmation({
  locale,
  receipt,
}: C093ReceiptConfirmationProps): React.ReactElement {
  const c = RECEIPT_CONFIRMATION_COPY[locale];
  const remainingUnits = Math.max(0, receipt.totalUnits - receipt.receivedUnits);
  const suppressNotices = remainingUnits === 0 || receipt.status === "received";

  return (
    <section
      data-screen="C09.3"
      data-status={receipt.status}
      data-timer-auto-complete="false"
      data-storage-shop-charge="false"
      data-notices-suppressed={suppressNotices ? "true" : "false"}
    >
      <h1>{c.title}</h1>
      <p data-testid="order-ref">{receipt.orderRef}</p>

      <div data-testid="unit-counts">
        <p>{`${c.unitsProgressLabel}: ${receipt.receivedUnits}/${receipt.totalUnits}`}</p>
        <p>{`${c.remainingUnitsLabel}: ${remainingUnits}`}</p>
        {receipt.disputedUnits > 0 ? (
          <p data-testid="disputed-units">{`${c.disputedUnitsLabel}: ${receipt.disputedUnits}`}</p>
        ) : null}
      </div>

      {receipt.status === "partially_received" ? (
        <p role="status" data-testid="partial-handover-note">
          {c.partialHandoverNote}
        </p>
      ) : null}

      <p data-testid="common-authority-note">{c.commonAuthorityNote}</p>
      <p data-testid="no-timer-forfeiture-note">{c.noTimerForfeitureNote}</p>

      {!suppressNotices ? (
        <div data-testid="active-notices">
          {receipt.reminder24hSent ? <p role="status">{c.reminder24hNotice}</p> : null}
          {receipt.attention72hSent ? <p role="alert">{c.attention72hNotice}</p> : null}
          {receipt.paidStorageStarted ? (
            <div data-testid="storage-notice">
              <p role="alert">{c.paidStorageStartedNotice}</p>
              <p>{c.storageDirectCarrierNote}</p>
            </div>
          ) : null}
        </div>
      ) : (
        <p data-testid="all-received">{c.allReceivedLabel}</p>
      )}

      {receipt.storageExceptionOpen ? (
        <p role="alert" data-testid="storage-exception">
          {c.storageExceptionOpenNotice}
        </p>
      ) : null}

      {remainingUnits > 0 ? (
        <div data-testid="receipt-actions">
          <button type="button" data-action="confirm-receipt">
            {c.confirmReceiptButton}
          </button>
          <button type="button" data-action="report-issue">
            {c.reportIssueButton}
          </button>
        </div>
      ) : null}
    </section>
  );
}

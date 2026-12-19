// Step 10.7. A06.2 Owner-only actual bank evidence reconciliation view (TJ + RU).
import React from "react";
import { PAYMENTS_RECONCILE_COPY, type PaymentsLocale } from "./copy";

export interface ReconciliationItemView {
  instructionId: string;
  orderRef: string;
  currency: string;
  expectedDueMinor: number;
  confirmedTotalMinor: number;
  shortfallMinor: number;
  excessTotalMinor: number;
  pendingExcessRefundMinor: number;
  hasLateVerifiedFunds: boolean;
  hasRejectedReceipt: boolean;
  hasAmbiguousHold: boolean;
  receivingSnapshot: {
    version: number;
    bankName: string;
    recipientName: string;
    accountOrCard: string;
  };
  privateReceiptRef?: string | null;
}

export interface A062PaymentReconciliationProps {
  locale: PaymentsLocale;
  isOwner: boolean;
  items: readonly ReconciliationItemView[];
  onVerifyBank?: (instructionId: string) => void;
  onRejectReceipt?: (instructionId: string) => void;
  onSettleExcess?: (instructionId: string) => void;
}

function formatMinor(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function A062PaymentReconciliation({
  locale,
  isOwner,
  items,
  onVerifyBank,
  onRejectReceipt,
  onSettleExcess,
}: A062PaymentReconciliationProps): React.ReactElement {
  const c = PAYMENTS_RECONCILE_COPY[locale];

  if (!isOwner) {
    return (
      <section data-screen="A06.2" data-owner-gate="blocked">
        <h1>{c.title}</h1>
        <p role="alert">{c.ownerOnlyBlocked}</p>
      </section>
    );
  }

  return (
    <section data-screen="A06.2" data-owner-gate="allowed">
      <header>
        <h1>{c.title}</h1>
        <p>{c.subtitle}</p>
        <p data-testid="owner-only-notice">{c.ownerOnlyNotice}</p>
        <p data-testid="screenshot-not-proof">{c.screenshotNotProofNote}</p>
      </header>

      <ul>
        {items.map((item) => {
          const snapshotMeta = `${item.receivingSnapshot.bankName} · ${item.receivingSnapshot.recipientName} · ${item.receivingSnapshot.accountOrCard} · ${c.versionPrefix} v${item.receivingSnapshot.version}`;
          const dueText = `${c.expectedDueLabel}: ${formatMinor(item.expectedDueMinor, item.currency)}`;
          const confirmedText = `${c.confirmedLabel}: ${formatMinor(item.confirmedTotalMinor, item.currency)}`;
          const shortfallText = `${c.shortfallLabel}: ${formatMinor(item.shortfallMinor, item.currency)}`;
          const excessText = `${c.excessRefundLabel}: ${formatMinor(item.pendingExcessRefundMinor, item.currency)}`;

          return (
            <li key={item.instructionId} data-instruction-id={item.instructionId}>
              <h2>{`${c.orderLabel}: ${item.orderRef}`}</h2>
              <p>{`${c.receivingSnapshotTitle}: ${snapshotMeta}`}</p>

              <div data-testid="reconciliation-figures">
                <span>{dueText}</span>
                {" | "}
                <span>{confirmedText}</span>
                {item.shortfallMinor > 0 && item.confirmedTotalMinor > 0 ? (
                  <>
                    {" | "}
                    <strong data-status="partial_shortfall">{shortfallText}</strong>
                  </>
                ) : null}
                {item.pendingExcessRefundMinor > 0 ? (
                  <>
                    {" | "}
                    <strong data-status="excess_refund_liability">{excessText}</strong>
                  </>
                ) : null}
              </div>

              {item.shortfallMinor > 0 && item.confirmedTotalMinor > 0 ? (
                <p data-note="shortfall">{c.shortfallNote}</p>
              ) : null}
              {item.pendingExcessRefundMinor > 0 ? (
                <p data-note="excess">{c.excessNote}</p>
              ) : null}
              {item.hasLateVerifiedFunds ? <p data-note="late">{c.lateNote}</p> : null}
              {item.hasRejectedReceipt ? <p data-note="rejected">{c.rejectedNote}</p> : null}
              {item.hasAmbiguousHold ? <p data-note="ambiguous">{c.ambiguousNote}</p> : null}

              <div>
                <button type="button" onClick={() => onVerifyBank?.(item.instructionId)}>
                  {c.verifyButton}
                </button>
                <button type="button" onClick={() => onRejectReceipt?.(item.instructionId)}>
                  {c.rejectButton}
                </button>
                {item.pendingExcessRefundMinor > 0 ? (
                  <button type="button" onClick={() => onSettleExcess?.(item.instructionId)}>
                    {c.settleExcessButton}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Step 12.1. C10.1–C10.4 Customer returns/cancellation Active & History view (TJ + RU).
import React from "react";
import { RETURNS_UI_COPY, type ReturnsLocale } from "./copy";

export interface ReturnCaseListItem {
  caseId: string;
  orderRef: string;
  itemRef: string;
  quantity: number;
  reasonCode: string;
  eligibleAmountMinor: number;
  refundedMinor: number;
  currency: string;
  status: "active" | "refunded" | "closed";
  supportAssisted: boolean;
  evidenceStatus: "provided" | "unavailable_support_fallback";
}

export interface C10ReturnsViewProps {
  locale: ReturnsLocale;
  cases: ReturnCaseListItem[];
  laklakOrderAttempted?: boolean;
}

function formatMoney(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function C10ReturnsView({
  locale,
  cases,
  laklakOrderAttempted = false,
}: C10ReturnsViewProps): React.ReactElement {
  const c = RETURNS_UI_COPY[locale];
  const activeCases = cases.filter((item) => item.status === "active");
  const historyCases = cases.filter((item) => item.status !== "active");

  return (
    <section
      data-screen="C10"
      data-private-destination-redacted="true"
      data-requires-transfer-evidence="true"
      data-forced-photo="false"
    >
      <h1>{c.title}</h1>
      <p data-testid="no-forced-photo">{c.noForcedPhotoNote}</p>
      <p data-testid="transfer-evidence-note">{c.transferEvidenceRequiredNote}</p>
      <p data-testid="privacy-note">{c.privateDestinationHiddenNote}</p>

      {laklakOrderAttempted ? (
        <p role="alert" data-testid="laklak-blocked">
          {c.laklakUnavailableNote}
        </p>
      ) : null}

      <div data-testid="active-cases">
        <h2>{`${c.activeTabLabel} (${activeCases.length})`}</h2>
        {activeCases.length === 0 ? (
          <p>{c.emptyActiveText}</p>
        ) : (
          <ul>
            {activeCases.map((item) => (
              <li
                key={item.caseId}
                data-case-id={item.caseId}
                data-support-fallback={item.supportAssisted ? "true" : "false"}
              >
                <span>{`${c.caseLabel}: ${item.caseId} | ${c.orderLabel}: ${item.orderRef}/${item.itemRef}`}</span>
                <span>{`${c.quantityLabel}: ${item.quantity} | ${c.amountLabel}: ${formatMoney(item.eligibleAmountMinor, item.currency)} | ${c.statusLabel}: ${item.status}`}</span>
                {item.evidenceStatus === "unavailable_support_fallback" ? (
                  <p data-testid="support-fallback">{c.supportFallbackNote}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="history-cases">
        <h2>{`${c.historyTabLabel} (${historyCases.length})`}</h2>
        {historyCases.length === 0 ? (
          <p>{c.emptyHistoryText}</p>
        ) : (
          <ul>
            {historyCases.map((item) => (
              <li key={item.caseId} data-case-id={item.caseId}>
                <span>{`${c.caseLabel}: ${item.caseId} | ${c.orderLabel}: ${item.orderRef}/${item.itemRef}`}</span>
                <span>{`${c.amountLabel}: ${formatMoney(item.refundedMinor, item.currency)} | ${c.statusLabel}: ${item.status}`}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

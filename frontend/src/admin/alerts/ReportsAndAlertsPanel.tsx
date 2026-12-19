import type { JSX } from "react";
import { ALERTS_COPY } from "./i18n";
import type {
  OwnerAlertCardView,
  QuotaExceptionView,
  ReportSummaryView,
  ShopLocale,
} from "./types";

export interface ReportsAndAlertsPanelProps {
  readonly locale: ShopLocale;
  readonly reports: readonly ReportSummaryView[];
  readonly quotas: readonly QuotaExceptionView[];
  readonly alerts: readonly OwnerAlertCardView[];
}

export function formatMoneyTjs(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function ReportsAndAlertsPanel({
  locale,
  reports,
  quotas,
  alerts,
}: ReportsAndAlertsPanelProps): JSX.Element {
  const copy = ALERTS_COPY[locale];

  return (
    <section className="space-y-4" data-testid="reports-alerts-panel">
      <header>
        <h2>{copy.heading}</h2>
        <p>{copy.subtitle}</p>
        <p data-testid="telegram-only-notice">{copy.telegramOnlyNotice}</p>
      </header>

      <div data-testid="deterministic-reports-section">
        <h3>{copy.reportsTitle}</h3>
        {reports.length === 0 ? (
          <p>{copy.emptyState}</p>
        ) : (
          <ul>
            {reports.map((r) => (
              <li key={r.id}>
                <strong>
                  {copy.grainLabel[r.grain]} ({r.periodKey})
                </strong>{" "}
                — {r.verifiedSalesCount} / {formatMoneyTjs(r.verifiedRevenueTjsMinor)} —{" "}
                {r.netContributionTjsMinor === null
                  ? copy.netUnknownLabel
                  : formatMoneyTjs(r.netContributionTjsMinor)}
                {r.aiSummaryStatus === "unavailable" ? <p>{copy.aiUnavailableNote}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="quotas-section">
        <h3>{copy.quotasTitle}</h3>
        {quotas.length === 0 ? (
          <p>{copy.emptyState}</p>
        ) : (
          <ul>
            {quotas.map((q) => (
              <li key={q.id}>
                <strong>{q.resourceKind}</strong> — {q.status}
                {q.utilizationPct !== null ? ` (${q.utilizationPct}%)` : ""} —{" "}
                {copy.approvalRequiredLabel}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="owner-alerts-section">
        <h3>{copy.alertsTitle}</h3>
        {alerts.length === 0 ? (
          <p>{copy.emptyState}</p>
        ) : (
          <ul>
            {alerts.map((a) => (
              <li key={a.id}>
                <strong>{a.title}</strong> [{a.severity}] — {copy.stateLabel[a.state]} —{" "}
                {copy.deliveryLabel[a.deliveryStatus]}
                {a.state === "ACKNOWLEDGED" ? <p>{copy.ackNotResolvedNote}</p> : null}
                {a.deliveryStatus === "UNKNOWN" ? <p>{copy.unknownNoResendNote}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

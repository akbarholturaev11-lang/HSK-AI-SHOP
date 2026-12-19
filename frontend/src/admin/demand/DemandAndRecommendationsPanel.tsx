import type { JSX } from "react";
import { DEMAND_COPY } from "./i18n";
import type {
  DemandDashboardViewModel,
  RecommendationPreviewModel,
  ShopLocale,
} from "./types";

export interface DemandAndRecommendationsPanelProps {
  readonly locale: ShopLocale;
  readonly evidence: DemandDashboardViewModel;
  readonly recommendations: RecommendationPreviewModel;
}

export function formatPriceTjs(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function DemandAndRecommendationsPanel({
  locale,
  evidence,
  recommendations,
}: DemandAndRecommendationsPanelProps): JSX.Element {
  const copy = DEMAND_COPY[locale];
  const reportedEntries = Object.entries(evidence.abandonmentReasons.reportedVoluntary);
  const verifiedEntries = Object.entries(evidence.abandonmentReasons.verifiedOperational);

  return (
    <section className="space-y-4" data-testid="demand-recommendations-panel">
      <header>
        <h2>{copy.heading}</h2>
        <p>{copy.subtitle}</p>
        <p data-testid="no-secondary-personalization-notice">{copy.noSecondaryControlNotice}</p>
      </header>

      <div data-testid="demand-funnel">
        <h3>{copy.funnelTitle}</h3>
        <dl>
          <dt>{copy.visitsLabel}</dt>
          <dd>{evidence.funnel.visits}</dd>
          <dt>{copy.viewsLabel}</dt>
          <dd>{evidence.funnel.productViews}</dd>
          <dt>{copy.qrScansLabel}</dt>
          <dd>{evidence.funnel.qrScans}</dd>
          <dt>{copy.externalClicksLabel}</dt>
          <dd>{evidence.funnel.externalClicks}</dd>
          <dt>{copy.requestsLabel}</dt>
          <dd>{evidence.funnel.requestsCreated}</dd>
          <dt>{copy.verifiedSalesLabel}</dt>
          <dd>{evidence.funnel.verifiedSales}</dd>
        </dl>
      </div>

      <div data-testid="unmet-demand-section">
        <h3>{copy.unmetDemandTitle}</h3>
        {evidence.unmetDemand.status === "unknown" ? (
          <p>{copy.unknownSearchNotStockout}</p>
        ) : (
          <p>{evidence.unmetDemand.stockoutRequestsCount ?? 0}</p>
        )}
      </div>

      <div data-testid="abandonment-reasons-section">
        <h3>{copy.reasonsTitle}</h3>
        <div>
          <h4>{copy.reportedVoluntaryLabel}</h4>
          {reportedEntries.length === 0 ? (
            <p>{copy.emptyState}</p>
          ) : (
            <ul>
              {reportedEntries.map(([reason, count]) => (
                <li key={reason}>
                  {reason}: {count}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>{copy.verifiedOperationalLabel}</h4>
          {verifiedEntries.length === 0 ? (
            <p>{copy.emptyState}</p>
          ) : (
            <ul>
              {verifiedEntries.map(([reason, count]) => (
                <li key={reason}>
                  {reason}: {count}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div data-testid="products-demand-section">
        <h3>{copy.productsTitle}</h3>
        {evidence.products.length === 0 ? (
          <p>{copy.emptyState}</p>
        ) : (
          <ul>
            {evidence.products.map((p) => (
              <li key={p.productId}>
                <strong>{p.productId}</strong> — {copy.signalTierLabel[p.signalTier]} ({p.views} /{" "}
                {p.verifiedSales})
              </li>
            ))}
          </ul>
        )}
      </div>

      <div data-testid="complementary-recommendations-section">
        <h3>{copy.recommendationsTitle}</h3>
        <span data-testid="recommendation-decision-badge">
          {recommendations.decision === "SHOW" ? copy.showBadge : copy.noShowBadge}
        </span>
        {recommendations.decision === "NO_SHOW" || recommendations.items.length === 0 ? (
          <p>{copy.emptyState}</p>
        ) : (
          <ul>
            {recommendations.items.map((item) => (
              <li key={item.offerId}>
                <strong>{locale === "tg" ? item.titleTg : item.titleRu}</strong> —{" "}
                {copy.relationLabel[item.relationKind]} — {formatPriceTjs(item.priceTjsMinor)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export type ShopLocale = "tg" | "ru";
export type ReportGrain = "daily" | "weekly" | "monthly";
export type OwnerAlertState = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
export type OwnerAlertSeverity = "critical" | "material" | "routine";
export type OwnerAlertDeliveryStatus =
  | "PENDING"
  | "SENT"
  | "FAILED"
  | "UNKNOWN"
  | "DEFERRED_QUIET_HOURS"
  | "SUPPRESSED_COOLDOWN";

export interface ReportSummaryView {
  readonly id: string;
  readonly grain: ReportGrain;
  readonly periodKey: string;
  readonly completeness: "complete" | "partial" | "unknown";
  readonly missingSources: readonly string[];
  readonly aiSummaryStatus: "unavailable" | "omitted" | "attached";
  readonly aiSummaryText: string | null;
  readonly verifiedSalesCount: number;
  readonly externalClicks: number;
  readonly verifiedRevenueTjsMinor: number;
  readonly netContributionTjsMinor: number | null;
  readonly generatedAt: string;
}

export interface QuotaExceptionView {
  readonly id: string;
  readonly resourceKind: string;
  readonly utilizationPct: number | null;
  readonly status: "ok" | "warning" | "critical" | "unknown";
  readonly proposedRemedy: string | null;
  readonly estimatedUpgradeCostUsd: number | null;
  readonly ownerApprovalRequired: true;
}

export interface OwnerAlertCardView {
  readonly id: string;
  readonly category: string;
  readonly severity: OwnerAlertSeverity;
  readonly channel: "telegram";
  readonly title: string;
  readonly summary: string;
  readonly canonicalActionPath: string;
  readonly state: OwnerAlertState;
  readonly isResolved: boolean;
  readonly deliveryStatus: OwnerAlertDeliveryStatus;
  readonly deliveryAttempts: number;
}

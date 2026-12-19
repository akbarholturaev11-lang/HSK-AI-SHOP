export type ShopLocale = "tg" | "ru";

export type InterestSignalTier =
  | "weak_single_view"
  | "intermediate_repeated_interest"
  | "strong_intent"
  | "observed_demand";

export type RelationKind =
  | "workbook_pair"
  | "writing_practice"
  | "flashcards_pair"
  | "audio_companion"
  | "study_bundle_addon";

export interface ProductDemandEvidenceRow {
  readonly productId: string;
  readonly views: number;
  readonly externalClicks: number;
  readonly requestsCreated: number;
  readonly verifiedSales: number;
  readonly signalTier: InterestSignalTier;
  readonly isConfirmedNeed: boolean;
}

export interface DemandDashboardViewModel {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly sourceRef: string | null;
  readonly funnel: {
    readonly visits: number;
    readonly productViews: number;
    readonly qrScans: number;
    readonly externalClicks: number;
    readonly requestsCreated: number;
    readonly quotesIssued: number;
    readonly checkoutStarted: number;
    readonly fundsReceived: number;
    readonly verifiedSales: number;
    readonly fulfilled: number;
    readonly refunded: number;
  };
  readonly unmetDemand: {
    readonly status: "observed" | "unknown";
    readonly stockoutRequestsCount: number | null;
    readonly note: string;
  };
  readonly abandonmentReasons: {
    readonly reportedVoluntary: Readonly<Record<string, number>>;
    readonly verifiedOperational: Readonly<Record<string, number>>;
  };
  readonly customerInsights: {
    readonly observedBehaviorCount: number;
    readonly voluntaryMotivationCount: number;
    readonly hypothesisCount: number;
    readonly smallSampleCount: number;
  };
  readonly products: readonly ProductDemandEvidenceRow[];
  readonly secondaryPersonalizationControl: "not_applicable";
}

export interface RankedComplementaryItem {
  readonly productId: string;
  readonly slug: string;
  readonly titleTg: string;
  readonly titleRu: string;
  readonly relationKind: RelationKind;
  readonly offerId: string;
  readonly skuId: string;
  readonly channel: "laklak" | "china";
  readonly priceTjsMinor: number;
  readonly availabilityState: "in_stock";
  readonly signalTier: InterestSignalTier;
}

export interface RecommendationPreviewModel {
  readonly decision: "SHOW" | "NO_SHOW";
  readonly reason: string;
  readonly items: readonly RankedComplementaryItem[];
  readonly secondaryPersonalizationControl: "not_applicable";
}

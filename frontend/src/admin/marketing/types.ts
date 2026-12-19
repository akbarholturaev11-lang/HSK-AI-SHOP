// Step 16.2 (A07.3): Frontend types for bilingual marketing materials & authorized destinations.

export type MarketingLocale = "tg" | "ru";
export type SocialPlatform = "instagram" | "telegram" | "future_approved";
export type DestinationCapabilityState = "UNVERIFIED" | "VERIFIED" | "PAUSED" | "REVOKED";
export type MaterialState = "DRAFT" | "READY" | "BLOCKED" | "PUBLISHED" | "ARCHIVED";

export interface SocialDestinationItem {
  readonly id: string;
  readonly platform: SocialPlatform;
  readonly provider: string;
  readonly handle: string;
  readonly externalAccountRef: string;
  readonly channelRole: "organic_marketing";
  readonly enabled: boolean;
  readonly capabilityState: DestinationCapabilityState;
  readonly verifiedAt: string | null;
  readonly revision: number;
}

export interface MarketingMaterialItem {
  readonly id: string;
  readonly creativeKey: string;
  readonly version: number;
  readonly locale: MarketingLocale;
  readonly headline: string;
  readonly bodyCopy: string;
  readonly mediaRefs: readonly string[];
  readonly publicLinkId: string | null;
  readonly destinationId: string | null;
  readonly isVoluntaryShare: boolean;
  readonly includesCustomerStory: boolean;
  readonly shareConsentEvidenceRef: string | null;
  readonly state: MaterialState;
  readonly blockerCode: string | null;
  readonly revision: number;
  readonly products: readonly {
    readonly productId: string;
    readonly skuId?: string | null;
    readonly offerId?: string | null;
  }[];
}

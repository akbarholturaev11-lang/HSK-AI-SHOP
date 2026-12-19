// Step 16.1: Frontend contracts for Q01.1 (Public QR Landing) & Q01.2 (Owner QR Print Studio).

export type QrLocale = "tg" | "ru";
export type PublicLinkTargetKind = "product" | "batch" | "catalog" | "hsk_level" | "order_entry";
export type PublicLinkState = "ACTIVE" | "PAUSED";

export interface PublicLinkItem {
  readonly id: string;
  readonly slug: string;
  readonly targetKind: PublicLinkTargetKind;
  readonly productId: string | null;
  readonly stockLotId: string | null;
  readonly printGroupRef: string | null;
  readonly source: string | null;
  readonly medium: string | null;
  readonly campaignRef: string | null;
  readonly destination: string;
  readonly packagingRightsVerified: boolean;
  readonly rightsEvidenceRef: string | null;
  readonly state: PublicLinkState;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface QrVerificationChecks {
  readonly quietZoneModules: number;
  readonly contrastRatio: number;
  readonly physicalWidthMm: number;
  readonly physicalHeightMm: number;
  readonly qrSizeMm: number;
  readonly moduleCount: number;
  readonly ecLevel: "M";
  readonly encodedUrl: string;
}

export interface PrintExportBundle {
  readonly link: PublicLinkItem;
  readonly qr_url: string;
  readonly svg: string;
  readonly png_base64: string;
  readonly front_card_svg: string;
  readonly back_card_svg: string;
  readonly verification: QrVerificationChecks;
}

export type PublicQrResolveResponse =
  | {
      readonly outcome: "active";
      readonly slug: string;
      readonly destination: string;
      readonly targetKind: PublicLinkTargetKind;
      readonly productId: string | null;
      readonly attribution: {
        readonly source: string | null;
        readonly medium: string | null;
        readonly campaignRef: string | null;
      };
      readonly deduped: boolean;
      readonly entitlementGranted: false;
    }
  | {
      readonly outcome: "paused";
      readonly slug: string;
      readonly safeDestination: string;
      readonly deduped: boolean;
      readonly entitlementGranted: false;
    }
  | {
      readonly outcome: "not_found";
      readonly safeDestination: string;
      readonly entitlementGranted: false;
    };

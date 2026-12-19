// Step 11.3. C09.1 Private customer pickup & genuine carrier identification view (TJ + RU).
import React from "react";
import { PICKUP_RELEASE_COPY, type PickupLocale } from "./copy";

export interface PickupInstructionView {
  orderRef: string;
  authorized: boolean;
  status:
    | "pending_readiness"
    | "held_missing_carrier_id"
    | "ready_for_pickup"
    | "delivery_requested"
    | "delivery_outcome_unknown"
    | "handed_over";
  warehouseName?: string;
  warehouseAddress?: string;
  warehouseContact?: string;
  requiredIdMode?: "phone_only" | "name_and_phone" | "carrier_qr";
  recipientName?: string | null;
  recipientPhone?: string | null;
  carrierQrRef?: string | null;
  salamFreightPaidBySeller?: boolean;
  optionalLastMileFeeMinor?: number;
  optionalLastMileCurrency?: string;
  handedOverAt?: string | null;
}

export interface C091PickupInstructionsProps {
  locale: PickupLocale;
  pickup: PickupInstructionView;
}

function formatMinor(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function C091PickupInstructions({
  locale,
  pickup,
}: C091PickupInstructionsProps): React.ReactElement {
  const c = PICKUP_RELEASE_COPY[locale];

  if (!pickup.authorized) {
    return (
      <section data-screen="C09.1" data-access="forbidden">
        <h1>{c.title}</h1>
        <p role="alert">{c.unauthorizedNotice}</p>
      </section>
    );
  }

  if (pickup.status === "pending_readiness") {
    return (
      <section data-screen="C09.1" data-status="pending_readiness">
        <h1>{c.title}</h1>
        <p role="status">{c.pendingReadinessNotice}</p>
      </section>
    );
  }

  if (pickup.status === "held_missing_carrier_id") {
    return (
      <section data-screen="C09.1" data-status="held_missing_carrier_id" data-shop-substitute-qr="false">
        <h1>{c.title}</h1>
        <p role="alert">{c.heldMissingCarrierQrNotice}</p>
      </section>
    );
  }

  return (
    <section data-screen="C09.1" data-status={pickup.status} data-shop-substitute-qr="false">
      <h1>{c.title}</h1>
      <p data-testid="warehouse-handover-note">{c.warehouseEmployeeHandoverNote}</p>

      <div data-testid="warehouse-details">
        <p>{`${c.warehouseLabel}: ${pickup.warehouseName ?? "-"}`}</p>
        <p>{`${c.addressLabel}: ${pickup.warehouseAddress ?? "-"}`}</p>
        <p>{`${c.contactLabel}: ${pickup.warehouseContact ?? "-"}`}</p>
      </div>

      <div data-testid="carrier-identification">
        <h2>{c.requiredIdHeading}</h2>
        {pickup.requiredIdMode === "name_and_phone" && pickup.recipientName ? (
          <p>{`${c.recipientNameLabel}: ${pickup.recipientName}`}</p>
        ) : null}
        {(pickup.requiredIdMode === "phone_only" || pickup.requiredIdMode === "name_and_phone") &&
        pickup.recipientPhone ? (
          <p>{`${c.recipientPhoneLabel}: ${pickup.recipientPhone}`}</p>
        ) : null}
        {pickup.requiredIdMode === "carrier_qr" && pickup.carrierQrRef ? (
          <p data-testid="genuine-carrier-qr">{`${c.carrierQrLabel}: ${pickup.carrierQrRef}`}</p>
        ) : null}
        <p data-testid="id-not-proof">{c.idNotProofNote}</p>
      </div>

      {pickup.salamFreightPaidBySeller ? (
        <p data-testid="salam-freight-note">{c.salamFreightSellerPaidNote}</p>
      ) : null}

      {pickup.optionalLastMileFeeMinor != null && pickup.optionalLastMileFeeMinor > 0 ? (
        <p data-testid="optional-last-mile">
          {`${c.optionalLastMileFeeLabel}: ${formatMinor(
            pickup.optionalLastMileFeeMinor,
            pickup.optionalLastMileCurrency ?? "TJS",
          )}`}
        </p>
      ) : null}

      {pickup.status === "handed_over" && pickup.handedOverAt ? (
        <p data-testid="handed-over-at">{`${c.handedOverLabel}: ${pickup.handedOverAt}`}</p>
      ) : null}
    </section>
  );
}

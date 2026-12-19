// Step 11.4. C09.2 Customer handover choice (pickup vs optional same-carrier local delivery) view (TJ + RU).
import React from "react";
import { DELIVERY_CHOICE_COPY, type DeliveryLocale } from "./copy";

export type HandoverIntentViewState =
  | "pickup_active"
  | "delivery_quote_pending_consent"
  | "delivery_consented"
  | "delivery_dispatched"
  | "dispatch_outcome_unknown"
  | "carrier_withdrawn_pending_resolution"
  | "completed";

export interface HandoverChoiceView {
  orderRef: string;
  carrierName: string;
  mode: "self_pickup" | "carrier_delivery";
  state: HandoverIntentViewState;
  carrierCoversDestination: boolean;
  quotedFeeTjsMinor?: number | null;
  consentedFeeTjsMinor?: number | null;
  feeChangedRequiresRenewal?: boolean;
  cancellationVerified?: boolean;
}

export interface C092HandoverChoiceProps {
  locale: DeliveryLocale;
  handover: HandoverChoiceView;
}

function formatTjs(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function C092HandoverChoice({
  locale,
  handover,
}: C092HandoverChoiceProps): React.ReactElement {
  const c = DELIVERY_CHOICE_COPY[locale];
  const deliveryAvailable =
    handover.carrierCoversDestination &&
    handover.quotedFeeTjsMinor !== undefined &&
    handover.quotedFeeTjsMinor !== null &&
    handover.quotedFeeTjsMinor >= 0;

  const isUnknownDispatch = handover.state === "dispatch_outcome_unknown";
  const pickupSwitchBlocked = isUnknownDispatch && !handover.cancellationVerified;

  return (
    <section
      data-screen="C09.2"
      data-mode={handover.mode}
      data-state={handover.state}
      data-shop-revenue="false"
      data-duplicate-dispatch-blocked={isUnknownDispatch ? "true" : "false"}
      data-pickup-switch-blocked={pickupSwitchBlocked ? "true" : "false"}
    >
      <h1>{c.title}</h1>
      <p data-testid="single-intent-note">{c.singleIntentNote}</p>
      <p data-testid="carrier-name">{`${handover.orderRef} — ${handover.carrierName}`}</p>

      {!handover.carrierCoversDestination ? (
        <p role="status" data-testid="delivery-unavailable">
          {c.unavailableUsePickupNotice}
        </p>
      ) : handover.quotedFeeTjsMinor === undefined || handover.quotedFeeTjsMinor === null ? (
        <p role="alert" data-testid="unknown-fee-blocked">
          {c.unknownFeeBlocksDeliveryNotice}
        </p>
      ) : null}

      {deliveryAvailable && handover.quotedFeeTjsMinor != null ? (
        <div data-testid="direct-carrier-fee">
          <p>{`${c.quotedFeeLabel}: ${formatTjs(handover.quotedFeeTjsMinor)}`}</p>
          <p data-testid="direct-to-carrier-note">{c.directToCarrierFeeNote}</p>
          <p data-testid="not-shop-revenue-note">{c.notShopRevenueNote}</p>
          {handover.consentedFeeTjsMinor != null ? (
            <p data-testid="consented-fee">
              {`${c.consentedFeeLabel}: ${formatTjs(handover.consentedFeeTjsMinor)}`}
            </p>
          ) : null}
        </div>
      ) : null}

      {handover.state === "delivery_quote_pending_consent" ? (
        <div data-testid="consent-gate">
          <p role="alert">
            {handover.feeChangedRequiresRenewal
              ? c.feeChangedRenewConsentNotice
              : c.consentRequiredNotice}
          </p>
          <button type="button" data-action="accept-delivery-fee">
            {c.acceptFeeButton}
          </button>
        </div>
      ) : null}

      {isUnknownDispatch ? (
        <div role="alert" data-testid="unknown-dispatch-guard">
          <p>{c.dispatchOutcomeUnknownNotice}</p>
          <p>{c.duplicateDispatchBlockedLabel}</p>
          {pickupSwitchBlocked ? <p>{c.pickupSwitchBlockedLabel}</p> : null}
        </div>
      ) : null}

      {handover.state === "carrier_withdrawn_pending_resolution" ? (
        <div role="alert" data-testid="carrier-withdrawn-resolution">
          <p>{c.carrierWithdrawnNotice}</p>
          <button type="button" data-action="switch-to-pickup">
            {c.switchToPickupButton}
          </button>
        </div>
      ) : null}

      {handover.state === "delivery_dispatched" ? (
        <p data-testid="delivery-dispatched">{c.dispatchPendingLabel}</p>
      ) : null}

      {handover.state === "completed" ? (
        <p data-testid="handover-completed">{c.completedLabel}</p>
      ) : null}
    </section>
  );
}

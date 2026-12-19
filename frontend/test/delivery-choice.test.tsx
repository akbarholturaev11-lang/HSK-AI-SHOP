// Step 11.4. C09.2 Customer handover choice (pickup vs optional same-carrier delivery) UI tests (TJ + RU).
import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  C092HandoverChoice,
  DELIVERY_CHOICE_COPY,
  type HandoverChoiceView,
} from "../src/orders/delivery";

const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

const DELIVERY_PENDING_RENEWAL: HandoverChoiceView = {
  orderRef: "ORD-DEL-1",
  carrierName: "Yiwu Express TJ",
  mode: "carrier_delivery",
  state: "delivery_quote_pending_consent",
  carrierCoversDestination: true,
  quotedFeeTjsMinor: 35_00,
  consentedFeeTjsMinor: null,
  feeChangedRequiresRenewal: true,
};

describe("Step 11.4 C09.2 Customer Handover Choice UI", () => {
  it("renders TJ and RU copy with zero Uzbek characters, direct-to-carrier fee (never Shop revenue), and renewed-consent prompt on fee change", () => {
    const htmlTj = renderToString(
      <C092HandoverChoice locale="tj" handover={DELIVERY_PENDING_RENEWAL} />,
    );
    const htmlRu = renderToString(
      <C092HandoverChoice locale="ru" handover={DELIVERY_PENDING_RENEWAL} />,
    );

    expect(htmlTj).not.toMatch(UZBEK_RE);
    expect(htmlRu).not.toMatch(UZBEK_RE);

    expect(htmlTj).toContain('data-shop-revenue="false"');
    expect(htmlTj).toContain("35.00 TJS");
    expect(htmlTj).toContain(DELIVERY_CHOICE_COPY.tj.directToCarrierFeeNote);
    expect(htmlTj).toContain(DELIVERY_CHOICE_COPY.tj.notShopRevenueNote);
    expect(htmlTj).toContain(DELIVERY_CHOICE_COPY.tj.feeChangedRenewConsentNotice);

    expect(htmlRu).toContain("35.00 TJS");
    expect(htmlRu).toContain(DELIVERY_CHOICE_COPY.ru.directToCarrierFeeNote);
    expect(htmlRu).toContain(DELIVERY_CHOICE_COPY.ru.feeChangedRenewConsentNotice);
  });

  it("blocks duplicate dispatch and unverified pickup switch on dispatch_outcome_unknown", () => {
    const html = renderToString(
      <C092HandoverChoice
        locale="ru"
        handover={{
          orderRef: "ORD-UNK-2",
          carrierName: "Yiwu Express TJ",
          mode: "carrier_delivery",
          state: "dispatch_outcome_unknown",
          carrierCoversDestination: true,
          quotedFeeTjsMinor: 25_00,
          consentedFeeTjsMinor: 25_00,
          cancellationVerified: false,
        }}
      />,
    );

    expect(html).toContain('data-duplicate-dispatch-blocked="true"');
    expect(html).toContain('data-pickup-switch-blocked="true"');
    expect(html).toContain(DELIVERY_CHOICE_COPY.ru.dispatchOutcomeUnknownNotice);
    expect(html).toContain(DELIVERY_CHOICE_COPY.ru.pickupSwitchBlockedLabel);
  });

  it("surfaces explicit resolution notice on carrier withdrawal and pickup fallback when destination is uncovered", () => {
    const withdrawnHtml = renderToString(
      <C092HandoverChoice
        locale="tj"
        handover={{
          orderRef: "ORD-WDR-3",
          carrierName: "Yiwu Express TJ",
          mode: "carrier_delivery",
          state: "carrier_withdrawn_pending_resolution",
          carrierCoversDestination: true,
          quotedFeeTjsMinor: 25_00,
        }}
      />,
    );
    expect(withdrawnHtml).toContain(DELIVERY_CHOICE_COPY.tj.carrierWithdrawnNotice);
    expect(withdrawnHtml).toContain('data-action="switch-to-pickup"');

    const uncoveredHtml = renderToString(
      <C092HandoverChoice
        locale="ru"
        handover={{
          orderRef: "ORD-UNCOV-4",
          carrierName: "Yiwu Express TJ",
          mode: "self_pickup",
          state: "pickup_active",
          carrierCoversDestination: false,
        }}
      />,
    );
    expect(uncoveredHtml).toContain(DELIVERY_CHOICE_COPY.ru.unavailableUsePickupNotice);
  });
});

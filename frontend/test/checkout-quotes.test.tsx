// Step 9.5: C06.1-C06.3 checkout review, C05.3 direct Custom checkout,
// C05.4 unavailable states, C14.5 reuse, and P4 payable gate tests.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import {
  C06CheckoutReview,
  evaluateCheckoutGate,
  type CheckoutQuoteSummary,
  type CheckoutRouteOption,
} from "../src/checkout";
import { C053CustomQuoteCheckout, C054QuoteUnavailable } from "../src/quotes";
import { createChannelSelectorState } from "../src/account/channel/state";

const UZBEK_RE = /[ўЎʻʼ]/;

const SAMPLE_QUOTE: CheckoutQuoteSummary = {
  orderId: "ord_95_0001",
  orderRef: "HSK-20261219-C95A01",
  quoteId: "qtv_95_0001",
  quoteRevision: 2,
  contractModel: "wakalah_agency",
  itemLabel: "Дафтари хушнависӣ",
  quantity: 2,
  quotedTotalTjsMinor: 18500,
  expiresAt: "2026-12-20T10:00:00.000Z",
};

const PICKUP_ROUTE: CheckoutRouteOption = {
  routeId: "rt_dushanbe_pickup",
  localityName: "Душанбе",
  fulfillmentMode: "pickup",
  pickupPointLabel: "Нуқтаи Душанбе-Марказ",
  supported: true,
};

const VERIFIED_CHANNEL = createChannelSelectorState({
  activeChannel: "telegram_bot",
  activeStatus: "verified",
  activeBindingRevision: 1,
});

const REVOKED_CHANNEL = createChannelSelectorState({
  activeChannel: null,
  activeStatus: "revoked",
});

describe("9.5 C06 Checkout review & C05.3/C05.4 Custom quote handoff", () => {
  it("blocks payable actions when terms changed, locality unsupported, channel revoked, phone missing, or P4 unready", () => {
    const blocked = evaluateCheckoutGate({
      quote: SAMPLE_QUOTE,
      approvedQuoteRevision: 1, // changed terms!
      route: { ...PICKUP_ROUTE, supported: false },
      phone: "",
      consentChecked: false,
      channelState: REVOKED_CHANNEL,
      p4Prerequisites: { capacityConfirmed: false, lawfulContractReady: false },
    });

    expect(blocked.canProceed).toBe(false);
    expect(blocked.blockers).toEqual([
      "terms_changed",
      "unsupported_locality",
      "channel_unavailable",
      "missing_phone",
      "consent_required",
      "p4_gate_unready",
    ]);

    const ready = evaluateCheckoutGate({
      quote: SAMPLE_QUOTE,
      approvedQuoteRevision: 2,
      route: PICKUP_ROUTE,
      phone: "+992900001122",
      consentChecked: true,
      channelState: VERIFIED_CHANNEL,
      p4Prerequisites: { capacityConfirmed: true, lawfulContractReady: true },
    });
    expect(ready.canProceed).toBe(true);
    expect(ready.blockers).toEqual([]);
  });

  it("opens C06 directly from C05.3 with no home address for pickup, reuses C14.5 on revoked channel, and renders C05.4 states (TJ/RU)", () => {
    const directHtml = renderToString(
      <C053CustomQuoteCheckout
        locale="tj"
        quote={SAMPLE_QUOTE}
        approvedQuoteRevision={1}
        route={PICKUP_ROUTE}
        initialPhone="+992900001122"
        channelState={REVOKED_CHANNEL}
        p4Prerequisites={{ capacityConfirmed: false, lawfulContractReady: true }}
      />,
    );

    expect(directHtml).toContain('data-c053-direct-checkout="true"');
    expect(directHtml).toContain('data-c06-checkout="true"');
    expect(directHtml).toContain('data-c06-terms-changed="true"');
    expect(directHtml).toContain('data-c06-c145-container="true"');
    expect(directHtml).toContain('data-c145-channel="revoked"');
    expect(directHtml).toContain('data-c06-p4-gate="blocked"');
    expect(directHtml).toContain('data-c06-pickup-no-address="true"');
    // Pickup route MUST NOT render a home address field.
    expect(directHtml).not.toContain('data-c06-field="home-address"');
    expect(directHtml).toContain('data-c06-action="start-payment" disabled=""');
    expect(UZBEK_RE.test(directHtml)).toBe(false);

    const readyRuHtml = renderToString(
      <C06CheckoutReview
        locale="ru"
        quote={SAMPLE_QUOTE}
        approvedQuoteRevision={2}
        route={PICKUP_ROUTE}
        initialPhone="+992900001122"
        initialConsentChecked
        channelState={VERIFIED_CHANNEL}
        p4Prerequisites={{ capacityConfirmed: true, lawfulContractReady: true }}
      />,
    );
    expect(readyRuHtml).toContain('data-c06-can-proceed="true"');
    expect(readyRuHtml).not.toContain('data-c06-c145-container="true"');
    expect(UZBEK_RE.test(readyRuHtml)).toBe(false);

    for (const reason of ["not_found", "unsupported", "expired"] as const) {
      const tjHtml = renderToString(
        <C054QuoteUnavailable
          locale="tj"
          reason={reason}
          orderRef="HSK-20261219-C95A01"
        />,
      );
      const ruHtml = renderToString(
        <C054QuoteUnavailable
          locale="ru"
          reason={reason}
          orderRef="HSK-20261219-C95A01"
        />,
      );
      expect(tjHtml).toContain(`data-c054-unavailable="${reason}"`);
      expect(ruHtml).toContain(`data-c054-unavailable="${reason}"`);
      expect(tjHtml).not.toContain('data-c06-action="start-payment"');
      expect(UZBEK_RE.test(tjHtml)).toBe(false);
      expect(UZBEK_RE.test(ruHtml)).toBe(false);
    }
  });
});

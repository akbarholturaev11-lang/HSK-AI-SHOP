// Step 16.1: Admin QR & public short-link management UI tests.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CreatePublicLinkCard,
  SelectedLinkControlsView,
  linkSummaryReadSchema,
} from "../src/admin/qr/ProductCodeActions";
import { RewardCampaignsView } from "../src/admin/qr/RewardCampaignsPanel";

describe("Step 16.1 — Admin QR & short-link controls UI", () => {
  it("renders create button and active link pause/edit/SVG/PNG controls with attribution summary", () => {
    const createHtml = renderToStaticMarkup(
      <CreatePublicLinkCard defaultProductId="prd_0123456789abcdefghijkl" onCreated={() => undefined} />,
    );
    expect(createHtml).toContain("Янги код яратиш");

    const summary = linkSummaryReadSchema.parse({
      summary: {
        qrScans: 14,
        shortVisits: 6,
        pausedVisits: 1,
        purchasesInferredFromScans: 0,
        entitlementsGrantedFromScans: 0,
      },
      revisions: [
        {
          id: "rev_1",
          revision: 1,
          next_destination: "/p/hsk-3-kitob",
          next_state: "ACTIVE",
          reason: null,
          changed_at: "2026-12-28T10:00:00.000Z",
        },
      ],
    });

    const activeHtml = renderToStaticMarkup(
      <SelectedLinkControlsView
        item={{
          id: "lnk_0123456789abcdefghijkl",
          slug: "hsk3-pack-01",
          targetKind: "product",
          printGroupRef: null,
          productId: "prd_0123456789abcdefghijkl",
          destination: "/p/hsk-3-kitob",
          source: "qr_insert",
          packagingRightsVerified: true,
          state: "ACTIVE",
          revision: 1,
        }}
        summaryData={summary}
        onChanged={() => undefined}
      />,
    );
    expect(activeHtml).toContain("Кодни тўхтатиш");
    expect(activeHtml).toContain("QR SVG юклаш");
    expect(activeHtml).toContain("QR PNG юклаш");
    expect(activeHtml).toContain("14");
    expect(activeHtml).toContain("Скан қилиш харид ёки имтиёз бермайди");

    const pausedHtml = renderToStaticMarkup(
      <SelectedLinkControlsView
        item={{
          id: "lnk_0123456789abcdefghijkl",
          slug: "hsk3-pack-01",
          targetKind: "product",
          printGroupRef: null,
          productId: null,
          destination: "/p/hsk-3-kitob",
          source: null,
          packagingRightsVerified: false,
          state: "PAUSED",
          revision: 2,
        }}
        summaryData={null}
        onChanged={() => undefined}
      />,
    );
    expect(pausedHtml).toContain("Кодни фаоллаштириш");
    expect(pausedHtml).not.toContain("QR SVG юклаш");
    expect(pausedHtml).not.toContain("QR PNG юклаш");
  });

  it("renders Uzbek Cyrillic P7 reward campaigns panel with off-by-default notice and funnel counts", () => {
    const html = renderToStaticMarkup(
      <RewardCampaignsView
        rewardsEnabled={false}
        campaigns={[
          {
            id: "rcmp_1",
            campaign_kind: "per_unit_pro_qr",
            title_tj: "14 рӯзи HSK AI PRO",
            title_ru: "14 дней HSK AI PRO",
            benefit_type: "pro_days",
            benefit_value: 14,
            milestone_code: null,
            max_grants: 50,
            granted_count: 2,
            reserved_count: 0,
            budget_tjs_minor: 50000,
            unit_cost_tjs_minor: 1000,
            spent_tjs_minor: 2000,
            valid_from: "2026-01-01T00:00:00.000Z",
            valid_until: "2027-12-31T23:59:59.000Z",
            state: "DRAFT",
            revision: 1,
            issued_unit_codes: 10,
            claimed_unit_codes: 2,
            unknown_unit_codes: 0,
            available_coupons: 0,
            assigned_coupons: 0,
            redeemed_coupons: 0,
          },
        ]}
        onChanged={() => undefined}
      />,
    );
    expect(html).toContain("Донали Pro QR ва ютуқ купонлари");
    expect(html).toContain("Ўчиқ (режавий ёпиқ)");
    expect(html).toContain("Скан қилиш кодни сарфламайди");
    expect(html).toContain("10 та Pro QR код чиқариш");
    expect(html).toContain("Фаоллаштириш");
  });
});

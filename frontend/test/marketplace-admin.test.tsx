// Step 13.3. Manual LakLak marketplace admin UI tests (TJ/RU, unknown fee warning, 0 vs unknown).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LakLakReadOnlySnapshot } from "../src/admin/marketplace/LakLakEvidencePanel";
import { LakLakCommissionsView, LakLakFactsView } from "../src/admin/marketplace/LakLakManualManager";
import {
  LakLakEvidencePanel,
  MARKETPLACE_COPY,
  validateMarketplaceDraft,
} from "../src/admin/marketplace";

describe("Step 13.3 — Manual LakLak marketplace admin UI", () => {
  it("renders pending-unknown-fee warning and distinguishes unknown stock in TJ & RU without Uzbek chars", () => {
    const uzbekRe = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;
    for (const lang of ["tj", "ru"] as const) {
      const html = renderToStaticMarkup(
        <LakLakEvidencePanel
          lang={lang}
          summary={{
            saleCount: 2,
            totalGrossSalesMinor: 10000,
            totalSettlementsMinor: 0,
            receivableOutstandingMinor: null,
            hasUnknownFee: true,
            latestStockQty: null,
            currency: "TJS",
          }}
          onIngestFact={vi.fn()}
        />,
      );
      expect(html).toContain(MARKETPLACE_COPY[lang].unknownFeeWarning);
      expect(html).toContain(MARKETPLACE_COPY[lang].unknownLabel);
      expect(uzbekRe.test(html)).toBe(false);
    }
  });

  it("validates required externalKey and evidenceRef", () => {
    expect(
      validateMarketplaceDraft({ factKind: "sale", externalKey: "", evidenceRef: "" }, "ru"),
    ).toBe(MARKETPLACE_COPY.ru.errRequired);
    expect(
      validateMarketplaceDraft(
        { factKind: "sale", externalKey: "ll-sale-1", evidenceRef: "stmt-01" },
        "tj",
      ),
    ).toBeNull();
  });
});


it("renders the authenticated projection without import actions or unverified profit", () => {
  const html = renderToStaticMarkup(<LakLakReadOnlySnapshot lang="ru" snapshot={{
    currency: "TJS", sale_count: 0, return_count: 0, settlement_count: 0, gross_sales_minor: null,
    returns_minor: null, known_fees_minor: null, settlements_minor: null, receivable_minor: null,
    has_unknown_fee: false, latest_financial_fact_at: null,
    latest_stock: { sku: "HSK3", quantity: 0, observed_at: "2026-12-12T10:00:00.000Z" },
  }} />);
  expect(html).toContain("HSK3: <strong>0</strong>");
  expect(html).toContain("Это не остатки LakLak в реальном времени");
  expect(html).not.toMatch(/<form|<button|Валовые продажи|Прибыль сверена/);
});

it("renders Uzbek Cyrillic manual LakLak facts and commission profiles with unknown fee distinction", () => {
  const factsHtml = renderToStaticMarkup(
    <LakLakFactsView
      facts={[
        {
          id: "llf_1",
          fact_kind: "sale",
          external_key: "ll-order-01",
          channel: "laklak_manual",
          sku: "HSK1-BOOK",
          lot_id: null,
          qty: 2,
          gross_amount_minor: 12000,
          fee_amount_minor: null,
          net_amount_minor: null,
          currency: "TJS",
          listing_url: null,
          event_at: "2026-12-28T09:00:00.000Z",
          evidence_ref: "stmt-01",
        },
      ]}
      onRecorded={() => undefined}
    />,
  );
  expect(factsHtml).toContain("Янги LakLak ёзуви қўшиш");
  expect(factsHtml).toContain("ll-order-01");
  expect(factsHtml).toContain("Комиссия: Номаълум");

  const commHtml = renderToStaticMarkup(
    <LakLakCommissionsView
      profiles={[
        {
          id: "llcp_1",
          profile_code: "LL-2027-A",
          category_key: "books",
          rate_bps: 500,
          basis: "gross_sale",
          effective_from: "2027-07-01T00:00:00.000Z",
          effective_to: null,
          evidence_ref: "tariff-2027",
        },
      ]}
      onCreated={() => undefined}
    />,
  );
  expect(commHtml).toContain("Комиссия профили қўшиш");
  expect(commHtml).toContain("LL-2027-A");
  expect(commHtml).toContain("5.00%");
});

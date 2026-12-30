import { LakLakFinanceEvidence } from "../src/admin/finance/LakLakFinanceEvidence";
import { ShopFinanceSummaryCard, shopFinanceSummarySchema } from "../src/admin/finance/ShopFinanceSummary";
// Step 14.2. A06.1 Finance dashboard UI tests (TJ/RU, partial warning, unavailable metrics).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { A061FinanceDashboard, FINANCE_DASH_COPY } from "../src/admin/finance";

describe("Step 14.2 — A06.1 Finance dashboard UI", () => {
  it("renders partial warning and unavailable metrics in TJ & RU without Uzbek chars", () => {
    const uzbekRe = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;
    for (const lang of ["tj", "ru"] as const) {
      const html = renderToStaticMarkup(
        <A061FinanceDashboard
          lang={lang}
          report={{
            period: "week",
            channel: "all",
            currency: "TJS",
            partial: true,
            recognizedRevenueMinor: 10000,
            netProfitMinor: null,
            economicProfitMinor: null,
            cashBalanceMinor: 8000,
            liabilitiesMinor: 1000,
            receivablesMinor: 2000,
            cacMinor: null,
            roiBps: null,
          }}
          onChangePeriod={vi.fn()}
          onChangeChannel={vi.fn()}
          onExport={vi.fn()}
        />,
      );
      expect(html).toContain(FINANCE_DASH_COPY[lang].partialWarning);
      expect(html).toContain(FINANCE_DASH_COPY[lang].unavailableLabel);
      expect(uzbekRe.test(html)).toBe(false);
    }
  });
});


it("shows only saved LakLak evidence and a working source link, not demo period controls", () => {
  const html = renderToStaticMarkup(<LakLakFinanceEvidence lang="ru" state="ready" snapshot={{
    currency: "TJS", sale_count: 1, return_count: 0, settlement_count: 1,
    gross_sales_minor: 6500, returns_minor: 0, known_fees_minor: 500, settlements_minor: 4500,
    receivable_minor: 1500, has_unknown_fee: false, latest_financial_fact_at: "2026-12-12T10:00:00.000Z",
    latest_stock: null,
  }} />);
  expect(html).toContain("15.00 TJS");
  expect(html).toContain("45.00 TJS");
  expect(html).toContain('href="/admin/marketplace"');
  expect(html).toContain("Общий отчёт по периодам недоступен.");
  expect(html).not.toMatch(/<select|<button|Признанная выручка|Чистая прибыль/);
});

it("does not show zero when sale/payout evidence is missing or the read failed", () => {
  const neither = renderToStaticMarkup(<LakLakFinanceEvidence lang="ru" state="ready" snapshot={{
    currency: "TJS", sale_count: 0, return_count: 0, settlement_count: 0,
    gross_sales_minor: null, returns_minor: null, known_fees_minor: null, settlements_minor: 0,
    receivable_minor: 0, has_unknown_fee: false, latest_financial_fact_at: null, latest_stock: null,
  }} />);
  expect(neither).toContain("Неизвестно");
  expect(neither).not.toContain("0.00 TJS");
  const failure = renderToStaticMarkup(<LakLakFinanceEvidence lang="tj" state="failed" snapshot={null} />);
  expect(failure).toContain('role="alert"');
  expect(failure).not.toMatch(/finance-laklak-pending|0.00 TJS/);
});

it("renders Uzbek Cyrillic Shop A06.1 summary with partial warning and safe CSV export trigger", () => {
  const data = shopFinanceSummarySchema.parse({
    from: "2026-12-24T00:00:00.000Z",
    to: "2026-12-30T00:00:00.000Z",
    unverified_proof_count: 1,
    report: {
      period: "week",
      channel: "all",
      currency: "TJS",
      factCount: 3,
      partial: true,
      recognizedRevenueMinor: 5000,
      recognizedCostMinor: null,
      netProfitMinor: null,
      ownerTimeCostMinor: 6000,
      ownerTimeDeductedMinor: 6000,
      economicProfitMinor: null,
      cashBalanceMinor: 15000,
      liabilitiesMinor: 10000,
      receivablesMinor: 0,
      inventoryValueMinor: 0,
    },
  });
  const html = renderToStaticMarkup(
    <ShopFinanceSummaryCard
      data={data}
      channel="all"
      onChannelChange={() => undefined}
      onExportCsv={() => undefined}
      exporting={false}
      exportError={null}
    />,
  );
  expect(html).toContain("Shop молиявий хулосаси");
  expect(html).toContain("CSV юклаб олиш");
  expect(html).toContain("Ҳисобот тўлиқ эмас");
  expect(html).toContain("50.00 TJS");
  expect(html).toContain("Номаълум");
  expect(html).toContain("мижоз телефонлари, карта рақамлари");
});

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

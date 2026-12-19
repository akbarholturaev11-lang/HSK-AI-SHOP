// Step 13.3. Manual LakLak marketplace admin UI tests (TJ/RU, unknown fee warning, 0 vs unknown).
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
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

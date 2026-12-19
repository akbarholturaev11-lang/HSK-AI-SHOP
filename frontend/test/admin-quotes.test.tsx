// Step 9.3: A03.2 Admin quote builder UI tests.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { A032QuoteBuilder } from "../src/admin/quotes";

const UZBEK_RE = /[ўЎʻʼ]/;

describe("9.3 A03.2 Admin quote builder UI", () => {
  it("shows partial draft banner and blocks issue button when cost/evidence is unverified (TJ)", () => {
    const html = renderToString(
      <A032QuoteBuilder
        locale="tj"
        orderRef="HSK-20261219-Q93A01"
        channel="custom_inquiry"
        contractModel="wakalah_agency"
        itemLabel="Дафтари хушнависӣ"
        quantity={3}
        activeQuoteRevision={0}
        resumedFromPartialDraft
        initialValues={{
          sourceEvidenceRef: "",
          sourceUnitCostMinor: 1200,
          sourceCurrency: "CNY",
          costVerified: false,
          quotedTotalTjsMinor: null,
        }}
      />,
    );

    expect(html).toContain('data-a032-quote-builder="true"');
    expect(html).toContain('data-a032-partial-draft="true"');
    expect(html).toContain('data-a032-pending="true"');
    expect(html).toContain('data-a032-pending-reason="unverified_cost"');
    expect(html).toContain('data-a032-pending-reason="missing_evidence"');
    expect(html).toContain('data-a032-pending-reason="missing_quoted_total"');
    expect(html).toContain('data-a032-action="issue-quote" disabled=""');
    expect(UZBEK_RE.test(html)).toBe(false);
  });

  it("enables reissue cleanly with verified cost/evidence and shows material-change reason field (RU)", () => {
    const html = renderToString(
      <A032QuoteBuilder
        locale="ru"
        orderRef="HSK-20261219-Q93B02"
        channel="china_catalog"
        contractModel="salam_forward"
        itemLabel="Учебник HSK 3"
        skuId="sku_hsk3_pack_01"
        quantity={1}
        activeQuoteRevision={1}
        initialValues={{
          sourceEvidenceRef: "ev_1688_verified_01",
          sourceUnitCostMinor: 2500,
          sourceCurrency: "CNY",
          costVerified: true,
          halalEligible: true,
          shippingEstimateTjsMinor: 3000,
          serviceFeeTjsMinor: 1500,
          quotedTotalTjsMinor: 14500,
          expiryHours: 24,
          autoRenew: true,
        }}
      />,
    );

    expect(html).toContain('data-a032-quote-builder="true"');
    expect(html).toContain('data-a032-sku="true"');
    expect(html).toContain("v2");
    expect(html).toContain('data-a032-field="material-reason"');
    expect(html).not.toContain('data-a032-pending="true"');
    expect(html).not.toContain('data-a032-action="issue-quote" disabled=""');
    expect(UZBEK_RE.test(html)).toBe(false);
  });
});

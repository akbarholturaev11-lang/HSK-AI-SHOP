// Step 9.2: C05.1 custom inquiry form & C05.2 confirmation UI tests.
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { C051InquiryForm, C052InquirySubmitted } from "../src/inquiry";

const UZBEK_RE = /[ўЎʻʼ]/;

describe("9.2 C05.1 / C05.2 Custom inquiry UI", () => {
  it("renders C05.1 in TJ with default quantity 1, no drafting error, no phone/payment inputs, and attached photo", () => {
    const html = renderToString(
      <C051InquiryForm
        locale="tj"
        attachments={[{ evidenceId: "ev_photo_01", label: "photo.webp" }]}
        onSubmit={vi.fn()}
      />,
    );

    expect(html).toContain('data-c051-inquiry-form="true"');
    expect(html).toContain('data-c051-qty-value="true"');
    expect(html).toContain(">1<");
    expect(html).toContain('data-c051-attachment="ev_photo_01"');
    expect(html).toContain("photo.webp");
    // Validates only at submission — never shows an error while drafting.
    expect(html).not.toContain('data-c051-error="true"');
    // No phone input at inquiry stage.
    expect(html).not.toContain('type="tel"');
    // Zero Uzbek characters.
    expect(UZBEK_RE.test(html)).toBe(false);
  });

  it("prefills query from no-match search, shows lost local photo hint, and renders C05.2 confirmation cleanly in RU and TJ", () => {
    const formRuHtml = renderToString(
      <C051InquiryForm
        locale="ru"
        initialQuery="HSK 4 тетрадь"
        initialQuantity={2}
        lostLocalPhotoAccess
        onSubmit={vi.fn()}
      />,
    );

    expect(formRuHtml).toContain("HSK 4 тетрадь");
    expect(formRuHtml).toContain(">2<");
    expect(formRuHtml).toContain('data-c051-lost-photo="true"');
    expect(UZBEK_RE.test(formRuHtml)).toBe(false);

    const submittedRuHtml = renderToString(
      <C052InquirySubmitted
        locale="ru"
        orderRef="HSK-20261219-A1B2C3"
        description="HSK 4 тетрадь"
        quantity={2}
        onOpenRequests={vi.fn()}
      />,
    );

    expect(submittedRuHtml).toContain('data-c052-inquiry-submitted="true"');
    expect(submittedRuHtml).toContain("HSK-20261219-A1B2C3");
    expect(submittedRuHtml).toContain('data-c052-action="open-requests"');
    expect(UZBEK_RE.test(submittedRuHtml)).toBe(false);

    const submittedTjHtml = renderToString(
      <C052InquirySubmitted
        locale="tj"
        orderRef="HSK-20261219-A1B2C3"
        description="Китоби HSK 3"
        quantity={1}
        onOpenRequests={vi.fn()}
      />,
    );

    expect(submittedTjHtml).toContain('data-c052-inquiry-submitted="true"');
    expect(submittedTjHtml).toContain("HSK-20261219-A1B2C3");
    expect(UZBEK_RE.test(submittedTjHtml)).toBe(false);
  });
});

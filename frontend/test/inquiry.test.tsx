// Step 9.2: C05.1 custom inquiry form & C05.2 confirmation UI tests.
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { TelegramLink } from "../src/account/pair/TelegramLink";
import { C051InquiryForm, C052InquirySubmitted, InquiryAccepted } from "../src/inquiry";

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
        onOpenRequests={vi.fn()}
      />,
    );

    expect(submittedRuHtml).toContain('data-c052-inquiry-submitted="HSK-20261219-A1B2C3"');
    expect(submittedRuHtml).toContain("HSK-20261219-A1B2C3");
    expect(submittedRuHtml).toContain('data-c052-action="open-requests"');
    expect(UZBEK_RE.test(submittedRuHtml)).toBe(false);

    const submittedTjHtml = renderToString(
      <C052InquirySubmitted
        locale="tj"
        orderRef="HSK-20261219-A1B2C3"
        onOpenRequests={vi.fn()}
      />,
    );

    expect(submittedTjHtml).toContain('data-c052-inquiry-submitted="HSK-20261219-A1B2C3"');
    expect(submittedTjHtml).toContain("HSK-20261219-A1B2C3");
    expect(UZBEK_RE.test(submittedTjHtml)).toBe(false);
  });

  // Owner decision 2026-12-29: the buyer goes on to the bot, where the price comes.
  it("C05.2 leads to the Telegram bot with one tap, and never to a dead button", () => {
    const at = (link: Partial<TelegramLink>, locale: "tj" | "ru" = "ru") => renderToString(<InquiryAccepted locale={locale} orderRef="HSK-20261219-A1B2C3"
      onOpenRequests={vi.fn()} link={{ state: "ready", href: "https://t.me/hsk_ai_shop_bot?start=pair_0", connected: false, opened: false, onOpen: vi.fn(), ...link }} />);
    const first = at({});
    expect(first).toContain('href="https://t.me/hsk_ai_shop_bot?start=pair_0"');
    // One button, no second choice and nothing technical; the arrow only leads back.
    expect(first.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).toBe("Запрос принят Получить цену в Telegram");
    expect(first).toContain("Получить цену в Telegram");
    expect(first).not.toContain("Мои запросы");
    expect(first.match(/<button/g)).toHaveLength(1);
    expect(first).toContain('aria-label="Назад"');
    expect(at({}, "tj")).toContain("Нархро дар Telegram гирифтан");
    // Connected before: the same way into the chat. Connected from here: done.
    expect(at({ connected: true })).toContain("Получить цену в Telegram");
    const done = at({ connected: true, opened: true });
    expect(done).toContain("Мои запросы");
    expect(done.match(/<button/g)).toHaveLength(1);
    expect(done).not.toContain("https://t.me/");
    // No bot, no promise about it.
    const none = at({ state: "failed", href: null });
    expect(none).toContain("Мои запросы");
    expect(none).not.toContain("Telegram");
    expect(at({ state: "loading", href: null })).toContain('data-testid="telegram-link-waits"');
  });
});

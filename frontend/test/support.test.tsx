// Step 8.4: Frontend tests for C15.5 Support screen (guest FAQ access,
// Telegram bot link, web fallback when chat fails, recommendations hidden
// during case action, TJ + RU, zero Uzbek characters).
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { C155Support } from "../src/support";

const UZBEK_ONLY_CHARS = /[ўЎʻʼ]/;

const SAMPLE_FAQ = [
  {
    id: "faq_1",
    question: "Интиқол чанд рӯз мегирад?",
    answer: "Мӯҳлати тахминӣ пеш аз тасдиқи фармоиш нишон дода мешавад.",
  },
];

describe("8.4 C15.5 Support UI", () => {
  it("keeps public FAQ and Telegram support visible to guests with recommendations below FAQ", () => {
    const guestHtml = renderToString(
      <C155Support
        locale="tj"
        isAuthenticated={false}
        telegramBotUrl="/support/telegram-bot"
        faq={SAMPLE_FAQ}
      />,
    );

    expect(guestHtml).toContain('data-c155-support="guest"');
    expect(guestHtml).toContain('data-c155-faq="true"');
    expect(guestHtml).toContain('data-c155-faq-item="faq_1"');
    expect(guestHtml).toContain('data-c155-telegram-bot="true"');
    expect(guestHtml).toContain('data-c155-action="signin-private-support"');
    expect(guestHtml).toContain('data-c155-recommendations="true"');
    expect(UZBEK_ONLY_CHARS.test(guestHtml)).toBe(false);
  });

  it("exposes web support fallback for authenticated users when Telegram fails and hides recommendations during case action", () => {
    const authHtml = renderToString(
      <C155Support
        locale="ru"
        isAuthenticated={true}
        telegramChatUnavailable={true}
        inCaseAction={true}
        telegramBotUrl="/support/telegram-bot"
        faq={SAMPLE_FAQ}
        cases={[
          {
            id: "sup_1001",
            subject: "Вопрос по заказу",
            orderRef: "ord_1001",
            status: "open",
            createdAt: "2026-12-19T10:00:00Z",
          },
        ]}
      />,
    );

    expect(authHtml).toContain('data-c155-support="authenticated"');
    expect(authHtml).toContain('data-c155-telegram-fallback-note="true"');
    expect(authHtml).toContain('data-c155-action="open-web-case"');
    expect(authHtml).toContain('data-c155-case="sup_1001"');
    // Recommendations MUST NOT appear during an active case action (S04.01k).
    expect(authHtml).not.toContain('data-c155-recommendations="true"');
    expect(UZBEK_ONLY_CHARS.test(authHtml)).toBe(false);
  });
});

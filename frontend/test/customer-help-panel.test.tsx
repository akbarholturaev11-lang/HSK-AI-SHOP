import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CustomerHelpPanel, filterCustomerHelpFaq } from "../src/support/customer-help";

const draw = (props: Partial<Parameters<typeof CustomerHelpPanel>[0]> = {}) =>
  renderToString(<CustomerHelpPanel lang="tj" navigate={() => undefined} {...props} />);

describe("C15.5 Penpot help", () => {
  it("keeps the three exact board topics and meaningful first-party routes in both languages", () => {
    const tj = filterCustomerHelpFaq("tj");
    expect(tj.map((row) => [row.question, row.next])).toEqual([
      ["Фармоишам куҷост?", "/orders"], ["Пардохтро чӣ гуна санҷам?", "/payments"], ["Молро чӣ гуна баргардонам?", "/returns"],
    ]);
    expect(draw({ lang: "ru" })).toContain("Где мой заказ?");
    expect(draw()).toContain('aria-expanded="false"');
    expect(draw()).not.toMatch(/[ўЎʻʼ]/);
  });
  it("never invents a support destination and uses only a verified caller-provided simple t.me URL", () => {
    expect(draw()).not.toContain("https://t.me/");
    expect(draw({ telegramBotHref: "#support-web" })).not.toContain('href=');
    expect(draw({ telegramBotHref: "https://t.me/fixture_shop_bot" })).toContain('href="https://t.me/fixture_shop_bot"');
    const offline = draw({ telegramBotHref: "https://t.me/fixture_shop_bot", offline: true });
    expect(offline).not.toContain('href=');
    expect(offline).toContain("Интернет нест");
    expect(offline).toContain("Фармоишам куҷост?");
  });
  it("separates loading/error/empty from local search and preserves previous public FAQ intents", () => {
    expect(draw({ state: "loading" })).toContain("Боргирии саволҳо");
    expect(draw({ state: "loading" })).not.toContain("мувофиқ нест");
    expect(draw({ state: "unavailable", onRetry: () => undefined })).toContain("Боз кӯшиш кунед");
    expect(draw({ query: "UNRELATED_PHRASE", onClearQuery: () => undefined })).toContain("Ҳамаи саволҳо");
    expect(filterCustomerHelpFaq("ru", "валюте").map((row) => row.id)).toContain("currency");
    expect(filterCustomerHelpFaq("ru", "доставка таджикистан?").map((row) => row.id)).toContain("delivery");
    expect(filterCustomerHelpFaq("tj", "ПАЙВАНДИ МОЛ").map((row) => row.id)).toContain("custom");
  });
});

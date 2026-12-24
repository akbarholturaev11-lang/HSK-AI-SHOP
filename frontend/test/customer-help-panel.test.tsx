import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createCustomerWriter } from "../src/account/customerWrite";
import { CustomerHelpPanel, filterCustomerHelpFaq } from "../src/support/customer-help";
import { SupportCaseList, SupportMessages } from "../src/support/customer-help/SupportMessages";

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
  it("always offers a way to write: the form when signed in, sign-in for a guest, the bot when configured", () => {
    expect(draw()).toContain("дастрас нест");
    const guest = draw({ onSignIn: () => undefined });
    expect(guest).toContain("Ворид шуда навиштан");
    expect(guest).not.toContain("дастрас нест");
    const buyer = draw({ lang: "ru", onSignIn: () => undefined, messages: <SupportMessages lang="ru" orderRef="HSK-MINE" /> });
    expect(buyer).toContain("Ваше сообщение");
    expect(buyer).toContain("HSK-MINE");
    expect(buyer).not.toContain("Войти и написать");
    expect(draw({ offline: true, messages: <SupportMessages lang="tj" /> })).not.toContain("<textarea");
  });
  it("shows the shop's answer next to the buyer's own question as plain text", () => {
    const html = renderToString(<SupportCaseList lang="tj" cases={[{ id: "sup_fixture1", order_ref: "HSK-MINE", message: "<b>Кай мерасад?</b>",
      status: "resolved", reply: "Пагоҳ.", replied_at: "2026-12-24T09:00:00.000Z", created_at: "2026-12-24T08:00:00.000Z" }]} />);
    expect(html).toContain("&lt;b&gt;Кай мерасад?");
    expect(html).toContain("Пагоҳ.");
    expect(html).toContain("Ҳал шуд");
  });
  it("repeats an unanswered write with the same operation key and a new one after an answer", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(async () => Response.json({ ok: true }));
    const write = createCustomerWriter(fetcher);
    const send = () => write("POST", "support", { message: "Савол" });
    expect([(await send()).kind, (await send()).kind, (await send()).kind, (await send()).kind]).toEqual(["unknown", "unknown", "done", "done"]);
    const keys = fetcher.mock.calls.map(([, init]) => new Headers(init?.headers).get("Idempotency-Key"));
    expect(new Set(keys.slice(0, 3)).size).toBe(1);
    expect(keys[3]).not.toBe(keys[0]);
  });
});

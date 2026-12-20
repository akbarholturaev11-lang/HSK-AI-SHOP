import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PaymentResultPanel } from "../src/orders/PaymentResultPanel";

describe("C07.3 paid order receipt view", () => {
  it.each([
    ["tj", "Натиҷаи пардохт", "Фармоишро дидан"],
    ["ru", "Результат оплаты", "Посмотреть заказ"],
  ] as const)("renders verified %s evidence without an action to pay again", (lang, title, back) => {
    const html = renderToStaticMarkup(
      <PaymentResultPanel lang={lang} refNumber="HSK-FIXTURE-1234"
        result={{ amount_tjs_minor: 2900, method: "Example method", received_at: "2026-12-20T00:00:00.000Z" }} onBack={() => {}} />,
    );
    expect(html).toContain(title);
    expect(html).toContain("29 TJS");
    expect(html).toContain("Example method");
    expect(html).toContain(back);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).not.toContain("<form");
    expect(html).toContain("bg-cinnabar-dark");
    expect(html).toContain(lang === "tj" ? "20 декабри 2026, соати 05:00" : "05:00");
  });
});

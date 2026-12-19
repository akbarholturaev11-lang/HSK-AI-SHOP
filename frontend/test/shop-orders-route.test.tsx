import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseOrdersTab, ShopOrdersRoute, type ShopOrdersRouteProps } from "../src/orders/ShopOrdersRoute";

const noop = () => {};
const render = (overrides: Partial<ShopOrdersRouteProps> = {}) => renderToStaticMarkup(
  <ShopOrdersRoute
    lang="tj" tab="active" session={{ status: "signed-in", ownerKey: "owner-secret-fixture" }}
    onBack={noop} onSelectTab={noop} onOpenQuote={noop} {...overrides}
  />,
);

describe("C08 My Orders route", () => {
  it("defaults invalid and absent URL parameters to active", () => {
    expect(parseOrdersTab(null)).toBe("active");
    expect(parseOrdersTab("active")).toBe("active");
    expect(parseOrdersTab("requests")).toBe("requests");
    expect(parseOrdersTab("history")).toBe("history");
    expect(parseOrdersTab("quote")).toBe("active");
  });

  it("renders Back separately from the three tabs and does not portray unwired active/history as empty", () => {
    const active = render();
    const history = render({ tab: "history", lang: "ru" });
    expect(active).toContain('data-testid="shop-orders-back"');
    expect(active).toContain('data-testid="shop-orders-tabs"');
    expect(active).toContain("Фармоишҳои фаъол ҳоло");
    expect(active).not.toContain("owner-secret-fixture");
    expect(history).toContain("История заказов пока недоступна");
    expect(history).not.toContain("нет заказов");
    expect(active.match(/aria-current="page"/g)).toHaveLength(1);
    expect(history.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("renders one loading region without a second screen spinner", () => {
    for (const session of [{ status: "loading" } as const, { status: "signed-in", ownerKey: "a" } as const]) {
      const html = render({ tab: "requests", session });
      expect(html.match(/data-testid="shop-orders-skeleton"/g)).toHaveLength(1);
      expect(html).not.toContain("У вас пока нет");
    }
  });

  it("renders session error/guest separately and adds sign-in only when supported", () => {
    expect(render({ lang: "ru", session: { status: "guest" } })).not.toContain(">Войти<");
    expect(render({ lang: "ru", session: { status: "guest" }, onSignIn: noop })).toContain(">Войти<");
    expect(render({ lang: "ru", session: { status: "error" }, onRetrySession: noop })).toContain('role="alert"');
  });

  it("mounts only the provided verified record slot and accepts shared recommendations/navigation", () => {
    const html = render({
      tab: "history",
      records: { active: <span>active-only fixture</span>, history: <span>history-only fixture</span> },
      recommendations: <p>recommendation slot</p>, navigation: <nav>shared navigation slot</nav>,
    });
    expect(html).toContain("history-only fixture");
    expect(html).not.toContain("active-only fixture");
    expect(html).toContain("recommendation slot");
    expect(html).toContain("shared navigation slot");
  });
});

// Step 2.1 + SEO post-merge wiring: storefront routes, H1, HSK 1-6 links, and API shell.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { App, buildStorefrontPath, parseStorefrontRoute } from "../src/App";

describe("2.1 frontend shell and customer storefront routes", () => {
  it("renders the storefront shell with shared API version, semantic H1, and HSK 1-6 links", () => {
    const html = renderToString(<App />);
    expect(html).toContain('data-testid="app-shell"');
    expect(html).toContain('data-api="v1"');
    expect(html).toContain('data-testid="home-screen"');
    expect(html).toContain('data-testid="home-heading"');
    expect(html).toContain('href="/hsk/1"');
    expect(html).toContain('href="/hsk/6"');
  });

  it("mounts localized RU Home, HSK, Order, Support, and Profile routes", () => {
    const ruHome = renderToString(<App path="/ru" />);
    expect(ruHome).toContain('href="/ru/hsk/3"');
    expect(ruHome).toContain("Учебники и товары HSK в Таджикистане");

    const hsk3 = renderToString(<App path="/hsk/3" />);
    expect(hsk3).toContain('data-testid="search-screen"');

    const order = renderToString(<App path="/order" />);
    expect(order).toContain('data-testid="order-entry-screen"');

    const support = renderToString(<App path="/ru/support" />);
    expect(support).toContain('data-c155-support="guest"');

    const profile = renderToString(<App path="/profile" />);
    expect(profile).toContain('data-c111-profile="guest"');

    expect(parseStorefrontRoute("/ru/p/hsk-1-book")).toEqual({
      kind: "product",
      basePath: "/p/hsk-1-book",
      slug: "hsk-1-book",
      lang: "ru",
    });
    expect(buildStorefrontPath("/catalog/books", "ru")).toBe("/ru/catalog/books");
    expect(buildStorefrontPath("/", "tj")).toBe("/");
  });
});

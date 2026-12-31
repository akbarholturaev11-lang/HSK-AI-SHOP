// Step 6.3: C02.1, C02.2, C02.3 search, Back vs Clear semantics, filters, sort,
// retry without no-match, and genuine no-match continuation into Custom.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type { PublicCatalogCard, PublicCategory, PublicSearchResponse } from "@hsk-ai-shop/shared";
import {
  clearSearchQueryOnly,
  createSearchClient,
  getFilterCopy,
  resetSearchFilters,
  resolveSearchBlockState,
  SearchView,
  switchSearchMode,
} from "../src/catalog/search";
import { continueNoMatchToOrder, createInitialSessionState, defaultSearchFilters, goBack, pushRoute } from "../src/ui";

const CATEGORIES: PublicCategory[] = [
  { slug: "writing", label_tj: "Хат", label_ru: "Письмо", sort_order: 10 },
  { slug: "memorization", label_tj: "Ҳифз", label_ru: "Запоминание", sort_order: 20 },
];

const SIMILAR_CARD: PublicCatalogCard = {
  product_id: "prd_similar0000123456789ab",
  sku_id: "sku_similar0000123456789ab",
  slug: "vocab-cards-50",
  title_tj: "Кортҳои луғат · 50 дона",
  title_ru: "Словарные карточки · 50 шт.",
  categories: ["memorization"],
  image_url: null,
  image_alt_tj: null,
  image_alt_ru: null,
  channel: "china",
  sold_by: "hsk_ai_shop",
  price_tjs_minor: 2900,
  price_preliminary: true,
  availability: "in_stock",
  available_qty: null,
  fresh: true,
  observed_at: "2026-12-18T10:00:00.000Z",
  stale_after: "2026-12-19T10:00:00.000Z",
  eta_min_days: 25,
  eta_max_days: 35,
  action: { kind: "preorder" },
};

describe("6.3 search control semantics (Clear vs Back, mode switch, error != no-match)", () => {
  it("Clear removes ONLY query text while preserving source mode and filters; Back restores context and scroll", () => {
    const ctx = {
      mode: "china" as const,
      query: "Планшет барои хат",
      filters: { ...defaultSearchFilters(), category: "writing", minPriceTjs: 20 },
    };

    const cleared = clearSearchQueryOnly(ctx);
    expect(cleared.query).toBe("");
    expect(cleared.mode).toBe("china");
    expect(cleared.filters).toEqual(ctx.filters);

    const switched = switchSearchMode(ctx, "laklak");
    expect(switched.mode).toBe("laklak");
    expect(switched.query).toBe("Планшет барои хат");

    const reset = resetSearchFilters(ctx);
    expect(reset.query).toBe("Планшет барои хат");
    expect(reset.mode).toBe("china");
    expect(reset.filters).toEqual(defaultSearchFilters());

    // Navigate to product detail and Back -> restores search route & scroll
    let session = createInitialSessionState();
    session = pushRoute(session, "/search", 0);
    session = pushRoute(session, "/product/prd_1", 310);
    const back = goBack(session);
    expect(back.entry.route).toBe("/search");
    expect(back.restoreScrollY).toBe(310);

    // Genuine no-match CTA prefills Custom Order draft
    const next = continueNoMatchToOrder(back.state, "Планшет барои хат", 310, 5000);
    expect(next.activeTab).toBe("order");
    expect(next.publicDraft?.query).toBe("Планшет барои хат");
  });

  it("never displays no-match on search error or filter-empty; retries failed search cleanly", () => {
    expect(resolveSearchBlockState("error", null)).toBe("error");
    const filterEmptyRes: PublicSearchResponse = {
      generated_at: "2026-12-18T12:00:00.000Z",
      mode: "laklak",
      query: "дафтар",
      applied_filters: {
        category: "writing",
        min_price_tjs: 500,
        max_price_tjs: null,
        in_stock_only: false,
        sort: "relevance",
      },
      has_active_filters: true,
      total_count: 0,
      outcome: "filter_empty",
      items: [],
      similar_items: [],
    };
    expect(resolveSearchBlockState("ready", filterEmptyRes)).toBe("filter_empty");

    const errorHtml = renderToString(
      <SearchView
        lang="tj"
        authenticated={false}
        context={{ mode: "laklak", query: "дафтар", filters: defaultSearchFilters() }}
        categories={CATEGORIES}
        fetchStatus="error"
        response={null}
        operationKey="op_search_1"
        favoriteIds={new Set()}
        onBack={() => undefined}
        onSelectTab={() => undefined}
        onChangeLang={() => undefined}
        onQueryChange={() => undefined}
        onClearQuery={() => undefined}
        onSwitchMode={() => undefined}
        onOpenFilterSheet={() => undefined}
        onCloseFilterSheet={() => undefined}
        onFiltersChange={() => undefined}
        onResetFilters={() => undefined}
        onApplyFilters={() => undefined}
        onRetry={() => undefined}
        onContinueToCustom={() => undefined}
        onOpenProduct={() => undefined}
        onToggleFavorite={() => undefined}
        onRequireAuth={() => undefined}
      />,
    );
    expect(errorHtml).toContain('data-testid="search-back"');
    expect(errorHtml).toContain('data-testid="search-clear"');
    expect(errorHtml).toContain('data-testid="block-error-search-results"');
    expect(errorHtml).toContain('data-testid="block-retry-search-results"');
    expect(errorHtml).not.toContain('data-testid="block-no-match-search-results"');
    expect(errorHtml).not.toContain('data-testid="search-other-product-cta"');
  });

  it("renders the canonical navigation and a separate secondary Custom entry after found results", () => {
    const results: PublicSearchResponse = {
      generated_at: "2026-12-18T12:00:00.000Z",
      mode: "china",
      query: "Кортҳо",
      applied_filters: {
        category: null,
        min_price_tjs: null,
        max_price_tjs: null,
        in_stock_only: false,
        sort: "relevance",
      },
      has_active_filters: false,
      total_count: 1,
      outcome: "results",
      items: [SIMILAR_CARD],
      similar_items: [],
    };
    const noop = () => undefined;
    const render = (inStockOnly: boolean, query = results.query) => renderToString(
      <SearchView
        lang="tj"
        authenticated={false}
        context={{ mode: "china", query, filters: { ...defaultSearchFilters(), inStockOnly } }}
        recentSearches={["Дафтар"]}
        categories={CATEGORIES}
        fetchStatus="ready"
        response={{ ...results, query }}
        filterSheetOpen={true}
        favoriteIds={new Set()}
        onBack={noop}
        onSelectTab={noop}
        onChangeLang={noop}
        onQueryChange={noop}
        onClearQuery={noop}
        onSwitchMode={noop}
        onOpenFilterSheet={noop}
        onCloseFilterSheet={noop}
        onFiltersChange={noop}
        onResetFilters={noop}
        onApplyFilters={noop}
        onRetry={noop}
        onContinueToCustom={noop}
        onOpenProduct={noop}
        onToggleFavorite={noop}
        onRequireAuth={noop}
      />,
    );
    const html = render(false);

    expect(html).toContain('data-testid="mobile-nav"');
    expect(html).toContain('data-testid="nav-tab-home" aria-current="page"');
    expect(html).toContain('data-testid="nav-tab-order"');
    expect(html).toContain('data-testid="nav-tab-profile"');
    const productIndex = html.indexOf(`data-testid="product-card-${SIMILAR_CARD.product_id}"`);
    expect(productIndex).toBeGreaterThanOrEqual(0);
    expect(html.indexOf('data-testid="search-other-product-cta"')).toBeGreaterThan(productIndex);
    expect(html).toContain("Дархости нарх");
    expect(html).not.toContain('data-testid="block-custom-cta-search-results"');
    const history = render(false, "");
    expect(history).toContain('data-testid="search-recent"');
    expect(history).not.toContain('data-testid="search-other-product-cta"');

    const availability = html.match(/<fieldset data-testid="filter-availability"[^>]*>[\s\S]*?<\/fieldset>/)?.[0];
    expect(availability).toMatch(/aria-pressed="true"[^>]*>Ҳама<\/button>/);
    expect(availability).toMatch(/aria-pressed="false"[^>]*>Дар фурӯш<\/button>/);
    const selectedStock = render(true).match(/<fieldset data-testid="filter-availability"[^>]*>[\s\S]*?<\/fieldset>/)?.[0];
    expect(selectedStock).toMatch(/aria-pressed="false"[^>]*>Ҳама<\/button>/);
    expect(selectedStock).toMatch(/aria-pressed="true"[^>]*>Дар фурӯш<\/button>/);
  });

  it("renders verified no-match CTA with similar products beneath, plus C02.2 FilterSheet and SearchClient", async () => {
    const noMatchRes: PublicSearchResponse = {
      generated_at: "2026-12-18T12:00:00.000Z",
      mode: "laklak",
      query: "Планшет барои хат",
      applied_filters: {
        category: null,
        min_price_tjs: null,
        max_price_tjs: null,
        in_stock_only: false,
        sort: "relevance",
      },
      has_active_filters: false,
      total_count: 0,
      outcome: "no_match",
      items: [],
      similar_items: [SIMILAR_CARD],
    };

    const html = renderToString(
      <SearchView
        lang="ru"
        authenticated={false}
        context={{ mode: "laklak", query: "Планшет для письма", filters: defaultSearchFilters() }}
        categories={CATEGORIES}
        fetchStatus="ready"
        response={noMatchRes}
        filterSheetOpen={true}
        favoriteIds={new Set()}
        onBack={() => undefined}
        onSelectTab={() => undefined}
        onChangeLang={() => undefined}
        onQueryChange={() => undefined}
        onClearQuery={() => undefined}
        onSwitchMode={() => undefined}
        onOpenFilterSheet={() => undefined}
        onCloseFilterSheet={() => undefined}
        onFiltersChange={() => undefined}
        onResetFilters={() => undefined}
        onApplyFilters={() => undefined}
        onRetry={() => undefined}
        onContinueToCustom={() => undefined}
        onOpenProduct={() => undefined}
        onToggleFavorite={() => undefined}
        onRequireAuth={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="block-no-match-search-results"');
    expect(html).toContain('data-testid="block-custom-cta-search-results"');
    expect(html).toContain('data-testid="search-similar-section"');
    expect(html).toContain('data-testid="mobile-nav"');
    expect(html).not.toContain('data-testid="search-other-product-cta"');
    expect(html).toContain(`data-testid="product-card-${SIMILAR_CARD.product_id}"`);
    expect(html).toContain('data-testid="filter-sheet"');
    expect(html).toContain('data-testid="filter-sheet-close"');
    expect(html).toContain(getFilterCopy("ru").apply);

    // Client query building
    let capturedUrl = "";
    const client = createSearchClient({
      fetch: (async (url: string) => {
        capturedUrl = url;
        return new Response(JSON.stringify(noMatchRes), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const out = await client.search({
      query: "Планшет барои хат",
      mode: "china",
      category: "writing",
      minPriceTjs: 10,
      maxPriceTjs: 100,
      inStockOnly: true,
      sort: "price_asc",
    });
    expect(out.outcome).toBe("no_match");
    expect(capturedUrl).toContain("mode=china");
    expect(capturedUrl).toContain("category=writing");
    expect(capturedUrl).toContain("min_price_tjs=10");
    expect(capturedUrl).toContain("max_price_tjs=100");
    expect(capturedUrl).toContain("in_stock_only=true");
    expect(capturedUrl).toContain("sort=price_asc");
    // Until the buyer picks a source, the server is left to choose it.
    await client.search({ query: "маркер" });
    expect(new URL(capturedUrl, "https://shop.test").searchParams.has("mode")).toBe(false);
    expect(JSON.stringify(getFilterCopy("tj")) + JSON.stringify(getFilterCopy("ru"))).not.toMatch(/[ўЎʻʼ]/);
  });
});

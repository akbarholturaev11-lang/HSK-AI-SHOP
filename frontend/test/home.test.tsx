// Step 6.2: C01.1 Home screen content order, public guest discovery, TJS
// formatting, channel-aware cards, stale CTA suppression, and independent retry.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { PublicCatalogCard, PublicCategory, PublicHomeResponse } from "@hsk-ai-shop/shared";
import { createHomeClient, getHomeCopy, HomeView, toProductCardItem } from "../src/catalog/home";
import { ProductCard, resolveOfferStatus } from "../src/ui/ProductCard";

const CATEGORIES: PublicCategory[] = [
  { slug: "writing", label_tj: "Хат", label_ru: "Письмо", sort_order: 10 },
  { slug: "memorization", label_tj: "Ҳифз", label_ru: "Запоминание", sort_order: 20 },
  { slug: "books", label_tj: "Китобҳо", label_ru: "Книги", sort_order: 30 },
  { slug: "sets", label_tj: "Маҷмуаҳо", label_ru: "Наборы", sort_order: 40 },
];

const LAKLAK_FRESH: PublicCatalogCard = {
  product_id: "prd_laklakfresh0123456789a",
  sku_id: "sku_laklakfresh0123456789a",
  slug: "hsk-writing-pad",
  title_tj: "Дафтари машқи хат",
  title_ru: "Прописи для иероглифов",
  categories: ["writing"],
  image_url: "/api/v1/catalog/media/med_0123456789abcdefghijkl.webp",
  image_alt_tj: "Дафтари машқи хат",
  image_alt_ru: "Прописи для иероглифов",
  channel: "laklak",
  sold_by: "laklak",
  price_tjs_minor: 3900,
  price_preliminary: false,
  availability: "in_stock",
  available_qty: 8,
  fresh: true,
  observed_at: "2026-12-18T14:20:00.000Z",
  stale_after: "2026-12-19T14:20:00.000Z",
  eta_min_days: null,
  eta_max_days: null,
  action: { kind: "link_out", url: "https://laklak.example/item/1" },
};

const LAKLAK_STALE: PublicCatalogCard = {
  ...LAKLAK_FRESH,
  product_id: "prd_laklakstale0123456789a",
  sku_id: "sku_laklakstale0123456789a",
  slug: "gel-pens-4",
  title_tj: "Ручкаҳои гелӣ · 4 дона",
  title_ru: "Гелевые ручки · 4 шт.",
  price_tjs_minor: null,
  availability: "unknown",
  available_qty: null,
  fresh: false,
  observed_at: "2026-12-15T10:15:00.000Z",
  stale_after: "2026-12-16T10:15:00.000Z",
  action: null,
};

const CHINA_PREORDER: PublicCatalogCard = {
  product_id: "prd_chinapreord0123456789a",
  sku_id: "sku_chinapreord0123456789a",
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
  observed_at: "2026-12-18T14:00:00.000Z",
  stale_after: "2026-12-19T14:00:00.000Z",
  eta_min_days: 25,
  eta_max_days: 35,
  action: { kind: "preorder" },
};

describe("6.2 C01.1 Home view and API client", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T15:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());
  it("ages cached catalog cards instead of displaying expired stock and price", () => {
    const expires = Date.parse(LAKLAK_FRESH.stale_after ?? "");
    vi.setSystemTime(expires - 1);
    const card = toProductCardItem(LAKLAK_FRESH, "tj", new Set());
    expect(resolveOfferStatus(card, "tj").actionable).toBe(true);
    const malformed = toProductCardItem({ ...LAKLAK_FRESH, stale_after: "invalid" }, "tj", new Set());
    expect(resolveOfferStatus(malformed, "tj").actionable).toBe(false);
    vi.setSystemTime(expires);
    expect(resolveOfferStatus(card, "tj").actionable).toBe(false);
    expect(resolveOfferStatus(card, "tj").secondaryLabel).toContain("14:20");
    const previousZero = toProductCardItem({ ...LAKLAK_FRESH, availability: "out_of_stock", action: null }, "tj", new Set());
    expect(resolveOfferStatus(previousZero, "tj").label).toBe(resolveOfferStatus(card, "tj").label);
  });

  it("renders C01.1 in the exact approved content order with TJS prices, public guest browsing, and deduplicated sections", () => {
    const html = renderToString(
      <HomeView
        lang="tj"
        authenticated={false}
        unreadInboxCount={5}
        searchQuery=""
        categories={CATEGORIES}
        activeCategory={null}
        laklakState="ready"
        laklakItems={[LAKLAK_FRESH, LAKLAK_STALE]}
        hasVerifiedLaklakStock={true}
        recommendationsState="ready"
        recommendations={[LAKLAK_FRESH, CHINA_PREORDER]}
        favoriteIds={new Set([LAKLAK_FRESH.product_id])}
        onChangeLang={() => undefined}
        onOpenInbox={() => undefined}
        onRequireAuth={() => undefined}
        onSearchChange={() => undefined}
        onSelectCategory={() => undefined}
        onOpenProduct={() => undefined}
        onToggleFavorite={() => undefined}
        onRetryLaklak={() => undefined}
        onRetryRecommendations={() => undefined}
        onSelectTab={() => undefined}
      />,
    );

    // Approved content order: header -> search -> categories -> LakLak -> recommendations
    const headerIdx = html.indexOf('data-testid="home-header"');
    const searchIdx = html.indexOf('data-testid="home-search"');
    const catsIdx = html.indexOf('data-testid="home-categories"');
    const laklakIdx = html.indexOf('data-testid="home-laklak-section"');
    const recsIdx = html.indexOf('data-testid="home-recommendations-section"');
    expect(headerIdx).toBeGreaterThan(-1);
    expect(searchIdx).toBeGreaterThan(headerIdx);
    expect(catsIdx).toBeGreaterThan(searchIdx);
    expect(laklakIdx).toBeGreaterThan(catsIdx);
    expect(recsIdx).toBeGreaterThan(laklakIdx);

    // Guest sees public catalog & TJS prices, but NO private unread dot
    expect(html).toContain("39 TJS");
    expect(html).toContain("≈ 29 TJS");
    expect(html).not.toContain('data-testid="home-inbox-unread"');

    // Stale LakLak disables only its own CTA/actionable flag while fresh LakLak & China remain actionable
    expect(html).toContain(`data-testid="product-card-${LAKLAK_FRESH.product_id}" data-actionable="true"`);
    expect(html).toContain(`data-testid="product-card-${LAKLAK_STALE.product_id}" data-actionable="false"`);
    expect(html).toContain(`data-testid="product-card-${CHINA_PREORDER.product_id}" data-actionable="true"`);
    expect(html).toContain("Санҷиши охир · 10:15");

    // No duplicate card across LakLak and Recommendations
    const freshOccurrences = html.match(new RegExp(`data-testid="product-card-${LAKLAK_FRESH.product_id}"`, "g"))?.length;
    expect(freshOccurrences).toBe(1);

    // Semantic H1, HSK 1-6 entry links, and crawlable <a href="/p/<slug>"> on ProductCard
    expect(html).toContain('data-testid="home-heading"');
    expect(html).toContain('data-testid="home-hsk-links"');
    expect(html).toContain('href="/hsk/1"');
    expect(html).toContain('href="/hsk/6"');
    expect(html).toContain('href="/p/hsk-writing-pad"');
  });

  it("shows private unread indicator only for authenticated users and isolates failed recommendations", () => {
    const html = renderToString(
      <HomeView
        lang="ru"
        authenticated={true}
        unreadInboxCount={2}
        searchQuery=""
        categories={CATEGORIES}
        activeCategory="writing"
        laklakState="ready"
        laklakItems={[LAKLAK_FRESH]}
        hasVerifiedLaklakStock={true}
        recommendationsState="error"
        recommendations={[]}
        favoriteIds={new Set()}
        onChangeLang={() => undefined}
        onOpenInbox={() => undefined}
        onRequireAuth={() => undefined}
        onSearchChange={() => undefined}
        onSelectCategory={() => undefined}
        onOpenProduct={() => undefined}
        onToggleFavorite={() => undefined}
        onRetryLaklak={() => undefined}
        onRetryRecommendations={() => undefined}
        onSelectTab={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="home-inbox-unread"');
    expect(html).toContain('data-testid="block-error-home-recommendations"');
    expect(html).toContain(`data-testid="product-card-${LAKLAK_FRESH.product_id}"`);
    expect(html).toContain(getHomeCopy("ru").deliveryNote);
  });

  it.each(["tj", "ru"] as const)("does not point to unavailable recommendations when empty, and keeps the goods while another category loads (%s)", (lang) => {
    const noop = () => undefined;
    const render = (recommendations: PublicCatalogCard[], state: "ready" | "refreshing" = "ready") => renderToString(<HomeView
      lang={lang} authenticated={false} searchQuery="" categories={CATEGORIES} activeCategory={null}
      laklakState={state} laklakItems={[]} hasVerifiedLaklakStock={false}
      recommendationsState={state} recommendations={recommendations} favoriteIds={new Set()}
      onChangeLang={noop} onOpenInbox={noop} onRequireAuth={noop} onSearchChange={noop}
      onSelectCategory={noop} onOpenProduct={noop} onToggleFavorite={noop} onRetryLaklak={noop}
      onRetryRecommendations={noop} onSelectTab={noop}
    />);
    expect(render([])).toContain(getHomeCopy(lang).noVerifiedLocalStockAlone);
    expect(render([])).not.toContain(getHomeCopy(lang).noVerifiedLocalStock);
    expect(render([CHINA_PREORDER])).toContain(getHomeCopy(lang).noVerifiedLocalStock);
    // Another category is loading: the goods and the note stay, no waiting picture in their place.
    const waiting = render([CHINA_PREORDER], "refreshing");
    expect(waiting).toContain(getHomeCopy(lang).noVerifiedLocalStock);
    expect(waiting).toContain(`data-testid="product-card-${CHINA_PREORDER.product_id}"`);
    expect(waiting).toContain('data-testid="block-refreshing-home-recommendations"');
    expect(waiting).not.toContain('data-testid="product-grid-skeleton"');
  });

  it("validates public home payload via createHomeClient without auth headers and maps cards cleanly", async () => {
    const payload: PublicHomeResponse = {
      generated_at: "2026-12-18T12:00:00.000Z",
      market: { currency: "TJS", delivery_country: "TJ", public_browse: true },
      active_category: "writing",
      categories: CATEGORIES,
      has_verified_laklak_stock: true,
      laklak_items: [LAKLAK_FRESH],
      recommendations: [CHINA_PREORDER],
    };

    let capturedUrl = "";
    const fakeFetch = (async (url: string) => {
      capturedUrl = url;
      return new Response(JSON.stringify(payload), { status: 200 });
    }) as unknown as typeof fetch;

    const client = createHomeClient({ fetch: fakeFetch });
    const res = await client.fetchHome({ category: "writing" });
    expect(capturedUrl).toBe("/api/v1/catalog/home?category=writing&view=gallery");
    expect(res.market.currency).toBe("TJS");

    const mapped = toProductCardItem(LAKLAK_STALE, "tj", new Set());
    expect(mapped.offerState).toBe("stale");
    expect(mapped.observedAt).toBe("10:15");
    expect(JSON.stringify(getHomeCopy("tj")) + JSON.stringify(getHomeCopy("ru"))).not.toMatch(/[ўЎʻʼ]/);
  });
});


it("keeps the representative catalog photo and uses the verified same-channel floor only up to its expiry", () => {
  const hero = { url: "/blue.webp", alt_ru: "Синие карточки", alt_tj: "Кортҳои кабуд" };
  const item = toProductCardItem({
    ...CHINA_PREORDER,
    price_tjs_minor: 600,
    gallery: [hero, { ...hero, url: "/all.webp" }],
    lowest_price: { price_tjs_minor: 400, expires_at: "2026-12-19T14:20:00.000Z" },
  }, "ru", new Set());
  const expires = Date.parse("2026-12-19T14:20:00.000Z");
  const render = (now: number) => renderToString(<ProductCard
    lang="ru" item={item} now={now} authenticated={false} onOpen={() => {}} onToggleFavorite={() => {}} />);
  const fresh = render(expires - 1);
  expect(fresh.replace(/<!-- -->/g, "")).toContain("≈ от 4 TJS");
  expect(fresh).toContain('src="/blue.webp"');
  expect(fresh).not.toContain('src="/all.webp"'); // no initial fetch of secondary card images
  expect(fresh.replace(/<!-- -->/g, "")).toContain("1 / 2");
  expect(render(expires).replace(/<!-- -->/g, "")).toContain("≈ 6 TJS");
});

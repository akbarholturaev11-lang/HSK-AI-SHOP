// Step 6.1: Tests for shared product card, canonical navigation, TJ/RU locales,
// independent per-block states/retry, scroll restoration, user-switch private
// state clearing, keyboard/accessibility semantics, safe areas, and WCAG AA contrast.
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { initialLang as initialAdminLang, saveLang as saveAdminLang } from "../src/admin/access/copy";
import {
  DEFAULT_LANG,
  formatTjs,
  getMessages,
  htmlLang,
  initialLang,
  LANG_STORAGE_KEY,
  languageStorage,
  MESSAGES,
  saveLang,
  toggleLang,
} from "../src/locales";
import {
  applyBackgroundRefresh,
  AsyncBlock,
  Button,
  CANONICAL_TABS,
  clearBlockOperationKey,
  ConfirmDialog,
  continueNoMatchToOrder,
  contrastRatio,
  createInitialSessionState,
  CustomerNav,
  deduplicateProducts,
  FilterChip,
  getOrCreateBlockOperationKey,
  goBack,
  meetsWcagAA,
  OfflineBanner,
  PageHeader,
  PALETTE,
  PRIVATE_STORAGE_PREFIX,
  ProductCard,
  ProductGrid,
  ProductGridSkeleton,
  pushRoute,
  QuantityControl,
  recordScroll,
  resolveOfferStatus,
  SearchField,
  switchAuthenticatedUser,
  switchTab,
  Toast,
  type ProductCardItem,
} from "../src/ui";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
    snapshot() {
      return Object.fromEntries(map.entries());
    },
  };
}

const laklakItem: ProductCardItem = {
  id: "prd_laklak_1",
  titleTj: "Дафтари машқи хат · A5",
  titleRu: "Прописи для иероглифов · A5",
  imageUrl: "/media/sku-1.webp",
  priceTjsMinor: 3900,
  offerChannel: "laklak",
  offerState: "in_stock",
  favorite: true,
};

const chinaItem: ProductCardItem = {
  id: "prd_china_1",
  titleTj: "Кортҳои луғат · 50 дона",
  titleRu: "Словарные карточки · 50 шт.",
  imageUrl: "/media/sku-2.webp",
  priceTjsMinor: 2900,
  priceFrom: true,
  offerChannel: "china",
  offerState: "preorder",
  favorite: false,
};

const staleItem: ProductCardItem = {
  id: "prd_stale_1",
  titleTj: "Маркерҳо · 5 дона",
  titleRu: "Маркеры · 5 шт.",
  imageUrl: null,
  priceTjsMinor: 3200,
  offerChannel: "laklak",
  offerState: "stale",
  observedAt: "14:20",
  favorite: false,
};

describe("6.1 TJ/RU locales and formatting", () => {
  it("keeps complete key parity between TJ and RU with zero Uzbek characters", () => {
    const sections = Object.keys(MESSAGES.tj) as Array<keyof typeof MESSAGES.tj>;
    expect(Object.keys(MESSAGES.ru).sort()).toEqual([...sections].sort());
    for (const section of sections) {
      expect(Object.keys(MESSAGES.ru[section]).sort()).toEqual(Object.keys(MESSAGES.tj[section]).sort());
    }
    expect(JSON.stringify(MESSAGES)).not.toMatch(/[ўЎʻʼ]/);
  });

  it("defaults to TJ, persists device choice, and formats TJS cleanly", () => {
    const storage = memoryStorage();
    expect(DEFAULT_LANG).toBe("tj");
    expect(initialLang(storage)).toBe("tj");
    expect(htmlLang("tj")).toBe("tg");
    expect(htmlLang("ru")).toBe("ru");
    expect(toggleLang("tj")).toBe("ru");

    saveLang(storage, "ru");
    expect(initialLang(storage)).toBe("ru");
    expect(formatTjs(2900)).toBe("29 TJS");
    expect(formatTjs(2950)).toBe("29.50 TJS");
  });
});

describe("6.1 canonical navigation, safe areas, Back, and long TJ/RU labels", () => {
  it("renders exactly Home / Order / Profile with safe-area padding and no cart tab", () => {
    expect(CANONICAL_TABS).toEqual(["home", "order", "profile"]);

    for (const lang of ["tj", "ru"] as const) {
      const t = getMessages(lang);
      const html = renderToString(
        <>
          <PageHeader title={t.nav.order} lang={lang} onBack={() => undefined} onChangeLang={() => undefined} />
          <CustomerNav activeTab="order" lang={lang} onSelectTab={() => undefined} onChangeLang={() => undefined} />
        </>,
      );
      expect(html).toContain(t.nav.home);
      expect(html).toContain(t.nav.order);
      expect(html).toContain(t.nav.profile);
      expect(html).toContain('aria-current="page"');
      expect(html).toContain("env(safe-area-inset-bottom)");
      expect(html).toContain("env(safe-area-inset-top)");
      expect(html).toContain('data-testid="header-back"');
      expect(html).toContain(`aria-label="${t.nav.back}"`);
      expect(html).not.toMatch(/Сабад|Корзина|nav-tab-cart/i);
      // Long labels wrap instead of clipping with truncate
      expect(html).not.toContain("truncate");
    }
  });
});

describe("6.1 shared minimal product card and grid (S03.03a)", () => {
  it("renders two-column mobile grid, square image, TJS price, truthful status, and deduplicates cards", () => {
    const html = renderToString(
      <ProductGrid
        items={[laklakItem, chinaItem, staleItem, laklakItem]}
        lang="tj"
        authenticated={true}
        onOpen={() => undefined}
        onToggleFavorite={() => undefined}
      />,
    );

    expect(deduplicateProducts([laklakItem, laklakItem, chinaItem]).map((x) => x.id)).toEqual([
      laklakItem.id,
      chinaItem.id,
    ]);
    expect(html.match(/data-testid="product-card-prd_laklak_1"/g)?.length).toBe(1);
    expect(html).toContain("grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4");
    expect(html).toContain("aspect-square");
    expect(html).toContain("39 TJS");
    expect(html).toContain("аз 29 TJS");
    expect(html).toContain(MESSAGES.tj.offer.laklakInStock);
    expect(html).toContain(MESSAGES.tj.offer.chinaPreorder);
    // Stale item suppresses price and stock claim, shows last check time
    expect(html).toContain('data-testid="product-card-prd_stale_1" data-actionable="false"');
    expect(html).toContain(MESSAGES.tj.offer.unverified);
    expect(html).toContain("Санҷиши охир · 14:20");
    expect(html).not.toContain("32 TJS");
    // No visible hashtag clutter
    expect(html.replace(/<[^>]*>/g, "")).not.toContain("#");
  });

  it("keeps favorite heart independent of card button and requires real ownership for saved state", () => {
    const guestHtml = renderToString(
      <ProductCard
        item={laklakItem}
        lang="ru"
        authenticated={false}
        onOpen={() => undefined}
        onToggleFavorite={() => undefined}
        onRequireAuth={() => undefined}
      />,
    );
    // Heart button is a sibling before the card open button (no nested <button>)
    expect(guestHtml).toMatch(/data-testid="product-favorite-prd_laklak_1"[^>]*aria-pressed="false"/);
    expect(guestHtml).toContain(`aria-label="${MESSAGES.ru.card.signInToSave}"`);
    expect(guestHtml).toContain('data-testid="product-open-prd_laklak_1"');

    const staleResolved = resolveOfferStatus(staleItem, "ru");
    expect(staleResolved.actionable).toBe(false);
    expect(staleResolved.secondaryLabel).toBe("Последняя проверка · 14:20");
  });
});

describe("6.1 independent per-block loading, error, empty, filter-empty, no-match, and controls", () => {
  it("isolates a failed block with Retry while sibling ready blocks remain usable", () => {
    const html = renderToString(
      <div>
        <AsyncBlock blockId="recs" state="error" lang="tj" operationKey="op_recs_1" onRetry={() => undefined} />
        <AsyncBlock blockId="catalog" state="ready" lang="tj">
          <ProductGrid
            items={[laklakItem]}
            lang="tj"
            authenticated={false}
            onOpen={() => undefined}
            onToggleFavorite={() => undefined}
          />
        </AsyncBlock>
      </div>,
    );
    expect(html).toContain('data-testid="block-error-recs"');
    expect(html).toContain('data-testid="block-retry-recs"');
    expect(html).toContain(MESSAGES.tj.states.retry);
    // Error block never shows empty or no-match
    expect(html).not.toContain('data-testid="block-no-match-recs"');
    expect(html).not.toContain('data-testid="block-empty-recs"');
    // Sibling block stays usable
    expect(html).toContain('data-testid="product-card-prd_laklak_1"');
  });

  it("distinguishes loading, refreshing, empty, filter-empty, verified no-match, no-permission, and unknown-result", () => {
    const loadingHtml = renderToString(<AsyncBlock blockId="b1" state="loading" lang="tj" />);
    expect(loadingHtml).toContain('data-testid="product-grid-skeleton"');
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).toContain("motion-reduce:animate-none");

    const refreshingHtml = renderToString(
      <AsyncBlock blockId="b2" state="refreshing" lang="ru" title="Товары">
        <div>Existing item</div>
      </AsyncBlock>,
    );
    expect(refreshingHtml).toContain('data-testid="block-refreshing-b2"');
    expect(refreshingHtml).toContain("Existing item");

    const filterEmptyHtml = renderToString(
      <AsyncBlock blockId="b3" state="filter_empty" lang="ru" onResetFilters={() => undefined} />,
    );
    expect(filterEmptyHtml).toContain(MESSAGES.ru.states.emptyAfterFilter);
    expect(filterEmptyHtml).toContain(MESSAGES.ru.states.resetFilter);

    const noMatchHtml = renderToString(
      <AsyncBlock blockId="b4" state="no_match" lang="tj" onCustomOrder={() => undefined} />,
    );
    expect(noMatchHtml).toContain(MESSAGES.tj.states.noMatchTitle);
    expect(noMatchHtml).toContain(MESSAGES.tj.states.noMatchCta);

    const noPermHtml = renderToString(
      <AsyncBlock blockId="b5" state="no_permission" lang="tj">
        <div>SECRET_PRIVATE_DATA</div>
      </AsyncBlock>,
    );
    expect(noPermHtml).toContain(MESSAGES.tj.states.noPermission);
    expect(noPermHtml).not.toContain("SECRET_PRIVATE_DATA");

    const unknownHtml = renderToString(
      <AsyncBlock blockId="b6" state="unknown_result" lang="ru" onCheckStatus={() => undefined} />,
    );
    expect(unknownHtml).toContain(MESSAGES.ru.states.unknownResult);
    expect(unknownHtml).toContain(MESSAGES.ru.states.checkStatus);
  });

  it("renders accessible Button, Toast, ConfirmDialog, OfflineBanner, SearchField, FilterChip, and QuantityControl", () => {
    const html = renderToString(
      <>
        <OfflineBanner lang="tj" />
        <Button variant="primary" pending>
          Фармоиш додан
        </Button>
        <Button id="pay-btn" variant="primary" disabled disabledReason="Шартҳоро қабул кунед">
          Пардохт
        </Button>
        <Toast message="Сабт шуд" tone="success" lang="tj" onDismiss={() => undefined} />
        <ConfirmDialog
          open={true}
          title="Нест кардан"
          description="Оё мутмаин ҳастед?"
          lang="tj"
          onConfirm={() => undefined}
          onCancel={() => undefined}
        />
        <SearchField value="HSK 1" lang="tj" onChange={() => undefined} />
        <FilterChip label="Хат" selected={true} onClick={() => undefined} />
        <QuantityControl value={1} min={1} max={5} lang="tj" onChange={() => undefined} />
        <ProductGridSkeleton count={2} lang="ru" />
      </>,
    );
    expect(html).toContain('data-testid="offline-banner"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-describedby="pay-btn-reason"');
    expect(html).toContain('data-testid="toast"');
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-testid="search-clear"');
    expect(html).toContain('aria-pressed="true"');

    const emptySearchHtml = renderToString(<SearchField value="" lang="tj" onChange={() => undefined} />);
    expect(emptySearchHtml).not.toContain('data-testid="search-clear"');
  });
});

describe("6.1 scroll restoration, draft preservation, retry keys, and private-state isolation (S04.02b)", () => {
  it("restores scroll on tab switch and Back, preserves query into Order draft, and protects draft from background refresh", () => {
    let state = createInitialSessionState("usr_a");
    state = recordScroll(state, 420);
    state = pushRoute(state, "/product/prd_laklak_1", 420);

    const back = goBack(state);
    expect(back.entry.route).toBe("/");
    expect(back.restoreScrollY).toBe(420);

    const toOrder = continueNoMatchToOrder(back.state, "Планшет барои хат", 420, 1000);
    expect(toOrder.activeTab).toBe("order");
    expect(toOrder.publicDraft?.query).toBe("Планшет барои хат");

    let refreshed = false;
    const afterRefresh = applyBackgroundRefresh(toOrder, { count: 12 }, () => {
      refreshed = true;
    });
    expect(refreshed).toBe(true);
    expect(afterRefresh.publicDraft?.query).toBe("Планшет барои хат");

    const backToHome = switchTab(afterRefresh, "home", 150);
    expect(backToHome.restoreScrollY).toBe(420);
  });

  it("reuses the same operation key per failed block until cleared", () => {
    let state = createInitialSessionState();
    let calls = 0;
    const newKey = () => `op_${++calls}`;
    const first = getOrCreateBlockOperationKey(state, "recs", newKey);
    const second = getOrCreateBlockOperationKey(first.state, "recs", newKey);
    expect(first.key).toBe("op_1");
    expect(second.key).toBe("op_1");

    state = clearBlockOperationKey(second.state, "recs");
    const third = getOrCreateBlockOperationKey(state, "recs", newKey);
    expect(third.key).toBe("op_2");
  });

  it("wipes all private state on sign-out or user switch while keeping device language", () => {
    const storage = memoryStorage({
      [LANG_STORAGE_KEY]: "ru",
      [`${PRIVATE_STORAGE_PREFIX}favorites`]: '["prd_laklak_1"]',
      [`${PRIVATE_STORAGE_PREFIX}draft`]: '{"query":"HSK"}',
    });

    const userAState = {
      ...createInitialSessionState("usr_a"),
      selectedSku: { skuId: "sku_1", quantity: 2 },
      publicDraft: { query: "HSK 1", quantity: 1, notes: "red", sourceUrl: "", updatedAt: 10 },
      blockOperationKeys: { recs: "op_1" },
      privateState: {
        ownerId: "usr_a",
        favorites: ["prd_laklak_1"],
        searchHistory: ["дафтар"],
        privateDrafts: {
          custom: { query: "HSK 1", quantity: 1, notes: "red", sourceUrl: "", updatedAt: 10 },
        },
      },
    };

    const userBState = switchAuthenticatedUser(userAState, "usr_b", storage);
    expect(userBState.privateState.ownerId).toBe("usr_b");
    expect(userBState.privateState.favorites).toEqual([]);
    expect(userBState.privateState.searchHistory).toEqual([]);
    expect(userBState.privateState.privateDrafts).toEqual({});
    expect(userBState.publicDraft).toBeNull();
    expect(userBState.selectedSku).toBeNull();
    expect(userBState.blockOperationKeys).toEqual({});

    // Private storage keys removed; non-private language preserved
    expect(storage.snapshot()).toEqual({ [LANG_STORAGE_KEY]: "ru" });
  });
});

describe("6.1 approved G0-07 WCAG AA contrast pairs", () => {
  it("meets WCAG AA on every foreground/background pair used by shared components", () => {
    const normalTextPairs: Array<[string, string]> = [
      [PALETTE.ink, PALETTE.paperRaised],
      [PALETTE.ink, PALETTE.paper],
      [PALETTE.ink, PALETTE.cardSurface],
      [PALETTE.ink, PALETTE.cinnabarSoft],
      [PALETTE.ink, PALETTE.goldSoft],
      [PALETTE.inkSecondary, PALETTE.paperRaised],
      [PALETTE.inkSecondary, PALETTE.cardSurface],
      [PALETTE.paperRaised, PALETTE.cinnabarDark],
      [PALETTE.cinnabarDark, PALETTE.paperRaised],
      [PALETTE.cinnabarDark, PALETTE.cinnabarSoft],
      [PALETTE.jadeInk, PALETTE.paperRaised],
      [PALETTE.jadeInk, PALETTE.jadeSoft],
      [PALETTE.goldInk, PALETTE.paperRaised],
      [PALETTE.goldInk, PALETTE.goldSoft],
    ];

    for (const [fg, bg] of normalTextPairs) {
      expect(meetsWcagAA(fg, bg, false), `Pair ${fg} on ${bg} ratio=${contrastRatio(fg, bg).toFixed(2)}`).toBe(true);
    }

    // Focus ring (blue) on paper-raised meets >= 3:1 UI contrast
    expect(meetsWcagAA(PALETTE.blue, PALETTE.paperRaised, true)).toBe(true);
  });
});

it("allows product information links without dormant favorite actions in sensitive summaries", () => {
  const html = renderToString(<ProductGrid items={[laklakItem]} lang="ru" authenticated
    showFavorite={false} onOpen={() => {}} onToggleFavorite={() => {}} />);
  expect(html).toContain("product-open-");
  expect(html).not.toContain("product-favorite-");
});


it("keeps both Shop language selectors usable when browser storage is blocked", () => {
  const blocked = () => { throw new Error("Browser denied access to storage"); };
  vi.stubGlobal("window", Object.defineProperty({}, "localStorage", { get: blocked }));
  try {
    expect(languageStorage()).toBeUndefined();
    expect(initialLang({ getItem: blocked })).toBe(DEFAULT_LANG);
    expect(initialAdminLang({ getItem: blocked })).toBe("tj");
    expect(() => saveLang({ setItem: blocked }, "ru")).not.toThrow();
    expect(() => saveAdminLang({ setItem: blocked }, "ru")).not.toThrow();
  } finally {
    vi.unstubAllGlobals();
  }
});

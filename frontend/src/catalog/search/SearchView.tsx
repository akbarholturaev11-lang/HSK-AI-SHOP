// Step 6.3: C02.1 / C02.1 ∅ / C02.1 CN / C02.3 Search screen (S04.01b).
// - Back arrow navigates to preceding screen (preserving context/scroll).
// - Inline trailing X inside SearchField clears ONLY query text, hidden when
//   empty, minimum 44x44 target, stays in search with selected source preserved.
// - Source modes: LakLak (default) and China (verified preorder catalog). Until
//   the buyer picks one, goods that only China has open under China.
// - Strictly distinguishes error and filter-empty from verified no-match.
// - Verified no-match CTA prefills query into Order Custom request with similar
//   goods shown beneath.
import type { PublicCategory, PublicSearchResponse, PublicSearchSort } from "@hsk-ai-shop/shared";
import { getMessages, type Lang } from "../../locales";
import {
  AsyncBlock,
  CustomerNav,
  FilterChip,
  IconButton,
  OfflineBanner,
  ProductGrid,
  ProductGridSkeleton,
  SearchField,
  type NavTab,
  type SearchContext,
  type SearchFilters,
  type SearchMode,
} from "../../ui";
import { toProductCardItem } from "../home";
import { FilterSheet, getFilterCopy } from "./FilterSheet";
import { hasActiveSearchFilters, resolveSearchBlockState, type SearchFetchStatus } from "./state";

const SEARCH_COPY = {
  tj: {
    heading: "Ҷустуҷӯи мол",
    resultCount: "Натиҷаҳо",
    similarHeading: "Молҳои монанд",
    otherProductHeading: "Моли дигар лозим аст?",
    otherProductBody: "Номи молро фиристед. Мо нархашро дар Чин месанҷем.",
    otherProductAction: "Дархости нарх",
    clearHistory: "Пок кардан",
    activeFilterMark: "Филтр · фаъол",
  },
  ru: {
    heading: "Поиск товаров",
    resultCount: "Найдено",
    similarHeading: "Похожие товары",
    otherProductHeading: "Нужен другой товар?",
    otherProductBody: "Пришлите название товара. Мы проверим его цену в Китае.",
    otherProductAction: "Запросить цену",
    clearHistory: "Очистить",
    activeFilterMark: "Фильтр · активен",
  },
} as const;

function currentSortLabel(lang: Lang, sort: PublicSearchSort): string {
  const f = getFilterCopy(lang);
  if (sort === "price_asc") return f.sortPriceAsc;
  if (sort === "price_desc") return f.sortPriceDesc;
  return getMessages(lang).search.sortRelevance;
}

export interface SearchViewProps {
  lang: Lang;
  offline?: boolean;
  authenticated: boolean;
  context: SearchContext;
  categories: readonly PublicCategory[];
  fetchStatus: SearchFetchStatus;
  response: PublicSearchResponse | null;
  recentSearches?: readonly string[];
  filterSheetOpen?: boolean;
  retryPending?: boolean;
  operationKey?: string;
  favoriteIds: ReadonlySet<string>;
  pendingFavoriteIds?: ReadonlySet<string>;
  onBack: () => void;
  onSelectTab: (tab: NavTab) => void;
  onChangeLang: (lang: Lang) => void;
  onQueryChange: (next: string) => void;
  onCommitQuery?: (query: string) => void;
  editingFilters?: SearchFilters;
  onClearQuery: () => void;
  onSwitchMode: (mode: SearchMode) => void;
  onOpenFilterSheet: () => void;
  onCloseFilterSheet: () => void;
  onFiltersChange: (next: SearchFilters) => void;
  onResetFilters: () => void;
  onApplyFilters: () => void;
  onRetry: (operationKey?: string) => void;
  onSelectRecent?: (query: string) => void;
  onClearRecent?: () => void;
  onContinueToCustom: (noMatchQuery?: string) => void;
  onOpenProduct: (productId: string) => void;
  onToggleFavorite: (productId: string, nextFavorite: boolean) => void;
  onRequireAuth: (productId: string) => void;
}

export function SearchView({
  lang,
  offline = false,
  authenticated,
  context,
  categories,
  fetchStatus,
  response,
  recentSearches = [],
  filterSheetOpen = false,
  retryPending = false,
  operationKey,
  favoriteIds,
  pendingFavoriteIds,
  onBack,
  onSelectTab,
  onChangeLang,
  onQueryChange,
  onCommitQuery,
  editingFilters,
  onClearQuery,
  onSwitchMode,
  onOpenFilterSheet,
  onCloseFilterSheet,
  onFiltersChange,
  onResetFilters,
  onApplyFilters,
  onRetry,
  onSelectRecent,
  onClearRecent,
  onContinueToCustom,
  onOpenProduct,
  onToggleFavorite,
  onRequireAuth,
}: SearchViewProps) {
  const t = getMessages(lang);
  const copy = SEARCH_COPY[lang];
  const filtersActive = hasActiveSearchFilters(context.filters);
  const blockState = resolveSearchBlockState(fetchStatus, response);

  const resultCards = (response?.items ?? []).map((card) => toProductCardItem(card, lang, favoriteIds));
  const similarCards = (response?.similar_items ?? []).map((card) => toProductCardItem(card, lang, favoriteIds));
  const showRecentHistory =
    context.query.trim() === "" && !filtersActive && recentSearches.length > 0;

  return (
    <div data-testid="search-screen" data-search-mode={context.mode} className="min-h-dvh bg-paper-raised text-ink">
      {offline && <OfflineBanner lang={lang} />}
      <CustomerNav activeTab="home" lang={lang} onSelectTab={onSelectTab} onChangeLang={onChangeLang} />

      {/* Top bar: accessible Back + remaining-width SearchField with inline trailing X */}
      <header
        data-testid="search-header"
        className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]"
      >
        <div className="shop-buyer-frame shop-desktop-search-header mx-auto flex max-w-[1200px] items-center gap-1.5 pl-1.5 pr-4 pt-4 sm:px-6 lg:px-8">
          <IconButton label={t.nav.back} data-testid="search-back" onClick={onBack} className="lg:justify-start lg:gap-2 lg:px-0">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
            </svg>
            <span className="hidden text-sm font-semibold lg:inline">{t.nav.back}</span>
          </IconButton>
          <h1 className="hidden text-[38px] font-extrabold leading-tight lg:block">{copy.heading}</h1>
          <div className="min-w-0 flex-1 lg:w-full lg:[&_input]:h-[50px]">
            <SearchField
              value={context.query}
              lang={lang}
              onChange={onQueryChange}
              onClear={onClearQuery}
              {...(onCommitQuery ? { onCommit: onCommitQuery } : {})}
            />
          </div>
        </div>
      </header>

      <main className="shop-buyer-frame shop-desktop-search mx-auto flex max-w-[1200px] flex-col gap-3 px-4 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:px-8 lg:pb-4">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          <div role="group" aria-label={t.search.placeholder} className="grid min-h-12 grid-cols-2 gap-1 rounded-md bg-card-surface px-1 py-0.5 lg:min-w-[296px] lg:max-w-[380px]">
            {([{ mode: "laklak", label: t.search.modeLaklak }, { mode: "china", label: t.search.modeChina }] as const).map(({ mode, label }) => (
              <button key={mode} type="button" aria-pressed={context.mode === mode} onClick={() => onSwitchMode(mode)}
                className={`min-h-11 rounded-[9px] px-1 text-base font-semibold ${context.mode === mode ? "bg-paper-raised text-cinnabar-dark" : "text-ink-secondary"}`}>
                {label}
              </button>
            ))}
          </div>
          <button type="button" data-testid="search-filter-button" onClick={onOpenFilterSheet} aria-haspopup="dialog"
            className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-2 text-left lg:w-auto lg:justify-end lg:gap-x-5 lg:rounded-md lg:border lg:border-divider lg:px-4">
            <span className="inline-flex items-center gap-2 text-base font-medium">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16l-6 7v5l-4 2v-7z" /></svg>
              {filtersActive ? copy.activeFilterMark : t.search.filter}
            </span>
            <span data-testid="search-sort-label" className="inline-flex items-center gap-2 text-sm text-ink-secondary">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M8 18V5m-4 4 4-4 4 4m4-3v13m-4-4 4 4 4-4" /></svg>
              {currentSortLabel(lang, context.filters.sort)}
            </span>
          </button>
        </div>

        {blockState === "ready" && response && !showRecentHistory && <p className="hidden text-sm text-ink-secondary lg:block" data-testid="desktop-search-result-count">{copy.resultCount}: {response.total_count}</p>}

        {/* C02.1 ∅ Recent searches when query is empty */}
        {showRecentHistory ? (
          <section data-testid="search-recent" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">{t.search.recentSearches}</h2>
              {onClearRecent && (
                <button
                  type="button"
                  data-testid="search-clear-recent"
                  onClick={onClearRecent}
                  className="min-h-11 px-2 text-xs font-medium text-ink-secondary"
                >
                  {copy.clearHistory}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {recentSearches.map((term) => (
                <FilterChip
                  key={term}
                  label={term}
                  selected={false}
                  onClick={() => onSelectRecent?.(term)}
                />
              ))}
            </div>
          </section>
        ) : (
          <AsyncBlock
            blockId="search-results"
            state={blockState}
            lang={lang}
            skeleton={<ProductGridSkeleton count={4} lang={lang} />}
            retryPending={retryPending}
            {...(operationKey ? { operationKey } : {})}
            onRetry={onRetry}
            onResetFilters={onResetFilters}
            onCustomOrder={() => onContinueToCustom(context.query)}
            centeredNoMatch
          >
            <ProductGrid
              items={resultCards}
              lang={lang}
              authenticated={authenticated}
              {...(pendingFavoriteIds ? { pendingFavoriteIds } : {})}
              onOpen={onOpenProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={onRequireAuth}
            />
          </AsyncBlock>
        )}

        {!showRecentHistory && blockState === "ready" && (
          <section data-testid="search-other-product" aria-labelledby="search-other-product-title" className="mt-4 flex flex-col gap-3">
            <h2 id="search-other-product-title" className="text-base font-semibold text-ink">{copy.otherProductHeading}</h2>
            <p className="text-sm text-ink-secondary">{copy.otherProductBody}</p>
            <button
              type="button"
              data-testid="search-other-product-cta"
              className="min-h-12 w-full rounded-md bg-cinnabar-soft px-4 py-2 text-sm font-semibold text-cinnabar-dark active:opacity-90 lg:w-fit"
              onClick={() => onContinueToCustom()}
            >
              {copy.otherProductAction}
            </button>
          </section>
        )}

        {/* Relevant similar products beneath verified no-match (C02.3, S03.02) */}
        {blockState === "no_match" && similarCards.length > 0 && (
          <section data-testid="search-similar-section" className="mt-2 flex flex-col gap-3">
            <h2 className="text-base font-semibold text-ink">{copy.similarHeading}</h2>
            <ProductGrid
              items={similarCards}
              lang={lang}
              authenticated={authenticated}
              {...(pendingFavoriteIds ? { pendingFavoriteIds } : {})}
              onOpen={onOpenProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={onRequireAuth}
            />
          </section>
        )}
      </main>

      <FilterSheet
        open={filterSheetOpen}
        lang={lang}
        categories={categories}
        filters={editingFilters ?? context.filters}
        onChange={onFiltersChange}
        onReset={onResetFilters}
        onApply={onApplyFilters}
        onClose={onCloseFilterSheet}
      />
    </div>
  );
}

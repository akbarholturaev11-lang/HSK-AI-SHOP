// Step 6.3: C02.1 / C02.1 ∅ / C02.1 CN / C02.3 Search screen (S04.01b).
// - Back arrow navigates to preceding screen (preserving context/scroll).
// - Inline trailing X inside SearchField clears ONLY query text, hidden when
//   empty, minimum 44x44 target, stays in search with selected source preserved.
// - Source modes: LakLak (default) and China (verified preorder catalog).
// - Strictly distinguishes error and filter-empty from verified no-match.
// - Verified no-match CTA prefills query into Order Custom request with similar
//   goods shown beneath.
import type { PublicCategory, PublicSearchResponse, PublicSearchSort } from "@hsk-ai-shop/shared";
import { getMessages, type Lang } from "../../locales";
import {
  AsyncBlock,
  Button,
  FilterChip,
  IconButton,
  OfflineBanner,
  ProductGrid,
  ProductGridSkeleton,
  SearchField,
  type SearchContext,
  type SearchFilters,
  type SearchMode,
} from "../../ui";
import { toProductCardItem } from "../home";
import { FilterSheet, getFilterCopy } from "./FilterSheet";
import { hasActiveSearchFilters, resolveSearchBlockState, type SearchFetchStatus } from "./state";

const SEARCH_COPY = {
  tj: {
    similarHeading: "Молҳои монанд",
    clearHistory: "Пок кардан",
    activeFilterMark: "Филтр · фаъол",
  },
  ru: {
    similarHeading: "Похожие товары",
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
  onQueryChange: (next: string) => void;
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
  onContinueToCustom: (query: string) => void;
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
  onQueryChange,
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
    context.query.trim() === "" && fetchStatus === "idle" && recentSearches.length > 0;

  return (
    <div data-testid="search-screen" data-search-mode={context.mode} className="min-h-dvh bg-paper text-ink">
      {offline && <OfflineBanner lang={lang} />}

      {/* Top bar: accessible Back + remaining-width SearchField with inline trailing X */}
      <header
        data-testid="search-header"
        className="sticky top-0 z-20 border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)]"
      >
        <div className="mx-auto flex max-w-[1200px] items-center gap-2 px-4 py-2 sm:px-6 lg:px-8">
          <IconButton label={t.nav.back} data-testid="search-back" onClick={onBack}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
            </svg>
          </IconButton>
          <div className="min-w-0 flex-1">
            <SearchField
              value={context.query}
              lang={lang}
              onChange={onQueryChange}
              onClear={onClearQuery}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1200px] flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8">
        {/* Source mode selector (LakLak default / China verified catalog) + Filter trigger */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="group" aria-label={t.search.placeholder} className="flex items-center gap-2">
            <FilterChip
              label={t.search.modeLaklak}
              selected={context.mode === "laklak"}
              onClick={() => onSwitchMode("laklak")}
            />
            <FilterChip
              label={t.search.modeChina}
              selected={context.mode === "china"}
              onClick={() => onSwitchMode("china")}
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              data-testid="search-filter-button"
              onClick={onOpenFilterSheet}
            >
              {filtersActive ? copy.activeFilterMark : t.search.filter}
            </Button>
            <span data-testid="search-sort-label" className="text-xs text-ink-secondary">
              {currentSortLabel(lang, context.filters.sort)}
            </span>
          </div>
        </div>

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
        filters={context.filters}
        onChange={onFiltersChange}
        onReset={onResetFilters}
        onApply={onApplyFilters}
        onClose={onCloseFilterSheet}
      />
    </div>
  );
}

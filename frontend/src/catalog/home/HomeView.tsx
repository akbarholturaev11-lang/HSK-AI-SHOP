// Step 6.2: C01.1 Customer Home screen (S01.01, S04.01a).
// Exact approved content order:
// 1. Compact header (logo, language switch, authenticated Inbox entry)
// 2. Search field
// 3. Horizontally scrollable All + approved category chips
// 4. Verified available LakLak products first (stale stock disables its CTA only)
// 5. Eligible recommendations ("Барои шумо" / "Для вас") — independent block, no duplicates
// 6. Persistent 3-tab navigation (Home / Order / Profile)
// No large blocking ad banners; guest browsing stays completely public.
import type { PublicCatalogCard, PublicCategory } from "@hsk-ai-shop/shared";
import { getMessages, type Lang } from "../../locales";
import {
  AsyncBlock,
  CustomerNav,
  FilterChip,
  IconButton,
  LocaleSwitch,
  Logo,
  OfflineBanner,
  ProductGrid,
  ProductGridSkeleton,
  SearchField,
  type BlockState,
  type NavTab,
  type ProductCardItem,
} from "../../ui";

const HSK_LEVELS = [1, 2, 3, 4, 5, 6] as const;

const HOME_COPY = {
  tj: {
    heroHeading: "Китоб ва молҳои HSK дар Тоҷикистон",
    hskNavLabel: "Сатҳҳои HSK 1–6",
    inboxLabel: "Паёмҳо",
    inboxSignIn: "Барои дидани паёмҳо ворид шавед",
    laklakHeading: "LakLak · дар фурӯш",
    recommendationsHeading: "Барои шумо",
    noVerifiedLocalStock: "Ҳоло дар LakLak моли тасдиқшуда нест. Пешниҳодҳои дастрасро дар поён бинед.",
    deliveryNote: "Расонидан дар Тоҷикистон · TJS",
  },
  ru: {
    heroHeading: "Учебники и товары HSK в Таджикистане",
    hskNavLabel: "Уровни HSK 1–6",
    inboxLabel: "Сообщения",
    inboxSignIn: "Войдите, чтобы открыть сообщения",
    laklakHeading: "LakLak · в продаже",
    recommendationsHeading: "Для вас",
    noVerifiedLocalStock: "Сейчас в LakLak нет подтверждённого наличия. Посмотрите доступные предложения ниже.",
    deliveryNote: "Доставка по Таджикистану · TJS",
  },
} as const;

export function getHomeCopy(lang: Lang) {
  return HOME_COPY[lang];
}

function formatObservedTime(iso: string | null): string | null {
  if (!iso) return null;
  const match = /T(\d{2}:\d{2})/.exec(iso);
  return match?.[1] ?? iso;
}

export function toProductCardItem(
  card: PublicCatalogCard,
  lang: Lang,
  favoriteIds: ReadonlySet<string>,
): ProductCardItem {
  let offerState: ProductCardItem["offerState"];
  if (!card.fresh || card.availability === "unknown") {
    offerState = "stale";
  } else if (card.availability === "out_of_stock") {
    offerState = "out_of_stock";
  } else if (card.channel === "laklak" && card.action !== null) {
    offerState = "in_stock";
  } else if (card.channel === "china" && card.action !== null) {
    offerState = "preorder";
  } else {
    offerState = "stale";
  }

  const imageAlt = lang === "ru" ? card.image_alt_ru : card.image_alt_tj;

  return {
    id: card.product_id,
    slug: card.slug,
    titleTj: card.title_tj,
    titleRu: card.title_ru,
    imageUrl: card.image_url,
    ...(imageAlt ? { imageAlt } : {}),
    priceTjsMinor: card.price_tjs_minor,
    priceFrom: card.price_preliminary,
    offerChannel: card.channel,
    offerState,
    observedAt: formatObservedTime(card.observed_at),
    favorite: favoriteIds.has(card.product_id),
  };
}

export interface HomeViewProps {
  lang: Lang;
  offline?: boolean;
  authenticated: boolean;
  unreadInboxCount?: number;
  searchQuery: string;
  categories: readonly PublicCategory[];
  activeCategory: string | null;
  laklakState: BlockState;
  laklakItems: readonly PublicCatalogCard[];
  hasVerifiedLaklakStock: boolean;
  recommendationsState: BlockState;
  recommendations: readonly PublicCatalogCard[];
  favoriteIds: ReadonlySet<string>;
  pendingFavoriteIds?: ReadonlySet<string>;
  onChangeLang: (next: Lang) => void;
  onOpenInbox: () => void;
  onRequireAuth: (reason: "inbox" | "favorite", targetId?: string) => void;
  onSearchChange: (next: string) => void;
  onSearchSubmit?: (query: string) => void;
  onSelectCategory: (slug: string | null) => void;
  onSelectHskLevel?: (level: 1 | 2 | 3 | 4 | 5 | 6) => void;
  onOpenProduct: (productId: string) => void;
  onToggleFavorite: (productId: string, nextFavorite: boolean) => void;
  onRetryLaklak: () => void;
  onRetryRecommendations: () => void;
  onSelectTab: (tab: NavTab) => void;
}

export function HomeView({
  lang,
  offline = false,
  authenticated,
  unreadInboxCount = 0,
  searchQuery,
  categories,
  activeCategory,
  laklakState,
  laklakItems,
  hasVerifiedLaklakStock,
  recommendationsState,
  recommendations,
  favoriteIds,
  pendingFavoriteIds,
  onChangeLang,
  onOpenInbox,
  onRequireAuth,
  onSearchChange,
  onSearchSubmit,
  onSelectCategory,
  onSelectHskLevel,
  onOpenProduct,
  onToggleFavorite,
  onRetryLaklak,
  onRetryRecommendations,
  onSelectTab,
}: HomeViewProps) {
  const t = getMessages(lang);
  const copy = HOME_COPY[lang];

  // Deduplicate recommendations against LakLak section so no product/SKU ever
  // duplicates across sections on the same view (S04.01a).
  const laklakProductIds = new Set(laklakItems.map((item) => item.product_id));
  const uniqueRecommendations = recommendations.filter((item) => !laklakProductIds.has(item.product_id));

  const laklakCards = laklakItems.map((card) => toProductCardItem(card, lang, favoriteIds));
  const recommendationCards = uniqueRecommendations.map((card) => toProductCardItem(card, lang, favoriteIds));

  // Private inbox badge is shown ONLY when authenticated; guests see no private state.
  const showUnreadDot = authenticated && unreadInboxCount > 0;
  const inboxAriaLabel = authenticated ? copy.inboxLabel : copy.inboxSignIn;

  const inboxButton = (
    <IconButton
      label={inboxAriaLabel}
      data-testid="home-inbox-bell"
      onClick={() => {
        if (!authenticated) {
          onRequireAuth("inbox");
          return;
        }
        onOpenInbox();
      }}
      className="relative"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8}>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 17H5l1.4-1.4A2 2 0 0 0 7 14.2V11a5 5 0 1 1 10 0v3.2c0 .5.2 1 .6 1.4L19 17h-4Zm-5 0a2 2 0 0 0 4 0"
        />
      </svg>
      {showUnreadDot && (
        <span
          data-testid="home-inbox-unread"
          aria-hidden="true"
          className="absolute right-2 top-2 size-2 rounded-full bg-cinnabar-dark"
        />
      )}
    </IconButton>
  );

  return (
    <div data-testid="home-screen" className="min-h-dvh bg-paper text-ink">
      {offline && <OfflineBanner lang={lang} />}

      {/* Desktop persistent nav (with inbox bell + locale) & mobile compact header */}
      <CustomerNav
        activeTab="home"
        lang={lang}
        onSelectTab={onSelectTab}
        onChangeLang={onChangeLang}
        trailing={inboxButton}
      />

      <header
        data-testid="home-header"
        className="sticky top-0 z-20 border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)] lg:hidden"
      >
        <div className="flex min-h-14 items-center justify-between gap-2 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-2">
            <Logo size={28} />
            <span className="text-base font-semibold text-ink">HSK AI SHOP</span>
          </div>
          <div className="flex items-center gap-1.5">
            <LocaleSwitch lang={lang} onChange={onChangeLang} />
            {inboxButton}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1200px] flex-col gap-5 px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pb-12">
        <h1 data-testid="home-heading" className="text-lg font-semibold leading-snug text-ink">
          {copy.heroHeading}
        </h1>

        {/* 2. Search field */}
        <form
          data-testid="home-search"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit?.(searchQuery);
          }}
        >
          <SearchField value={searchQuery} lang={lang} onChange={onSearchChange} />
        </form>

        {/* 3. Horizontally scrollable All + approved category chips */}
        <div
          data-testid="home-categories"
          role="group"
          aria-label={t.categories.all}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
        >
          <div className="shrink-0">
            <FilterChip
              label={t.categories.all}
              selected={activeCategory === null}
              onClick={() => onSelectCategory(null)}
            />
          </div>
          {categories.map((cat) => (
            <div key={cat.slug} className="shrink-0">
              <FilterChip
                label={lang === "ru" ? cat.label_ru : cat.label_tj}
                selected={activeCategory === cat.slug}
                onClick={() => onSelectCategory(cat.slug)}
              />
            </div>
          ))}
        </div>

        {/* Semantic HSK 1-6 entry links for direct discovery and SEO crawl depth */}
        <nav
          data-testid="home-hsk-links"
          aria-label={copy.hskNavLabel}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
        >
          {HSK_LEVELS.map((level) => (
            <a
              key={level}
              href={lang === "ru" ? `/ru/hsk/${level}` : `/hsk/${level}`}
              data-testid={`home-hsk-link-${level}`}
              onClick={(e) => {
                if (!onSelectHskLevel) return;
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onSelectHskLevel(level);
              }}
              className="inline-flex min-h-11 shrink-0 items-center rounded-md border border-divider bg-paper-raised px-3.5 text-sm font-medium text-ink no-underline active:bg-card-surface"
            >
              HSK {level}
            </a>
          ))}
        </nav>

        {/* 4. Verified available LakLak first */}
        <section data-testid="home-laklak-section" className="flex flex-col gap-2">
          {laklakState === "ready" && !hasVerifiedLaklakStock && laklakItems.length > 0 && (
            <p data-testid="home-no-verified-local-stock" className="rounded-md bg-card-surface px-3.5 py-2.5 text-xs text-ink-secondary">
              {copy.noVerifiedLocalStock}
            </p>
          )}
          <AsyncBlock
            blockId="home-laklak"
            state={laklakState}
            lang={lang}
            title={copy.laklakHeading}
            emptyText={copy.noVerifiedLocalStock}
            skeleton={<ProductGridSkeleton count={4} lang={lang} />}
            onRetry={onRetryLaklak}
          >
            <ProductGrid
              items={laklakCards}
              lang={lang}
              authenticated={authenticated}
              {...(pendingFavoriteIds ? { pendingFavoriteIds } : {})}
              onOpen={onOpenProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={(id) => onRequireAuth("favorite", id)}
            />
          </AsyncBlock>
        </section>

        {/* 5. Eligible recommendations beneath (independent block) */}
        <section data-testid="home-recommendations-section" className="flex flex-col gap-2">
          <AsyncBlock
            blockId="home-recommendations"
            state={recommendationsState}
            lang={lang}
            title={copy.recommendationsHeading}
            skeleton={<ProductGridSkeleton count={4} lang={lang} />}
            onRetry={onRetryRecommendations}
          >
            <ProductGrid
              items={recommendationCards}
              lang={lang}
              authenticated={authenticated}
              {...(pendingFavoriteIds ? { pendingFavoriteIds } : {})}
              onOpen={onOpenProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={(id) => onRequireAuth("favorite", id)}
            />
          </AsyncBlock>
        </section>

        <p data-testid="home-market-note" className="text-xs text-ink-secondary">
          {copy.deliveryNote}
        </p>
      </main>
    </div>
  );
}

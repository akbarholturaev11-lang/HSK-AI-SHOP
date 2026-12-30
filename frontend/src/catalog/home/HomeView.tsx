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
import { resolveOfferStatus } from "../../ui/ProductCard";
import { useOfferDeadlineClock } from "../../ui/useOfferDeadlineClock";
import { laklakObservationWindow } from "../product/state";
import {
  AsyncBlock,
  CustomerNav,
  IconButton,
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
    desktopHeading: "Молҳо барои омӯзиши забони чинӣ",
    desktopIntro: "Дафтарҳо, кортҳо ва лавозимот барои HSK",
    desktopLaklak: "Дар фурӯш дар LakLak",
    viewAll: "Дидани ҳама",
    hskNavLabel: "Сатҳҳои HSK 1–6",
    inboxLabel: "Паёмҳо",
    inboxSignIn: "Барои дидани паёмҳо ворид шавед",
    laklakHeading: "LakLak · дар фурӯш",
    recommendationsHeading: "Барои шумо",
    noVerifiedLocalStock: "Ҳоло дар LakLak моли тасдиқшуда нест. Пешниҳодҳои дастрасро дар поён бинед.",
    noVerifiedLocalStockAlone: "Ҳоло дар LakLak моли тасдиқшуда нест.",
    deliveryNote: "Расонидан дар Тоҷикистон · TJS",
  },
  ru: {
    heroHeading: "Учебники и товары HSK в Таджикистане",
    desktopHeading: "Товары для изучения китайского",
    desktopIntro: "Тетради, карточки и принадлежности для HSK",
    desktopLaklak: "В наличии на LakLak",
    viewAll: "Смотреть все",
    hskNavLabel: "Уровни HSK 1–6",
    inboxLabel: "Сообщения",
    inboxSignIn: "Войдите, чтобы открыть сообщения",
    laklakHeading: "LakLak · в продаже",
    recommendationsHeading: "Для вас",
    noVerifiedLocalStock: "Сейчас в LakLak нет подтверждённого наличия. Посмотрите доступные предложения ниже.",
    noVerifiedLocalStockAlone: "Сейчас в LakLak нет подтверждённого наличия.",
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
  const offerWindow = laklakObservationWindow(card);
  if (!card.fresh || card.availability === "unknown" || (card.channel === "laklak" && offerWindow === null)) {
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
    ...(card.gallery?.length ? { photos: card.gallery.map((photo) => ({ url: photo.url, alt: lang === "ru" ? photo.alt_ru : photo.alt_tj })) } : {}),
    ...(card.lowest_price && Number.isFinite(Date.parse(card.lowest_price.expires_at))
      ? { lowestPrice: { minor: card.lowest_price.price_tjs_minor, expiresAt: Date.parse(card.lowest_price.expires_at) } }
      : {}),
    offerChannel: card.channel,
    offerState,
    ...(offerWindow ? { offerWindow } : {}),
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
  const { now } = useOfferDeadlineClock([...laklakCards, ...recommendationCards].map((card) => card.offerWindow?.expiresAt));
  const hasCurrentLocalStock = hasVerifiedLaklakStock && laklakCards.some((card) =>
    card.offerChannel === "laklak" && resolveOfferStatus(card, lang, now).actionable);

  // Private inbox badge is shown ONLY when authenticated; guests see no private state.
  const showUnreadDot = authenticated && unreadInboxCount > 0;
  const known = (state: BlockState) => state === "ready" || state === "refreshing";
  const localState = known(laklakState) && laklakCards.length === 0 ? "empty" : laklakState;
  const recommendationState = known(recommendationsState) && recommendationCards.length === 0
    ? "empty"
    : recommendationsState;
  const noStockMessage = known(recommendationState) && recommendationCards.length > 0
    ? copy.noVerifiedLocalStock
    : copy.noVerifiedLocalStockAlone;
  const categoryControl = (label: string, slug: string | null) => {
    const active = activeCategory === slug;
    return (
      <button
        key={slug ?? "all"}
        type="button"
        aria-pressed={active}
        onClick={() => onSelectCategory(slug)}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#b23530]"
      >
        <span className={`flex min-h-9 items-center rounded-full text-sm font-medium whitespace-nowrap sm:px-3.5 ${lang === "ru" ? "px-1.5" : "px-2.5"} ${active ? "bg-cinnabar-dark font-semibold text-paper-raised" : "bg-card-surface text-ink-secondary"}`}>
          {label}
        </span>
      </button>
    );
  };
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
      className="relative size-12 justify-center"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}>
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
          className="absolute right-1 top-0.5 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-cinnabar-dark px-1 text-xs font-bold leading-none text-paper-raised"
        >
          {unreadInboxCount > 99 ? "99+" : unreadInboxCount}
        </span>
      )}
    </IconButton>
  );

  return (
    <div data-testid="home-screen" className="min-h-dvh bg-paper-raised text-ink">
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
        className="sticky top-0 z-20 bg-paper-raised pt-[calc(env(safe-area-inset-top)+8px)] lg:hidden"
      >
        <div className="mx-auto flex min-h-14 max-w-[1200px] items-center justify-between gap-2 pl-4 pr-3 sm:pl-6 sm:pr-5">
          <div className="flex min-w-0 items-center gap-2 whitespace-nowrap text-[24px] font-extrabold leading-tight text-ink">
            <Logo size={28} />
            <span>HSK AI <span className="text-cinnabar-dark">SHOP</span></span>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 text-ink">
            <button
              type="button"
              data-testid="locale-switch"
              aria-label={t.locale.switchToOther}
              onClick={() => onChangeLang(lang === "ru" ? "tj" : "ru")}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-0.5 rounded-lg px-1.5 text-base font-semibold focus-visible:outline-2 focus-visible:outline-[#b23530]"
            >
              {t.locale.label}
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="m7 10 5 5 5-5" />
              </svg>
            </button>
            {inboxButton}
          </div>
        </div>
      </header>

      <main className="shop-buyer-frame shop-desktop-home mx-auto flex max-w-[1200px] flex-col px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-2 sm:px-6 lg:px-8 lg:pb-12 lg:pt-6">
        <h1 data-testid="home-heading" className="sr-only">{copy.heroHeading}</h1>
        <div className="mb-3 hidden lg:block" aria-hidden="true">
          <p className="text-[40px] font-extrabold leading-tight">{copy.desktopHeading}</p>
          <p className="mt-1 text-[16px] text-ink-secondary">{copy.desktopIntro}</p>
        </div>

        <form
          data-testid="home-search"
          className="relative [&_input]:min-h-12 [&_input]:rounded-xl [&_input]:border-transparent [&_input]:bg-card-surface [&_input]:pl-12 [&_input]:text-base"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit?.(searchQuery);
          }}
        >
          <SearchField value={searchQuery} lang={lang} onChange={onSearchChange} />
          <button
            type="submit"
            aria-label={t.search.placeholder}
            className="absolute inset-y-0 left-0 inline-flex w-12 items-center justify-center rounded-l-xl text-ink-secondary focus-visible:outline-2 focus-visible:outline-[#b23530]"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}>
              <circle cx="10.8" cy="10.8" r="6.3" />
              <path strokeLinecap="round" d="m15.5 15.5 4.4 4.4" />
            </svg>
          </button>
        </form>

        <div
          data-testid="home-categories"
          role="group"
          aria-label={t.categories.all}
          className="-mx-4 mt-3 flex min-h-11 gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:gap-2 sm:px-6 lg:mx-0 lg:px-0"
        >
          {categoryControl(t.categories.all, null)}
          {categories.map((cat) => categoryControl(lang === "ru" ? cat.label_ru : cat.label_tj, cat.slug))}
        </div>

        {/* 4. Verified available LakLak first */}
        <section data-testid="home-laklak-section" aria-label={copy.laklakHeading} className="mt-4 flex flex-col gap-2 lg:mt-7 lg:gap-4">
          <div className="hidden items-center justify-between gap-4 lg:flex">
            <h2 className="text-[26px] font-bold leading-tight">{copy.desktopLaklak}</h2>
            <button type="button" className="min-h-11 rounded-sm px-2 text-sm font-semibold text-cinnabar-dark hover:bg-cinnabar-soft" onClick={() => onSearchSubmit?.("")}>{copy.viewAll}</button>
          </div>
          {known(laklakState) && !hasCurrentLocalStock && laklakItems.length > 0 && (
            <p data-testid="home-no-verified-local-stock" className="rounded-md bg-card-surface px-3.5 py-2.5 text-xs text-ink-secondary">
              {noStockMessage}
            </p>
          )}
          <AsyncBlock
            blockId="home-laklak"
            state={localState}
            lang={lang}
            emptyText={noStockMessage}
            skeleton={<ProductGridSkeleton count={2} lang={lang} />}
            onRetry={onRetryLaklak}
          >
            <ProductGrid
              items={laklakCards}
              now={now}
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
        <section data-testid="home-recommendations-section" className="mt-8 flex flex-col gap-4 lg:mt-11">
          <h2 className="text-xl font-bold leading-[27px] text-ink">{copy.recommendationsHeading}</h2>
          <AsyncBlock
            blockId="home-recommendations"
            state={recommendationState}
            lang={lang}
            skeleton={<ProductGridSkeleton count={2} lang={lang} />}
            onRetry={onRetryRecommendations}
          >
            <ProductGrid
              items={recommendationCards}
              now={now}
              lang={lang}
              authenticated={authenticated}
              {...(pendingFavoriteIds ? { pendingFavoriteIds } : {})}
              onOpen={onOpenProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={(id) => onRequireAuth("favorite", id)}
            />
          </AsyncBlock>
        </section>

        {/* Semantic HSK 1-6 entry links for direct discovery and SEO crawl depth */}
        <nav
          data-testid="home-hsk-links"
          aria-label={copy.hskNavLabel}
          className="-mx-4 mt-8 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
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

        <p data-testid="home-market-note" className="mt-4 text-xs text-ink-secondary">
          {copy.deliveryNote}
        </p>
      </main>
    </div>
  );
}

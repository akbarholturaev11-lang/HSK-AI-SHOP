// Step 6.4: C03.1 Canonical product detail view (S04.01c, S04.02a).
// One canonical product detail for both LakLak and China independent offers:
// - Top bar: accessible Back and Share
// - Gallery bound to selected SKU's approved square WebP images: swipe here, tap opens C03.2
// - Independent dual-offer selector when both LakLak and China offers exist
// - Prominent TJS price, truthful availability, ETA, compact variant entry
// - Persistent action bar: independent favorite heart + ONE dominant CTA
//   (LakLak -> verified external link only; China -> opens C04.1 sheet; NO cart)
// - Similar recommendations using shared ProductGrid beneath
import { useState, type MouseEvent } from "react";
import type { CatalogChannel, PublicCatalogCard, PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../../locales";
import { formatDushanbeTime } from "../../locales/dushanbe-time";
import { Button, FilterChip, IconButton, OfflineBanner, ProductGrid } from "../../ui";
import { FavoriteHeart } from "../../ui/FavoriteHeart";
import { useOfferDeadlineClock } from "../../ui/useOfferDeadlineClock";
import { toProductCardItem } from "../home";
import { GalleryModal } from "./GalleryModal";
import { ProductDescription } from "./ProductDescription";
import { ProductPhotos } from "./ProductPhotos";
import { productGallery, variantPhotos } from "./photos";
import {
  chosenLabels,
  getSelectedOffer,
  getSelectedSku,
  isFreshLaklakOffer,
  laklakObservationWindow,
  verifiedLaklakUrl,
  type ProductSelectionState,
  type SingleSkuOrderIntent,
} from "./state";
import { VariantSheet } from "./VariantSheet";
import { variantOfferBlocked, variantVerificationCopy, type VariantVerification } from "./variant-revalidation";

const PRODUCT_COPY = {
  tj: {
    share: "Мубодила",
    variantLabel: "Навъ",
    description: "Тавсиф",
    availabilityUnknown: "Мавҷудият тасдиқ нашудааст",
    lastChecked: "Санҷиши охирин:",
    inStock: "Дар фурӯш",
    preorder: "Пешфармоиш",
    laklakFulfillment: "LakLak  ·  Расонидан дар Тоҷикистон",
    chinaFulfillment: "Аз Чин  ·  Тақрибан {min}–{max} рӯз",
    chinaFulfillmentFallback: "Аз Чин  ·  Пешфармоиш",
    buyOnLaklak: "Харидан дар LakLak",
    orderFromChina: "Аз Чин фармоиш додан",
    offerUnavailable: "Ҳоло дастрас нест",
    localOutOfStockNotice: "Дар LakLak тамом шудааст. Метавонед аз Чин фармоиш диҳед.",
    complementaryHeading: "Бо ин мол низ мегиранд",
    similarHeading: "Барои шумо",
    packUnit: "дона",
  },
  ru: {
    share: "Поделиться",
    variantLabel: "Вариант",
    description: "Описание",
    availabilityUnknown: "Наличие не подтверждено",
    lastChecked: "Последняя проверка:",
    inStock: "В наличии",
    preorder: "Предзаказ",
    laklakFulfillment: "LakLak  ·  Доставка по Таджикистану",
    chinaFulfillment: "Из Китая  ·  Примерно {min}–{max} дней",
    chinaFulfillmentFallback: "Из Китая  ·  Предзаказ",
    buyOnLaklak: "Купить на LakLak",
    orderFromChina: "Заказать из Китая",
    offerUnavailable: "Пока недоступно",
    localOutOfStockNotice: "В LakLak закончилось. Можно заказать из Китая.",
    complementaryHeading: "С этим товаром берут",
    similarHeading: "Для вас",
    packUnit: "шт.",
  },
} as const;

export function getProductDetailCopy(lang: Lang) {
  return PRODUCT_COPY[lang];
}

export interface ProductDetailViewProps {
  lang: Lang;
  offline?: boolean;
  authenticated: boolean;
  product: PublicProductDetailResponse;
  state: ProductSelectionState;
  variantVerification?: VariantVerification;
  onRetryVariant?: () => void;
  favoriteIds: ReadonlySet<string>;
  favoritePending?: boolean;
  pendingFavoriteIds?: ReadonlySet<string>;
  onBack: () => void;
  onShare: () => void;
  onToggleFavorite: (productId: string, nextFavorite: boolean) => void;
  onRequireAuth: (reason: "favorite" | "order", targetId: string) => void;
  onSelectChannel: (channel: CatalogChannel) => void;
  onOpenVariantSheet: () => void;
  onCloseVariantSheet: () => void;
  onSelectAttribute: (key: string, value: string) => void;
  onSelectPack: (packQty: number) => void;
  onChangeQuantity: (qty: number) => void;
  onContinueChina: (intent: SingleSkuOrderIntent) => void;
  onOpenGallery: (index: number) => void;
  onCloseGallery: () => void;
  onSelectGalleryIndex: (index: number) => void;
  onOpenSimilarProduct: (productId: string) => void;
  complementaryItems?: readonly PublicCatalogCard[];
}

export function ProductDetailView({
  lang,
  offline = false,
  authenticated,
  product,
  state,
  variantVerification = "idle",
  onRetryVariant,
  favoriteIds,
  favoritePending = false,
  pendingFavoriteIds,
  onBack,
  onShare,
  onToggleFavorite,
  onRequireAuth,
  onSelectChannel,
  onOpenVariantSheet,
  onCloseVariantSheet,
  onSelectAttribute,
  onSelectPack,
  onChangeQuantity,
  onContinueChina,
  onOpenGallery,
  onCloseGallery,
  onSelectGalleryIndex,
  onOpenSimilarProduct,
  complementaryItems = [],
}: ProductDetailViewProps) {
  const t = getMessages(lang);
  const copy = PRODUCT_COPY[lang];
  const verificationCopy = variantVerificationCopy(lang);
  const blocked = variantOfferBlocked(variantVerification);
  const retry = variantVerification === "failed" ? onRetryVariant : undefined;

  const sku = getSelectedSku(product, state);
  const photos = productGallery(product, sku);
  const offer = blocked ? null : getSelectedOffer(sku, state.selectedChannel, variantVerification === "ready");
  const localOffer = sku?.offers.find((candidate) => candidate.channel === "laklak") ?? null;
  const { now, update } = useOfferDeadlineClock([laklakObservationWindow(localOffer)?.expiresAt]);
  const localFresh = isFreshLaklakOffer(localOffer, now);
  const localUnknown = offer?.channel === "laklak" && !isFreshLaklakOffer(offer, now);
  const observedAt = localUnknown && offer.observed_at && Date.parse(offer.observed_at) <= now ? offer.observed_at : null;
  const laklakUrl = verifiedLaklakUrl(offer, now);

  const title = lang === "ru" ? product.title_ru : product.title_tj;
  const description = lang === "ru" ? product.description_ru : product.description_tj;
  const isSaved = favoriteIds.has(product.product_id) && (authenticated || favoritePending);
  const [heartTaps, setHeartTaps] = useState(0);
  const heartLabel = !authenticated
    ? t.card.signInToSave
    : isSaved
      ? t.card.removeFavorite
      : t.card.addFavorite;

  const priceDisplay =
    offer && !localUnknown && offer.price_tjs_minor !== null && offer.action !== null
      ? offer.price_preliminary
        ? formatTemplate(t.offer.priceFrom, { price: formatTjs(offer.price_tjs_minor) })
        : formatTjs(offer.price_tjs_minor)
      : null;

  const availabilityLabel =
    variantVerification === "checking" ? verificationCopy.checking :
    variantVerification === "failed" ? verificationCopy.failed :
    !offer || localUnknown || !offer.fresh || offer.availability === "unknown"
      ? copy.availabilityUnknown
      : offer.availability === "out_of_stock"
        ? t.offer.outOfStock
        : offer.channel === "laklak"
          ? copy.inStock
          : copy.preorder;

  // Hidden while the offer is checked again, but its line keeps its place.
  const placedOffer = blocked ? getSelectedOffer(sku, state.selectedChannel) : offer;
  const fulfillmentLine =
    !placedOffer ? null : placedOffer.channel === "laklak"
      ? copy.laklakFulfillment
      : placedOffer.eta_min_days !== null && placedOffer.eta_max_days !== null
        ? formatTemplate(copy.chinaFulfillment, {
            min: String(placedOffer.eta_min_days),
            max: String(placedOffer.eta_max_days),
          })
        : copy.chinaFulfillmentFallback;

  const variantSummary = state.selectedPackQty !== null
    ? [...chosenLabels(product, state, lang), `${state.selectedPackQty} ${copy.packUnit}`].join("  ·  ")
    : "—";

  const complementaryIds = new Set(complementaryItems.map((item) => item.product_id));
  const complementaryCards = complementaryItems.map((item) => toProductCardItem(item, lang, favoriteIds));
  const similarCards = product.similar_items
    .filter((item) => !complementaryIds.has(item.product_id))
    .map((item) => toProductCardItem(item, lang, favoriteIds));

  const checkLaklakDeadline = (event: MouseEvent<HTMLAnchorElement>) => {
    // Background timers can be delayed. Recheck before any link activation.
    const clickedAt = Math.max(now, Date.now());
    if (verifiedLaklakUrl(offer, clickedAt) === null) {
      event.preventDefault();
      update(clickedAt);
    }
  };

  const primaryAction =
    laklakUrl !== null ? (
      <a
        href={laklakUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="product-cta-laklak"
        onClick={checkLaklakDeadline}
        onAuxClick={checkLaklakDeadline}
        className="inline-flex min-h-12 flex-1 items-center justify-center rounded-md bg-cinnabar-dark px-5 py-2.5 text-center text-base font-semibold text-paper-raised active:opacity-90"
      >
        {copy.buyOnLaklak}
      </a>
    ) : offer?.channel === "china" && offer.action?.kind === "preorder" ? (
      <Button
        variant="primary"
        data-testid="product-cta-china"
        className="min-h-12 flex-1 text-base font-semibold"
        onClick={onOpenVariantSheet}
      >
        {copy.orderFromChina}
      </Button>
    ) : (
      <Button
        id="product-cta-disabled"
        variant="primary"
        data-testid="product-cta-unavailable"
        className="min-h-12 flex-1 text-base font-semibold"
        disabled
        disabledReason={availabilityLabel}
      >
        {copy.offerUnavailable}
      </Button>
    );

  return (
    <div data-testid="product-detail-screen" className="min-h-dvh bg-paper-raised text-ink">
      {offline && <OfflineBanner lang={lang} />}

      {/* Top bar: accessible Back and Share */}
      <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
        <div className="shop-buyer-frame mx-auto flex min-h-16 max-w-[1200px] items-center justify-between gap-2 px-1.5 sm:px-6 lg:px-8">
          <IconButton label={t.nav.back} data-testid="product-back" onClick={onBack}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
            </svg>
          </IconButton>
          <IconButton label={copy.share} data-testid="product-share" onClick={onShare}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0-12 4 4m-4-4-4 4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
            </svg>
          </IconButton>
        </div>
      </header>

      <main className="shop-buyer-frame shop-product-shell mx-auto max-w-[1200px] px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pb-12 lg:pt-4">
        <div className="shop-product-layout grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-10 lg:items-start">
          {/* Exact variant first, then the product’s complete public collection. */}
          <div className="shop-product-gallery mx-auto w-full max-w-[480px] lg:max-w-[560px]">
            <ProductPhotos
              lang={lang}
              media={photos}
              {...(state.sheetOpen ? { soon: variantPhotos(product) } : {})}
              index={state.galleryIndex}
              onSelectIndex={onSelectGalleryIndex}
              onOpen={onOpenGallery}
            />
          </div>

          {/* Details & offer controls */}
          <div className="shop-product-commercial flex min-w-0 flex-col gap-4">
            {sku && (sku.offers.length > 1 || (variantVerification === "ready" && !offer && sku.offers.length > 0)) && (
              <div data-testid="product-channel-switcher" role="group" className="flex flex-wrap gap-2">
                {sku.offers.map((o) => (
                  <FilterChip
                    key={o.offer_id}
                    label={o.channel === "laklak" ? t.search.modeLaklak : t.search.modeChina}
                    selected={(blocked ? state.selectedChannel : offer?.channel) === o.channel}
                    onClick={() => onSelectChannel(o.channel)}
                  />
                ))}
              </div>
            )}

            {!blocked && localFresh && sku?.route_reason === "local_stockout" && (
              <p data-testid="product-local-stockout" className="rounded-md bg-gold-soft px-3.5 py-2.5 text-xs text-ink">
                {copy.localOutOfStockNotice}
              </p>
            )}

            <div className="shop-product-summary flex flex-col gap-3">
              <div className="shop-product-price-group flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                {priceDisplay !== null ? (
                  <p data-testid="product-price" className="text-2xl font-bold text-ink tabular-nums">
                    {priceDisplay}
                  </p>
                ) : blocked && <span aria-hidden="true" className="hidden h-[41px] lg:block" />}
                {/* The retry stands where the price stood, and the words of a check keep to one line: both are said in full
                    under the main button. */}
                {retry && <button type="button" data-testid="product-variant-retry"
                  className="-my-1.5 min-h-11 font-semibold text-cinnabar-dark disabled:opacity-60" disabled={offline}
                  onClick={retry}>{verificationCopy.retry}</button>}
                <p data-testid="product-availability" className={retry ? "sr-only" : `rounded-full px-3 py-1 text-[13px] font-semibold ${blocked ? "truncate " : ""}${offer?.fresh && !localUnknown && offer.availability === "in_stock" ? (offer.channel === "laklak" ? "bg-jade-soft text-jade-ink" : "bg-gold-soft text-gold-ink") : "bg-card-surface text-ink-secondary"}`}>
                  {blocked ? <span role="status" data-testid="product-variant-check">{availabilityLabel}</span> : availabilityLabel}
                </p>
              </div>
              {observedAt && <p className="text-sm text-ink-secondary">
                {copy.lastChecked} <time data-testid="product-last-observed" dateTime={observedAt}>{formatDushanbeTime(observedAt, lang)}</time>
              </p>}
              <h1 className="shop-product-title break-words text-xl font-bold leading-snug text-ink">{title}</h1>
              {fulfillmentLine && <p className={`shop-product-fulfillment text-[15px] text-ink-secondary ${blocked ? "invisible" : ""}`}>{fulfillmentLine}</p>}
            </div>

            {/* Compact variant selector entry opening C04.1 sheet */}
            <button
              type="button"
              data-testid="product-variant-entry"
              onClick={onOpenVariantSheet}
              className="shop-product-variant grid min-h-[58px] w-full grid-cols-[5rem_1fr] items-center gap-3 border-y border-divider bg-paper-raised py-3 text-left text-base active:bg-card-surface"
            >
              <span className="font-medium text-ink-secondary">{copy.variantLabel}</span>
              <span data-testid="product-variant-summary" className="font-medium text-ink">
                {variantSummary}
              </span>
            </button>

            {description && <ProductDescription key={product.product_id} heading={copy.description} text={description} />}

            {/* Desktop inline primary action bar, with room for the reason a button is off */}
            <div className="shop-product-actions hidden min-h-19 items-start gap-3 pt-2 lg:flex">
              <IconButton
                label={heartLabel}
                active={isSaved}
                disabled={favoritePending}
                data-testid="product-detail-favorite-desktop"
                onClick={() => {
                  if (!isSaved) setHeartTaps((n) => n + 1);
                  if (!authenticated) {
                    onRequireAuth("favorite", product.product_id);
                    return;
                  }
                  onToggleFavorite(product.product_id, !isSaved);
                }}
                className={`min-h-12 min-w-12 rounded-md bg-card-surface ${isSaved ? "text-cinnabar-dark" : "text-ink"}`}
              >
                <FavoriteHeart saved={isSaved} burst={heartTaps} />
              </IconButton>
              {primaryAction}
            </div>
          </div>
        </div>

        {/* Owner-reviewed complementary recommendations (S12.04b, C03.1 only) */}
        {complementaryCards.length > 0 && (
          <section data-testid="product-complementary-section" className="mt-8 flex flex-col gap-3">
            <h2 className="text-base font-semibold text-ink">{copy.complementaryHeading}</h2>
            <ProductGrid
              items={complementaryCards}
              {...(pendingFavoriteIds ? { pendingFavoriteIds } : {})}
              lang={lang}
              authenticated={authenticated}
              onOpen={onOpenSimilarProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={(id) => onRequireAuth("favorite", id)}
            />
          </section>
        )}

        {/* Shared recommendations beneath */}
        {similarCards.length > 0 && (
          <section data-testid="product-similar-section" className="mt-8 flex flex-col gap-3">
            <h2 className="text-base font-semibold text-ink">{copy.similarHeading}</h2>
            <ProductGrid
              items={similarCards}
              {...(pendingFavoriteIds ? { pendingFavoriteIds } : {})}
              lang={lang}
              authenticated={authenticated}
              onOpen={onOpenSimilarProduct}
              onToggleFavorite={onToggleFavorite}
              onRequireAuth={(id) => onRequireAuth("favorite", id)}
            />
          </section>
        )}
      </main>

      {/* Mobile/tablet fixed bottom action bar above safe area. The reason a button is
          off fits in its bottom edge, so the bar keeps its height. */}
      <div
        data-testid="product-action-bar"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-divider bg-paper-raised px-4 pt-4 pb-[calc(0.25rem+env(safe-area-inset-bottom))] lg:hidden"
      >
        <div className="mx-auto flex min-h-17 max-w-[560px] items-start gap-3">
          <IconButton
            label={heartLabel}
            active={isSaved}
            disabled={favoritePending}
            data-testid="product-detail-favorite"
            onClick={() => {
              if (!isSaved) setHeartTaps((n) => n + 1);
              if (!authenticated) {
                onRequireAuth("favorite", product.product_id);
                return;
              }
              onToggleFavorite(product.product_id, !isSaved);
            }}
            className={`min-h-12 min-w-12 rounded-md bg-card-surface ${isSaved ? "text-cinnabar-dark" : "text-ink"}`}
          >
            <FavoriteHeart saved={isSaved} burst={heartTaps} />
          </IconButton>
          {primaryAction}
        </div>
      </div>

      <VariantSheet
        open={state.sheetOpen}
        lang={lang}
        product={product}
        state={state}
        variantVerification={variantVerification}
        offline={offline}
        {...(onRetryVariant ? { onRetryVariant } : {})}
        onSelectAttribute={onSelectAttribute}
        onSelectPack={onSelectPack}
        onChangeQuantity={onChangeQuantity}
        onContinue={onContinueChina}
        onClose={onCloseVariantSheet}
      />

      <GalleryModal
        open={state.galleryOpen}
        lang={lang}
        title={title}
        onShare={onShare}
        media={photos}
        index={state.galleryIndex}
        onSelectIndex={onSelectGalleryIndex}
        onClose={onCloseGallery}
      />
    </div>
  );
}

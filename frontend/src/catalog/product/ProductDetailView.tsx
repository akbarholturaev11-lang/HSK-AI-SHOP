// Step 6.4: C03.1 Canonical product detail view (S04.01c, S04.02a).
// One canonical product detail for both LakLak and China independent offers:
// - Top bar: accessible Back and Share
// - Gallery bound to selected SKU's approved square WebP images (opens C03.2)
// - Independent dual-offer selector when both LakLak and China offers exist
// - Prominent TJS price, truthful availability, ETA, compact variant entry
// - Persistent action bar: independent favorite heart + ONE dominant CTA
//   (LakLak -> verified external link only; China -> opens C04.1 sheet; NO cart)
// - Similar recommendations using shared ProductGrid beneath
import { useEffect, useState, type MouseEvent } from "react";
import type { CatalogChannel, PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../../locales";
import { formatDushanbeTime } from "../../locales/dushanbe-time";
import { Button, FilterChip, IconButton, OfflineBanner, ProductGrid } from "../../ui";
import { toProductCardItem } from "../home";
import { GalleryModal } from "./GalleryModal";
import {
  getSelectedOffer,
  getSelectedSku,
  isFreshLaklakOffer,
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
}: ProductDetailViewProps) {
  const t = getMessages(lang);
  const copy = PRODUCT_COPY[lang];
  const verificationCopy = variantVerificationCopy(lang);
  const blocked = variantOfferBlocked(variantVerification);

  const sku = getSelectedSku(product, state);
  const offer = blocked ? null : getSelectedOffer(sku, state.selectedChannel, variantVerification === "ready");
  const localOffer = sku?.offers.find((candidate) => candidate.channel === "laklak") ?? null;
  const deadline = localOffer?.stale_after ? Date.parse(localOffer.stale_after) : null;
  const [readTime, setReadTime] = useState(Date.now);
  useEffect(() => {
    if (deadline === null || !Number.isFinite(deadline)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      clearTimeout(timer);
      const timestamp = Date.now();
      setReadTime((previous) => Math.max(previous, timestamp));
      if (timestamp < deadline) timer = setTimeout(sync, Math.min(2_147_483_647, deadline - timestamp));
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [deadline]);
  const now = Math.max(readTime, Date.now());
  const localFresh = isFreshLaklakOffer(localOffer, now);
  const localUnknown = offer?.channel === "laklak" && !isFreshLaklakOffer(offer, now);
  const observedAt = localUnknown && offer.observed_at && Date.parse(offer.observed_at) <= now ? offer.observed_at : null;
  const laklakUrl = verifiedLaklakUrl(offer, now);
  const primaryMedia = sku?.media[0] ?? null;

  const title = lang === "ru" ? product.title_ru : product.title_tj;
  const description = lang === "ru" ? product.description_ru : product.description_tj;
  const isSaved = authenticated && favoriteIds.has(product.product_id);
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

  const fulfillmentLine =
    !offer ? null : offer.channel === "laklak"
      ? copy.laklakFulfillment
      : offer?.eta_min_days !== null && offer?.eta_min_days !== undefined && offer.eta_max_days !== null
        ? formatTemplate(copy.chinaFulfillment, {
            min: String(offer.eta_min_days),
            max: String(offer.eta_max_days),
          })
        : copy.chinaFulfillmentFallback;

  const variantSummary = state.selectedPackQty !== null
    ? [...Object.values(state.selectedAttributes), `${state.selectedPackQty} ${copy.packUnit}`].join("  ·  ")
    : "—";

  const similarCards = product.similar_items.map((item) => toProductCardItem(item, lang, favoriteIds));

  const checkLaklakDeadline = (event: MouseEvent<HTMLAnchorElement>) => {
    // Background timers can be delayed. Recheck before any link activation.
    const clickedAt = Math.max(readTime, Date.now());
    if (verifiedLaklakUrl(offer, clickedAt) === null) {
      event.preventDefault();
      setReadTime(clickedAt);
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
          {/* Gallery bound to exact SKU media */}
          <div className="shop-product-gallery mx-auto w-full max-w-[480px] lg:max-w-[560px]">
            <button
              type="button"
              data-testid="product-gallery-trigger"
              disabled={!primaryMedia}
              onClick={() => {
                if (primaryMedia) onOpenGallery(0);
              }}
              className="shop-product-gallery-image relative block aspect-square w-full overflow-hidden rounded-[16px] bg-card-surface"
            >
              {primaryMedia ? (
                <img
                  src={primaryMedia.url}
                  alt={lang === "ru" ? primaryMedia.alt_ru : primaryMedia.alt_tj}
                  data-testid="product-main-image"
                  width={primaryMedia.width}
                  height={primaryMedia.height}
                  fetchPriority="high"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center px-4 text-sm text-ink-secondary">
                  {t.card.noImage}
                </div>
              )}
              {sku && sku.media.length > 0 && (
                <span className="absolute bottom-3.5 right-3 min-w-[54px] rounded-full bg-ink/72 px-2 py-1.5 text-xs font-semibold text-paper-raised tabular-nums">
                  1 / {sku.media.length}
                </span>
              )}
            </button>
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
                {priceDisplay !== null && (
                  <p data-testid="product-price" className="text-2xl font-bold text-ink tabular-nums">
                    {priceDisplay}
                  </p>
                )}
                <p data-testid="product-availability" className={`rounded-full px-3 py-1 text-[13px] font-semibold ${offer?.fresh && !localUnknown && offer.availability === "in_stock" ? (offer.channel === "laklak" ? "bg-jade-soft text-jade-ink" : "bg-gold-soft text-gold-ink") : "bg-card-surface text-ink-secondary"}`}>
                  {blocked ? <span role="status" data-testid="product-variant-check">{availabilityLabel}</span> : availabilityLabel}
                </p>
                {variantVerification === "failed" && onRetryVariant && <button type="button" data-testid="product-variant-retry"
                  className="min-h-11 font-semibold text-cinnabar-dark disabled:opacity-60" disabled={offline}
                  onClick={onRetryVariant}>{verificationCopy.retry}</button>}
              </div>
              {observedAt && <p className="text-sm text-ink-secondary">
                {copy.lastChecked} <time data-testid="product-last-observed" dateTime={observedAt}>{formatDushanbeTime(observedAt, lang)}</time>
              </p>}
              <h1 className="shop-product-title break-words text-xl font-bold leading-snug text-ink">{title}</h1>
              {fulfillmentLine && <p className="shop-product-fulfillment text-[15px] text-ink-secondary">{fulfillmentLine}</p>}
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

            {description && (
              <section className="shop-product-description space-y-1">
                <h2 className="text-base font-bold">{copy.description}</h2>
                <p className="whitespace-pre-line break-words text-base leading-relaxed text-ink-secondary">{description}</p>
              </section>
            )}

            {/* Desktop inline primary action bar */}
            <div className="shop-product-actions hidden items-center gap-3 pt-2 lg:flex">
              <IconButton
                label={heartLabel}
                active={isSaved}
                disabled={favoritePending}
                data-testid="product-detail-favorite-desktop"
                onClick={() => {
                  if (!authenticated) {
                    onRequireAuth("favorite", product.product_id);
                    return;
                  }
                  onToggleFavorite(product.product_id, !isSaved);
                }}
                className={`min-h-12 min-w-12 rounded-md bg-card-surface ${isSaved ? "text-cinnabar-dark" : "text-ink"}`}
              >
                <svg viewBox="0 0 24 24" className="size-6" fill={isSaved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M20.8 8.7c0 3.7-4 6.9-8.8 10.4C7.2 15.6 3.2 12.4 3.2 8.7A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.8 2.1Z" /></svg>
              </IconButton>
              {primaryAction}
            </div>
          </div>
        </div>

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

      {/* Mobile/tablet fixed bottom action bar above safe area */}
      <div
        data-testid="product-action-bar"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-divider bg-paper-raised px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:hidden"
      >
        <div className="mx-auto flex max-w-[560px] items-center gap-3">
          <IconButton
            label={heartLabel}
            active={isSaved}
            disabled={favoritePending}
            data-testid="product-detail-favorite"
            onClick={() => {
              if (!authenticated) {
                onRequireAuth("favorite", product.product_id);
                return;
              }
              onToggleFavorite(product.product_id, !isSaved);
            }}
            className={`min-h-12 min-w-12 rounded-md bg-card-surface ${isSaved ? "text-cinnabar-dark" : "text-ink"}`}
          >
            <svg viewBox="0 0 24 24" className="size-6" fill={isSaved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M20.8 8.7c0 3.7-4 6.9-8.8 10.4C7.2 15.6 3.2 12.4 3.2 8.7A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.8 2.1Z" /></svg>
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
        {...(onRetryVariant && !offline ? { onRetryVariant } : {})}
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
        media={sku?.media ?? []}
        index={state.galleryIndex}
        onSelectIndex={onSelectGalleryIndex}
        onClose={onCloseGallery}
      />
    </div>
  );
}

// Step 6.4: C03.1 Canonical product detail view (S04.01c, S04.02a).
// One canonical product detail for both LakLak and China independent offers:
// - Top bar: accessible Back and Share
// - Gallery bound to selected SKU's approved square WebP images (opens C03.2)
// - Independent dual-offer selector when both LakLak and China offers exist
// - Prominent TJS price, truthful availability, ETA, compact variant entry
// - Persistent action bar: independent favorite heart + ONE dominant CTA
//   (LakLak -> verified external link only; China -> opens C04.1 sheet; NO cart)
// - Similar recommendations using shared ProductGrid beneath
import type { CatalogChannel, PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../../locales";
import { Button, FilterChip, IconButton, OfflineBanner, ProductGrid } from "../../ui";
import { toProductCardItem } from "../home";
import { GalleryModal } from "./GalleryModal";
import {
  getSelectedOffer,
  getSelectedSku,
  verifiedLaklakUrl,
  type ProductSelectionState,
  type SingleSkuOrderIntent,
} from "./state";
import { VariantSheet } from "./VariantSheet";

const PRODUCT_COPY = {
  tj: {
    share: "Мубодила",
    variantLabel: "Навъ",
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
  favoriteIds: ReadonlySet<string>;
  favoritePending?: boolean;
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
  favoriteIds,
  favoritePending = false,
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

  const sku = getSelectedSku(product, state);
  const offer = getSelectedOffer(sku, state.selectedChannel);
  const laklakUrl = verifiedLaklakUrl(offer);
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
    offer && offer.price_tjs_minor !== null && offer.action !== null
      ? offer.price_preliminary
        ? formatTemplate(t.offer.priceFrom, { price: formatTjs(offer.price_tjs_minor) })
        : formatTjs(offer.price_tjs_minor)
      : null;

  const availabilityLabel =
    !offer || !offer.fresh || offer.availability === "unknown"
      ? t.offer.unverified
      : offer.availability === "out_of_stock"
        ? t.offer.outOfStock
        : offer.channel === "laklak"
          ? t.offer.laklakInStock
          : t.offer.chinaPreorder;

  const fulfillmentLine =
    offer?.channel === "laklak"
      ? copy.laklakFulfillment
      : offer?.eta_min_days !== null && offer?.eta_min_days !== undefined && offer.eta_max_days !== null
        ? formatTemplate(copy.chinaFulfillment, {
            min: String(offer.eta_min_days),
            max: String(offer.eta_max_days),
          })
        : copy.chinaFulfillmentFallback;

  const variantSummary = sku
    ? [...Object.values(sku.attributes), `${sku.pack_qty} ${copy.packUnit}`].join("  ·  ")
    : "—";

  const similarCards = product.similar_items.map((item) => toProductCardItem(item, lang, favoriteIds));

  const primaryAction =
    laklakUrl !== null ? (
      <a
        href={laklakUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="product-cta-laklak"
        className="inline-flex min-h-12 flex-1 items-center justify-center rounded-md bg-cinnabar-dark px-5 py-2.5 text-center text-sm font-medium text-paper-raised active:opacity-90"
      >
        {copy.buyOnLaklak}
      </a>
    ) : offer?.channel === "china" && offer.action?.kind === "preorder" ? (
      <Button
        variant="primary"
        data-testid="product-cta-china"
        className="flex-1"
        onClick={onOpenVariantSheet}
      >
        {copy.orderFromChina}
      </Button>
    ) : (
      <Button
        id="product-cta-disabled"
        variant="primary"
        data-testid="product-cta-unavailable"
        className="flex-1"
        disabled
        disabledReason={availabilityLabel}
      >
        {copy.offerUnavailable}
      </Button>
    );

  return (
    <div data-testid="product-detail-screen" className="min-h-dvh bg-paper text-ink">
      {offline && <OfflineBanner lang={lang} />}

      {/* Top bar: accessible Back and Share */}
      <header className="sticky top-0 z-20 border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 max-w-[1200px] items-center justify-between gap-2 px-4 py-2 sm:px-6 lg:px-8">
          <IconButton label={t.nav.back} data-testid="product-back" onClick={onBack}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
            </svg>
          </IconButton>
          <IconButton label={copy.share} data-testid="product-share" onClick={onShare}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0-12 4 4m-4-4-4 4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
            </svg>
          </IconButton>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 pb-28 pt-4 sm:px-6 lg:px-8 lg:pb-12">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          {/* Gallery bound to exact SKU media */}
          <div className="mx-auto w-full max-w-[480px] lg:max-w-[560px]">
            <button
              type="button"
              data-testid="product-gallery-trigger"
              disabled={!primaryMedia}
              onClick={() => {
                if (primaryMedia) onOpenGallery(0);
              }}
              className="relative block aspect-square w-full overflow-hidden rounded-md bg-card-surface"
            >
              {primaryMedia ? (
                <img
                  src={primaryMedia.url}
                  alt={lang === "ru" ? primaryMedia.alt_ru : primaryMedia.alt_tj}
                  data-testid="product-main-image"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center px-4 text-sm text-ink-secondary">
                  {t.card.noImage}
                </div>
              )}
              {sku && sku.media.length > 1 && (
                <span className="absolute bottom-2 right-2 rounded-sm bg-ink/70 px-2 py-0.5 text-xs font-medium text-paper-raised tabular-nums">
                  1 / {sku.media.length}
                </span>
              )}
            </button>
          </div>

          {/* Details & offer controls */}
          <div className="flex flex-col gap-4">
            {sku && sku.offers.length > 1 && (
              <div data-testid="product-channel-switcher" role="group" className="flex flex-wrap gap-2">
                {sku.offers.map((o) => (
                  <FilterChip
                    key={o.offer_id}
                    label={o.channel === "laklak" ? t.search.modeLaklak : t.search.modeChina}
                    selected={offer?.channel === o.channel}
                    onClick={() => onSelectChannel(o.channel)}
                  />
                ))}
              </div>
            )}

            {sku?.route_reason === "local_stockout" && (
              <p data-testid="product-local-stockout" className="rounded-md bg-gold-soft px-3.5 py-2.5 text-xs text-ink">
                {copy.localOutOfStockNotice}
              </p>
            )}

            <div className="flex flex-col gap-1">
              {priceDisplay !== null && (
                <p data-testid="product-price" className="text-2xl font-semibold text-ink tabular-nums">
                  {priceDisplay}
                </p>
              )}
              <p data-testid="product-availability" className="text-sm font-medium text-jade-ink">
                {availabilityLabel}
              </p>
              <h1 className="mt-1 break-words text-lg font-semibold leading-snug text-ink">{title}</h1>
              <p className="text-xs text-ink-secondary">{fulfillmentLine}</p>
            </div>

            {/* Compact variant selector entry opening C04.1 sheet */}
            <button
              type="button"
              data-testid="product-variant-entry"
              onClick={onOpenVariantSheet}
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-md border border-divider bg-paper-raised px-4 py-3 text-left text-sm active:bg-card-surface"
            >
              <span className="font-medium text-ink-secondary">{copy.variantLabel}</span>
              <span data-testid="product-variant-summary" className="font-medium text-ink">
                {variantSummary}
              </span>
            </button>

            {description && <p className="break-words text-sm leading-relaxed text-ink">{description}</p>}

            {/* Desktop inline primary action bar */}
            <div className="hidden items-center gap-3 pt-2 lg:flex">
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
                className={`border border-divider bg-paper-raised ${isSaved ? "text-cinnabar-dark" : "text-ink-secondary"}`}
              >
                ♥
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
        className="fixed inset-x-0 bottom-0 z-30 border-t border-divider bg-paper-raised px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] lg:hidden"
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
            className={`border border-divider bg-paper-raised ${isSaved ? "text-cinnabar-dark" : "text-ink-secondary"}`}
          >
            ♥
          </IconButton>
          {primaryAction}
        </div>
      </div>

      <VariantSheet
        open={state.sheetOpen}
        lang={lang}
        product={product}
        state={state}
        onSelectAttribute={onSelectAttribute}
        onSelectPack={onSelectPack}
        onChangeQuantity={onChangeQuantity}
        onContinue={onContinueChina}
        onClose={onCloseVariantSheet}
      />

      <GalleryModal
        open={state.galleryOpen}
        lang={lang}
        media={sku?.media ?? []}
        index={state.galleryIndex}
        onSelectIndex={onSelectGalleryIndex}
        onClose={onCloseGallery}
      />
    </div>
  );
}

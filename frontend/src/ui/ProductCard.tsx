// Step 6.1: Shared minimal product card and responsive grid (S03.03a).
// Two-column mobile grid, 3 tablet, 4 desktop, 12px gap, square 1:1 image,
// prominent non-truncated TJS price, product name, truthful offer status,
// independent favorite heart (never triggers card navigation; requires real
// ownership), no visible hashtag clutter or duplicate cards.
import { useRef, useState } from "react";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../locales";
import { FavoriteHeart } from "./FavoriteHeart";
import { stepPhotoStrip, SwipePhotoStrip, type StripPhoto } from "./SwipePhotoStrip";
import { useOfferDeadlineClock } from "./useOfferDeadlineClock";

export type OfferChannel = "laklak" | "china";
export type OfferAvailability = "in_stock" | "preorder" | "out_of_stock" | "stale" | "unverified";

export interface ProductCardItem {
  id: string;
  slug?: string;
  titleTj: string;
  titleRu: string;
  imageUrl: string | null;
  imageAlt?: string;
  photos?: readonly StripPhoto[];
  lowestPrice?: { minor: number; expiresAt: number };
  priceTjsMinor: number | null;
  priceFrom?: boolean;
  offerChannel: OfferChannel;
  offerState: OfferAvailability;
  offerWindow?: { observedAt: number; expiresAt: number };
  observedAt?: string | null;
  favorite: boolean;
}

export interface ResolvedOfferStatus {
  label: string;
  secondaryLabel: string | null;
  tone: "available" | "preorder" | "muted";
  actionable: boolean;
}

// Truthful offer status resolution: unverified/stale offers or missing prices
// never claim availability (S03.03a, responsive-and-states.md §5).
export function resolveOfferStatus(item: ProductCardItem, lang: Lang, now = Date.now()): ResolvedOfferStatus {
  const t = getMessages(lang);
  const lastCheck =
    item.observedAt && item.observedAt.trim() !== ""
      ? formatTemplate(t.offer.lastCheck, { time: item.observedAt.trim() })
      : null;

  const outsideWindow = item.offerWindow !== undefined && (now < item.offerWindow.observedAt || now >= item.offerWindow.expiresAt);
  if (outsideWindow || item.priceTjsMinor === null || item.offerState === "unverified" || item.offerState === "stale") {
    return {
      label: t.offer.unverified,
      secondaryLabel: lastCheck,
      tone: "muted",
      actionable: false,
    };
  }
  if (item.offerState === "out_of_stock") {
    return {
      label: t.offer.outOfStock,
      secondaryLabel: lastCheck,
      tone: "muted",
      actionable: false,
    };
  }
  if (item.offerChannel === "laklak" && item.offerState === "in_stock") {
    return {
      label: t.offer.laklakInStock,
      secondaryLabel: null,
      tone: "available",
      actionable: true,
    };
  }
  if (item.offerChannel === "china" && item.offerState === "preorder") {
    return {
      label: t.offer.chinaPreorder,
      secondaryLabel: null,
      tone: "preorder",
      actionable: true,
    };
  }
  return {
    label: t.offer.unavailable,
    secondaryLabel: lastCheck,
    tone: "muted",
    actionable: false,
  };
}

export function productTitle(item: Pick<ProductCardItem, "titleTj" | "titleRu">, lang: Lang): string {
  return lang === "ru" ? item.titleRu : item.titleTj;
}

export interface ProductCardProps {
  item: ProductCardItem;
  now?: number;
  lang: Lang;
  authenticated: boolean;
  favoritePending?: boolean;
  showFavorite?: boolean;
  onOpen: (id: string) => void;
  onToggleFavorite: (id: string, nextFavorite: boolean) => void;
  onRequireAuth?: (id: string) => void;
}

const STATUS_TONE: Record<ResolvedOfferStatus["tone"], string> = {
  available: "text-jade-ink",
  preorder: "text-gold-ink",
  muted: "text-ink-secondary",
};

export function ProductCard({
  item,
  now,
  lang,
  authenticated,
  favoritePending = false,
  showFavorite = true,
  onOpen,
  onToggleFavorite,
  onRequireAuth,
}: ProductCardProps) {
  const t = getMessages(lang);
  const title = productTitle(item, lang);
  const status = resolveOfferStatus(item, lang, now);
  const strip = useRef<HTMLDivElement>(null);
  const photos = item.photos?.length ? item.photos : item.imageUrl ? [{ url: item.imageUrl, alt: item.imageAlt ?? title }] : [];
  const lowest = item.lowestPrice && (now ?? Date.now()) < item.lowestPrice.expiresAt ? item.lowestPrice.minor : null;
  const formattedPrice =
    item.priceTjsMinor !== null && status.actionable
      ? lowest !== null
        ? `${item.priceFrom ? "≈ " : ""}${lang === "ru" ? "от" : "аз"} ${formatTjs(lowest)}`
        : item.priceFrom
        ? formatTemplate(t.offer.priceFrom, { price: formatTjs(item.priceTjsMinor) })
        : formatTjs(item.priceTjsMinor)
      : null;

  // Pending and saved: tapped while the account was still being checked.
  const isSaved = item.favorite && (authenticated || favoritePending);
  const [burst, setBurst] = useState(0);
  const heartLabel = !authenticated
    ? t.card.signInToSave
    : isSaved
      ? t.card.removeFavorite
      : t.card.addFavorite;

  function handleHeartClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (!isSaved) setBurst((n) => n + 1);
    if (!authenticated) {
      onRequireAuth?.(item.id);
      return;
    }
    if (favoritePending) return;
    onToggleFavorite(item.id, !isSaved);
  }

  return (
    <article
      data-testid={`product-card-${item.id}`}
      data-actionable={status.actionable ? "true" : "false"}
      className="relative flex flex-col gap-2 rounded-md bg-paper-raised"
    >
      {/* Independent favorite heart control (44x44 minimum target, never triggers navigation) */}
      {showFavorite && <button
        type="button"
        data-testid={`product-favorite-${item.id}`}
        aria-label={heartLabel}
        aria-pressed={isSaved}
        aria-busy={favoritePending || undefined}
        disabled={favoritePending}
        onClick={handleHeartClick}
        className={`absolute right-1 top-1 z-10 inline-flex size-11 items-center justify-center ${favoritePending && !isSaved ? "opacity-60" : ""}`}
      >
        <FavoriteHeart saved={isSaved} burst={burst} onImage />
      </button>}

      {/* Primary card open trigger: semantic link sibling of the heart button */}
      <a
        href={
          lang === "ru"
            ? `/ru/p/${encodeURIComponent(item.slug ?? item.id)}`
            : `/p/${encodeURIComponent(item.slug ?? item.id)}`
        }
        data-testid={`product-open-${item.id}`}
        aria-label={formatTemplate(t.card.openProduct, { title })}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          onOpen(item.id);
        }}
        onKeyDown={photos.length > 1 ? (e) => stepPhotoStrip(e, strip.current) : undefined}
        className="flex w-full flex-col gap-2 rounded-md text-left no-underline active:opacity-90"
      >
        <div className="aspect-square w-full overflow-hidden rounded-md bg-card-surface">
          {photos.length ? (
            <SwipePhotoStrip key={photos[0]?.url} photos={photos} scrollRef={strip} testId="catalog-photo-strip" />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-ink-secondary">
              {t.card.noImage}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1 px-0.5">
          {formattedPrice !== null && (
            <p className="text-base font-semibold leading-tight text-ink tabular-nums whitespace-nowrap">
              {formattedPrice}
            </p>
          )}
          <h3 className="break-words text-sm font-medium leading-snug text-ink">{title}</h3>
          <p className={`break-words text-xs font-medium leading-snug ${STATUS_TONE[status.tone]}`}>
            {status.label}
          </p>
          {status.secondaryLabel && (
            <p className="break-words text-xs leading-snug text-ink-secondary">{status.secondaryLabel}</p>
          )}
        </div>
      </a>
    </article>
  );
}

export interface ProductGridProps {
  items: readonly ProductCardItem[];
  now?: number;
  lang: Lang;
  authenticated: boolean;
  pendingFavoriteIds?: ReadonlySet<string>;
  showFavorite?: boolean;
  onOpen: (id: string) => void;
  onToggleFavorite: (id: string, nextFavorite: boolean) => void;
  onRequireAuth?: (id: string) => void;
}

// Deduplicates by canonical product id so no duplicate cards ever render (S03.03a).
export function deduplicateProducts(items: readonly ProductCardItem[]): ProductCardItem[] {
  const seen = new Set<string>();
  const unique: ProductCardItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  return unique;
}

export function ProductGrid({
  items,
  now: inheritedNow,
  lang,
  authenticated,
  pendingFavoriteIds,
  showFavorite = true,
  onOpen,
  onToggleFavorite,
  onRequireAuth,
}: ProductGridProps) {
  const unique = deduplicateProducts(items);
  const { now } = useOfferDeadlineClock(unique.flatMap((item) => [item.offerWindow?.expiresAt, item.lowestPrice?.expiresAt]), inheritedNow);
  return (
    <div
      data-testid="product-grid"
      className="shop-desktop-card-grid grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
    >
      {unique.map((item) => (
        <ProductCard
          key={item.id}
          item={item}
          now={now}
          lang={lang}
          authenticated={authenticated}
          showFavorite={showFavorite}
          favoritePending={pendingFavoriteIds?.has(item.id) ?? false}
          onOpen={onOpen}
          onToggleFavorite={onToggleFavorite}
          {...(onRequireAuth ? { onRequireAuth } : {})}
        />
      ))}
    </div>
  );
}

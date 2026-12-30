// C03.1 photos (S04.01c): the buyer swipes through all public photos of the
// product, starting with the chosen variant; a tap opens the same photo full screen
// (C03.2). The browser's own sideways scroll does the moving, so a finger that
// starts on a photo still scrolls the page up and down.
import type { PublicProductMediaItem } from "@hsk-ai-shop/shared";
import { useLayoutEffect, useRef } from "react";
import { getMessages, type Lang } from "../../locales";
import { photoAtScroll } from "./state";

export interface ProductPhotosProps {
  lang: Lang;
  media: readonly PublicProductMediaItem[];
  otherVariant?: (photo: PublicProductMediaItem) => boolean;
  index: number;
  onSelectIndex: (index: number) => void;
  onOpen: (index: number) => void;
}

export function ProductPhotos({ lang, media, index, onSelectIndex, onOpen, otherVariant }: ProductPhotosProps) {
  const strip = useRef<HTMLDivElement>(null);
  // Where the strip stands now. A swipe writes it before the page hears of the
  // new photo, so the page never pulls the strip back from under the finger.
  const shown = useRef(0);
  const current = Math.max(0, Math.min(index, media.length - 1));
  useLayoutEffect(() => {
    // The photo changed elsewhere: full screen, an arrow key, another variant.
    if (shown.current === current) return;
    shown.current = current;
    const target = strip.current;
    if (target) target.scrollLeft = current * target.clientWidth;
  }, [current]);

  const altText = (item: PublicProductMediaItem) => (lang === "ru" ? item.alt_ru : item.alt_tj);
  const photo = media[current];
  if (!photo) return (
    <div className="shop-product-gallery-image flex aspect-square w-full items-center justify-center rounded-[16px] bg-card-surface px-4 text-sm text-ink-secondary">
      {getMessages(lang).card.noImage}
    </div>
  );

  return (
    <div className="shop-product-gallery-image relative aspect-square w-full">
      <div
        ref={strip}
        role="button"
        tabIndex={0}
        aria-label={`${altText(photo)}, ${current + 1} / ${media.length}`}
        data-testid="product-gallery-trigger"
        onClick={(e) => {
          // A tap leaves no focus here: iPhone Safari would hand it back when full
          // screen closes and draw the keyboard's blue frame around the photo.
          e.currentTarget.blur();
          onOpen(current);
        }}
        onKeyDown={(e) => {
          // Alt or Cmd with an arrow is the browser's own Back.
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          const next = e.key === "ArrowLeft" ? current - 1 : e.key === "ArrowRight" ? current + 1 : null;
          if (next !== null) {
            e.preventDefault();
            if (next >= 0 && next < media.length) onSelectIndex(next);
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen(current);
          }
        }}
        onScroll={(e) => {
          const next = photoAtScroll(e.currentTarget.scrollLeft, e.currentTarget.clientWidth, media.length);
          if (next === shown.current) return;
          shown.current = next;
          onSelectIndex(next);
        }}
        className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-[16px] bg-card-surface [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {media.map((item, i) => (
          // The next photo is ready before the finger asks for it; the rest wait.
          <img
            key={item.id}
            loading={Math.abs(i - current) <= 1 ? "eager" : "lazy"}
            fetchPriority={i === 0 ? "high" : "low"}
            src={item.url}
            alt={altText(item)}
            width={item.width}
            height={item.height}
            {...(i === current ? { "data-testid": "product-main-image" } : {})}
            className="h-full w-full shrink-0 snap-start snap-always object-cover"
          />
        ))}
      </div>
      {otherVariant?.(photo) && <span className="pointer-events-none absolute bottom-3.5 left-3 rounded-full bg-ink/72 px-2 py-1.5 text-xs text-paper-raised">{lang === "ru" ? "Другой вариант" : "Навъи дигар"}</span>}
      <span
        aria-live="polite"
        data-testid="product-gallery-counter"
        className="pointer-events-none absolute bottom-3.5 right-3 min-w-[54px] rounded-full bg-ink/72 px-2 py-1.5 text-center text-xs font-semibold text-paper-raised tabular-nums"
      >
        {current + 1} / {media.length}
      </span>
    </div>
  );
}

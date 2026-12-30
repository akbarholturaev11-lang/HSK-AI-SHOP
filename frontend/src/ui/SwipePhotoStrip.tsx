import { useRef, useState, type KeyboardEvent, type RefObject } from "react";

export interface StripPhoto {
  url: string;
  alt: string;
}

export function stepPhotoStrip(e: KeyboardEvent, strip: HTMLDivElement | null) {
  if (strip === null || strip.clientWidth <= 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
  if (!delta) return;
  e.preventDefault();
  strip.scrollLeft = (Math.round(strip.scrollLeft / strip.clientWidth) + delta) * strip.clientWidth;
}

/** Native horizontal paging: vertical swipes still scroll the page. Keep only
 * the hero load eligible for the first drawing; other slides are lazy. */
export function SwipePhotoStrip({ photos, label, scrollRef, testId, imageTestId }: {
  photos: readonly StripPhoto[];
  label?: string;
  scrollRef?: RefObject<HTMLDivElement | null>;
  testId: string;
  imageTestId?: string;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ index: 0, loadedThrough: 0 });
  const current = Math.min(scroll.index, photos.length - 1);
  const multiple = photos.length > 1;
  return <div className="relative h-full w-full" data-testid={testId}>
    <div
      ref={scrollRef ?? ownRef}
      {...(multiple && label ? { tabIndex: 0, role: "region", "aria-label": label } : {})}
      onKeyDown={multiple && label ? (e) => stepPhotoStrip(e, e.currentTarget) : undefined}
      onScroll={multiple ? (e) => {
        const el = e.currentTarget;
        if (el.clientWidth <= 0) return;
        const page = Math.max(0, el.scrollLeft / el.clientWidth);
        const next = Math.min(photos.length - 1, Math.round(page));
        setScroll((previous) => {
          const loadedThrough = Math.max(previous.loadedThrough, Math.min(photos.length - 1, Math.ceil(page) + (page > 0 ? 1 : 0)));
          return previous.index === next && previous.loadedThrough === loadedThrough ? previous : { index: next, loadedThrough };
        });
      } : undefined}
      className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {photos.map((photo, i) => (
        <div key={photo.url} className="h-full w-full shrink-0 snap-start snap-always">
          {i <= scroll.loadedThrough && <img src={photo.url} alt={photo.alt} loading={i === 0 ? "lazy" : "eager"}
            {...(i === current && imageTestId ? { "data-testid": imageTestId } : {})}
            className="h-full w-full object-cover" />}
        </div>
      ))}
    </div>
    {multiple && <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-full bg-ink/72 px-1.5 py-0.5 text-[10px] font-semibold text-paper-raised tabular-nums">{current + 1} / {photos.length}</span>}
  </div>;
}

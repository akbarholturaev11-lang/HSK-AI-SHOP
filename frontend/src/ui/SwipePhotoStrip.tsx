import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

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

/** Puts a strip on one photo. A browser holds a snapped strip on the photo it
 * stood on, so after photos changed places snapping is let go for the move. */
export function showPhoto(strip: HTMLDivElement, index: number) {
  strip.style.scrollSnapType = "none";
  strip.scrollLeft = index * strip.clientWidth;
  strip.style.scrollSnapType = "";
}

/** Native horizontal paging: vertical swipes still scroll the page. Keep only
 * the hero load eligible for the first drawing; other slides are lazy. Another
 * subject, such as the next variant, starts at its first photo, and the photos
 * already drawn stay: rebuilt, they would load again. */
export function SwipePhotoStrip({ photos, subject = "", label, scrollRef, testId, imageTestId, heroLoading = "lazy" }: {
  photos: readonly StripPhoto[];
  subject?: string;
  label?: string;
  scrollRef?: RefObject<HTMLDivElement | null>;
  testId: string;
  imageTestId?: string;
  heroLoading?: "lazy" | "eager";
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const strip = scrollRef ?? ownRef;
  const hero = photos[0]?.url ?? "";
  const start = `${subject} ${hero}`;
  const [scroll, setScroll] = useState<{ start: string; index: number; drawn: ReadonlySet<string> }>({ start, index: 0, drawn: new Set([hero]) });
  const view = scroll.start === start ? scroll : { start, index: 0, drawn: new Set([...scroll.drawn, hero]) };
  if (view !== scroll) setScroll(view);
  const placed = useRef(start);
  useLayoutEffect(() => {
    if (placed.current === start) return;
    placed.current = start;
    if (strip.current) showPhoto(strip.current, 0);
  }, [start, strip]);
  const current = Math.min(view.index, photos.length - 1);
  const multiple = photos.length > 1;
  return <div className="relative h-full w-full" data-testid={testId}>
    <div
      ref={strip}
      {...(multiple && label ? { tabIndex: 0, role: "region", "aria-label": label } : {})}
      onKeyDown={multiple && label ? (e) => stepPhotoStrip(e, e.currentTarget) : undefined}
      onScroll={multiple ? (e) => {
        const el = e.currentTarget;
        if (el.clientWidth <= 0) return;
        const page = Math.max(0, el.scrollLeft / el.clientWidth);
        const next = Math.min(photos.length - 1, Math.round(page));
        const reached = photos.slice(0, Math.ceil(page) + (page > 0 ? 2 : 1)).map((photo) => photo.url);
        setScroll((previous) => previous.index === next && reached.every((url) => previous.drawn.has(url)) ? previous
          : { ...previous, index: next, drawn: new Set([...previous.drawn, ...reached]) });
      } : undefined}
      className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {photos.map((photo, i) => (
        <div key={photo.url} className="h-full w-full shrink-0 snap-start snap-always">
          {view.drawn.has(photo.url) && <img src={photo.url} alt={photo.alt} loading={i === 0 ? heroLoading : "eager"}
            {...(i === current && imageTestId ? { "data-testid": imageTestId } : {})}
            className="h-full w-full object-cover" />}
        </div>
      ))}
    </div>
    {multiple && <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-full bg-ink/72 px-1.5 py-0.5 text-[10px] font-semibold text-paper-raised tabular-nums">{current + 1} / {photos.length}</span>}
  </div>;
}

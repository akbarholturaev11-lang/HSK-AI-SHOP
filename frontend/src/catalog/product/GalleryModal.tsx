import type { PublicProductMediaItem } from "@hsk-ai-shop/shared";
import { useEffect, useRef, useState } from "react";
import { getMessages, type Lang } from "../../locales";
import { IconButton } from "../../ui";

const GALLERY_COPY = {
  tj: { title: "Галерея", prev: "Акси пешина", next: "Акси навбатӣ", share: "Мубодила", zoom: "Калон кардани акс", reset: "Андозаи аслии акс" },
  ru: { title: "Галерея", prev: "Предыдущее фото", next: "Следующее фото", share: "Поделиться", zoom: "Увеличить фото", reset: "Исходный размер фото" },
} as const;

export interface GalleryModalProps {
  open: boolean;
  lang: Lang;
  media: readonly PublicProductMediaItem[];
  otherVariant?: (photo: PublicProductMediaItem) => boolean;
  title?: string;
  index: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
  onShare?: () => void;
}

export function GalleryModal({ open, lang, media, title, index, onSelectIndex, onClose, onShare, otherVariant }: GalleryModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const show = open && media.length > 0;
  useEffect(() => {
    if (!show) return;
    const target = dialog.current;
    target?.showModal();
    return () => target?.close();
  }, [show]);

  if (!show) return null;
  const t = getMessages(lang);
  const copy = GALLERY_COPY[lang];
  const safeIdx = Math.max(0, Math.min(index, media.length - 1));
  const current = media[safeIdx];
  if (!current) return null;
  const select = (next: number) => {
    if (next >= 0 && next < media.length && next !== safeIdx) {
      setZoom(1);
      onSelectIndex(next);
    }
  };
  const close = () => {
    setZoom(1);
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-label={copy.title}
      data-testid="product-gallery-modal"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") select(safeIdx - 1);
        if (e.key === "ArrowRight") select(safeIdx + 1);
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overscroll-contain bg-paper-raised text-ink"
    >
      <header className="relative z-10 mx-auto grid h-[calc(4.5rem+env(safe-area-inset-top))] max-w-[1200px] grid-cols-[1fr_auto_1fr] items-center px-1.5 pt-[env(safe-area-inset-top)]">
        <IconButton label={t.nav.close} data-testid="gallery-close" onClick={close} className="justify-self-start">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" /></svg>
        </IconButton>
        <span data-testid="gallery-counter" aria-live="polite" className="text-base font-semibold tabular-nums">
          {safeIdx + 1} / {media.length}
        </span>
        {onShare && <IconButton label={copy.share} onClick={onShare} className="justify-self-end">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3v12m0-12 4 4m-4-4-4 4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </IconButton>}
      </header>
      <div className="mx-auto flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-top))] w-full flex-col items-center justify-center pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          aria-label={zoom === 1 ? copy.zoom : copy.reset}
          onClick={() => setZoom(zoom === 1 ? 1.65 : 1)}
          onTouchStart={(e) => {
            const t = e.touches[0];
            swipe.current = t ? { x: t.clientX, y: t.clientY } : null;
          }}
          onTouchEnd={(e) => {
            const start = swipe.current;
            const touch = e.changedTouches[0];
            swipe.current = null;
            if (!start || !touch || zoom !== 1) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) select(safeIdx + (dx < 0 ? 1 : -1));
          }}
          className="relative aspect-square max-h-[68dvh] w-full max-w-[min(100vw,68dvh)] overflow-hidden bg-card-surface"
        >
          <img
            src={current.url}
            width={current.width}
            height={current.height}
            alt={lang === "ru" ? current.alt_ru : current.alt_tj}
            style={{ transform: `scale(${zoom})` }}
            className="h-full w-full object-contain"
          />
        </button>
        {title && <p className="mt-6 px-4 text-center text-base font-medium">{title}</p>}
        {otherVariant?.(current) && <p className="mt-1 text-sm text-ink-secondary">{lang === "ru" ? "Другой вариант" : "Навъи дигар"}</p>}
        {media.length > 1 && <div className="mt-3 flex gap-3">
          <IconButton label={copy.prev} disabled={safeIdx === 0} onClick={() => select(safeIdx - 1)}>←</IconButton>
          <IconButton label={copy.next} disabled={safeIdx === media.length - 1} onClick={() => select(safeIdx + 1)}>→</IconButton>
        </div>}
      </div>
    </dialog>
  );
}

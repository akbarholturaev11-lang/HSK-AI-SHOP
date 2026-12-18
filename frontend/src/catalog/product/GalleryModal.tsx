// Step 6.4: C03.2 Product gallery lightbox bound to the selected SKU's approved media.
import type { PublicProductMediaItem } from "@hsk-ai-shop/shared";
import { getMessages, type Lang } from "../../locales";
import { IconButton } from "../../ui";

const GALLERY_COPY = {
  tj: { title: "Галерея", prev: "Акси пешина", next: "Акси навбатӣ" },
  ru: { title: "Галерея", prev: "Предыдущее фото", next: "Следующее фото" },
} as const;

export interface GalleryModalProps {
  open: boolean;
  lang: Lang;
  media: readonly PublicProductMediaItem[];
  index: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

export function GalleryModal({ open, lang, media, index, onSelectIndex, onClose }: GalleryModalProps) {
  if (!open || media.length === 0) return null;
  const t = getMessages(lang);
  const copy = GALLERY_COPY[lang];
  const safeIdx = Math.max(0, Math.min(index, media.length - 1));
  const current = media[safeIdx];
  if (!current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.title}
      data-testid="product-gallery-modal"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowLeft" && safeIdx > 0) onSelectIndex(safeIdx - 1);
        if (e.key === "ArrowRight" && safeIdx < media.length - 1) onSelectIndex(safeIdx + 1);
      }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-ink/90 p-4 text-paper-raised"
    >
      <div className="flex w-full max-w-[560px] items-center justify-between pt-[env(safe-area-inset-top)]">
        <span data-testid="gallery-counter" className="text-sm font-medium tabular-nums">
          {safeIdx + 1} / {media.length}
        </span>
        <IconButton label={t.nav.close} data-testid="gallery-close" onClick={onClose} className="text-paper-raised">
          ×
        </IconButton>
      </div>

      <div className="flex w-full max-w-[560px] flex-1 items-center justify-center">
        <img
          src={current.url}
          alt={lang === "ru" ? current.alt_ru : current.alt_tj}
          className="aspect-square max-h-[75dvh] w-full rounded-md object-contain"
        />
      </div>

      {media.length > 1 && (
        <div className="flex items-center gap-4 pb-[env(safe-area-inset-bottom)]">
          <IconButton
            label={copy.prev}
            disabled={safeIdx === 0}
            onClick={() => onSelectIndex(safeIdx - 1)}
            className="text-paper-raised"
          >
            ←
          </IconButton>
          <IconButton
            label={copy.next}
            disabled={safeIdx === media.length - 1}
            onClick={() => onSelectIndex(safeIdx + 1)}
            className="text-paper-raised"
          >
            →
          </IconButton>
        </div>
      )}
    </div>
  );
}

// Step 6.3: C02.2 Filter and sort sheet (responsive-and-states.md §2).
// Native bottom sheet on phone/tablet and aligned right-side panel on desktop.
// Sheet X closes ONLY the sheet (S04.02b); never navigates out of search.
import { useEffect, useRef } from "react";
import type { PublicCategory, PublicSearchSort } from "@hsk-ai-shop/shared";
import { getMessages, type Lang } from "../../locales";
import { Button, FilterChip, IconButton, type SearchFilters } from "../../ui";

const FILTER_COPY = {
  tj: {
    title: "Филтр ва тартиб",
    category: "Категория",
    priceLabel: "Нарх, TJS",
    from: "Аз",
    to: "То",
    availability: "Мавҷудият",
    inStock: "Дар фурӯш",
    sort: "Тартиб",
    sortRelevance: "Мувофиқат",
    sortPriceAsc: "Арзонтар",
    sortPriceDesc: "Қиматтар",
    reset: "Пок кардан",
    apply: "Нишон додан",
    invalidRange: "Нархи камтарин набояд аз нархи баландтарин зиёд бошад.",
  },
  ru: {
    title: "Фильтр и сортировка",
    category: "Категория",
    priceLabel: "Цена, TJS",
    from: "От",
    to: "До",
    availability: "Наличие",
    inStock: "В продаже",
    sort: "Сортировка",
    sortRelevance: "Релевантность",
    sortPriceAsc: "Дешевле",
    sortPriceDesc: "Дороже",
    reset: "Сбросить",
    apply: "Показать",
    invalidRange: "Цена «От» не может быть больше цены «До».",
  },
} as const;

export function getFilterCopy(lang: Lang) {
  return FILTER_COPY[lang];
}

export interface FilterSheetProps {
  open: boolean;
  lang: Lang;
  categories: readonly PublicCategory[];
  filters: SearchFilters;
  onChange: (next: SearchFilters) => void;
  onReset: () => void;
  onApply: () => void;
  onClose: () => void;
}

const SORT_OPTIONS: readonly PublicSearchSort[] = ["relevance", "price_asc", "price_desc"];

function sortLabel(lang: Lang, sort: PublicSearchSort): string {
  const c = FILTER_COPY[lang];
  if (sort === "price_asc") return c.sortPriceAsc;
  if (sort === "price_desc") return c.sortPriceDesc;
  return c.sortRelevance;
}

function parsePriceInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || !/^\d{1,7}$/.test(trimmed)) return null;
  return Number.parseInt(trimmed, 10);
}

export function FilterSheet({
  open,
  lang,
  categories,
  filters,
  onChange,
  onReset,
  onApply,
  onClose,
}: FilterSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (open && node && !node.open) node.showModal();
    return () => { if (node?.open) node.close(); };
  }, [open]);
  if (!open) return null;
  const t = getMessages(lang);
  const copy = FILTER_COPY[lang];
  const badRange = filters.minPriceTjs !== null && filters.maxPriceTjs !== null && filters.minPriceTjs > filters.maxPriceTjs;

  return (
    <dialog ref={dialog} aria-labelledby="filter-sheet-title" data-testid="filter-sheet"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="shop-desktop-filter fixed inset-x-0 bottom-0 top-auto m-0 max-h-[min(85dvh,620px)] w-full max-w-none overflow-y-auto rounded-t-[16px] bg-paper-raised text-ink backdrop:bg-ink/40 lg:rounded-[16px]">
      <div data-testid="filter-sheet-backdrop" className="px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3.5 lg:flex lg:min-h-[min(720px,calc(100dvh-92px))] lg:flex-col lg:px-7 lg:pb-7 lg:pt-5">
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-9 rounded-full bg-divider lg:hidden" />
        <div className="flex items-center justify-between gap-2">
          <h2 id="filter-sheet-title" className="text-xl font-bold">
            {copy.title}
          </h2>
          <IconButton label={t.nav.close} data-testid="filter-sheet-close" onClick={onClose}>
            ×
          </IconButton>
        </div>

        <div className="mt-4 flex flex-col gap-5 lg:flex-1 lg:gap-7">
          {/* Category */}
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-semibold text-ink-secondary">{copy.category}</legend>
            <div className="flex flex-wrap gap-2">
              <FilterChip
                label={t.categories.all}
                selected={filters.category === null}
                onClick={() => onChange({ ...filters, category: null })}
              />
              {categories.map((cat) => (
                <FilterChip
                  key={cat.slug}
                  label={lang === "ru" ? cat.label_ru : cat.label_tj}
                  selected={filters.category === cat.slug}
                  onClick={() => onChange({ ...filters, category: cat.slug })}
                />
              ))}
            </div>
          </fieldset>

          {/* Price range (TJS) */}
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-semibold text-ink-secondary">{copy.priceLabel}</legend>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                aria-label={`${copy.priceLabel} · ${copy.from}`}
                placeholder={copy.from}
                value={filters.minPriceTjs ?? ""}
                onChange={(e) => onChange({ ...filters, minPriceTjs: parsePriceInput(e.target.value) })}
                className="min-h-11 rounded-md border border-divider bg-paper-raised px-3 text-sm text-ink placeholder:text-ink-secondary"
              />
              <input
                type="number"
                inputMode="numeric"
                min={0}
                aria-label={`${copy.priceLabel} · ${copy.to}`}
                placeholder={copy.to}
                value={filters.maxPriceTjs ?? ""}
                onChange={(e) => onChange({ ...filters, maxPriceTjs: parsePriceInput(e.target.value) })}
                className="min-h-11 rounded-md border border-divider bg-paper-raised px-3 text-sm text-ink placeholder:text-ink-secondary"
              />
            </div>
          </fieldset>

          {/* Availability */}
          <fieldset data-testid="filter-availability" className="flex flex-col gap-2">
            <legend className="text-xs font-semibold text-ink-secondary">{copy.availability}</legend>
            <div className="flex flex-wrap gap-2">
              <FilterChip
                label={t.categories.all}
                selected={!filters.inStockOnly}
                onClick={() => onChange({ ...filters, inStockOnly: false })}
              />
              <FilterChip
                label={copy.inStock}
                selected={filters.inStockOnly}
                onClick={() => onChange({ ...filters, inStockOnly: true })}
              />
            </div>
          </fieldset>

          {/* Sort */}
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-semibold text-ink-secondary">{copy.sort}</legend>
            <div className="flex flex-wrap gap-2">
              {SORT_OPTIONS.map((option) => (
                <FilterChip
                  key={option}
                  label={sortLabel(lang, option)}
                  selected={filters.sort === option}
                  onClick={() => onChange({ ...filters, sort: option })}
                />
              ))}
            </div>
          </fieldset>
        </div>

        {badRange && <p role="alert" className="mt-2 text-sm text-cinnabar-dark">{copy.invalidRange}</p>}

        {/* Subordinate Reset + single dominant primary Apply */}
        <div className="mt-6 grid grid-cols-2 gap-2">
          <Button variant="secondary" data-testid="filter-reset" onClick={onReset}>
            {copy.reset}
          </Button>
          <Button variant="primary" data-testid="filter-apply" disabled={badRange} onClick={onApply}>
            {copy.apply}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

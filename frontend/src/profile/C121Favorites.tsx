// Step 8.1: C12.1 Favorites screen (PLAN S04.01h).
// Accessible Back, heading, truthful total saved count, All / In stock / From China
// filters, heart toggle without product navigation, truthful out-of-stock retention,
// distinct truly-empty vs filter-empty vs loading/error states, and recommendations slot.
import type { ReactNode } from "react";
import type { Lang } from "../locales";

export type FavoritesFilter = "all" | "in_stock" | "china";

export type FavoriteCardAvailability = "in_stock" | "china_order" | "out_of_stock";

export interface FavoriteCardItem {
  id: string;
  productId: string;
  titleTj: string;
  titleRu: string;
  availability: FavoriteCardAvailability;
  minPriceTjsMinor: number | null;
}

export interface C121FavoritesProps {
  locale: Lang;
  totalCount: number;
  activeFilter: FavoritesFilter;
  items: readonly FavoriteCardItem[];
  status?: "ready" | "loading" | "error";
  recommendationsSlot?: ReactNode;
  onBack?: () => void;
  onChangeFilter?: (filter: FavoritesFilter) => void;
  onRemoveFavorite?: (productId: string) => void;
  onOpenProduct?: (productId: string) => void;
  onRetry?: () => void;
}

const C121_COPY: Record<
  Lang,
  {
    back: string;
    heading: string;
    countLabel: (n: number) => string;
    filterAll: string;
    filterInStock: string;
    filterChina: string;
    inStockBadge: string;
    chinaBadge: string;
    outOfStockBadge: string;
    removeAria: string;
    loading: string;
    error: string;
    retry: string;
    emptyAll: string;
    emptyFiltered: string;
    resetFilter: string;
    recommendationsHeading: string;
    priceFrom: (tjs: string) => string;
  }
> = {
  tj: {
    back: "Бозгашт",
    heading: "Дӯстдоштаҳо",
    countLabel: (n) => `Ҳамагӣ: ${n}`,
    filterAll: "Ҳама",
    filterInStock: "Дар анбор",
    filterChina: "Аз Чин",
    inStockBadge: "Дар анбор",
    chinaBadge: "Аз Чин",
    outOfStockBadge: "Муваққатан нест",
    removeAria: "Аз дӯстдоштаҳо баровардан",
    loading: "Дӯстдоштаҳо бор мешаванд…",
    error: "Боркунии дӯстдоштаҳо анҷом наёфт.",
    retry: "Аз нав кӯшиш кардан",
    emptyAll: "Шумо ҳанӯз ягон молро ба дӯстдоштаҳо илова накардаед.",
    emptyFiltered: "Дар ин филтр молҳои сабтшуда нестанд.",
    resetFilter: "Намоиши ҳама",
    recommendationsHeading: "Тавсияҳои иловагӣ",
    priceFrom: (tjs) => `аз ${tjs} TJS`,
  },
  ru: {
    back: "Назад",
    heading: "Избранное",
    countLabel: (n) => `Всего: ${n}`,
    filterAll: "Все",
    filterInStock: "В наличии",
    filterChina: "Из Китая",
    inStockBadge: "В наличии",
    chinaBadge: "Из Китая",
    outOfStockBadge: "Нет в наличии",
    removeAria: "Убрать из избранного",
    loading: "Загрузка избранного…",
    error: "Не удалось загрузить избранное.",
    retry: "Повторить",
    emptyAll: "Вы ещё не добавили товары в избранное.",
    emptyFiltered: "По выбранному фильтру сохранённых товаров нет.",
    resetFilter: "Показать все",
    recommendationsHeading: "Вам может подойти",
    priceFrom: (tjs) => `от ${tjs} TJS`,
  },
};

function formatTjsMinor(minor: number): string {
  return (minor / 100).toFixed(minor % 100 === 0 ? 0 : 2);
}

export function C121Favorites({
  locale,
  totalCount,
  activeFilter,
  items,
  status = "ready",
  recommendationsSlot,
  onBack,
  onChangeFilter,
  onRemoveFavorite,
  onOpenProduct,
  onRetry,
}: C121FavoritesProps) {
  const t = C121_COPY[locale];
  const filters: readonly { id: FavoritesFilter; label: string }[] = [
    { id: "all", label: t.filterAll },
    { id: "in_stock", label: t.filterInStock },
    { id: "china", label: t.filterChina },
  ];

  const isTrulyEmpty = status === "ready" && totalCount === 0;
  const isFilterEmpty = status === "ready" && totalCount > 0 && items.length === 0;

  return (
    <section
      data-c121-favorites={status}
      data-c121-total-count={String(totalCount)}
      data-c121-filter={activeFilter}
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "14px",
        }}
      >
        <button
          type="button"
          onClick={onBack}
          data-c121-action="back"
          aria-label={t.back}
        >
          {t.back}
        </button>
        <h1>{t.heading}</h1>
        <span
          data-c121-count-label
          style={{ color: "var(--color-ink-secondary)", fontSize: "14px" }}
        >
          {t.countLabel(totalCount)}
        </span>
      </header>

      <div
        role="tablist"
        aria-label={t.heading}
        data-c121-filters="all,in_stock,china"
        style={{ display: "flex", gap: "8px", marginBottom: "16px" }}
      >
        {filters.map((f) => {
          const selected = f.id === activeFilter;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-c121-filter-btn={f.id}
              onClick={() => onChangeFilter?.(f.id)}
              style={{
                background: selected ? "var(--color-ink)" : "var(--color-card-surface)",
                color: selected ? "var(--color-paper-raised)" : "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "999px",
                padding: "6px 12px",
              }}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {status === "loading" ? (
        <p role="status" data-c121-state="loading">
          {t.loading}
        </p>
      ) : null}

      {status === "error" ? (
        <div
          role="alert"
          data-c121-state="error"
          style={{
            background: "var(--color-cinnabar-soft)",
            color: "var(--color-cinnabar-dark)",
            borderRadius: "12px",
            padding: "12px",
          }}
        >
          <p>{t.error}</p>
          <button type="button" onClick={onRetry} data-c121-action="retry">
            {t.retry}
          </button>
        </div>
      ) : null}

      {isTrulyEmpty ? (
        <div
          data-c121-state="empty_all"
          style={{
            background: "var(--color-card-surface)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "16px",
          }}
        >
          <p style={{ color: "var(--color-ink-secondary)" }}>{t.emptyAll}</p>
        </div>
      ) : null}

      {isFilterEmpty ? (
        <div
          data-c121-state="empty_filtered"
          style={{
            background: "var(--color-card-surface)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "16px",
          }}
        >
          <p style={{ color: "var(--color-ink-secondary)" }}>{t.emptyFiltered}</p>
          <button
            type="button"
            onClick={() => onChangeFilter?.("all")}
            data-c121-action="reset_filter"
          >
            {t.resetFilter}
          </button>
        </div>
      ) : null}

      {status === "ready" && items.length > 0 ? (
        <ul
          data-c121-list="true"
          style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "10px" }}
        >
          {items.map((item) => {
            const title = locale === "tj" ? item.titleTj : item.titleRu;
            const badgeText =
              item.availability === "in_stock"
                ? t.inStockBadge
                : item.availability === "china_order"
                  ? t.chinaBadge
                  : t.outOfStockBadge;
            const badgeBg =
              item.availability === "in_stock"
                ? "var(--color-jade-soft)"
                : item.availability === "china_order"
                  ? "var(--color-blue-soft)"
                  : "var(--color-gold-soft)";
            const badgeColor =
              item.availability === "in_stock"
                ? "var(--color-jade-ink)"
                : item.availability === "china_order"
                  ? "var(--color-blue)"
                  : "var(--color-gold-ink)";

            return (
              <li
                key={item.id}
                data-c121-item={item.productId}
                data-c121-availability={item.availability}
                style={{
                  background: "var(--color-paper-raised)",
                  border: "1px solid var(--color-divider)",
                  borderRadius: "12px",
                  padding: "12px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div>
                  <button
                    type="button"
                    onClick={() => onOpenProduct?.(item.productId)}
                    data-c121-action="open_product"
                    style={{
                      background: "transparent",
                      border: "none",
                      padding: 0,
                      color: "var(--color-ink)",
                      fontWeight: 600,
                      textAlign: "left",
                    }}
                  >
                    {title}
                  </button>
                  <div style={{ display: "flex", gap: "8px", marginTop: "6px", alignItems: "center" }}>
                    <span
                      data-c121-badge={item.availability}
                      style={{
                        background: badgeBg,
                        color: badgeColor,
                        borderRadius: "999px",
                        padding: "2px 8px",
                        fontSize: "12px",
                      }}
                    >
                      {badgeText}
                    </span>
                    {item.minPriceTjsMinor !== null ? (
                      <span style={{ color: "var(--color-ink-secondary)", fontSize: "13px" }}>
                        {t.priceFrom(formatTjsMinor(item.minPriceTjsMinor))}
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={t.removeAria}
                  data-c121-action="remove_favorite"
                  onClick={() => onRemoveFavorite?.(item.productId)}
                  style={{
                    background: "var(--color-cinnabar-soft)",
                    color: "var(--color-cinnabar-dark)",
                    border: "1px solid var(--color-divider)",
                    borderRadius: "10px",
                    padding: "6px 10px",
                  }}
                >
                  {t.removeAria}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {recommendationsSlot ? (
        <section
          data-c121-recommendations="true"
          aria-label={t.recommendationsHeading}
          style={{ marginTop: "20px" }}
        >
          <h2>{t.recommendationsHeading}</h2>
          {recommendationsSlot}
        </section>
      ) : null}
    </section>
  );
}

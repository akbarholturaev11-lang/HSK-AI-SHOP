// Step 8.3: C14.4 Authoritative Website Notification Inbox (PLAN S04.01n).
// Shows All / Orders / Offers tabs, Mark all read, actual timestamps, unread
// state synchronized with the Home bell count (independent of Telegram / Web
// Push delivery), safe missing-target recovery, and non-blocking recommendations.
import type { ReactNode } from "react";
import type { Lang } from "../locales";

export type InboxTabFilter = "all" | "orders" | "offers";

export interface InboxViewItem {
  id: string;
  category: "orders" | "offers";
  title: string;
  body: string;
  targetRoute: string;
  unread: boolean;
  createdAt: string;
}

export interface C144InboxProps {
  locale: Lang;
  activeFilter: InboxTabFilter;
  unreadCount: number;
  items: InboxViewItem[];
  recoveryNotice?: string | null;
  recommendationsSlot?: ReactNode;
  onBack?: () => void;
  onChangeFilter?: (filter: InboxTabFilter) => void;
  onMarkAllRead?: () => void;
  onOpenNotification?: (item: InboxViewItem) => void;
}

const C144_COPY: Record<
  Lang,
  {
    back: string;
    heading: string;
    unreadBadgeLabel: string;
    markAllRead: string;
    tabAll: string;
    tabOrders: string;
    tabOffers: string;
    unreadTag: string;
    openAction: string;
    emptyAll: string;
    emptyFiltered: string;
    recommendationsHeading: string;
    recommendationsEmpty: string;
  }
> = {
  tj: {
    back: "Бозгашт",
    heading: "Паёмдон",
    unreadBadgeLabel: "Хонданашуда",
    markAllRead: "Ҳамаро хондашуда кардан",
    tabAll: "Ҳама",
    tabOrders: "Фармоишҳо",
    tabOffers: "Пешниҳодҳо",
    unreadTag: "Нав",
    openAction: "Кушодан",
    emptyAll: "Ҳоло ягон паём нест.",
    emptyFiltered: "Дар ин бахш паём вуҷуд надорад.",
    recommendationsHeading: "Тавсияҳо барои шумо",
    recommendationsEmpty: "Молҳои мувофиқ ба зудӣ инҷо пайдо мешаванд.",
  },
  ru: {
    back: "Назад",
    heading: "Входящие",
    unreadBadgeLabel: "Непрочитанные",
    markAllRead: "Отметить все прочитанными",
    tabAll: "Все",
    tabOrders: "Заказы",
    tabOffers: "Предложения",
    unreadTag: "Новое",
    openAction: "Открыть",
    emptyAll: "Пока нет уведомлений.",
    emptyFiltered: "В этом разделе нет уведомлений.",
    recommendationsHeading: "Рекомендации для вас",
    recommendationsEmpty: "Подходящие товары появятся здесь.",
  },
};

export function C144Inbox({
  locale,
  activeFilter,
  unreadCount,
  items,
  recoveryNotice = null,
  recommendationsSlot,
  onBack,
  onChangeFilter,
  onMarkAllRead,
  onOpenNotification,
}: C144InboxProps) {
  const t = C144_COPY[locale];

  const tabs: Array<{ id: InboxTabFilter; label: string }> = [
    { id: "all", label: t.tabAll },
    { id: "orders", label: t.tabOrders },
    { id: "offers", label: t.tabOffers },
  ];

  const visibleItems =
    activeFilter === "all"
      ? items
      : items.filter((item) => item.category === activeFilter);

  return (
    <section
      data-c144-inbox="true"
      data-c144-filter={activeFilter}
      data-c144-unread-count={String(unreadCount)}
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
          gap: "12px",
          marginBottom: "14px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <button
            type="button"
            data-c144-action="back"
            aria-label={t.back}
            onClick={onBack}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 12px",
            }}
          >
            {t.back}
          </button>
          <h1>{t.heading}</h1>
          <span
            data-c144-bell-badge={String(unreadCount)}
            aria-label={`${t.unreadBadgeLabel}: ${unreadCount}`}
            style={{
              background:
                unreadCount > 0 ? "var(--color-cinnabar-soft)" : "var(--color-card-surface)",
              color:
                unreadCount > 0 ? "var(--color-cinnabar-dark)" : "var(--color-ink-secondary)",
              borderRadius: "999px",
              padding: "3px 10px",
              fontSize: "12px",
              fontWeight: 600,
            }}
          >
            {unreadCount}
          </span>
        </div>

        <button
          type="button"
          data-c144-action="mark-all-read"
          disabled={unreadCount === 0}
          onClick={onMarkAllRead}
          style={{
            background: "var(--color-card-surface)",
            color: "var(--color-ink)",
            border: "1px solid var(--color-divider)",
            borderRadius: "10px",
            padding: "8px 12px",
            fontSize: "13px",
          }}
        >
          {t.markAllRead}
        </button>
      </header>

      <nav
        role="tablist"
        aria-label={t.heading}
        style={{ display: "flex", gap: "8px", marginBottom: "14px" }}
      >
        {tabs.map((tab) => {
          const selected = activeFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-c144-tab={tab.id}
              onClick={() => onChangeFilter?.(tab.id)}
              style={{
                background: selected
                  ? "var(--color-jade-soft)"
                  : "var(--color-card-surface)",
                color: selected ? "var(--color-jade-ink)" : "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "999px",
                padding: "7px 14px",
                fontWeight: selected ? 600 : 400,
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {recoveryNotice ? (
        <div
          role="status"
          data-c144-recovery="true"
          style={{
            background: "var(--color-gold-soft)",
            color: "var(--color-gold-ink)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "10px 14px",
            marginBottom: "14px",
            fontSize: "13px",
          }}
        >
          {recoveryNotice}
        </div>
      ) : null}

      {visibleItems.length === 0 ? (
        <div
          data-c144-empty={activeFilter === "all" ? "all" : "filtered"}
          style={{
            background: "var(--color-paper-raised)",
            color: "var(--color-ink-secondary)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "16px",
            marginBottom: "16px",
          }}
        >
          {activeFilter === "all" ? t.emptyAll : t.emptyFiltered}
        </div>
      ) : (
        <ul
          data-c144-list="true"
          style={{
            listStyle: "none",
            padding: 0,
            margin: "0 0 18px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
          }}
        >
          {visibleItems.map((item) => (
            <li
              key={item.id}
              data-c144-item={item.id}
              data-c144-category={item.category}
              data-c144-unread={item.unread ? "true" : "false"}
              style={{
                background: item.unread
                  ? "var(--color-paper-raised)"
                  : "var(--color-card-surface)",
                border: item.unread
                  ? "1px solid var(--color-blue)"
                  : "1px solid var(--color-divider)",
                borderRadius: "12px",
                padding: "14px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <strong>{item.title}</strong>
                {item.unread ? (
                  <span
                    data-c144-unread-tag="true"
                    style={{
                      background: "var(--color-blue-soft)",
                      color: "var(--color-blue)",
                      borderRadius: "999px",
                      padding: "2px 8px",
                      fontSize: "11px",
                      fontWeight: 600,
                    }}
                  >
                    {t.unreadTag}
                  </span>
                ) : null}
              </div>
              <p style={{ color: "var(--color-ink-secondary)", margin: "6px 0 10px" }}>
                {item.body}
              </p>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <time
                  dateTime={item.createdAt}
                  style={{ color: "var(--color-ink-secondary)", fontSize: "12px" }}
                >
                  {item.createdAt}
                </time>
                <button
                  type="button"
                  data-c144-open={item.id}
                  onClick={() => onOpenNotification?.(item)}
                  style={{
                    background: "var(--color-paper)",
                    color: "var(--color-ink)",
                    border: "1px solid var(--color-divider)",
                    borderRadius: "8px",
                    padding: "6px 12px",
                    fontSize: "13px",
                  }}
                >
                  {t.openAction}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section
        data-c144-recommendations="true"
        aria-label={t.recommendationsHeading}
        style={{
          background: "var(--color-card-surface)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
        }}
      >
        <h2>{t.recommendationsHeading}</h2>
        {recommendationsSlot ?? (
          <p style={{ color: "var(--color-ink-secondary)" }}>{t.recommendationsEmpty}</p>
        )}
      </section>
    </section>
  );
}

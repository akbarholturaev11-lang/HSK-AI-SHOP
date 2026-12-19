// Step 9.7: C15.1-C15.4 Private payment receipt history & status filters
// (PLAN S04.01j, S08.01a).
//
// - Always accessible for existing customer receipts even if Web Push is lost.
// - Supports status filters (all, pending_review, matched, rejected) and
//   distinct buyout labeling where applicable.
// - Strictly TJ first, RU second copy. Zero Uzbek chars. Approved G0-07 tokens.
import type { Lang } from "../locales";

export type C15ReceiptFilter = "all" | "pending_review" | "matched" | "rejected";

export interface C15ReceiptHistoryItem {
  id: string;
  orderId: string;
  orderRef: string;
  evidenceId: string;
  receivingRevision: number;
  claimedAmountTjsMinor: number | null;
  status: "pending_review" | "matched" | "rejected" | "superseded";
  isBuyout?: boolean;
  createdAt: string;
}

export interface C15PaymentHistoryProps {
  locale: Lang;
  activeFilter: C15ReceiptFilter;
  items: C15ReceiptHistoryItem[];
  onSelectFilter?: (filter: C15ReceiptFilter) => void;
  onOpenReceipt?: (receiptId: string) => void;
}

const C15_COPY: Record<
  Lang,
  {
    heading: string;
    filters: Record<C15ReceiptFilter, string>;
    statuses: Record<C15ReceiptHistoryItem["status"], string>;
    buyoutBadge: string;
    empty: string;
    revisionPrefix: string;
  }
> = {
  tj: {
    heading: "Таърихи пардохтҳо ва расидҳо",
    filters: {
      all: "Ҳама",
      pending_review: "Дар баррасӣ",
      matched: "Тасдиқшуда",
      rejected: "Радшуда",
    },
    statuses: {
      pending_review: "Дар баррасӣ",
      matched: "Тасдиқ шуд",
      rejected: "Рад шуд",
      superseded: "Иваз шуд",
    },
    buyoutBadge: "Бозхариди ихтиёрӣ",
    empty: "Дар ин филтр расид ёфт нашуд.",
    revisionPrefix: "Реквизит",
  },
  ru: {
    heading: "История платежей и квитанций",
    filters: {
      all: "Все",
      pending_review: "На проверке",
      matched: "Подтверждено",
      rejected: "Отклонено",
    },
    statuses: {
      pending_review: "На проверке",
      matched: "Подтверждено",
      rejected: "Отклонено",
      superseded: "Заменено",
    },
    buyoutBadge: "Добровольный выкуп",
    empty: "По выбранному фильтру квитанций нет.",
    revisionPrefix: "Реквизиты",
  },
};

function formatTjs(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function C15PaymentHistory({
  locale,
  activeFilter,
  items,
  onSelectFilter,
  onOpenReceipt,
}: C15PaymentHistoryProps) {
  const t = C15_COPY[locale];
  const filtered =
    activeFilter === "all" ? items : items.filter((item) => item.status === activeFilter);

  return (
    <section
      data-c15-payment-history="true"
      data-c15-filter={activeFilter}
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h1>{t.heading}</h1>

      <nav
        role="tablist"
        data-c15-filters="true"
        style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}
      >
        {(["all", "pending_review", "matched", "rejected"] as const).map((filter) => (
          <button
            key={filter}
            type="button"
            role="tab"
            aria-selected={activeFilter === filter}
            data-c15-filter-btn={filter}
            onClick={() => onSelectFilter?.(filter)}
            style={{
              background:
                activeFilter === filter
                  ? "var(--color-cinnabar-dark)"
                  : "var(--color-card-surface)",
              color:
                activeFilter === filter ? "var(--color-paper-raised)" : "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "6px 12px",
              fontWeight: 600,
            }}
          >
            {t.filters[filter]}
          </button>
        ))}
      </nav>

      {filtered.length === 0 ? (
        <p data-c15-empty="true" style={{ color: "var(--color-ink-secondary)" }}>
          {t.empty}
        </p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "10px" }}>
          {filtered.map((item) => (
            <li
              key={item.id}
              data-c15-receipt={item.id}
              data-c15-status={item.status}
              style={{
                background: "var(--color-paper-raised)",
                border: "1px solid var(--color-divider)",
                borderRadius: "12px",
                padding: "12px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                <strong>{item.orderRef}</strong>
                <span>{t.statuses[item.status]}</span>
              </div>
              <div style={{ fontSize: "13px", color: "var(--color-ink-secondary)", marginTop: "4px" }}>
                {item.claimedAmountTjsMinor !== null ? `${formatTjs(item.claimedAmountTjsMinor)} · ` : ""}
                {`${t.revisionPrefix}: r${item.receivingRevision} · ${item.createdAt}`}
              </div>
              {item.isBuyout ? (
                <span
                  data-c15-buyout="true"
                  style={{
                    display: "inline-block",
                    marginTop: "6px",
                    background: "var(--color-jade-soft)",
                    color: "var(--color-jade-ink)",
                    borderRadius: "8px",
                    padding: "2px 8px",
                    fontSize: "12px",
                  }}
                >
                  {t.buyoutBadge}
                </span>
              ) : null}
              {onOpenReceipt ? (
                <button
                  type="button"
                  data-c15-action="open-receipt"
                  onClick={() => onOpenReceipt(item.id)}
                  style={{
                    display: "block",
                    marginTop: "8px",
                    background: "var(--color-card-surface)",
                    color: "var(--color-ink)",
                    border: "1px solid var(--color-divider)",
                    borderRadius: "8px",
                    padding: "4px 10px",
                    fontSize: "12px",
                  }}
                >
                  {item.evidenceId}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

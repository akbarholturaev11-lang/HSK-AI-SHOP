// Step 9.6: C08.1-C08.4 Customer Orders tabs & verified fact projections
// (PLAN S04.01g, S04.04a, S07.01h).
//
// - Preserves Active / Requests / History tabs.
// - Surfaces non-blocking channel repair banner when notification channel is
//   lost, without gating access to existing orders.
// - Partial receipt NEVER displays as completed.
// - Unknown ETA stays explicitly unknown.
// - Pending case outranks routine progress without hiding actual payment facts.
// - Strictly TJ first, RU second copy. Zero Uzbek chars. Approved G0-07 tokens.
import type { Lang } from "../locales";

export type C08Tab = "active" | "requests" | "history";

export interface C08PendingCase {
  caseId: string;
  kind: "return" | "refund" | "dispute" | "support";
  status: "open" | "under_review" | "action_required";
  summary: string;
}

export interface C08OrderSummaryItem {
  orderId: string;
  orderRef: string;
  tab: C08Tab;
  itemTitle: string;
  orderedQty: number;
  receivedQty: number;
  isPartialReceipt: boolean;
  isCompleted: boolean;
  headlinePriority:
    | "pending_case"
    | "partial_receipt"
    | "routine_progress"
    | "completed"
    | "cancelled";
  paymentFact: {
    paymentState: string;
    verifiedPaidTjsMinor: number;
    quotedTotalTjsMinor: number | null;
  };
  procurementState: string;
  logisticsState: string;
  eta: {
    status: "verified" | "unknown";
    isoDate: string | null;
  };
  pendingCase: C08PendingCase | null;
}

export interface C08OrdersScreenProps {
  locale: Lang;
  activeTab: C08Tab;
  channelNeedsRepair: boolean;
  activeOrders: C08OrderSummaryItem[];
  requestOrders: C08OrderSummaryItem[];
  historyOrders: C08OrderSummaryItem[];
  onSelectTab?: (tab: C08Tab) => void;
  onRepairChannel?: () => void;
  onOpenOrder?: (orderId: string) => void;
}

const C08_COPY: Record<
  Lang,
  {
    heading: string;
    tabs: Record<C08Tab, string>;
    channelRepairNote: string;
    channelRepairCta: string;
    emptyTab: string;
    pendingCaseBadge: string;
    partialReceiptBadge: string;
    completedBadge: string;
    inProgressBadge: string;
    paymentLabel: string;
    procurementLabel: string;
    logisticsLabel: string;
    etaLabel: string;
    etaUnknown: string;
    openOrderCta: string;
  }
> = {
  tj: {
    heading: "Фармоишҳо",
    tabs: {
      active: "Фаъол",
      requests: "Дархостҳо",
      history: "Таърих",
    },
    channelRepairNote: "Канали огоҳинома қатъ шудааст. Фармоишҳои мавҷудаи шумо пурра дастрас мемонанд — метавонед каналро барқарор кунед.",
    channelRepairCta: "Барқарор кардани канал",
    emptyTab: "Дар ин бахш ҳоло фармоиш нест.",
    pendingCaseBadge: "Муроҷиати фаъол дар баррасӣ",
    partialReceiptBadge: "Қисман гирифта шуд",
    completedBadge: "Анҷом ёфт",
    inProgressBadge: "Дар ҷараён",
    paymentLabel: "Пардохти тасдиқшуда",
    procurementLabel: "Харид",
    logisticsLabel: "Интиқол",
    etaLabel: "Мӯҳлати тахминӣ (ETA)",
    etaUnknown: "Номаълум",
    openOrderCta: "Кушодан",
  },
  ru: {
    heading: "Заказы",
    tabs: {
      active: "Активные",
      requests: "Запросы",
      history: "История",
    },
    channelRepairNote: "Канал уведомлений отключён. Ваши текущие заказы остаются полностью доступны — вы можете восстановить канал.",
    channelRepairCta: "Восстановить канал",
    emptyTab: "В этом разделе пока нет заказов.",
    pendingCaseBadge: "Открытое обращение (приоритет)",
    partialReceiptBadge: "Получено частично",
    completedBadge: "Завершён",
    inProgressBadge: "В работе",
    paymentLabel: "Подтверждённая оплата",
    procurementLabel: "Закупка",
    logisticsLabel: "Доставка",
    etaLabel: "Ориентировочный срок (ETA)",
    etaUnknown: "Неизвестно",
    openOrderCta: "Открыть",
  },
};

function formatTjs(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function C08OrderCard({
  locale,
  order,
  onOpenOrder,
}: {
  locale: Lang;
  order: C08OrderSummaryItem;
  onOpenOrder?: (orderId: string) => void;
}) {
  const t = C08_COPY[locale];

  return (
    <article
      data-c08-order-card={order.orderId}
      data-c08-priority={order.headlinePriority}
      data-c08-completed={order.isCompleted ? "true" : "false"}
      style={{
        background: "var(--color-paper-raised)",
        border: "1px solid var(--color-divider)",
        borderRadius: "14px",
        padding: "14px",
        marginBottom: "12px",
      }}
    >
      {/* Pending case outranks routine progress */}
      {order.pendingCase ? (
        <div
          data-c08-pending-case="true"
          data-c08-case-id={order.pendingCase.caseId}
          style={{
            background: "var(--color-gold-soft)",
            color: "var(--color-gold-ink)",
            borderRadius: "8px",
            padding: "8px 10px",
            marginBottom: "10px",
            fontSize: "13px",
          }}
        >
          <strong>{t.pendingCaseBadge}</strong>: {order.pendingCase.summary}
        </div>
      ) : null}

      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: "12px", color: "var(--color-ink-secondary)" }}>
            {order.orderRef}
          </div>
          <div style={{ fontWeight: 600 }}>{order.itemTitle}</div>
        </div>

        {order.isPartialReceipt ? (
          <span
            data-c08-partial-receipt="true"
            style={{
              background: "var(--color-gold-soft)",
              color: "var(--color-gold-ink)",
              borderRadius: "8px",
              padding: "4px 8px",
              fontSize: "12px",
              fontWeight: 600,
            }}
          >
            {`${t.partialReceiptBadge} (${order.receivedQty}/${order.orderedQty})`}
          </span>
        ) : order.isCompleted ? (
          <span
            data-c08-completed-badge="true"
            style={{
              background: "var(--color-jade-soft)",
              color: "var(--color-jade-ink)",
              borderRadius: "8px",
              padding: "4px 8px",
              fontSize: "12px",
              fontWeight: 600,
            }}
          >
            {t.completedBadge}
          </span>
        ) : (
          <span
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink-secondary)",
              borderRadius: "8px",
              padding: "4px 8px",
              fontSize: "12px",
            }}
          >
            {t.inProgressBadge}
          </span>
        )}
      </div>

      {/* Independent verified facts — actual payment is ALWAYS visible even with a pending case */}
      <div
        style={{
          display: "grid",
          gap: "4px",
          marginTop: "10px",
          fontSize: "13px",
          color: "var(--color-ink-secondary)",
        }}
      >
        <div data-c08-payment-fact="true">
          {`${t.paymentLabel}: ${order.paymentFact.paymentState} (${formatTjs(order.paymentFact.verifiedPaidTjsMinor)})`}
        </div>
        <div data-c08-procurement-fact="true">
          {`${t.procurementLabel}: ${order.procurementState}`}
        </div>
        <div data-c08-logistics-fact="true">
          {`${t.logisticsLabel}: ${order.logisticsState}`}
        </div>
        <div data-c08-eta={order.eta.status}>
          {`${t.etaLabel}: ${order.eta.status === "verified" && order.eta.isoDate ? order.eta.isoDate : t.etaUnknown}`}
        </div>
      </div>

      {onOpenOrder ? (
        <button
          type="button"
          data-c08-action="open-order"
          onClick={() => onOpenOrder(order.orderId)}
          style={{
            marginTop: "10px",
            background: "var(--color-card-surface)",
            color: "var(--color-ink)",
            border: "1px solid var(--color-divider)",
            borderRadius: "10px",
            padding: "8px 12px",
            fontWeight: 600,
          }}
        >
          {t.openOrderCta}
        </button>
      ) : null}
    </article>
  );
}

export function C08OrdersScreen({
  locale,
  activeTab,
  channelNeedsRepair,
  activeOrders,
  requestOrders,
  historyOrders,
  onSelectTab,
  onRepairChannel,
  onOpenOrder,
}: C08OrdersScreenProps) {
  const t = C08_COPY[locale];

  const visibleOrders =
    activeTab === "active"
      ? activeOrders
      : activeTab === "requests"
        ? requestOrders
        : historyOrders;

  return (
    <section
      data-c08-orders-screen="true"
      data-c08-active-tab={activeTab}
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

      {/* Non-blocking channel repair banner — existing orders remain visible below */}
      {channelNeedsRepair ? (
        <div
          data-c08-channel-repair="true"
          style={{
            background: "var(--color-gold-soft)",
            color: "var(--color-gold-ink)",
            borderRadius: "12px",
            padding: "12px",
            marginBottom: "14px",
            fontSize: "13px",
          }}
        >
          <p style={{ margin: "0 0 8px" }}>{t.channelRepairNote}</p>
          <button
            type="button"
            data-c08-action="repair-channel"
            onClick={onRepairChannel}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "6px 12px",
              fontWeight: 600,
            }}
          >
            {t.channelRepairCta}
          </button>
        </div>
      ) : null}

      <nav
        role="tablist"
        data-c08-tabs="true"
        style={{ display: "flex", gap: "8px", marginBottom: "16px" }}
      >
        {(["active", "requests", "history"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            data-c08-tab={tab}
            onClick={() => onSelectTab?.(tab)}
            style={{
              background:
                activeTab === tab ? "var(--color-cinnabar-dark)" : "var(--color-card-surface)",
              color:
                activeTab === tab ? "var(--color-paper-raised)" : "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 14px",
              fontWeight: 600,
            }}
          >
            {t.tabs[tab]}
          </button>
        ))}
      </nav>

      {visibleOrders.length === 0 ? (
        <p data-c08-empty="true" style={{ color: "var(--color-ink-secondary)" }}>
          {t.emptyTab}
        </p>
      ) : (
        <div data-c08-order-list="true">
          {visibleOrders.map((order) => (
            <C08OrderCard
              key={order.orderId}
              locale={locale}
              order={order}
              {...(onOpenOrder ? { onOpenOrder } : {})}
            />
          ))}
        </div>
      )}
    </section>
  );
}

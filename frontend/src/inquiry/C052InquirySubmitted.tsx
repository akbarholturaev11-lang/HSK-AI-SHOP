// Step 9.2: C05.2 Custom inquiry confirmation / Requests handoff
// (PLAN S04.01e). Shows the submitted inquiry reference and routes cleanly
// to the Requests tab without inventing a price or asking for address/payment.
import type { Lang } from "../locales";

export interface C052InquirySubmittedProps {
  locale: Lang;
  orderRef: string;
  description: string;
  quantity: number;
  requestsRoute?: string;
  notificationsConfigured?: boolean;
  onOpenRequests?: (route: string) => void;
  onNewInquiry?: () => void;
}

const C052_COPY: Record<
  Lang,
  {
    heading: string;
    body: string;
    refLabel: string;
    qtyLabel: string;
    openRequestsCta: string;
    newInquiryCta: string;
  }
> = {
  tj: {
    heading: "Дархости шумо қабул шуд",
    body: "Мо молро дар Чин месанҷем. Ҳамин ки нарх ва муҳлат омода шаванд, дар бахши «Дархостҳо» ва канали огоҳии шумо хабар медиҳем.",
    refLabel: "Рақами дархост",
    qtyLabel: "Миқдор",
    openRequestsCta: "Гузаштан ба «Дархостҳо»",
    newInquiryCta: "Дархости нав фиристодан",
  },
  ru: {
    heading: "Ваш запрос принят",
    body: "Мы проверим товар в Китае. Как только цена и сроки будут готовы, мы уведомим вас в разделе «Запросы» и в подключённом канале.",
    refLabel: "Номер запроса",
    qtyLabel: "Количество",
    openRequestsCta: "Перейти в «Запросы»",
    newInquiryCta: "Отправить новый запрос",
  },
};

export function C052InquirySubmitted({
  locale,
  orderRef,
  description,
  quantity,
  requestsRoute = "/orders?tab=requests",
  notificationsConfigured = true,
  onOpenRequests,
  onNewInquiry,
}: C052InquirySubmittedProps) {
  const t = C052_COPY[locale];

  return (
    <section
      data-c052-inquiry-submitted="true"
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
      <p style={{ color: "var(--color-ink-secondary)", marginBottom: "14px" }}>
        {notificationsConfigured ? t.body : locale === "ru"
          ? "Запрос сохранён. Его статус доступен в разделе «Запросы»."
          : "Дархост сабт шуд. Ҳолати он дар бахши «Дархостҳо» дастрас аст."}
      </p>

      <div
        data-c052-summary="true"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "16px",
        }}
      >
        <div style={{ fontSize: "13px", color: "var(--color-ink-secondary)" }}>
          {t.refLabel}: <strong data-c052-order-ref="true">{orderRef}</strong>
        </div>
        <div data-c052-description="true" style={{ fontWeight: 600, marginTop: "6px" }}>
          {description}
        </div>
        <div style={{ fontSize: "13px", color: "var(--color-ink-secondary)", marginTop: "4px" }}>
          {t.qtyLabel}: <span data-c052-quantity="true">{quantity}</span>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <button
          type="button"
          data-c052-action="open-requests"
          onClick={() => onOpenRequests?.(requestsRoute)}
          style={{
            minHeight: "48px",
            background: "var(--color-cinnabar-dark)",
            color: "var(--color-paper-raised)",
            border: "none",
            borderRadius: "12px",
            fontWeight: 600,
          }}
        >
          {t.openRequestsCta}
        </button>
        {onNewInquiry ? (
          <button
            type="button"
            data-c052-action="new-inquiry"
            onClick={onNewInquiry}
            style={{
              minHeight: "44px",
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
            }}
          >
            {t.newInquiryCta}
          </button>
        ) : null}
      </div>
    </section>
  );
}

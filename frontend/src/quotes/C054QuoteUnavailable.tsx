// Step 9.5: C05.4 Custom quote unavailable state — not_found, unsupported,
// or expired offer (PLAN S04.01e). No fake price, no payable action.
// Strictly TJ first, RU second copy. Zero Uzbek chars. Approved G0-07 tokens.
import type { Lang } from "../locales";

export type QuoteUnavailableReason = "not_found" | "unsupported" | "expired";

export interface C054QuoteUnavailableProps {
  locale: Lang;
  reason: QuoteUnavailableReason;
  orderRef?: string;
  itemLabel?: string;
  onOpenRequests?: () => void;
  onStartNewInquiry?: () => void;
  onSupport?: () => void;
}

const C054_COPY: Record<
  Lang,
  {
    titles: Record<QuoteUnavailableReason, string>;
    descriptions: Record<QuoteUnavailableReason, string>;
    openRequestsCta: string;
    newInquiryCta: string;
  }
> = {
  tj: {
    titles: {
      not_found: "Мол дар таъминкунандагон ёфт нашуд",
      unsupported: "Ин дархост ҳоло дастгирӣ намешавад",
      expired: "Мӯҳлати ин пешниҳод ба охир расидааст",
    },
    descriptions: {
      not_found: "Мо ин молро дар манбаъҳои тасдиқшуда пайдо карда натавонистем. Метавонед дархости навро бо тафсилот ё акси дақиқтар фиристед.",
      unsupported: "Ин навъи мол ё шарти интиқол барои фармоиши тавассути мағоза мувофиқ нест.",
      expired: "Мӯҳлати эътибори ин пешниҳод гузашт. Барои гирифтани шартҳои нав дархости нав ирсол кунед ё ба бахши «Дархостҳо» баргардед.",
    },
    openRequestsCta: "Ба бахши «Дархостҳо»",
    newInquiryCta: "Дархости нав",
  },
  ru: {
    titles: {
      not_found: "Товар не найден у поставщиков",
      unsupported: "Этот запрос сейчас не поддерживается",
      expired: "Срок действия предложения истёк",
    },
    descriptions: {
      not_found: "Мы не нашли этот товар у проверенных поставщиков. Вы можете отправить новый запрос с более точным описанием или фото.",
      unsupported: "Этот товар или маршрут доставки не подходит для оформления через магазин.",
      expired: "Срок действия этого предложения завершился. Вы можете оформить новый запрос или вернуться в раздел «Запросы».",
    },
    openRequestsCta: "Перейти в «Запросы»",
    newInquiryCta: "Новый запрос",
  },
};

export function quoteUnavailableTitle(locale: Lang, reason: QuoteUnavailableReason): string {
  return C054_COPY[locale].titles[reason];
}

export function C054QuoteUnavailable({
  locale,
  reason,
  orderRef,
  itemLabel,
  onOpenRequests,
  onStartNewInquiry,
  onSupport,
}: C054QuoteUnavailableProps) {
  const t = C054_COPY[locale];
  const title = quoteUnavailableTitle(locale, reason);

  return (
    <section
      data-c054-unavailable={reason}
      aria-label={title}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h1>{title}</h1>
      {orderRef ? (
        <p style={{ fontSize: "13px", color: "var(--color-ink-secondary)" }}>{orderRef}</p>
      ) : null}
      {itemLabel ? <p style={{ fontWeight: 600 }}>{itemLabel}</p> : null}
      <p style={{ color: "var(--color-ink-secondary)", marginBottom: "16px" }}>
        {reason === "expired" && !onStartNewInquiry
          ? locale === "ru" ? "Срок предложения истёк, но запрос сохранён. Посмотрите его в «Запросах» или обратитесь в поддержку."
            : "Мӯҳлати пешниҳод гузашт, аммо дархост нигоҳ дошта шуд. Онро дар бахши «Дархостҳо» бинед ё ба дастгирӣ муроҷиат кунед."
          : t.descriptions[reason]}
      </p>

      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
        <button
          type="button"
          data-c054-action="open-requests"
          onClick={onOpenRequests}
          style={{
            background: "var(--color-card-surface)",
            color: "var(--color-ink)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "10px 16px",
            fontWeight: 600,
          }}
        >
          {t.openRequestsCta}
        </button>
        {onSupport && <button type="button" onClick={onSupport}>{locale === "ru" ? "Поддержка" : "Дастгирӣ"}</button>}
        {onStartNewInquiry && <button
          type="button"
          data-c054-action="new-inquiry"
          onClick={onStartNewInquiry}
          style={{
            background: "var(--color-cinnabar-dark)",
            color: "var(--color-paper-raised)",
            border: "none",
            borderRadius: "12px",
            padding: "10px 16px",
            fontWeight: 600,
          }}
        >
          {t.newInquiryCta}
        </button>}
      </div>
    </section>
  );
}

// Step 8.4: C15.5 Support screen (PLAN S04.01k).
// Public localized FAQ (accessible to guests), primary Telegram contact /
// single bot workflow, web case fallback for authenticated customers without
// Telegram or when chat fails, no separate live chat, and recommendations
// strictly below FAQ (never rendered during an active case action).
import type { ReactNode } from "react";
import type { Lang } from "../locales";

export interface SupportFaqEntry {
  id: string;
  question: string;
  answer: string;
}

export interface SupportCaseSummary {
  id: string;
  subject: string;
  orderRef?: string | null;
  status: "open" | "in_progress" | "resolved";
  createdAt: string;
}

export interface C155SupportProps {
  locale: Lang;
  isAuthenticated: boolean;
  telegramChatUnavailable?: boolean;
  inCaseAction?: boolean;
  telegramBotUrl: string;
  faq: SupportFaqEntry[];
  cases?: SupportCaseSummary[];
  recommendationsSlot?: ReactNode;
  onBack?: () => void;
  onOpenWebCaseForm?: () => void;
  onSignInForPrivateSupport?: () => void;
}

const C155_COPY: Record<
  Lang,
  {
    back: string;
    heading: string;
    subtitle: string;
    telegramHeading: string;
    telegramBody: string;
    telegramCta: string;
    telegramUnavailableNote: string;
    webSupportHeading: string;
    webSupportBody: string;
    webSupportCta: string;
    guestPrivateHint: string;
    signInCta: string;
    myCasesHeading: string;
    faqHeading: string;
    recommendationsHeading: string;
    recommendationsEmpty: string;
    statusOpen: string;
    statusInProgress: string;
    statusResolved: string;
  }
> = {
  tj: {
    back: "Бозгашт",
    heading: "Дастгирӣ",
    subtitle: "Саволҳои маъмул барои ҳама кушодаанд. Барои масъалаҳои фармоиш аз боти расмӣ ё муроҷиати сайт истифода баред.",
    telegramHeading: "Тамос тавассути Telegram",
    telegramBody: "Ягона боти расмии мағоза барои пайгирӣ ва муроҷиат оид ба фармоишҳо.",
    telegramCta: "Кушодани боти дастгирӣ дар Telegram",
    telegramUnavailableNote: "Агар Telegram дастнорас бошад, шумо метавонед муроҷиатро мустақиман дар сайт сабт кунед.",
    webSupportHeading: "Муроҷиат тавассути сайт",
    webSupportBody: "Бе Telegram низ метавонед оид ба фармоиши худ муроҷиати расмӣ кушоед.",
    webSupportCta: "Кушодани муроҷиат дар сайт",
    guestPrivateHint: "Барои муроҷиат оид ба фармоиши шахсӣ ба ҳисоби HSK AI ворид шавед.",
    signInCta: "Ворид шудан бо HSK AI",
    myCasesHeading: "Муроҷиатҳои ман",
    faqHeading: "Саволҳои маъмул (FAQ)",
    recommendationsHeading: "Тавсияҳо барои шумо",
    recommendationsEmpty: "Молҳои тавсияшуда ба зудӣ инҷо пайдо мешаванд.",
    statusOpen: "Кушода",
    statusInProgress: "Дар баррасӣ",
    statusResolved: "Ҳал шуд",
  },
  ru: {
    back: "Назад",
    heading: "Поддержка",
    subtitle: "Частые вопросы доступны всем. По вопросам заказа используйте официальный бот или обращение на сайте.",
    telegramHeading: "Связь через Telegram",
    telegramBody: "Единый официальный бот магазина для обращений и сопровождения заказов.",
    telegramCta: "Открыть бот поддержки в Telegram",
    telegramUnavailableNote: "Если Telegram недоступен, вы можете открыть обращение прямо на сайте.",
    webSupportHeading: "Обращение через сайт",
    webSupportBody: "Даже без Telegram вы можете создать и отслеживать обращение по своему заказу прямо на сайте.",
    webSupportCta: "Открыть обращение на сайте",
    guestPrivateHint: "Для обращения по личному заказу войдите в аккаунт HSK AI.",
    signInCta: "Войти через HSK AI",
    myCasesHeading: "Мои обращения",
    faqHeading: "Частые вопросы (FAQ)",
    recommendationsHeading: "Рекомендации для вас",
    recommendationsEmpty: "Рекомендуемые товары появятся здесь.",
    statusOpen: "Открыто",
    statusInProgress: "В работе",
    statusResolved: "Решено",
  },
};

export function C155Support({
  locale,
  isAuthenticated,
  telegramChatUnavailable = false,
  inCaseAction = false,
  telegramBotUrl,
  faq,
  cases = [],
  recommendationsSlot,
  onBack,
  onOpenWebCaseForm,
  onSignInForPrivateSupport,
}: C155SupportProps) {
  const t = C155_COPY[locale];

  const statusLabel = (status: SupportCaseSummary["status"]) =>
    status === "resolved"
      ? t.statusResolved
      : status === "in_progress"
        ? t.statusInProgress
        : t.statusOpen;

  return (
    <section
      data-c155-support={isAuthenticated ? "authenticated" : "guest"}
      data-c155-in-case-action={inCaseAction ? "true" : "false"}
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
          gap: "12px",
          marginBottom: "10px",
        }}
      >
        <button
          type="button"
          data-c155-action="back"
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
      </header>
      <p style={{ color: "var(--color-ink-secondary)", marginBottom: "16px" }}>
        {t.subtitle}
      </p>

      {/* Primary Telegram bot contact */}
      <div
        data-c155-telegram-bot="true"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "14px",
        }}
      >
        <h2>{t.telegramHeading}</h2>
        <p style={{ color: "var(--color-ink-secondary)" }}>{t.telegramBody}</p>
        <a
          href={telegramBotUrl}
          rel="noopener noreferrer"
          data-c155-link="telegram-bot"
          style={{
            display: "inline-block",
            background: "var(--color-blue-soft)",
            color: "var(--color-blue)",
            border: "1px solid var(--color-divider)",
            borderRadius: "10px",
            padding: "8px 14px",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          {t.telegramCta}
        </a>
        {telegramChatUnavailable ? (
          <p
            data-c155-telegram-fallback-note="true"
            style={{
              background: "var(--color-gold-soft)",
              color: "var(--color-gold-ink)",
              borderRadius: "8px",
              padding: "8px 10px",
              fontSize: "13px",
              marginTop: "10px",
              marginBottom: 0,
            }}
          >
            {t.telegramUnavailableNote}
          </p>
        ) : null}
      </div>

      {/* Web support fallback & owner-scoped cases */}
      <div
        data-c155-web-fallback="true"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "16px",
        }}
      >
        <h2>{t.webSupportHeading}</h2>
        {isAuthenticated ? (
          <>
            <p style={{ color: "var(--color-ink-secondary)" }}>{t.webSupportBody}</p>
            <button
              type="button"
              data-c155-action="open-web-case"
              onClick={onOpenWebCaseForm}
              style={{
                background: "var(--color-jade-soft)",
                color: "var(--color-jade-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
                padding: "9px 14px",
                fontWeight: 600,
              }}
            >
              {t.webSupportCta}
            </button>

            {cases.length > 0 ? (
              <div data-c155-cases="true" style={{ marginTop: "14px" }}>
                <h3>{t.myCasesHeading}</h3>
                <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
                  {cases.map((c) => (
                    <li
                      key={c.id}
                      data-c155-case={c.id}
                      style={{
                        background: "var(--color-card-surface)",
                        border: "1px solid var(--color-divider)",
                        borderRadius: "10px",
                        padding: "10px 12px",
                        marginBottom: "8px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                        <strong>{c.subject}</strong>
                        <span style={{ color: "var(--color-jade-ink)", fontSize: "12px" }}>
                          {statusLabel(c.status)}
                        </span>
                      </div>
                      {c.orderRef ? (
                        <div style={{ color: "var(--color-ink-secondary)", fontSize: "12px" }}>
                          {c.orderRef}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p style={{ color: "var(--color-ink-secondary)" }}>{t.guestPrivateHint}</p>
            <button
              type="button"
              data-c155-action="signin-private-support"
              onClick={onSignInForPrivateSupport}
              style={{
                background: "var(--color-cinnabar-dark)",
                color: "var(--color-paper-raised)",
                border: "none",
                borderRadius: "10px",
                padding: "9px 14px",
                fontWeight: 600,
              }}
            >
              {t.signInCta}
            </button>
          </>
        )}
      </div>

      {/* Public FAQ (always visible to guests and authenticated users) */}
      <div
        data-c155-faq="true"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: inCaseAction ? "0" : "16px",
        }}
      >
        <h2>{t.faqHeading}</h2>
        <dl style={{ margin: "10px 0 0" }}>
          {faq.map((entry) => (
            <div
              key={entry.id}
              data-c155-faq-item={entry.id}
              style={{
                borderTop: "1px solid var(--color-divider)",
                paddingTop: "10px",
                marginTop: "10px",
              }}
            >
              <dt style={{ fontWeight: 600 }}>{entry.question}</dt>
              <dd style={{ color: "var(--color-ink-secondary)", margin: "4px 0 0" }}>
                {entry.answer}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Recommendations strictly below FAQ, and NEVER shown during a case action */}
      {!inCaseAction ? (
        <section
          data-c155-recommendations="true"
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
      ) : null}
    </section>
  );
}

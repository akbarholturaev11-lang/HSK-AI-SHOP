// Step 7.8: C11.2 shared HSK AI account entry sheet (PLAN §3A, ID-01/02/07).
// Strictly TJ first, RU second copy. Uses only approved G0-07 palette tokens.
import type { Lang } from "../../locales";
import {
  areRequiredDocsChecked,
  buildSafeInstagramExternalUrl,
  type C11EntryState,
  type C11Provider,
} from "./state";

const C11_COPY: Record<
  Lang,
  {
    titleFull: string;
    titleDocsOnly: string;
    titleInstagram: string;
    subtitleFirstUse: string;
    subtitleDocsOnly: string;
    subtitleInstagram: string;
    termsLabel: string;
    termsLink: string;
    privacyLabel: string;
    privacyLink: string;
    googleBtn: string;
    telegramBtn: string;
    continueBtn: string;
    openInBrowserBtn: string;
    backBtn: string;
    returnHint: string;
    missingDocsHint: string;
  }
> = {
  tj: {
    titleFull: "Ворид шудан бо HSK AI",
    titleDocsOnly: "Тасдиқи шартҳои SHOP",
    titleInstagram: "Дар браузер кушоед",
    subtitleFirstUse: "Агар аккаунт надошта бошед, он ҳангоми идома додан кушода мешавад.",
    subtitleDocsOnly: "Аккаунти HSK AI-и шумо шинохта шуд. Барои идома танҳо ҳуҷҷатҳои зеринро тасдиқ кунед.",
    subtitleInstagram: "Барои ворид шудан бо Google саҳифаро дар Safari ё Chrome кушоед. Танҳо интихоби маҳсулот нигоҳ дошта мешавад.",
    termsLabel: "Шартҳои истифодаро қабул мекунам.",
    termsLink: "Шартҳои истифода",
    privacyLabel: "Бо сиёсати махфият шинос шудам.",
    privacyLink: "Сиёсати махфият",
    googleBtn: "Бо Google",
    telegramBtn: "Бо Telegram",
    continueBtn: "Идома додан",
    openInBrowserBtn: "Дар браузер кушодан",
    backBtn: "Бозгашт",
    returnHint: "Ба саҳифаи харид баргардед.",
    missingDocsHint: "Барои идома ҳар ду банди шартҳоро белги кунед.",
  },
  ru: {
    titleFull: "Вход через HSK AI",
    titleDocsOnly: "Подтвердите условия SHOP",
    titleInstagram: "Откройте в браузере",
    subtitleFirstUse: "Если аккаунта ещё нет, он создастся автоматически при продолжении.",
    subtitleDocsOnly: "Ваш аккаунт HSK AI уже подтверждён. Для продолжения примите недостающие документы.",
    subtitleInstagram: "Для входа через Google откройте страницу в Safari или Chrome. Передаётся только выбранный товар.",
    termsLabel: "Принимаю условия использования.",
    termsLink: "Условия использования",
    privacyLabel: "С политикой конфиденциальности ознакомлен(а).",
    privacyLink: "Политика конфиденциальности",
    googleBtn: "Через Google",
    telegramBtn: "Через Telegram",
    continueBtn: "Продолжить",
    openInBrowserBtn: "Открыть в браузере",
    backBtn: "Назад",
    returnHint: "Вернитесь на страницу покупки.",
    missingDocsHint: "Чтобы продолжить, отметьте оба обязательных пункта.",
  },
};

export interface C11EntrySheetProps {
  locale: Lang;
  state: C11EntryState;
  shopOrigin: string;
  termsHref?: string;
  privacyHref?: string;
  onToggleTerms?: (checked: boolean) => void;
  onTogglePrivacy?: (checked: boolean) => void;
  onSelectProvider?: (provider: C11Provider) => void;
  onConfirmDocsOnly?: () => void;
  onBack?: () => void;
}

export function C11EntrySheet({
  locale,
  state,
  shopOrigin,
  termsHref = "/legal/terms",
  privacyHref = "/legal/privacy",
  onToggleTerms,
  onTogglePrivacy,
  onSelectProvider,
  onConfirmDocsOnly,
  onBack,
}: C11EntrySheetProps) {
  if (state.mode === "resume_ready") {
    return null;
  }

  const t = C11_COPY[locale];
  const docsReady = areRequiredDocsChecked(state);

  if (state.mode === "instagram_open_in_browser") {
    const safeUrl = buildSafeInstagramExternalUrl(shopOrigin, state.publicSelection);
    return (
      <section
        data-c11-sheet="instagram_open_in_browser"
        aria-label={t.titleInstagram}
        style={{
          background: "var(--color-paper)",
          color: "var(--color-ink)",
          border: "1px solid var(--color-border)",
          borderRadius: "16px",
          padding: "20px",
        }}
      >
        <h2>{t.titleInstagram}</h2>
        <p>{t.subtitleInstagram}</p>
        <p>{t.returnHint}</p>
        <div>
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-c11-action="open_in_browser"
          >
            {t.openInBrowserBtn}
          </a>
          {onBack ? (
            <button type="button" onClick={onBack} data-c11-action="back">
              {t.backBtn}
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  const isDocsOnly = state.mode === "docs_only_known_owner";

  return (
    <section
      data-c11-sheet={state.mode}
      aria-label={isDocsOnly ? t.titleDocsOnly : t.titleFull}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-border)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h2>{isDocsOnly ? t.titleDocsOnly : t.titleFull}</h2>
      <p>{isDocsOnly ? t.subtitleDocsOnly : t.subtitleFirstUse}</p>

      <div>
        {state.docs.missingTerms ? (
          <label>
            <input
              type="checkbox"
              name="c11_terms"
              checked={state.termsChecked}
              onChange={(e) => onToggleTerms?.(e.target.checked)}
            />
            <span>{t.termsLabel}</span>{" "}
            <a href={`${termsHref}?v=${encodeURIComponent(state.docs.termsVersion)}`}>
              {t.termsLink}
            </a>
          </label>
        ) : null}

        {state.docs.missingPrivacy ? (
          <label>
            <input
              type="checkbox"
              name="c11_privacy"
              checked={state.privacyChecked}
              onChange={(e) => onTogglePrivacy?.(e.target.checked)}
            />
            <span>{t.privacyLabel}</span>{" "}
            <a href={`${privacyHref}?v=${encodeURIComponent(state.docs.privacyVersion)}`}>
              {t.privacyLink}
            </a>
          </label>
        ) : null}
      </div>

      {state.blockedReason === "acknowledgements_required" ? (
        <p role="alert">{t.missingDocsHint}</p>
      ) : null}

      {isDocsOnly ? (
        <div>
          <button
            type="button"
            disabled={!docsReady}
            onClick={onConfirmDocsOnly}
            data-c11-action="confirm_docs"
          >
            {t.continueBtn}
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            disabled={!docsReady && !state.isInstagramWebView}
            onClick={() => onSelectProvider?.("google")}
            data-c11-provider="google"
          >
            {t.googleBtn}
          </button>
          <button
            type="button"
            disabled={!docsReady}
            onClick={() => onSelectProvider?.("telegram")}
            data-c11-provider="telegram"
          >
            {t.telegramBtn}
          </button>
        </div>
      )}

      {onBack ? (
        <button type="button" onClick={onBack} data-c11-action="back">
          {t.backBtn}
        </button>
      ) : null}
    </section>
  );
}

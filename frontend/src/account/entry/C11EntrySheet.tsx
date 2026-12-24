// Step 7.8: C11.2 shared HSK AI account entry sheet (PLAN §3A, ID-01/02/07).
// Strictly TJ first, RU second copy. Uses only approved G0-07 palette tokens.
import type { MouseEvent } from "react";
import type { Lang } from "../../locales";
import { Button } from "../../ui";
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
    titleFull: "Ворид шудан ба HSK AI",
    titleDocsOnly: "Тасдиқи шартҳои SHOP",
    titleInstagram: "Дар браузер кушоед",
    subtitleFirstUse: "Агар ҳисоб надошта бошед, онро месозем.",
    subtitleDocsOnly: "Ҳисоби HSK AI-и шумо шинохта шуд. Барои идома танҳо ҳуҷҷатҳои зеринро тасдиқ кунед.",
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
    titleFull: "Войти в HSK AI",
    titleDocsOnly: "Подтвердите условия SHOP",
    titleInstagram: "Откройте в браузере",
    subtitleFirstUse: "Если аккаунта нет, мы его создадим.",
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
  /** Reads a document in place, so the choices made here are kept. */
  onOpenDocument?: (document: C11Document) => void;
  /** A request is running: nothing can be changed or sent twice. */
  busy?: boolean;
}

export type C11Document = "terms" | "privacy";
const frame = "rounded-lg border border-divider bg-paper p-5 text-left text-ink";
const link = "ml-8 inline-flex min-h-11 items-center text-sm text-cinnabar-dark underline underline-offset-2";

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
  onOpenDocument,
  busy = false,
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
        className={frame}
      >
        <h2 className="text-xl font-semibold">{t.titleInstagram}</h2>
        <p className="mt-2 text-sm leading-5 text-ink-secondary">{t.subtitleInstagram}</p>
        <p className="mt-2 text-sm leading-5 text-ink-secondary">{t.returnHint}</p>
        <div className="mt-5 grid gap-3">
          <a
            className="flex min-h-12 items-center justify-center rounded-md bg-cinnabar-dark px-5 text-sm font-medium text-paper-raised"
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-c11-action="open_in_browser"
          >
            {t.openInBrowserBtn}
          </a>
          {onBack ? (
            <Button onClick={onBack} data-c11-action="back">{t.backBtn}</Button>
          ) : null}
        </div>
      </section>
    );
  }

  const isDocsOnly = state.mode === "docs_only_known_owner";
  const openDocument = (document: C11Document) => onOpenDocument && ((event: MouseEvent) => {
    event.preventDefault();
    onOpenDocument(document);
  });

  return (
    <section
      data-c11-sheet={state.mode}
      aria-label={isDocsOnly ? t.titleDocsOnly : t.titleFull}
      className={frame}
    >
      <h2 className="text-xl font-semibold">{isDocsOnly ? t.titleDocsOnly : t.titleFull}</h2>
      <p className="mt-2 text-sm leading-5 text-ink-secondary">{isDocsOnly ? t.subtitleDocsOnly : t.subtitleFirstUse}</p>

      <div className="mt-4 grid gap-1">
        {state.docs.missingTerms ? (
          <div>
            <label className="flex min-h-11 items-center gap-3 text-[15px] leading-6">
              <input
                type="checkbox"
                name="c11_terms"
                className="size-5 shrink-0 accent-cinnabar-dark"
                checked={state.termsChecked}
                disabled={busy}
                onChange={(e) => onToggleTerms?.(e.target.checked)}
              />
              <span>{t.termsLabel}</span>
            </label>
            <a
              className={link}
              href={`${termsHref}?v=${encodeURIComponent(state.docs.termsVersion)}`}
              onClick={openDocument("terms")}
            >
              {t.termsLink}
            </a>
          </div>
        ) : null}

        {state.docs.missingPrivacy ? (
          <div>
            <label className="flex min-h-11 items-center gap-3 text-[15px] leading-6">
              <input
                type="checkbox"
                name="c11_privacy"
                className="size-5 shrink-0 accent-cinnabar-dark"
                checked={state.privacyChecked}
                disabled={busy}
                onChange={(e) => onTogglePrivacy?.(e.target.checked)}
              />
              <span>{t.privacyLabel}</span>
            </label>
            <a
              className={link}
              href={`${privacyHref}?v=${encodeURIComponent(state.docs.privacyVersion)}`}
              onClick={openDocument("privacy")}
            >
              {t.privacyLink}
            </a>
          </div>
        ) : null}
      </div>

      {state.blockedReason === "acknowledgements_required" ? (
        <p role="alert" className="mt-2 text-sm text-cinnabar-dark">{t.missingDocsHint}</p>
      ) : null}

      {isDocsOnly ? (
        <div className="mt-4 grid">
          <Button
            variant="primary"
            pending={busy}
            disabled={!docsReady}
            onClick={onConfirmDocsOnly}
            data-c11-action="confirm_docs"
          >
            {t.continueBtn}
          </Button>
        </div>
      ) : (
        <div className="mt-4 grid gap-3">
          <Button
            variant="primary"
            pending={busy && state.selectedProvider === "google"}
            disabled={busy || (!docsReady && !state.isInstagramWebView)}
            onClick={() => onSelectProvider?.("google")}
            data-c11-provider="google"
          >
            {t.googleBtn}
          </Button>
          <Button
            variant="primary"
            pending={busy && state.selectedProvider === "telegram"}
            disabled={busy || !docsReady}
            onClick={() => onSelectProvider?.("telegram")}
            data-c11-provider="telegram"
          >
            {t.telegramBtn}
          </Button>
        </div>
      )}

      {onBack ? (
        <button type="button" onClick={onBack} disabled={busy} data-c11-action="back"
          className="mt-3 min-h-11 w-full text-sm font-medium text-cinnabar-dark">
          {t.backBtn}
        </button>
      ) : null}
    </section>
  );
}

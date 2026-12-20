// Step 7.12: B01.3 private Shop bot pairing UI component.
// Strictly TJ first, RU second copy. Uses only approved G0-07 palette tokens.
import type { Lang } from "../../locales";
import {
  buildBotPairDeepLink,
  isValidPairReturnCode,
  type BotPairState,
  type BotPairUiError,
} from "./state";

const PAIR_COPY: Record<
  Lang,
  {
    title: string;
    subtitle: string;
    loginBoundaryNote: string;
    startBtn: string;
    openBotBtn: string;
    codeLabel: string;
    codePlaceholder: string;
    confirmCodeBtn: string;
    confirmedTitle: string;
    confirmedBody: string;
    retryBtn: string;
    backBtn: string;
    errors: Record<BotPairUiError, string>;
  }
> = {
  tj: {
    title: "Пайвасти чати шахсии боти SHOP",
    subtitle: "Барои гирифтани огоҳиномаҳои фармоиш боти SHOP-ро кушоед ва розигиро тасдиқ кунед.",
    loginBoundaryNote: "Ин пайваст танҳо барои огоҳиномаҳои фармоиш аст ва усули нави воридшавиро илова намекунад.",
    startBtn: "Пайваст кардани Telegram",
    openBotBtn: "Кушодани боти SHOP",
    codeLabel: "Коди якдафъаина аз боти SHOP",
    codePlaceholder: "BPC-XXXX-XXXX",
    confirmCodeBtn: "Тасдиқ кардани код",
    confirmedTitle: "Чати Telegram пайваст шуд",
    confirmedBody: "Огоҳиномаҳои фармоиш ба ин чати шахсӣ меоянд. Усули воридшавӣ тағйир наёфт.",
    retryBtn: "Аз нав кӯшиш кардан",
    backBtn: "Бозгашт",
    errors: {
      plain_start_rejected: "Танҳо /start кофӣ нест. Пайвастро аз ҳамин саҳифа бо истиноди махсус оғоз кунед.",
      signin_code_not_allowed: "Коди воридшавӣ барои огоҳиномаҳо кор намекунад. Коди алоҳидаи пайвастро истифода баред.",
      chat_occupied: "Ин чат аллакай ба аккаунти дигар пайваст аст.",
      challenge_replayed: "Ин истинод ё код аллакай истифода шудааст. Коди нав гиред.",
      owner_mismatch: "Ин пайваст ба аккаунти дигари SHOP тааллуқ дорад.",
      explicit_consent_required: "Дар боти SHOP розигиро барои гирифтани огоҳиномаҳо тасдиқ кунед.",
      invalid_return_code: "Коди пайваст нодуруст аст. Формати BPC-XXXX-XXXX-ро санҷед.",
      invalid_or_expired_challenge: "Мӯҳлати пайваст гузашт. Аз нав оғоз кунед.",
      revision_conflict: "Танзимоти канал нав шуд. Саҳифаро нав карда, аз нав кӯшиш кунед.",
      unknown_error: "Пайвасти чат муваффақ нашуд. Аз нав кӯшиш кунед.",
    },
  },
  ru: {
    title: "Подключение личного чата бота SHOP",
    subtitle: "Откройте бота SHOP и подтвердите согласие на получение уведомлений о заказах.",
    loginBoundaryNote: "Подключение используется только для уведомлений о заказах и не добавляет новый способ входа.",
    startBtn: "Подключить Telegram",
    openBotBtn: "Открыть бота SHOP",
    codeLabel: "Одноразовый код из бота SHOP",
    codePlaceholder: "BPC-XXXX-XXXX",
    confirmCodeBtn: "Подтвердить код",
    confirmedTitle: "Чат Telegram подключён",
    confirmedBody: "Уведомления о заказах будут приходить в этот личный чат. Способ входа не изменён.",
    retryBtn: "Повторить",
    backBtn: "Назад",
    errors: {
      plain_start_rejected: "Обычный /start не подходит. Запустите подключение по ссылке с этой страницы.",
      signin_code_not_allowed: "Код для входа нельзя использовать для доставки уведомлений. Нужен отдельный код подключения.",
      chat_occupied: "Этот чат уже привязан к другому аккаунту.",
      challenge_replayed: "Эта ссылка или код уже использованы. Запросите новый код.",
      owner_mismatch: "Этот код относится к другому аккаунту SHOP.",
      explicit_consent_required: "Подтвердите согласие на уведомления в личном чате бота SHOP.",
      invalid_return_code: "Неверный код подключения. Проверьте формат BPC-XXXX-XXXX.",
      invalid_or_expired_challenge: "Срок действия ссылки истёк. Начните подключение заново.",
      revision_conflict: "Настройки канала обновились. Повторите попытку.",
      unknown_error: "Не удалось подключить чат. Попробуйте снова.",
    },
  },
};

export interface BotPairPanelProps {
  locale: Lang;
  state: BotPairState;
  onStartPair?: () => void;
  onChangeReturnCode?: (value: string) => void;
  onSubmitReturnCode?: () => void;
  onRetry?: () => void;
  onCheckPair?: () => void;
  busy?: boolean;
  onBack?: () => void;
}

export function BotPairPanel({
  locale,
  state,
  onStartPair,
  onChangeReturnCode,
  onSubmitReturnCode,
  onRetry,
  onCheckPair,
  busy,
  onBack,
}: BotPairPanelProps) {
  const t = PAIR_COPY[locale];
  const deepLink = buildBotPairDeepLink(state.botHandle, state.startPayload);
  const canSubmitCode =
    state.step === "awaiting_return_code" &&
    state.errorCode !== "signin_code_not_allowed" &&
    isValidPairReturnCode(state.returnCodeInput);

  return (
    <section
      data-b013-pair={state.step}
      data-b013-mode={state.mode}
      aria-label={t.title}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-border)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h2>{state.step === "confirmed" ? t.confirmedTitle : t.title}</h2>
      <p>{state.step === "confirmed" ? t.confirmedBody : t.subtitle}</p>
      <p data-b013-note="no_login_added">{t.loginBoundaryNote}</p>

      {state.errorCode ? (
        <p role="alert" data-b013-error={state.errorCode}>
          {t.errors[state.errorCode]}
        </p>
      ) : null}

      {state.step === "idle" ? (
        <button type="button" onClick={onStartPair} disabled={busy} data-b013-action="start">
          {t.startBtn}
        </button>
      ) : null}

      {state.step === "awaiting_bot" || state.step === "awaiting_return_code" ? (
        <div>
          {deepLink ? (
            <a href={deepLink} target="_blank" rel="noreferrer" data-b013-action="open_bot">
              {t.openBotBtn}
            </a>
          ) : null}

          {state.step === "awaiting_bot" && onCheckPair ? (
            <button type="button" disabled={busy} onClick={onCheckPair} className="block min-h-11 text-cinnabar-dark">
              {locale === "ru" ? "Проверить подключение" : "Пайвастро санҷед"}
            </button>
          ) : null}

          {state.step === "awaiting_return_code" ? (
            <div data-b013-code-form="google_only">
              <label>
                <span>{t.codeLabel}</span>
                <input
                  type="text"
                  name="b013_pair_code"
                  value={state.returnCodeInput}
                  placeholder={t.codePlaceholder}
                  onChange={(e) => onChangeReturnCode?.(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={!canSubmitCode || busy}
                onClick={onSubmitReturnCode}
                data-b013-action="confirm_code"
              >
                {t.confirmCodeBtn}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {state.step === "error" ? (
        <button type="button" onClick={onRetry} data-b013-action="retry">
          {t.retryBtn}
        </button>
      ) : null}

      {onBack ? (
        <button type="button" onClick={onBack} data-b013-action="back">
          {t.backBtn}
        </button>
      ) : null}
    </section>
  );
}

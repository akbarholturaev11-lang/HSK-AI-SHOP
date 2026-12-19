// Step 7.15: C14.5 channel selector UI component (PLAN §3A, S05.03a, S04.01m).
// Strictly TJ first, RU second copy. Zero Uzbek chars. Approved G0-07 palette tokens only.
import type { Lang } from "../../locales";
import {
  evaluateSubmissionGate,
  type ChannelSelectorState,
  type NotificationRoute,
} from "./state";

const C145_COPY: Record<
  Lang,
  {
    title: string;
    subtitle: string;
    routePushTitle: string;
    routePushDesc: string;
    routePushBtn: string;
    routeTelegramTitle: string;
    routeTelegramDesc: string;
    routeTelegramBtn: string;
    activeBadge: string;
    activePushLabel: string;
    activeTelegramLabel: string;
    verifyingLabel: string;
    deniedAlert: string;
    timeoutAlert: string;
    failedAlert: string;
    revokedAlert: string;
    retryBtn: string;
    switchToTelegramBtn: string;
    switchToPushBtn: string;
    replaceBtn: string;
    revokeBtn: string;
    resumeDraftBtn: string;
    backBtn: string;
    draftPreservedNote: string;
    promoOffNote: string;
    inboxIndependentNote: string;
  }
> = {
  tj: {
    title: "Интихоби канали огоҳиномаҳо",
    subtitle: "Барои фиристодани дархост ё фармоиши нав яке аз ду канали тасдиқшударо интихоб кунед.",
    routePushTitle: "Огоҳиномаҳои браузер (Web Push)",
    routePushDesc: "Огоҳиномаҳо мустақиман дар ин дастгоҳ меоянд. Пас аз тасдиқ ба дархост бармегардед.",
    routePushBtn: "Фаъол кардани Web Push",
    routeTelegramTitle: "Боти Telegram-и SHOP",
    routeTelegramDesc: "Огоҳиномаҳои фармоиш ва тасдиқи нарх дар чати шахсии боти SHOP меоянд.",
    routeTelegramBtn: "Пайваст кардани боти Telegram",
    activeBadge: "Канали фаъол",
    activePushLabel: "Web Push дар ин дастгоҳ тасдиқ шудааст.",
    activeTelegramLabel: "Чати шахсии боти Telegram тасдиқ шудааст.",
    verifyingLabel: "Тасдиқи канал идома дорад…",
    deniedAlert: "Рухсати огоҳинома дар браузер рад шуд. Дархости шумо нигоҳ дошта шуд — метавонед аз нав кӯшиш кунед ё боти Telegram-ро интихоб намоед.",
    timeoutAlert: "Вақти тасдиқи канал ба охир расид. Дархости шумо нигоҳ дошта шуд — аз нав кӯшиш кунед ё канали дигарро интихоб намоед.",
    failedAlert: "Тасдиқи канал анҷом наёфт. Дархости шумо нигоҳ дошта шуд — аз нав кӯшиш кунед.",
    revokedAlert: "Канали огоҳинома бекор карда шуд. Фармоишҳои мавҷуда ва Inbox дастрас мемонанд, аммо барои фармоиши нав тасдиқи канал лозим аст.",
    retryBtn: "Аз нав кӯшиш кардан",
    switchToTelegramBtn: "Интихоби боти Telegram",
    switchToPushBtn: "Интихоби Web Push",
    replaceBtn: "Иваз кардани канал",
    revokeBtn: "Бекор кардани канал",
    resumeDraftBtn: "Идома додан ба дархост",
    backBtn: "Бозгашт",
    draftPreservedNote: "Маълумоти пуркардаи шумо ҳангоми бозгашт ё хато гум намешавад.",
    promoOffNote: "Огоҳиномаҳои таблиғотӣ бо пешфарз хомӯшанд ва танҳо бо розигии алоҳида фаъол мешаванд.",
    inboxIndependentNote: "Қуттии огоҳиномаҳои сомона (Inbox) ҳамеша новобаста кор мекунад.",
  },
  ru: {
    title: "Выбор канала уведомлений",
    subtitle: "Для отправки нового запроса или заказа подтвердите один из двух каналов уведомлений.",
    routePushTitle: "Уведомления браузера (Web Push)",
    routePushDesc: "Уведомления приходят прямо на это устройство. После подтверждения вы вернётесь к черновику.",
    routePushBtn: "Включить Web Push",
    routeTelegramTitle: "Бот Telegram SHOP",
    routeTelegramDesc: "Уведомления о заказах и предложениях приходят в личный чат бота SHOP.",
    routeTelegramBtn: "Подключить бота Telegram",
    activeBadge: "Активный канал",
    activePushLabel: "Web Push на этом устройстве подтверждён.",
    activeTelegramLabel: "Личный чат бота Telegram подтверждён.",
    verifyingLabel: "Идёт подтверждение канала…",
    deniedAlert: "Разрешение на уведомления браузера отклонено. Черновик сохранён — повторите попытку или выберите бота Telegram.",
    timeoutAlert: "Время подтверждения канала истекло. Черновик сохранён — повторите попытку или выберите другой канал.",
    failedAlert: "Не удалось подтвердить канал. Черновик сохранён — попробуйте снова.",
    revokedAlert: "Канал уведомлений отключён. Текущие заказы и Inbox остаются доступны, но для нового заказа нужно подтвердить канал.",
    retryBtn: "Повторить",
    switchToTelegramBtn: "Выбрать бота Telegram",
    switchToPushBtn: "Выбрать Web Push",
    replaceBtn: "Заменить канал",
    revokeBtn: "Отключить канал",
    resumeDraftBtn: "Вернуться к черновику",
    backBtn: "Назад",
    draftPreservedNote: "Ваш черновик сохраняется при возврате или ошибке.",
    promoOffNote: "Рекламные уведомления по умолчанию выключены и требуют отдельного согласия.",
    inboxIndependentNote: "Раздел уведомлений на сайте (Inbox) всегда работает независимо.",
  },
};

export interface C145ChannelSelectorProps {
  locale: Lang;
  state: ChannelSelectorState;
  onSelectRoute?: (route: NotificationRoute) => void;
  onRetry?: (route: NotificationRoute) => void;
  onReplace?: (nextRoute: NotificationRoute) => void;
  onRevoke?: () => void;
  onResumeDraft?: () => void;
  onBack?: () => void;
}

export function C145ChannelSelector({
  locale,
  state,
  onSelectRoute,
  onRetry,
  onReplace,
  onRevoke,
  onResumeDraft,
  onBack,
}: C145ChannelSelectorProps) {
  const t = C145_COPY[locale];
  const gate = evaluateSubmissionGate(state);

  const alertMessage =
    state.pendingStatus === "denied" || state.lastErrorReason === "permission_denied"
      ? t.deniedAlert
      : state.pendingStatus === "timed_out" || state.lastErrorReason === "verification_timeout"
        ? t.timeoutAlert
        : state.pendingStatus === "failed" || state.lastErrorReason === "verification_failed"
          ? t.failedAlert
          : state.activeStatus === "revoked" || state.lastErrorReason === "channel_revoked"
            ? t.revokedAlert
            : null;

  const failedRoute: NotificationRoute | null =
    state.pendingStatus === "denied" ||
    state.pendingStatus === "timed_out" ||
    state.pendingStatus === "failed"
      ? state.pendingChannel
      : null;

  const alternateRoute: NotificationRoute =
    state.activeChannel === "web_push" ? "telegram_bot" : "web_push";

  return (
    <section
      data-c145-channel={state.activeStatus}
      data-c145-active-route={state.activeChannel ?? "none"}
      data-c145-submission-allowed={gate.allowed ? "true" : "false"}
      data-c145-promo-consent={state.promotionalConsent ? "on" : "off"}
      data-c145-inbox-available={state.inboxAvailable ? "true" : "false"}
      aria-label={t.title}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h2>{t.title}</h2>
      <p style={{ color: "var(--color-ink-secondary)" }}>{t.subtitle}</p>

      {state.pendingStatus === "verifying" ? (
        <p role="status" data-c145-verifying={state.pendingChannel ?? ""}>
          {t.verifyingLabel}
        </p>
      ) : null}

      {alertMessage ? (
        <div
          role="alert"
          data-c145-alert={state.lastErrorReason ?? state.pendingStatus}
          style={{
            background: "var(--color-cinnabar-soft)",
            color: "var(--color-cinnabar-dark)",
            borderRadius: "12px",
            padding: "12px",
          }}
        >
          <p>{alertMessage}</p>
          {failedRoute ? (
            <div>
              <button
                type="button"
                onClick={() => onRetry?.(failedRoute)}
                data-c145-action="retry"
              >
                {t.retryBtn}
              </button>
              <button
                type="button"
                onClick={() =>
                  onSelectRoute?.(failedRoute === "web_push" ? "telegram_bot" : "web_push")
                }
                data-c145-action="switch_alternative"
              >
                {failedRoute === "web_push" ? t.switchToTelegramBtn : t.switchToPushBtn}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {gate.allowed && state.activeChannel ? (
        <div
          data-c145-active-card={state.activeChannel}
          style={{
            background: "var(--color-jade-soft)",
            color: "var(--color-jade-ink)",
            borderRadius: "12px",
            padding: "12px",
          }}
        >
          <strong>{t.activeBadge}</strong>
          <p>
            {state.activeChannel === "web_push" ? t.activePushLabel : t.activeTelegramLabel}
          </p>
          <div>
            {state.preservedDraft ? (
              <button
                type="button"
                onClick={onResumeDraft}
                data-c145-action="resume_draft"
              >
                {t.resumeDraftBtn}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onReplace?.(alternateRoute)}
              data-c145-action="replace"
            >
              {t.replaceBtn}
            </button>
            <button
              type="button"
              onClick={onRevoke}
              data-c145-action="revoke"
            >
              {t.revokeBtn}
            </button>
          </div>
        </div>
      ) : (
        <div data-c145-route-options="both">
          <div
            data-c145-route="web_push"
            style={{
              background: "var(--color-card-surface)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "12px",
            }}
          >
            <h3>{t.routePushTitle}</h3>
            <p>{t.routePushDesc}</p>
            <button
              type="button"
              disabled={state.pendingStatus === "verifying"}
              onClick={() => onSelectRoute?.("web_push")}
              data-c145-action="select_web_push"
            >
              {t.routePushBtn}
            </button>
          </div>

          <div
            data-c145-route="telegram_bot"
            style={{
              background: "var(--color-card-surface)",
              border: "1px solid var(--color-divider)",
              borderRadius: "12px",
              padding: "12px",
            }}
          >
            <h3>{t.routeTelegramTitle}</h3>
            <p>{t.routeTelegramDesc}</p>
            <button
              type="button"
              disabled={state.pendingStatus === "verifying"}
              onClick={() => onSelectRoute?.("telegram_bot")}
              data-c145-action="select_telegram_bot"
            >
              {t.routeTelegramBtn}
            </button>
          </div>
        </div>
      )}

      {state.preservedDraft ? (
        <p data-c145-note="draft_preserved" style={{ color: "var(--color-ink-secondary)" }}>
          {t.draftPreservedNote}
        </p>
      ) : null}

      <p data-c145-note="promo_off" style={{ color: "var(--color-ink-secondary)" }}>
        {t.promoOffNote}
      </p>
      <p data-c145-note="inbox_independent" style={{ color: "var(--color-ink-secondary)" }}>
        {t.inboxIndependentNote}
      </p>

      {onBack ? (
        <button type="button" onClick={onBack} data-c145-action="back">
          {t.backBtn}
        </button>
      ) : null}
    </section>
  );
}

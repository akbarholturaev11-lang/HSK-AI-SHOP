// Step 8.2: C14.1 Settings screen (PLAN S04.01m).
// Compact grouped rows: Account (routing to existing C14.5 channel selector &
// C14.6 install controls; login methods stay with HSK AI), General (TJ/RU
// selector + separate order & promotional notification controls with promo
// default OFF), Information (Privacy, Terms, About), and distinct Session &
// Deletion controls (Sign out, Sign out everywhere, Delete Shop account).
// Exclusions: light mode only (no dark-mode toggle), no recommendations, no
// separate personalization toggle.
import type { Lang } from "../locales";

export type DeliveryChannelSummary =
  | "none"
  | "telegram_bot_chat"
  | "web_push";

export interface SettingsPreferencesState {
  locale: Lang;
  orderNotificationsEnabled: boolean;
  promotionalNotificationsEnabled: boolean;
}

export interface C141SettingsProps {
  locale: Lang;
  account: {
    displayName: string;
    verified: boolean;
    contactSummary?: string | null;
    deliveryChannel: DeliveryChannelSummary;
    installSupported?: boolean;
  };
  preferences: SettingsPreferencesState;
  deletionPending?: boolean;
  onBack?: () => void;
  onOpenChannelSelector?: () => void;
  onOpenInstallGuide?: () => void;
  onManageHskAiAccount?: () => void;
  onChangeLocale?: (nextLocale: Lang) => void;
  onToggleOrderNotifications?: (enabled: boolean) => void;
  onTogglePromotionalNotifications?: (enabled: boolean) => void;
  onOpenPrivacyPolicy?: () => void;
  onOpenTermsOfUse?: () => void;
  onOpenAboutStore?: () => void;
  onSignOutLocal?: () => void;
  onSignOutEverywhere?: () => void;
  onOpenDeleteAccount?: () => void;
}

const C141_COPY: Record<
  Lang,
  {
    back: string;
    heading: string;
    sectionAccount: string;
    verifiedStatus: string;
    unverifiedStatus: string;
    loginMethodsNote: string;
    manageHskAi: string;
    deliveryChannelLabel: string;
    channelNone: string;
    channelTelegram: string;
    channelWebPush: string;
    configureChannel: string;
    installGuideAction: string;
    sectionGeneral: string;
    languageLabel: string;
    langTj: string;
    langRu: string;
    orderNotifLabel: string;
    orderNotifHint: string;
    promoNotifLabel: string;
    promoNotifHint: string;
    stateOn: string;
    stateOff: string;
    sectionInfo: string;
    privacyPolicy: string;
    termsOfUse: string;
    aboutStore: string;
    sectionSession: string;
    signOutLocal: string;
    signOutLocalHint: string;
    signOutEverywhere: string;
    signOutEverywhereHint: string;
    deleteShopAccount: string;
    deletePendingStatus: string;
  }
> = {
  tj: {
    back: "Бозгашт",
    heading: "Танзимот",
    sectionAccount: "Ҳисоб",
    verifiedStatus: "Ҳисоби тасдиқшудаи HSK AI",
    unverifiedStatus: "Ҳисоби HSK AI",
    loginMethodsNote: "Идоракунии усулҳои вуруд дар ҳисоби асосии HSK AI анҷом мешавад.",
    manageHskAi: "Идоракунии вуруд дар HSK AI",
    deliveryChannelLabel: "Канали огоҳиномаҳо",
    channelNone: "Танҳо паёмдони сайт (Inbox)",
    channelTelegram: "Telegram-бот (фаъол)",
    channelWebPush: "Web Push (фаъол)",
    configureChannel: "Интихоби канал",
    installGuideAction: "Насби барнома (PWA)",
    sectionGeneral: "Умумӣ",
    languageLabel: "Забони интерфейс",
    langTj: "Тоҷикӣ",
    langRu: "Русӣ",
    orderNotifLabel: "Огоҳиномаҳои фармоиш",
    orderNotifHint: "Ҳолати расмии фармоиш ҳамеша дар паёмдони сайт (Inbox) нигоҳ дошта мешавад.",
    promoNotifLabel: "Огоҳиномаҳои таблиғотӣ",
    promoNotifHint: "Бо нобаёнӣ хомӯш аст; танҳо бо розигии шумо фаъол мешавад.",
    stateOn: "Фаъол",
    stateOff: "Хомӯш",
    sectionInfo: "Маълумот",
    privacyPolicy: "Сиёсати махфият",
    termsOfUse: "Шартҳои истифода",
    aboutStore: "Дар бораи мағоза",
    sectionSession: "Сессия ва ҳазфи ҳисоб",
    signOutLocal: "Баромадан",
    signOutLocalHint: "Танҳо сессияи ин мағозаро мебандад ва фармоишҳоро нест намекунад.",
    signOutEverywhere: "Баромадан аз ҳамаи дастгоҳҳо",
    signOutEverywhereHint: "Тавассути HSK AI ҳамаи сессияҳои фаъолро дар ҳамаи дастгоҳҳо мебандад.",
    deleteShopAccount: "Ҳазфи ҳисоби мағоза",
    deletePendingStatus: "Дархости ҳазф дар ҳоли иҷро аст",
  },
  ru: {
    back: "Назад",
    heading: "Настройки",
    sectionAccount: "Аккаунт",
    verifiedStatus: "Подтверждённый аккаунт HSK AI",
    unverifiedStatus: "Аккаунт HSK AI",
    loginMethodsNote: "Управление способами входа остаётся в основном аккаунте HSK AI.",
    manageHskAi: "Управление входом в HSK AI",
    deliveryChannelLabel: "Канал уведомлений",
    channelNone: "Только раздел «Входящие» на сайте",
    channelTelegram: "Telegram-бот (подключён)",
    channelWebPush: "Web Push (подключён)",
    configureChannel: "Настроить канал",
    installGuideAction: "Установка приложения (PWA)",
    sectionGeneral: "Общие",
    languageLabel: "Язык интерфейса",
    langTj: "Тоҷикӣ",
    langRu: "Русский",
    orderNotifLabel: "Уведомления о заказах",
    orderNotifHint: "Официальный статус заказа всегда доступен в разделе «Входящие» на сайте.",
    promoNotifLabel: "Рекламные уведомления",
    promoNotifHint: "Выключены по умолчанию; включаются только по вашему явному согласию.",
    stateOn: "Вкл",
    stateOff: "Выкл",
    sectionInfo: "Информация",
    privacyPolicy: "Политика конфиденциальности",
    termsOfUse: "Условия использования",
    aboutStore: "О магазине",
    sectionSession: "Сессия и удаление аккаунта",
    signOutLocal: "Выйти",
    signOutLocalHint: "Завершает только текущую сессию магазина и не удаляет заказы.",
    signOutEverywhere: "Выйти на всех устройствах",
    signOutEverywhereHint: "Завершает все активные сессии через HSK AI на всех устройствах.",
    deleteShopAccount: "Удалить аккаунт магазина",
    deletePendingStatus: "Запрос на удаление обрабатывается",
  },
};

export function C141Settings({
  locale,
  account,
  preferences,
  deletionPending = false,
  onBack,
  onOpenChannelSelector,
  onOpenInstallGuide,
  onManageHskAiAccount,
  onChangeLocale,
  onToggleOrderNotifications,
  onTogglePromotionalNotifications,
  onOpenPrivacyPolicy,
  onOpenTermsOfUse,
  onOpenAboutStore,
  onSignOutLocal,
  onSignOutEverywhere,
  onOpenDeleteAccount,
}: C141SettingsProps) {
  const t = C141_COPY[locale];

  const channelLabel =
    account.deliveryChannel === "telegram_bot_chat"
      ? t.channelTelegram
      : account.deliveryChannel === "web_push"
        ? t.channelWebPush
        : t.channelNone;

  return (
    <section
      data-c141-settings="true"
      data-light-mode-only="true"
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
          marginBottom: "18px",
        }}
      >
        <button
          type="button"
          data-c141-action="back"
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

      {/* Group 1: Account */}
      <div
        data-c141-group="account"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "14px",
        }}
      >
        <h2>{t.sectionAccount}</h2>
        <div style={{ marginTop: "8px" }}>
          <strong data-c141-display-name>{account.displayName}</strong>
          <div
            data-c141-verified={account.verified ? "true" : "false"}
            style={{ color: "var(--color-jade-ink)", fontSize: "13px" }}
          >
            {account.verified ? t.verifiedStatus : t.unverifiedStatus}
          </div>
          {account.contactSummary ? (
            <div style={{ color: "var(--color-ink-secondary)", fontSize: "13px" }}>
              {account.contactSummary}
            </div>
          ) : null}
          <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", marginTop: "6px" }}>
            {t.loginMethodsNote}
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "10px" }}>
          <button
            type="button"
            data-c141-route="hsk-ai-login-methods"
            onClick={onManageHskAiAccount}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 12px",
            }}
          >
            {t.manageHskAi}
          </button>

          <button
            type="button"
            data-c141-route="c145-channel-selector"
            onClick={onOpenChannelSelector}
            style={{
              background: "var(--color-blue-soft)",
              color: "var(--color-blue)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 12px",
            }}
          >
            {t.configureChannel}: {channelLabel}
          </button>

          {account.installSupported !== false ? (
            <button
              type="button"
              data-c141-route="c146-install-guide"
              onClick={onOpenInstallGuide}
              style={{
                background: "var(--color-card-surface)",
                color: "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
                padding: "8px 12px",
              }}
            >
              {t.installGuideAction}
            </button>
          ) : null}
        </div>
      </div>

      {/* Group 2: General */}
      <div
        data-c141-group="general"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "14px",
        }}
      >
        <h2>{t.sectionGeneral}</h2>

        <div style={{ marginTop: "10px" }}>
          <div style={{ fontWeight: 600, marginBottom: "6px" }}>{t.languageLabel}</div>
          <div style={{ display: "flex", gap: "8px" }} role="group" aria-label={t.languageLabel}>
            <button
              type="button"
              data-c141-locale="tj"
              aria-pressed={preferences.locale === "tj"}
              disabled={deletionPending}
              onClick={() => onChangeLocale?.("tj")}
              style={{
                background:
                  preferences.locale === "tj"
                    ? "var(--color-jade-soft)"
                    : "var(--color-card-surface)",
                color:
                  preferences.locale === "tj"
                    ? "var(--color-jade-ink)"
                    : "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
                padding: "8px 12px",
              }}
            >
              {t.langTj}
            </button>
            <button
              type="button"
              data-c141-locale="ru"
              aria-pressed={preferences.locale === "ru"}
              disabled={deletionPending}
              onClick={() => onChangeLocale?.("ru")}
              style={{
                background:
                  preferences.locale === "ru"
                    ? "var(--color-jade-soft)"
                    : "var(--color-card-surface)",
                color:
                  preferences.locale === "ru"
                    ? "var(--color-jade-ink)"
                    : "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "10px",
                padding: "8px 12px",
              }}
            >
              {t.langRu}
            </button>
          </div>
        </div>

        <div style={{ marginTop: "12px", borderTop: "1px solid var(--color-divider)", paddingTop: "10px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
            <div>
              <strong>{t.orderNotifLabel}</strong>
              <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", margin: "4px 0 0" }}>
                {t.orderNotifHint}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              data-c141-toggle="order-notifications"
              aria-checked={preferences.orderNotificationsEnabled}
              disabled={deletionPending}
              onClick={() =>
                onToggleOrderNotifications?.(!preferences.orderNotificationsEnabled)
              }
              style={{
                background: preferences.orderNotificationsEnabled
                  ? "var(--color-jade-soft)"
                  : "var(--color-card-surface)",
                color: preferences.orderNotificationsEnabled
                  ? "var(--color-jade-ink)"
                  : "var(--color-ink-secondary)",
                border: "1px solid var(--color-divider)",
                borderRadius: "999px",
                padding: "6px 12px",
              }}
            >
              {preferences.orderNotificationsEnabled ? t.stateOn : t.stateOff}
            </button>
          </div>
        </div>

        <div style={{ marginTop: "12px", borderTop: "1px solid var(--color-divider)", paddingTop: "10px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
            <div>
              <strong>{t.promoNotifLabel}</strong>
              <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", margin: "4px 0 0" }}>
                {t.promoNotifHint}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              data-c141-toggle="promotional-notifications"
              aria-checked={preferences.promotionalNotificationsEnabled}
              disabled={deletionPending}
              onClick={() =>
                onTogglePromotionalNotifications?.(
                  !preferences.promotionalNotificationsEnabled,
                )
              }
              style={{
                background: preferences.promotionalNotificationsEnabled
                  ? "var(--color-gold-soft)"
                  : "var(--color-card-surface)",
                color: preferences.promotionalNotificationsEnabled
                  ? "var(--color-gold-ink)"
                  : "var(--color-ink-secondary)",
                border: "1px solid var(--color-divider)",
                borderRadius: "999px",
                padding: "6px 12px",
              }}
            >
              {preferences.promotionalNotificationsEnabled ? t.stateOn : t.stateOff}
            </button>
          </div>
        </div>
      </div>

      {/* Group 3: Information */}
      <div
        data-c141-group="information"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
          marginBottom: "14px",
        }}
      >
        <h2>{t.sectionInfo}</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" }}>
          <button
            type="button"
            data-c141-info="privacy"
            onClick={onOpenPrivacyPolicy}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 12px",
            }}
          >
            {t.privacyPolicy}
          </button>
          <button
            type="button"
            data-c141-info="terms"
            onClick={onOpenTermsOfUse}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 12px",
            }}
          >
            {t.termsOfUse}
          </button>
          <button
            type="button"
            data-c141-info="about"
            onClick={onOpenAboutStore}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "8px 12px",
            }}
          >
            {t.aboutStore}
          </button>
        </div>
      </div>

      {/* Group 4: Session & Deletion */}
      <div
        data-c141-group="session"
        style={{
          background: "var(--color-paper-raised)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
        }}
      >
        <h2>{t.sectionSession}</h2>

        <div style={{ marginTop: "10px" }}>
          <button
            type="button"
            data-c141-action="sign-out-local"
            onClick={onSignOutLocal}
            style={{
              background: "var(--color-card-surface)",
              color: "var(--color-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "10px 14px",
              fontWeight: 600,
            }}
          >
            {t.signOutLocal}
          </button>
          <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", margin: "4px 0 12px" }}>
            {t.signOutLocalHint}
          </p>

          <button
            type="button"
            data-c141-action="sign-out-everywhere"
            onClick={onSignOutEverywhere}
            style={{
              background: "var(--color-gold-soft)",
              color: "var(--color-gold-ink)",
              border: "1px solid var(--color-divider)",
              borderRadius: "10px",
              padding: "10px 14px",
              fontWeight: 600,
            }}
          >
            {t.signOutEverywhere}
          </button>
          <p style={{ color: "var(--color-ink-secondary)", fontSize: "13px", margin: "4px 0 14px" }}>
            {t.signOutEverywhereHint}
          </p>

          <button
            type="button"
            data-c141-action="delete-shop-account"
            onClick={onOpenDeleteAccount}
            style={{
              background: "var(--color-cinnabar-soft)",
              color: "var(--color-cinnabar-dark)",
              border: "1px solid var(--color-cinnabar-dark)",
              borderRadius: "10px",
              padding: "10px 14px",
              fontWeight: 600,
            }}
          >
            {deletionPending ? t.deletePendingStatus : t.deleteShopAccount}
          </button>
        </div>
      </div>
    </section>
  );
}

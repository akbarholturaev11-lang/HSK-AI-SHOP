// Step 7.13: C14.6 PWA install guidance and recovery component.
// Strictly TJ first, RU second copy. Uses only approved G0-07 palette tokens.
import type { Lang } from "../locales";
import type { PwaEnvironmentAssessment } from "./environment";

const C146_COPY: Record<
  Lang,
  {
    titleAndroid: string;
    bodyAndroid: string;
    proceedWithoutInstallBtn: string;
    optionalInstallBtn: string;
    titleIos: string;
    bodyIos: string;
    iosSteps: readonly string[];
    titleIosInstalled: string;
    bodyIosInstalled: string;
    titleUnsupported: string;
    bodyRestrictedWebView: string;
    bodyUnsupportedBrowser: string;
    openInBrowserBtn: string;
    useTelegramBtn: string;
    installBoundaryNote: string;
    backBtn: string;
  }
> = {
  tj: {
    titleAndroid: "Огоҳиномаҳо дар браузер",
    bodyAndroid: "Шумо метавонед огоҳиномаҳои фармоишро бе насб кардани барнома фаъол кунед. Насб ба экрани асосӣ ихтиёрӣ аст.",
    proceedWithoutInstallBtn: "Бе насб кардан идома додан",
    optionalInstallBtn: "Ба экрани асосӣ илова кардан",
    titleIos: "Ба экрани асосии iPhone илова кунед",
    bodyIos: "Дар iPhone огоҳиномаҳои браузер танҳо пас аз илова ба экрани асосӣ кор мекунанд.",
    iosSteps: [
      "1. Тугмаи «Мубодила»-ро дар Safari пахш кунед.",
      "2. Банди «Ба экрани «Асосӣ»»-ро интихоб кунед.",
      "3. HSK Shop-ро аз экрани асосӣ кушоед ва огоҳиномаро тасдиқ кунед.",
    ],
    titleIosInstalled: "HSK Shop омода аст",
    bodyIosInstalled: "Акнун огоҳиномаҳои ин дастгоҳро тасдиқ кунед.",
    titleUnsupported: "Браузер огоҳиномаро дастгирӣ намекунад",
    bodyRestrictedWebView: "Дар дохили ин барнома огоҳиномаҳои браузер маҳдуданд. Саҳифаро дар Safari/Chrome кушоед ё боти Telegram-ро интихоб кунед.",
    bodyUnsupportedBrowser: "Ин браузер Web Push-ро дастгирӣ намекунад. Саҳифаро дар браузери нав кушоед ё боти Telegram-ро пайваст кунед.",
    openInBrowserBtn: "Дар браузер кушодан",
    useTelegramBtn: "Истифодаи боти Telegram",
    installBoundaryNote: "Танҳо насб кардан кофӣ нест — барои қабули фармоиш тасдиқи канал лозим аст.",
    backBtn: "Бозгашт",
  },
  ru: {
    titleAndroid: "Уведомления в браузере",
    bodyAndroid: "Вы можете включить уведомления о заказах без установки приложения. Добавление на главный экран необязательно.",
    proceedWithoutInstallBtn: "Продолжить без установки",
    optionalInstallBtn: "Добавить на главный экран",
    titleIos: "Добавьте на экран «Домой» iPhone",
    bodyIos: "На iPhone уведомления браузера работают только после добавления сайта на экран «Домой».",
    iosSteps: [
      "1. Нажмите «Поделиться» в Safari.",
      "2. Выберите «На экран „Домой“».",
      "3. Откройте HSK Shop с главного экрана и подтвердите уведомления.",
    ],
    titleIosInstalled: "HSK Shop готов",
    bodyIosInstalled: "Теперь подтвердите уведомления на этом устройстве.",
    titleUnsupported: "Уведомления в этом браузере недоступны",
    bodyRestrictedWebView: "Встроенный браузер ограничивает Web Push. Откройте страницу в Safari/Chrome или выберите бота Telegram.",
    bodyUnsupportedBrowser: "Этот браузер не поддерживает Web Push. Откройте страницу в поддерживаемом браузере или подключите бота Telegram.",
    openInBrowserBtn: "Открыть в браузере",
    useTelegramBtn: "Использовать бота Telegram",
    installBoundaryNote: "Сама установка не подтверждает канал — потребуется проверка доставки уведомлений.",
    backBtn: "Назад",
  },
};

export interface C146InstallGuideProps {
  locale: Lang;
  assessment: PwaEnvironmentAssessment;
  browserRecoveryHref?: string;
  onProceedWithoutInstall?: () => void;
  onTriggerInstall?: () => void;
  onChooseTelegram?: () => void;
  onBack?: () => void;
}

export function C146InstallGuide({
  locale,
  assessment,
  browserRecoveryHref = "/",
  onProceedWithoutInstall,
  onTriggerInstall,
  onChooseTelegram,
  onBack,
}: C146InstallGuideProps) {
  const t = C146_COPY[locale];

  const isDirect =
    assessment.kind === "android_direct_push" ||
    assessment.kind === "desktop_direct_push" ||
    assessment.kind === "ios_home_screen_installed";

  const title =
    assessment.kind === "ios_home_screen_required"
      ? t.titleIos
      : assessment.kind === "ios_home_screen_installed"
        ? t.titleIosInstalled
        : isDirect
          ? t.titleAndroid
          : t.titleUnsupported;

  const body =
    assessment.kind === "ios_home_screen_required"
      ? t.bodyIos
      : assessment.kind === "ios_home_screen_installed"
        ? t.bodyIosInstalled
        : assessment.kind === "restricted_webview"
          ? t.bodyRestrictedWebView
          : assessment.kind === "unsupported_browser"
            ? t.bodyUnsupportedBrowser
            : t.bodyAndroid;

  return (
    <section
      data-c146-guide={assessment.kind}
      aria-label={title}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <h2>{title}</h2>
      <p>{body}</p>
      <p data-c146-note="install_not_channel_guard">{t.installBoundaryNote}</p>

      {assessment.requiresHomeScreenInstall ? (
        <ol data-c146-ios-steps="true">
          {t.iosSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}

      <div>
        {assessment.canProceedWithoutInstall ? (
          <button
            type="button"
            onClick={onProceedWithoutInstall}
            data-c146-action="proceed_without_install"
          >
            {t.proceedWithoutInstallBtn}
          </button>
        ) : null}

        {assessment.installPromptAvailable ? (
          <button
            type="button"
            onClick={onTriggerInstall}
            data-c146-action="optional_install"
          >
            {t.optionalInstallBtn}
          </button>
        ) : null}

        {assessment.openInBrowserRecovery ? (
          <a
            href={browserRecoveryHref}
            target="_blank"
            rel="noopener noreferrer"
            data-c146-action="open_in_browser"
          >
            {t.openInBrowserBtn}
          </a>
        ) : null}

        {assessment.telegramFallback ? (
          <button
            type="button"
            onClick={onChooseTelegram}
            data-c146-action="telegram_fallback"
          >
            {t.useTelegramBtn}
          </button>
        ) : null}

        {onBack ? (
          <button type="button" onClick={onBack} data-c146-action="back">
            {t.backBtn}
          </button>
        ) : null}
      </div>
    </section>
  );
}

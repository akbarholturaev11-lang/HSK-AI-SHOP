import type { OwnerAlertDeliveryStatus, OwnerAlertState, ReportGrain, ShopLocale } from "./types";

export interface AlertsCopy {
  readonly heading: string;
  readonly subtitle: string;
  readonly reportsTitle: string;
  readonly quotasTitle: string;
  readonly alertsTitle: string;
  readonly telegramOnlyNotice: string;
  readonly aiUnavailableNote: string;
  readonly netUnknownLabel: string;
  readonly approvalRequiredLabel: string;
  readonly ackNotResolvedNote: string;
  readonly unknownNoResendNote: string;
  readonly emptyState: string;
  readonly grainLabel: Readonly<Record<ReportGrain, string>>;
  readonly stateLabel: Readonly<Record<OwnerAlertState, string>>;
  readonly deliveryLabel: Readonly<Record<OwnerAlertDeliveryStatus, string>>;
}

export const ALERTS_COPY: Readonly<Record<ShopLocale, AlertsCopy>> = {
  tg: {
    heading: "Ҳисоботҳои воқеӣ, квотаҳо ва огоҳиномаҳои Telegram",
    subtitle: "Ҳисоботҳои рӯзона, ҳафтаина ва моҳона новобаста аз AI; огоҳиномаҳои соҳиб танҳо тавассути Telegram.",
    reportsTitle: "Ҳисоботҳои детерминистӣ",
    quotasTitle: "Ҳолати квота ва захираҳо",
    alertsTitle: "Огоҳиномаҳои амалиётии соҳиб",
    telegramOnlyNotice: "Танҳо Telegram-и тасдиқшудаи соҳиб (бе Push ва Inbox-и муштарӣ).",
    aiUnavailableNote: "AI дастнорас аст — ҳисоботи воқеӣ бе тахмин тартиб дода шуд.",
    netUnknownLabel: "Номаълум (маълумоти хароҷот нопурра)",
    approvalRequiredLabel: "Тасдиқи соҳиб лозим аст (харҷи худкор нест)",
    ackNotResolvedNote: "Дида шуд — вале ҳанӯз ҳал нашудааст.",
    unknownNoResendNote: "Ҳолати ирсол номаълум — ирсоли такрории худкор манъ аст.",
    emptyState: "Дар айни ҳол сабт мавҷуд нест.",
    grainLabel: {
      daily: "Рӯзона",
      weekly: "Ҳафтаина",
      monthly: "Моҳона",
    },
    stateLabel: {
      OPEN: "Кушода",
      ACKNOWLEDGED: "Дида шуд (ҳал нашудааст)",
      RESOLVED: "Ҳал шуд",
    },
    deliveryLabel: {
      PENDING: "Дар интизор",
      SENT: "Ирсол шуд",
      FAILED: "Хатои ирсол",
      UNKNOWN: "Номаълум (такрор манъ)",
      DEFERRED_QUIET_HOURS: "То анҷоми соатҳои ором мавқуф гузошта шуд",
      SUPPRESSED_COOLDOWN: "Дар давраи cooldown боздошта шуд",
    },
  },
  ru: {
    heading: "Фактические отчёты, квоты и Telegram-уведомления",
    subtitle: "Ежедневные, еженедельные и ежемесячные отчёты независимо от AI; алерты владельца только в Telegram.",
    reportsTitle: "Детерминированные отчёты",
    quotasTitle: "Квоты и состояние ресурсов",
    alertsTitle: "Операционные уведомления владельца",
    telegramOnlyNotice: "Только подтверждённый Telegram владельца (без клиентских Push и Inbox).",
    aiUnavailableNote: "AI недоступен — сформирован фактический отчёт без домыслов.",
    netUnknownLabel: "Неизвестно (данные о расходах неполные)",
    approvalRequiredLabel: "Требуется одобрение владельца (без автосписаний)",
    ackNotResolvedNote: "Просмотрено — задача ещё не закрыта.",
    unknownNoResendNote: "Статус доставки неизвестен — повторная автоотправка заблокирована.",
    emptyState: "Записей пока нет.",
    grainLabel: {
      daily: "Ежедневный",
      weekly: "Еженедельный",
      monthly: "Ежемесячный",
    },
    stateLabel: {
      OPEN: "Открыто",
      ACKNOWLEDGED: "Просмотрено (не решено)",
      RESOLVED: "Решено",
    },
    deliveryLabel: {
      PENDING: "Ожидает",
      SENT: "Отправлено",
      FAILED: "Ошибка отправки",
      UNKNOWN: "Неизвестно (повтор запрещён)",
      DEFERRED_QUIET_HOURS: "Отложено на тихие часы",
      SUPPRESSED_COOLDOWN: "Подавлено периодом cooldown",
    },
  },
};

// Step 11.2. A04.2 Cargo batches, parcel custody/quantity & schematic tracking copy (TJ + RU only).
export type BatchesLocale = "tj" | "ru";

export interface BatchesCopy {
  title: string;
  subtitle: string;
  orderLabel: string;
  kitStatusPending: string;
  kitStatusArrivedPendingRelease: string;
  kitStatusReady: string;
  kitStatusDisputed: string;
  batchLabel: string;
  parcelLabel: string;
  componentLabel: string;
  qtyProgressLabel: string;
  costLabel: string;
  bookedAtLabel: string;
  acceptedAtLabel: string;
  dispatchedAtLabel: string;
  arrivedAtLabel: string;
  releasedAtLabel: string;
  trackingUpdatedLabel: string;
  bookingNotAcceptanceNote: string;
  schematicEtaLabel: string;
  notGpsNote: string;
  etaUncertaintyBanner: string;
  arrivedNotReadyNote: string;
  recordAcceptanceButton: string;
  recordArrivalButton: string;
  recordReleaseButton: string;
}

export const BATCHES_ADMIN_COPY: Record<BatchesLocale, BatchesCopy> = {
  tj: {
    title: "Партияҳо ва посылкаҳо (A04.2)",
    subtitle: "Пайвасти далелҳои воқеии партия ва посылка ба мол, қисмат ва миқдор; фарқияти дақиқи марҳилаҳо.",
    orderLabel: "Фармоиш",
    kitStatusPending: "Комплект нопурра — дар интизорӣ",
    kitStatusArrivedPendingRelease: "Ҳама расид — мунтазири тасдиқи озодсозӣ",
    kitStatusReady: "Комплект пурра — омода барои супоридан",
    kitStatusDisputed: "Баҳснок — боздошта шуд",
    batchLabel: "Партия",
    parcelLabel: "Посылка",
    componentLabel: "Қисмат",
    qtyProgressLabel: "Озодшуда / Зарурӣ",
    costLabel: "Хароҷоти марбут",
    bookedAtLabel: "Брон",
    acceptedAtLabel: "Қабули карго",
    dispatchedAtLabel: "Ирсол",
    arrivedAtLabel: "Расидан",
    releasedAtLabel: "Озодсозӣ ба анбор",
    trackingUpdatedLabel: "Навсозии трек",
    bookingNotAcceptanceNote: "Брони карго маънои қабули воқеиро надорад.",
    schematicEtaLabel: "Пешгӯии схематикии ETA (GPS нест)",
    notGpsNote: "Ин нишондиҳанда тахминӣ аст ва далели воқеии расиданро иваз намекунад.",
    etaUncertaintyBanner: "Муҳлати тахминӣ гузашт, вале расидани воқеӣ аз карго тасдиқ нашудааст.",
    arrivedNotReadyNote: "Расидан бе тасдиқи озодсозӣ маънои омода буданро надорад.",
    recordAcceptanceButton: "Сабти қабули карго",
    recordArrivalButton: "Сабти расидан",
    recordReleaseButton: "Тасдиқи озодсозӣ",
  },
  ru: {
    title: "Партии и посылки (A04.2)",
    subtitle: "Привязка фактических данных партии и посылки к товару, компоненту и количеству с разделением этапов.",
    orderLabel: "Заказ",
    kitStatusPending: "Комплект неполный — в ожидании",
    kitStatusArrivedPendingRelease: "Всё прибыло — ожидает подтверждения выдачи",
    kitStatusReady: "Комплект полный — готов к выдаче",
    kitStatusDisputed: "Спорный статус — удержано",
    batchLabel: "Партия",
    parcelLabel: "Посылка",
    componentLabel: "Компонент",
    qtyProgressLabel: "Выдано / Требуется",
    costLabel: "Отнесённая стоимость",
    bookedAtLabel: "Бронь",
    acceptedAtLabel: "Приёмка карго",
    dispatchedAtLabel: "Отправка",
    arrivedAtLabel: "Прибытие",
    releasedAtLabel: "Выдача на склад",
    trackingUpdatedLabel: "Обновление трека",
    bookingNotAcceptanceNote: "Бронирование у перевозчика не является фактической приёмкой.",
    schematicEtaLabel: "Схематический ETA (не GPS)",
    notGpsNote: "Это расчётная оценка; она не заменяет подтверждённый факт прибытия.",
    etaUncertaintyBanner: "Расчётный срок прошёл, но фактическое прибытие от карго ещё не подтверждено.",
    arrivedNotReadyNote: "Прибытие без подтверждённой выдачи не означает готовность к передаче.",
    recordAcceptanceButton: "Зафиксировать приёмку",
    recordArrivalButton: "Зафиксировать прибытие",
    recordReleaseButton: "Подтвердить выдачу",
  },
};

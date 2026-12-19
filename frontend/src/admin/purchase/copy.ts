// Step 11.1. A03.3 Manual purchase & exact source comparison copy (TJ + RU only).
export type PurchaseLocale = "tj" | "ru";

export interface PurchaseCopy {
  title: string;
  subtitle: string;
  agentPrepNote: string;
  ownerSpendOnlyNote: string;
  orderLabel: string;
  contractSalam: string;
  contractCustomAgency: string;
  variantLabel: string;
  quantityLabel: string;
  ceilingLabel: string;
  cargoInstructionsLabel: string;
  sourcesHeading: string;
  revalidateSourceButton: string;
  startPurchaseButton: string;
  markTimeoutUnknownButton: string;
  confirmPurchaseButton: string;
  cancelBeforePurchaseButton: string;
  statusNone: string;
  statusInProgress: string;
  statusOutcomeUnknown: string;
  statusConfirmed: string;
  statusCancelled: string;
  timeoutUnknownBanner: string;
  discrepancyNote: string;
  externalOrderLabel: string;
  actualCostLabel: string;
  actualQtyLabel: string;
  purchasedAtLabel: string;
  customerPaidLabel: string;
  agencyFeeEarnedLabel: string;
  unusedPrincipalOwedLabel: string;
  cancelReturnFullNote: string;
}

export const PURCHASE_ADMIN_COPY: Record<PurchaseLocale, PurchaseCopy> = {
  tj: {
    title: "Харид ва муқоисаи манбаъ (A03.3)",
    subtitle: "Омодасозии манбаи дақиқ ва хариди дастӣ аз таъминкунанда бо сабти далелҳои воқеӣ.",
    agentPrepNote: "Агент метавонад манбаи дақиқро бе тасдиқи иловагӣ омода ва дубора тафтиш кунад; хароҷот танҳо барои соҳибкор аст.",
    ownerSpendOnlyNote: "Танҳо соҳибкор метавонад хариди пулӣ, тасдиқи воқеӣ ё бекоркуниро иҷро кунад.",
    orderLabel: "Фармоиш",
    contractSalam: "Салам",
    contractCustomAgency: "Ваколати харид (Custom Agency)",
    variantLabel: "Вариант",
    quantityLabel: "Миқдор",
    ceilingLabel: "Ҳадди тасдиқшудаи арзиш",
    cargoInstructionsLabel: "Дастури карго",
    sourcesHeading: "Манбаъҳои дақиқи тафтишшуда",
    revalidateSourceButton: "Дубора тафтиш кардани манбаъ",
    startPurchaseButton: "Оғози хариди дастӣ",
    markTimeoutUnknownButton: "Натиҷа номаълум (Timeout)",
    confirmPurchaseButton: "Сабти хариди воқеӣ",
    cancelBeforePurchaseButton: "Бекор кардан пеш аз харид",
    statusNone: "Ҳанӯз оғоз нашудааст",
    statusInProgress: "Дар раванди харид",
    statusOutcomeUnknown: "Натиҷа номаълум — хариди дуюм манъ аст",
    statusConfirmed: "Харид тасдиқ шуд",
    statusCancelled: "Пеш аз харид бекор шуд",
    timeoutUnknownBanner: "Ҳолат номаълум аст (outcome_unknown). То мувофиқасозии натиҷа хариди дуюм иҷозат дода намешавад.",
    discrepancyNote: "Фарқияти воқеии нарх сабт шуд.",
    externalOrderLabel: "Рақами фармоиши берунӣ",
    actualCostLabel: "Арзиши воқеӣ",
    actualQtyLabel: "Миқдори воқеӣ",
    purchasedAtLabel: "Вақти харид",
    customerPaidLabel: "Пардохти муштарӣ",
    agencyFeeEarnedLabel: "Музди ваколат (бадастомада)",
    unusedPrincipalOwedLabel: "Бақияи истифоданашуда барои баргардонидан",
    cancelReturnFullNote: "Харид анҷом нашуд: музди ваколат 0 ва тамоми маблағи муштарӣ баргардонида мешавад.",
  },
  ru: {
    title: "Закупка и сверка источника (A03.3)",
    subtitle: "Подготовка точного источника и ручная покупка у поставщика с фиксацией фактических данных.",
    agentPrepNote: "Агент может готовить и перепроверять точный источник без лишних циклов согласования; оплата доступна только владельцу.",
    ownerSpendOnlyNote: "Только владелец может выполнять оплату, подтверждать фактическую покупку или отменять задачу.",
    orderLabel: "Заказ",
    contractSalam: "Салам",
    contractCustomAgency: "Агентская закупка (Custom Agency)",
    variantLabel: "Вариант",
    quantityLabel: "Количество",
    ceilingLabel: "Утверждённый потолок стоимости",
    cargoInstructionsLabel: "Инструкция карго",
    sourcesHeading: "Проверенные точные источники",
    revalidateSourceButton: "Перепроверить источник",
    startPurchaseButton: "Начать ручную покупку",
    markTimeoutUnknownButton: "Таймаут — исход неизвестен",
    confirmPurchaseButton: "Подтвердить фактическую покупку",
    cancelBeforePurchaseButton: "Отменить до покупки",
    statusNone: "Ещё не начато",
    statusInProgress: "Покупка в процессе",
    statusOutcomeUnknown: "Исход неизвестен — повторная покупка заблокирована",
    statusConfirmed: "Покупка подтверждена",
    statusCancelled: "Отменено до покупки",
    timeoutUnknownBanner: "Исход покупки неизвестен (outcome_unknown). Повторная покупка заблокирована до сверки результата.",
    discrepancyNote: "Зафиксировано фактическое расхождение цены.",
    externalOrderLabel: "Внешний номер заказа",
    actualCostLabel: "Фактическая стоимость",
    actualQtyLabel: "Фактическое количество",
    purchasedAtLabel: "Время покупки",
    customerPaidLabel: "Оплачено клиентом",
    agencyFeeEarnedLabel: "Заработанная комиссия агентства",
    unusedPrincipalOwedLabel: "Неиспользованный остаток к возврату",
    cancelReturnFullNote: "Покупка не состоялась: комиссия 0, вся сумма клиента подлежит возврату.",
  },
};

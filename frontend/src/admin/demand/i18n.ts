import type { InterestSignalTier, RelationKind, ShopLocale } from "./types";

export interface DemandCopy {
  readonly heading: string;
  readonly subtitle: string;
  readonly funnelTitle: string;
  readonly visitsLabel: string;
  readonly viewsLabel: string;
  readonly qrScansLabel: string;
  readonly externalClicksLabel: string;
  readonly requestsLabel: string;
  readonly verifiedSalesLabel: string;
  readonly unmetDemandTitle: string;
  readonly unknownSearchNotStockout: string;
  readonly reasonsTitle: string;
  readonly reportedVoluntaryLabel: string;
  readonly verifiedOperationalLabel: string;
  readonly productsTitle: string;
  readonly recommendationsTitle: string;
  readonly showBadge: string;
  readonly noShowBadge: string;
  readonly noSecondaryControlNotice: string;
  readonly emptyState: string;
  readonly signalTierLabel: Readonly<Record<InterestSignalTier, string>>;
  readonly relationLabel: Readonly<Record<RelationKind, string>>;
}

export const DEMAND_COPY: Readonly<Record<ShopLocale, DemandCopy>> = {
  tg: {
    heading: "Талабот, далелҳо ва тавсияҳои мукаммал",
    subtitle: "Маълумоти давра ва манбаъ бе омехта кардани пахши берунӣ бо фурӯши тасдиқшуда.",
    funnelTitle: "Нишондиҳандаҳои давра",
    visitsLabel: "Боздидҳо",
    viewsLabel: "Дидани маҳсулот",
    qrScansLabel: "Сканкунии QR",
    externalClicksLabel: "Гузариши берунӣ (ғайри фурӯш)",
    requestsLabel: "Дархостҳо",
    verifiedSalesLabel: "Фурӯши тасдиқшуда",
    unmetDemandTitle: "Талаботи қонеънашуда",
    unknownSearchNotStockout: "Номаълум — хатои манбаи ҷустуҷӯ ҳамчун тамомшавии мол ҳисоб намешавад.",
    reasonsTitle: "Сабабҳои қатъи харид",
    reportedVoluntaryLabel: "Сабабҳои ихтиёрии муштарӣ",
    verifiedOperationalLabel: "Сабабҳои тасдиқшудаи амалиётӣ",
    productsTitle: "Далелҳои талабот аз рӯи маҳсулот",
    recommendationsTitle: "Тавсияҳои мукаммали мувофиқ",
    showBadge: "НИШОН ДОДАН (SHOW)",
    noShowBadge: "НИШОН НАДОДАН (NO_SHOW)",
    noSecondaryControlNotice: "Идоракунии иловагии шахсисозӣ вуҷуд надорад; танҳо пешниҳодҳои мавҷуд ва мувофиқ.",
    emptyState: "Дар ин давра маълумот ё пешниҳоди мувофиқ мавҷуд нест.",
    signalTierLabel: {
      weak_single_view: "Сигнали суст (як боздид — талаботи тасдиқшуда нест)",
      intermediate_repeated_interest: "Таваҷҷуҳи такрорӣ",
      strong_intent: "Нияти қавӣ",
      observed_demand: "Талаботи мушоҳидашуда (фурӯши тасдиқшуда)",
    },
    relationLabel: {
      workbook_pair: "Дафтари машқ",
      writing_practice: "Машқи навишт",
      flashcards_pair: "Кортҳои луғат",
      audio_companion: "Маводи аудиоӣ",
      study_bundle_addon: "Иловаи маҷмӯаи омӯзишӣ",
    },
  },
  ru: {
    heading: "Спрос, доказательства и сопутствующие рекомендации",
    subtitle: "Срез по периоду и источнику без смешивания внешних переходов с подтверждёнными продажами.",
    funnelTitle: "Показатели периода",
    visitsLabel: "Визиты",
    viewsLabel: "Просмотры товаров",
    qrScansLabel: "Сканы QR",
    externalClicksLabel: "Внешние переходы (не продажи)",
    requestsLabel: "Запросы",
    verifiedSalesLabel: "Подтверждённые продажи",
    unmetDemandTitle: "Неудовлетворённый спрос",
    unknownSearchNotStockout: "Неизвестно — сбой источника поиска не считается отсутствием товара.",
    reasonsTitle: "Причины незавершённой покупки",
    reportedVoluntaryLabel: "Добровольные ответы клиентов",
    verifiedOperationalLabel: "Подтверждённые операционные причины",
    productsTitle: "Доказательства спроса по товарам",
    recommendationsTitle: "Допустимые сопутствующие рекомендации",
    showBadge: "ПОКАЗАТЬ (SHOW)",
    noShowBadge: "НЕ ПОКАЗЫВАТЬ (NO_SHOW)",
    noSecondaryControlNotice: "Вторичное управление персонализацией отсутствует; только доступные и совместимые предложения.",
    emptyState: "За выбранный период нет данных или подходящих предложений.",
    signalTierLabel: {
      weak_single_view: "Слабый сигнал (единичный просмотр — не подтверждённый спрос)",
      intermediate_repeated_interest: "Повторный интерес",
      strong_intent: "Сильное намерение",
      observed_demand: "Подтверждённый спрос (состоявшаяся продажа)",
    },
    relationLabel: {
      workbook_pair: "Рабочая тетрадь",
      writing_practice: "Прописи",
      flashcards_pair: "Карточки слов",
      audio_companion: "Аудиоматериалы",
      study_bundle_addon: "Дополнение к учебному комплекту",
    },
  },
};

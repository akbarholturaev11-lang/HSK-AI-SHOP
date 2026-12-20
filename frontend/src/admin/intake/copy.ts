// Step 5.1. TJ-first, RU-second copy for A02.3 verified owner intake.
// No Uzbek in the Shop interface.
import type { Lang } from "../access/copy";

export interface IntakeCopy {
  title: string;
  subtitle: string;
  searchLabel: string;
  searchPlaceholder: string;
  searchAction: string;
  noSearchResults: string;
  selectProduct: string;
  channelLabel: string;
  channelUnselected: string;
  channelLaklak: string;
  channelChina: string;
  sourceUrlLabel: string;
  packQtyLabel: string;
  priceMinorLabel: string;
  currencyLabel: string;
  priceBasisLabel: string;
  priceBasisNormal: string;
  priceBasisDiscounted: string;
  priceBasisReference: string;
  cargoCostLabel: string;
  availabilityLabel: string;
  submitDraft: string;
  resumeDraft: string;
  draftsHeading: string;
  noDrafts: string;
  missingFieldsHeading: string;
  keywordsHeading: string;
  blockerPrefix: string;
  mismatchWarning: string;
  packMismatchWarning: string;
  noScrapeNote: string;
  completedLabel: string;
  draftLabel: string;
}

export const INTAKE_COPY: Record<Lang, IntakeCopy> = {
  tj: {
    title: "Қабули тасдиқшудаи мол (A02.3)",
    subtitle: "Каналро интихоб кунед ва акс ё пайванди тасдиқшуда илова намоед.",
    searchLabel: "Ҷустуҷӯи маҳсулоти мавҷуда",
    searchPlaceholder: "Ном, slug ё тег...",
    searchAction: "Ҷустуҷӯ",
    noSearchResults: "Маҳсулоти мувофиқ ёфт нашуд.",
    selectProduct: "Интихоб кардан",
    channelLabel: "Канали фурӯш (ҳатмӣ)",
    channelUnselected: "Интихоб нашудааст",
    channelLaklak: "LakLak (маҳаллӣ)",
    channelChina: "Чин (пешфармоиш)",
    sourceUrlLabel: "Пайванди тасдиқшуда (HTTPS)",
    packQtyLabel: "Миқдор дар баста (pack)",
    priceMinorLabel: "Нархи муқаррарии бе тахфиф (дирам / фен)",
    currencyLabel: "Асъор (TJS / CNY)",
    priceBasisLabel: "Асоси нарх",
    priceBasisNormal: "Нархи муқаррарии пардохтшаванда",
    priceBasisDiscounted: "Нархи тахфифдор (барои арзиш кофӣ нест)",
    priceBasisReference: "Нархи тахминӣ / хатзада",
    cargoCostLabel: "Арзиши карго",
    availabilityLabel: "Мавҷудият",
    submitDraft: "Оғоз / захираи лоиҳа",
    resumeDraft: "Идома бо далелҳои нав",
    draftsHeading: "Лоиҳаҳо ва корҳои қабул",
    noDrafts: "Ҳанӯз лоиҳаи қабул нест.",
    missingFieldsHeading: "Майдонҳои нопурра",
    keywordsHeading: "Калимаҳои чинӣ барои ҷустуҷӯ",
    blockerPrefix: "Ҳолат:",
    mismatchWarning: "Номувофиқии канал: пайванд ё лоиҳа ба канали дигар тааллуқ дорад.",
    packMismatchWarning: "Миқдор дар баста мувофиқ нест. Миқдор ва навъи молро аз рӯи далел тасдиқ кунед.",
    noScrapeNote: "Система сайтҳоро худкор сканер намекунад ва харид намекунад — танҳо далелҳои тасдиқшуда сабт мешаванд.",
    completedLabel: "Анҷом ёфт",
    draftLabel: "Лоиҳа / интизори далел",
  },
  ru: {
    title: "Проверенный приём товара (A02.3)",
    subtitle: "Выберите канал и приложите фото или одобренную ссылку.",
    searchLabel: "Поиск существующего товара",
    searchPlaceholder: "Название, slug или тег...",
    searchAction: "Найти",
    noSearchResults: "Подходящие товары не найдены.",
    selectProduct: "Выбрать",
    channelLabel: "Канал продажи (обязательно)",
    channelUnselected: "Не выбран",
    channelLaklak: "LakLak (локально)",
    channelChina: "Китай (предзаказ)",
    sourceUrlLabel: "Одобренная ссылка (HTTPS)",
    packQtyLabel: "Количество в упаковке (pack)",
    priceMinorLabel: "Обычная цена без скидки (в минорных единицах)",
    currencyLabel: "Валюта (TJS / CNY)",
    priceBasisLabel: "Основание цены",
    priceBasisNormal: "Обычная оплачиваемая цена",
    priceBasisDiscounted: "Скидочная цена (недостаточно для расчёта)",
    priceBasisReference: "Справочная / перечёркнутая цена",
    cargoCostLabel: "Стоимость карго",
    availabilityLabel: "Наличие",
    submitDraft: "Создать / сохранить черновик",
    resumeDraft: "Продолжить с новыми данными",
    draftsHeading: "Черновики и задачи приёма",
    noDrafts: "Черновиков приёма пока нет.",
    missingFieldsHeading: "Незаполненные поля",
    keywordsHeading: "Китайские ключевые слова для поиска",
    blockerPrefix: "Блокировка:",
    mismatchWarning: "Конфликт канала: ссылка или черновик относится к другому каналу.",
    packMismatchWarning: "Количество в упаковке не совпадает. Сверьте вариант товара и подтвердите количество.",
    noScrapeNote: "Система не парсит сайты и не совершает автопокупки — сохраняются только проверенные данные.",
    completedLabel: "Завершено",
    draftLabel: "Черновик / ждёт данные",
  },
};

// Step 16.1: Strictly bilingual Tajik (primary, tg) & Russian (secondary, ru) copy
// for Q01.1 Public QR Landing and Q01.2 Owner QR & Print Export Studio.
import type { QrLocale } from "./types";

export interface QrCopy {
  readonly brand: string;
  readonly loading: string;
  readonly activeBadge: string;
  readonly activeTitle: string;
  readonly activeBody: string;
  readonly openDestinationCta: string;
  readonly noEntitlementNote: string;
  readonly pausedBadge: string;
  readonly pausedTitle: string;
  readonly pausedBody: string;
  readonly notFoundTitle: string;
  readonly notFoundBody: string;
  readonly openCatalogCta: string;
  readonly supportLine: string;
  readonly retryCta: string;
  readonly errorBody: string;
  readonly studioTitle: string;
  readonly studioSubtitle: string;
  readonly createLinkTitle: string;
  readonly slugLabel: string;
  readonly destinationLabel: string;
  readonly targetKindLabel: string;
  readonly printGroupLabel: string;
  readonly stockLotLabel: string;
  readonly sourceLabel: string;
  readonly rightsCheckboxLabel: string;
  readonly createCta: string;
  readonly activeState: string;
  readonly pausedState: string;
  readonly togglePauseCta: string;
  readonly toggleResumeCta: string;
  readonly exportCta: string;
  readonly rightsBlockedHint: string;
  readonly downloadSvg: string;
  readonly downloadPng: string;
  readonly downloadFrontCard: string;
  readonly downloadBackCard: string;
  readonly frontCardTitle: string;
  readonly backCardTitle: string;
  readonly checksTitle: string;
  readonly quietZoneLabel: string;
  readonly contrastLabel: string;
  readonly cardSizeLabel: string;
  readonly emptyList: string;
}

export const QR_COPY: Record<QrLocale, QrCopy> = {
  tg: {
    brand: "HSK AI Shop",
    loading: "Масири расмӣ санҷида мешавад...",
    activeBadge: "Масири расмии тасдиқшуда",
    activeTitle: "Саҳифаи маҳсулот омода аст",
    activeBody: "Шумо QR-и расмии HSK AI Shop-ро скан кардед. Барои дидани маълумоти пурра ба саҳифаи маҳсулот гузаред.",
    openDestinationCta: "Кушодани саҳифа",
    noEntitlementNote: "Скан кардани QR танҳо саҳифаи расмиро мекушояд ва обуна ё мукофотро фаъол намекунад.",
    pausedBadge: "Муваққатан боздошта шудааст",
    pausedTitle: "Ин пайванд ҳоло фаъол нест",
    pausedBody: "Ин QR ё пайванди кӯтоҳ муваққатан боздошта шудааст. Шумо метавонед каталоги умумиро бинед ё ба дастгирӣ муроҷиат кунед.",
    notFoundTitle: "Пайванд ёфт нашуд",
    notFoundBody: "Ин пайванди кӯтоҳ вуҷуд надорад. Ба каталоги расмии HSK AI Shop гузаред.",
    openCatalogCta: "Гузаштан ба каталог",
    supportLine: "Дастгирӣ дар Telegram: @hskaishop · Instagram: @hskai.shop",
    retryCta: "Аз нав санҷидан",
    errorBody: "Хатои муваққатӣ рух дод. Лутфан дубора кӯшиш кунед.",
    studioTitle: "QR-ҳои оммавӣ ва экспорти чопӣ",
    studioSubtitle: "Пайвандҳои устувори якум-тарафа (/q/slug) ва корти дутарафаи чопӣ (SVG + PNG).",
    createLinkTitle: "Сохтани пайванди нави QR",
    slugLabel: "Коди кӯтоҳ (slug)",
    destinationLabel: "Масири дохилӣ (масалан /p/hsk-3-kitob)",
    targetKindLabel: "Навъи ҳадаф",
    printGroupLabel: "Гурӯҳи чопӣ (ихтиёрӣ)",
    stockLotLabel: "Партия / лот (ихтиёрӣ)",
    sourceLabel: "Манбаъ (source)",
    rightsCheckboxLabel: "Иҷозати бастабандӣ ва ҳуқуқи чоп тасдиқ шудааст (S10.01a)",
    createCta: "Сохтани QR",
    activeState: "Фаъол",
    pausedState: "Боздошта",
    togglePauseCta: "Боздоштан",
    toggleResumeCta: "Фаъол кардан",
    exportCta: "Омода кардани SVG/PNG",
    rightsBlockedHint: "Пеш аз экспорт иҷозати бастабандиро тасдиқ кунед ва пайвандро фаъол нигоҳ доред.",
    downloadSvg: "Боргирии QR (SVG)",
    downloadPng: "Боргирии QR (PNG)",
    downloadFrontCard: "Тарафи пеши корт (SVG)",
    downloadBackCard: "Тарафи пушти корт (SVG)",
    frontCardTitle: "Тарафи пеш (CTA + QR)",
    backCardTitle: "Тарафи пушт (Ташаккур + Дастгирӣ)",
    checksTitle: "Санҷиши омодагии чоп",
    quietZoneLabel: "Минтақаи ором (Quiet Zone)",
    contrastLabel: "Контраст",
    cardSizeLabel: "Андозаи корт",
    emptyList: "Ҳанӯз ягон пайванди оммавии QR сохта нашудааст.",
  },
  ru: {
    brand: "HSK AI Shop",
    loading: "Проверяем официальный маршрут...",
    activeBadge: "Официальный проверенный маршрут",
    activeTitle: "Страница товара готова",
    activeBody: "Вы отсканировали официальный QR-код HSK AI Shop. Перейдите на страницу товара для подробностей.",
    openDestinationCta: "Открыть страницу",
    noEntitlementNote: "Сканирование QR только открывает официальную страницу и не активирует подписку или награду.",
    pausedBadge: "Временно приостановлено",
    pausedTitle: "Эта ссылка сейчас приостановлена",
    pausedBody: "Этот QR или короткая ссылка временно на паузе. Вы можете перейти в общий каталог или написать в поддержку.",
    notFoundTitle: "Ссылка не найдена",
    notFoundBody: "Такой короткой ссылки нет. Перейдите в официальный каталог HSK AI Shop.",
    openCatalogCta: "Перейти в каталог",
    supportLine: "Поддержка в Telegram: @hskaishop · Instagram: @hskai.shop",
    retryCta: "Повторить",
    errorBody: "Произошла временная ошибка. Пожалуйста, попробуйте ещё раз.",
    studioTitle: "Публичные QR и экспорт для печати",
    studioSubtitle: "Стабильные first-party ссылки (/q/slug) и двусторонняя печатная карточка (SVG + PNG).",
    createLinkTitle: "Создать новую QR-ссылку",
    slugLabel: "Короткий код (slug)",
    destinationLabel: "Внутренний маршрут (например /p/hsk-3-kitob)",
    targetKindLabel: "Тип цели",
    printGroupLabel: "Группа печати (опционально)",
    stockLotLabel: "Партия / лот (опционально)",
    sourceLabel: "Источник (source)",
    rightsCheckboxLabel: "Разрешение на упаковку и печать подтверждено (S10.01a)",
    createCta: "Создать QR",
    activeState: "Активна",
    pausedState: "На паузе",
    togglePauseCta: "Приостановить",
    toggleResumeCta: "Активировать",
    exportCta: "Подготовить SVG/PNG",
    rightsBlockedHint: "Для экспорта подтвердите разрешение на упаковку и оставьте ссылку активной.",
    downloadSvg: "Скачать QR (SVG)",
    downloadPng: "Скачать QR (PNG)",
    downloadFrontCard: "Лицевая сторона карты (SVG)",
    downloadBackCard: "Оборотная сторона карты (SVG)",
    frontCardTitle: "Лицевая сторона (CTA + QR)",
    backCardTitle: "Оборотная сторона (Спасибо + Поддержка)",
    checksTitle: "Проверка готовности к печати",
    quietZoneLabel: "Тихая зона (Quiet Zone)",
    contrastLabel: "Контраст",
    cardSizeLabel: "Размер карточки",
    emptyList: "Публичные QR-ссылки ещё не созданы.",
  },
};

export function getQrCopy(locale: QrLocale): QrCopy {
  return QR_COPY[locale];
}

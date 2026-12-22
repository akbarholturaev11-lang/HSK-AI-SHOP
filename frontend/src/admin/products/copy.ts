// Step 4.6. TJ-first, RU-second copy for A02.1 product list and A02.2 offer
// editor. No Uzbek in the Shop interface.
import type { Lang } from "../access/copy";

export interface ProductsCopy {
  title: string;
  backToList: string;
  empty: string;
  loading: string;
  reload: string;
  skus: string;
  offers: string;
  stale: string;
  pendingEvidence: string;
  channelLaklak: string;
  channelChina: string;
  status: string;
  priceMinor: string;
  availability: string;
  availableQty: string;
  etaMin: string;
  etaMax: string;
  destinationUrl: string;
  saveOffer: string;
  saving: string;
  saved: string;
  conflict: string;
  error: string;
  sourcesHeading: string;
  pendingJobsHeading: string;
  unverified: string;
  verified: string;
  laklakReadOnlyNote: string;
  observedAt: string;
  expiresAt: string;
  verifyWindow: string;
  addLaklak: string;
  publishLaklak: string;
  publishedLaklak: string;
  publishBlocked: string;
  publishPending: string;
  publishUnconfirmed: string;
  publishRecheck: string;
  publishRetry: string;
  publishRetryReady: string;
}

export const PRODUCTS_COPY: Record<Lang, ProductsCopy> = {
  tj: {
    title: "Маҳсулотҳо ва пешниҳодҳо",
    backToList: "Бозгашт ба рӯйхат",
    empty: "Ҳанӯз маҳсулоте нест.",
    loading: "Боргирӣ...",
    reload: "Навсозӣ",
    skus: "SKU",
    offers: "Пешниҳодҳо",
    stale: "Кӯҳнашуда",
    pendingEvidence: "Далелҳои интизорӣ",
    channelLaklak: "LakLak (маҳаллӣ)",
    channelChina: "Чин (пешфармоиш)",
    status: "Ҳолат",
    priceMinor: "Нарх (дирам)",
    availability: "Мавҷудият",
    availableQty: "Миқдор",
    etaMin: "Мӯҳлат аз (рӯз)",
    etaMax: "Мӯҳлат то (рӯз)",
    destinationUrl: "Пайванди LakLak",
    saveOffer: "Захира кардан",
    saving: "Захира...",
    saved: "Захира шуд.",
    conflict: "Маълумот дар ҷои дигар тағйир ёфт. Навсозӣ карда, дубора санҷед.",
    error: "Хато ҳангоми захира.",
    sourcesHeading: "Манбаъҳо ва далелҳо",
    pendingJobsHeading: "Корҳои интизорӣ",
    unverified: "Тасдиқнашуда",
    verified: "Тасдиқшуда",
    laklakReadOnlyNote: "Захираи LakLak тағйир дода намешавад — танҳо ҳолати санҷидашуда сабт мешавад.",
    observedAt: "Вақти санҷиш",
    expiresAt: "Санҷиш то кай эътибор дорад",
    verifyWindow: "Вақти воқеии санҷиш ва анҷоми эътиборро ворид кунед.",
    addLaklak: "Лоиҳаи LakLak илова кунед",
    publishLaklak: "Дар мағоза нашр кунед",
    publishedLaklak: "Ҳолати нашри пешниҳоди LakLak сабт шуд.",
    publishBlocked: "Нашр нашуд. Акс, категория, далели мавҷудият ва танзимоти молияро санҷед.",
    publishPending: "Ҳолати нашр санҷида мешавад…",
    publishUnconfirmed: "Нашр ҳоло тасдиқ нашудааст.",
    publishRecheck: "Ҳолати нашрро санҷед",
    publishRetry: "Нашрро такрор кунед",
    publishRetryReady: "Ҳамин пешнавис ҳоло нашр нашудааст.",
  },
  ru: {
    title: "Товары и предложения",
    backToList: "Назад к списку",
    empty: "Товаров пока нет.",
    loading: "Загрузка...",
    reload: "Обновить",
    skus: "SKU",
    offers: "Предложения",
    stale: "Устарело",
    pendingEvidence: "Ожидают подтверждения",
    channelLaklak: "LakLak (локально)",
    channelChina: "Китай (предзаказ)",
    status: "Статус",
    priceMinor: "Цена (дирам)",
    availability: "Наличие",
    availableQty: "Количество",
    etaMin: "Срок от (дн.)",
    etaMax: "Срок до (дн.)",
    destinationUrl: "Ссылка LakLak",
    saveOffer: "Сохранить",
    saving: "Сохранение...",
    saved: "Сохранено.",
    conflict: "Запись уже изменилась. Обновите данные перед повторным сохранением.",
    error: "Не удалось сохранить изменения.",
    sourcesHeading: "Источники и подтверждения",
    pendingJobsHeading: "Открытые задачи",
    unverified: "Не подтверждено",
    verified: "Подтверждено",
    laklakReadOnlyNote: "Остаток на LakLak не изменяется — сохраняется только наблюдаемое состояние.",
    observedAt: "Проверено в",
    expiresAt: "Проверка действительна до",
    verifyWindow: "Укажите фактическое время проверки и срок её действия.",
    addLaklak: "Добавить черновик LakLak",
    publishLaklak: "Опубликовать в магазине",
    publishedLaklak: "Статус публикации предложения LakLak сохранён.",
    publishBlocked: "Не опубликовано. Проверьте фото, категорию, подтверждённое наличие и настройки финансов.",
    publishPending: "Проверяется публикация…",
    publishUnconfirmed: "Публикация пока не подтверждена.",
    publishRecheck: "Проверить статус публикации",
    publishRetry: "Повторить публикацию",
    publishRetryReady: "Этот черновик ещё не опубликован.",
  },
};

// Operator chrome is Uzbek Cyrillic. Customer-facing product data remains TJ/RU.
export const UZ_PRODUCTS_COPY: ProductsCopy = {
  title: "Товарлар ва таклифлар", backToList: "Рўйхатга қайтиш", empty: "Ҳали товар йўқ.",
  loading: "Юкланяпти…", reload: "Янгилаш", skus: "Товар турлари", offers: "Таклифлар",
  stale: "Қайта текшириш керак", pendingEvidence: "Тасдиқ кутиляпти", channelLaklak: "LakLak",
  channelChina: "Хитойдан буюртма", status: "Ҳолат", priceMinor: "Нарх (дирам)",
  availability: "Мавжудлиги", availableQty: "Қолдиқ", etaMin: "Энг кам муддат (кун)", etaMax: "Энг кўп муддат (кун)",
  destinationUrl: "LakLak ҳаволаси", saveOffer: "Сақлаш", saving: "Сақланяпти…", saved: "Сақланди.",
  conflict: "Маълумот бошқа жойдан ўзгарган. Янгилаб, қайта урининг.", error: "Сақлаб бўлмади.",
  sourcesHeading: "Манбалар ва далиллар", pendingJobsHeading: "Очиқ вазифалар",
  unverified: "Тасдиқланмаган", verified: "Тасдиқланган",
  laklakReadOnlyNote: "Бу ерда фақат текширилган қолдиқ ёзилади. LakLak’даги миқдор ўзгармайди.",
  observedAt: "Текширилган вақт", expiresAt: "Текширувнинг амал қилиш муддати",
  verifyWindow: "Текширув вақти ва амал қилиш муддатини киритинг.",
  addLaklak: "LakLak қораламасини қўшиш", publishLaklak: "Дўконда нашр қилиш",
  publishedLaklak: "LakLak таклифининг нашр ҳолати сақланди.",
  publishBlocked: "Нашр қилинмади. Расм, бўлим, қолдиқ далили ва молия созламаларини текширинг.",
  publishPending: "Нашр ҳолати текшириляпти…",
  publishUnconfirmed: "Нашр ҳали тасдиқланмади.",
  publishRecheck: "Нашр ҳолатини текшириш",
  publishRetry: "Нашр қилишни қайта синаш",
  publishRetryReady: "Шу қоралама ҳали нашр қилинмаган.",
};

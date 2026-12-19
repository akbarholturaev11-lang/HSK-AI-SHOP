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
  },
};

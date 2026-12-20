// Step 10.3. A04.1 Legacy carrier screens keep TJ/RU; the redesigned owner directory uses Uzbek Cyrillic.
export type CarriersLang = "tj" | "ru";

export interface CarriersCopy {
  title: string;
  subtitle: string;
  storageNotice: string;
  emptyState: string;
  modeOrdinary: string;
  modeAir: string;
  statusActive: string;
  statusDisabled: string;
  statusDraft: string;
  statusArchived: string;
  tariffLabel: string;
  etaLabel: string;
  daysUnit: string;
  freeStorageLabel: string;
  paidStorageLabel: string;
  unsetDays: string;
  priorityLabel: string;
}

export const CARRIERS_COPY: Record<CarriersLang, CarriersCopy> = {
  tj: {
    title: "Карго ва интиқолдиҳандагон (A04.1)",
    subtitle: "Тариф, мӯҳлат, нуқтаҳои қабул ва рӯзҳои нигоҳдориро танҳо соҳиб танзим мекунад.",
    storageNotice: "Барои нигоҳдорӣ танҳо рӯзҳои ройгон ва пулакӣ сабт мешаванд — ҳаққи нигоҳдорӣ ҳисоб карда намешавад.",
    emptyState: "Ягон интиқолдиҳанда сабт нашудааст.",
    modeOrdinary: "Оддӣ",
    modeAir: "Авиа",
    statusActive: "Фаъол",
    statusDisabled: "Ғайрифаъол",
    statusDraft: "Лоиҳа",
    statusArchived: "Бойгонӣ",
    tariffLabel: "Тариф",
    etaLabel: "Мӯҳлат (ETA)",
    daysUnit: "рӯз",
    freeStorageLabel: "Нигоҳдории ройгон",
    paidStorageLabel: "Нигоҳдории пулакӣ",
    unsetDays: "Номуайян",
    priorityLabel: "Афзалият",
  },
  ru: {
    title: "Карго и перевозчики (A04.1)",
    subtitle: "Тарифы, сроки, пункты выдачи и дни хранения настраивает только владелец.",
    storageNotice: "Для хранения указываются только бесплатные и платные дни — плата за хранение не рассчитывается.",
    emptyState: "Перевозчики ещё не добавлены.",
    modeOrdinary: "Обычная",
    modeAir: "Авиа",
    statusActive: "Активен",
    statusDisabled: "Отключён",
    statusDraft: "Черновик",
    statusArchived: "Архив",
    tariffLabel: "Тариф",
    etaLabel: "Срок (ETA)",
    daysUnit: "дн.",
    freeStorageLabel: "Бесплатное хранение",
    paidStorageLabel: "Платное хранение",
    unsetDays: "Не указано",
    priorityLabel: "Приоритет",
  },
};


export const UZ_CARRIERS_COPY: CarriersCopy = {
  title: "Карго маълумотномаси",
  subtitle: "Тариф, муддат, олиш нуқтаси ва сақлаш кунлари",
  storageNotice: "Бу ерда сақлаш кунлари кўрсатилади. Сақлаш ҳақи ҳисобланмайди.",
  emptyState: "Ҳали карго хизмати қўшилмаган.",
  modeOrdinary: "Оддий",
  modeAir: "Авиа",
  statusActive: "Фаол",
  statusDisabled: "Ўчирилган",
  statusDraft: "Қоралама",
  statusArchived: "Архивда",
  tariffLabel: "Тариф",
  etaLabel: "Тахминий муддат",
  daysUnit: "кун",
  freeStorageLabel: "Бепул сақлаш",
  paidStorageLabel: "Пулли сақлаш",
  unsetDays: "Кўрсатилмаган",
  priorityLabel: "Устуворлик",
};

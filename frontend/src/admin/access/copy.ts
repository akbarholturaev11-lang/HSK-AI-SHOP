// Step 3.2. TJ/RU text for operator sign-in, enrollment and A01.2.
// Board strings come from openspec/changes/hsk-ai-shop-discovery/copy-tj-ru.md
// (A01.2 and §6 of responsive-and-states.md). Strings marked ‡ are new agent
// wording for states the Penpot boards do not draw, decided by default on
// 2026-12-18 and not yet reviewed by the owner. Task 6.1 moves all of this to
// frontend/src/locales/.

export type Lang = "tj" | "ru";

export const LANGS: readonly Lang[] = ["tj", "ru"];

const tj = {
  langLabel: "TJ",
  htmlLang: "tg",
  // A01.2 board.
  breadcrumb: "Идоракунӣ    /    Дастрасӣ ва амният",
  title: "Танзимоти мағоза",
  accessAndService: "Дастрасӣ ва хизматрасонӣ",
  accessControl: "Назорати дастрасӣ",
  accessTab: "Дастрасӣ",
  servicesTab: "Хидматҳо",
  notificationsTab: "Огоҳиномаҳо",
  historyLink: "Таърихи огоҳиҳо",
  financeLink: "Танзимоти молия",
  carriersLink: "Феҳристи карго",
  codesLink: "Рамзҳои оммавӣ",
  statusUnknown: "Вазъияти таваққуф пурра тасдиқ нашуд.",
  historyUnavailable: "Сабти умумии тағйирот ба ин экран пайваст нест.",
  financeHeading: "Пардохтҳо",
  deliveryHeading: "Интиқол",
  campaignHeading: "Рамзҳо",
  owner: "Соҳиб",
  verifiedAccount: "Ҳисоби тасдиқшуда",
  agent: "Агент",
  agentScope: "Таҳрири лоиҳаҳо  ·  Бе пардохт",
  stopWork: "Боздоштани кор",
  signIn: "Воридшавӣ",
  financeStepUp: "Тасдиқи иловагӣ барои молия",
  status: "Вазъият",
  shopActive: "Мағоза фаъол аст",
  pauseNote:
    "Дар вақти таваққуф фармоишҳои пардохтшуда, кумак, бозпардохт ва хабарҳои муҳим дастрас мемонанд.",
  pause: "Таваққуф",
  // §6 shared states.
  sessionEnded: "Вақти сессия гузашт. Дубора ворид шавед.",
  noPermission: "Ин амал барои шумо дастрас нест.",
  blockError: "Бор кардан нашуд",
  retry: "Аз нав кӯшиш кардан",
  loading: "Бор шуда истодааст",
  offline: "Интернет нест",
  // ‡ New wording.
  scopeNewOrders: "Фармоишҳои нав",
  scopeAutomation: "Кори агент ва хидматҳо",
  stateRunning: "Фаъол",
  statePaused: "Дар таваққуф",
  resume: "Аз нав фаъол кардан",
  resumeHint: "Барои аз нав фаъол кардан калиди дастрасиро тасдиқ кунед.",
  pausedNewOrders: "Фармоишҳои нав дар таваққуф",
  pausedAutomation: "Кори агент ва хидматҳо дар таваққуф",
  passkey: "Калиди дастрасӣ",
  required: "Ҳатмӣ",
  signOut: "Баромадан",
  revisionConflict: "Вазъият тағйир ёфт. Маълумот нав карда шуд.",
  stepUpFailed: "Тасдиқ нашуд. Аз нав кӯшиш кунед.",
  signInLead: "Бо калиди дастрасии худ ворид шавед.",
  signInAction: "Ворид шудан",
  signInFailed: "Ворид шудан нашуд. Аз нав кӯшиш кунед.",
  unsupported: "Ин браузер калиди дастрасиро дастгирӣ намекунад.",
  enrollTitle: "Калиди дастрасии нав",
  enrollLead: "Барои ворид шудан ба идоракунӣ калиди дастрасӣ созед.",
  enrollAction: "Сохтани калид",
  enrollDone: "Калид сохта шуд. Акнун ворид шавед.",
  enrollInvalid: "Ин пайванд кор намекунад ё вақташ гузаштааст.",
};

export type Copy = typeof tj;

const ru: Copy = {
  langLabel: "RU",
  htmlLang: "ru",
  breadcrumb: "Управление    /    Доступ и безопасность",
  title: "Настройки магазина",
  accessAndService: "Доступ и обслуживание",
  accessControl: "Контроль доступа",
  accessTab: "Доступ",
  servicesTab: "Сервисы",
  notificationsTab: "Уведомления",
  historyLink: "История уведомлений",
  financeLink: "Настройки финансов",
  carriersLink: "Каталог перевозчиков",
  codesLink: "Публичные коды",
  statusUnknown: "Статус паузы подтверждён не полностью.",
  historyUnavailable: "Общий журнал изменений к этому экрану не подключён.",
  financeHeading: "Оплаты",
  deliveryHeading: "Доставка",
  campaignHeading: "Коды",
  owner: "Владелец",
  verifiedAccount: "Подтверждённый аккаунт",
  agent: "Агент",
  agentScope: "Правка черновиков  ·  Без оплаты",
  stopWork: "Остановка работы",
  signIn: "Вход",
  financeStepUp: "Дополнительное подтверждение для финансов",
  status: "Статус",
  shopActive: "Магазин работает",
  pauseNote:
    "Во время паузы оплаченные заказы, поддержка, возвраты и важные уведомления остаются доступны.",
  pause: "Пауза",
  sessionEnded: "Сессия истекла. Войдите снова.",
  noPermission: "Это действие вам недоступно.",
  blockError: "Не удалось загрузить",
  retry: "Повторить",
  loading: "Загрузка",
  offline: "Нет подключения к интернету",
  scopeNewOrders: "Новые заказы",
  scopeAutomation: "Работа агента и сервисов",
  stateRunning: "Работает",
  statePaused: "На паузе",
  resume: "Возобновить",
  resumeHint: "Для возобновления подтвердите ключом доступа.",
  pausedNewOrders: "Новые заказы на паузе",
  pausedAutomation: "Работа агента и сервисов на паузе",
  passkey: "Ключ доступа",
  required: "Обязательно",
  signOut: "Выйти",
  revisionConflict: "Статус изменился. Данные обновлены.",
  stepUpFailed: "Подтверждение не прошло. Попробуйте снова.",
  signInLead: "Войдите с помощью своего ключа доступа.",
  signInAction: "Войти",
  signInFailed: "Не удалось войти. Попробуйте снова.",
  unsupported: "Этот браузер не поддерживает ключи доступа.",
  enrollTitle: "Новый ключ доступа",
  enrollLead: "Создайте ключ доступа для входа в управление.",
  enrollAction: "Создать ключ",
  enrollDone: "Ключ создан. Теперь войдите.",
  enrollInvalid: "Ссылка недействительна или устарела.",
};

export const COPY: Record<Lang, Copy> = { tj, ru };

const LANG_KEY = "hsk_shop_lang";

// TJ first (owner decision 2026-12-17); the choice is kept on this device.
export function initialLang(storage: Pick<Storage, "getItem"> | undefined): Lang {
  try {
    return storage?.getItem(LANG_KEY) === "ru" ? "ru" : "tj";
  } catch {
    return "tj";
  }
}

export function saveLang(storage: Pick<Storage, "setItem"> | undefined, lang: Lang): void {
  try {
    storage?.setItem(LANG_KEY, lang);
  } catch {
    // Language can still be changed for the current page.
  }
}

// Owner-approved admin chrome. Buyer/storefront locales remain unchanged.
export const ADMIN_ACCESS_UZ: Copy = {
  langLabel: "Ўзбекча", htmlLang: "uz-Cyrl", breadcrumb: "",
  title: "Созламалар", accessAndService: "Кириш ва хизматлар", accessControl: "Кириш назорати",
  accessTab: "Кириш", servicesTab: "Хизматлар", notificationsTab: "Хабарлар",
  historyLink: "Хабарлар тарихи", financeLink: "Молия созламалари",
  carriersLink: "Карго маълумотномаси", codesLink: "Товар кодлари",
  statusUnknown: "Тўхтатиш ҳолати тўлиқ тасдиқланмади.", historyUnavailable: "Умумий ўзгаришлар тарихи бу экранга уланмаган.",
  financeHeading: "Тўловлар", deliveryHeading: "Етказиш", campaignHeading: "Товар кодлари",
  owner: "Эгаси", verifiedAccount: "Тасдиқланган ҳисоб", agent: "Агент", agentScope: "Рухсат берилган каталог амаллари",
  stopWork: "Ишни тўхтатиш", signIn: "Кириш", financeStepUp: "Молиявий амалларни тасдиқлаш",
  status: "Ҳолат", shopActive: "Дўкон фаол",
  pauseNote: "Тўхтатилганда ҳам тўланган буюртмалар, ёрдам, пул қайтариш ва муҳим хабарлар очиқ қолади.",
  pause: "Тўхтатиш", sessionEnded: "Сессия тугади. Қайта киринг.", noPermission: "Бу амалга рухсатингиз йўқ.",
  blockError: "Маълумот юкланмади.", retry: "Қайта уриниш", loading: "Юкланяпти", offline: "Интернетга уланмаган.",
  scopeNewOrders: "Янги буюртмалар", scopeAutomation: "Агент ва хизматлар",
  stateRunning: "Фаол", statePaused: "Тўхтатилган", resume: "Давом эттириш",
  resumeHint: "Давом эттириш учун кириш калити билан тасдиқланг.", pausedNewOrders: "Янги буюртмалар тўхтатилган",
  pausedAutomation: "Агент ва хизматлар тўхтатилган", passkey: "Кириш калити", required: "Мажбурий",
  signOut: "Чиқиш", revisionConflict: "Ҳолат ўзгарди. Маълумот янгиланди.", stepUpFailed: "Тасдиқланмади. Қайта урининг.",
  signInLead: "Кириш калитингиздан фойдаланинг.", signInAction: "Кириш",
  signInFailed: "Кириб бўлмади. Қайта урининг.", unsupported: "Бу браузер кириш калитини қўлламайди.",
  enrollTitle: "Янги кириш калити", enrollLead: "Админ панелга кириш учун калит яратинг.", enrollAction: "Калит яратиш",
  enrollDone: "Калит яратилди. Энди киришингиз мумкин.", enrollInvalid: "Ҳавола яроқсиз ёки муддати ўтган.",
};

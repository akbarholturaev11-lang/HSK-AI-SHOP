// Step 6.1: Approved Tajik (TJ) customer and shared-state copy.
// Sources: openspec/changes/hsk-ai-shop-discovery/copy-tj-ru.md and
// responsive-and-states.md §6. TJ is the primary language (owner decision 2026-12-17).

export const tj = {
  locale: {
    code: "tj",
    label: "TJ",
    htmlLang: "tg",
    languageName: "Тоҷикӣ",
    settingLabel: "Забон  ·  Тоҷикӣ",
    switchToOther: "Иваз кардани забон ба русӣ",
  },
  nav: {
    ariaLabel: "Паймоиши асосӣ",
    home: "Асосӣ",
    order: "Фармоиш додан",
    profile: "Профил",
    back: "Бозгашт",
    close: "Пӯшидан",
  },
  categories: {
    all: "Ҳама",
    writing: "Хат",
    memorization: "Ҳифз",
    books: "Китобҳо",
    sets: "Маҷмуаҳо",
  },
  offer: {
    laklakInStock: "LakLak · дар фурӯш",
    chinaPreorder: "Аз Чин · пешфармоиш",
    outOfStock: "Дар фурӯш нест",
    unavailable: "Ҳанӯз дастрас нест",
    unverified: "Санҷиш лозим",
    priceFrom: "аз {price}",
    lastCheck: "Санҷиши охир · {time}",
  },
  card: {
    openProduct: "Кушодани {title}",
    addFavorite: "Ба писандидаҳо илова кардан",
    removeFavorite: "Аз писандидаҳо гирифтан",
    signInToSave: "Барои сабт ворид шавед",
    noImage: "Акс ҳоло нест",
  },
  search: {
    placeholder: "Ҷустуҷӯи мол",
    clear: "Пок кардан",
    modeLaklak: "LakLak",
    modeChina: "Аз Чин",
    filter: "Филтр",
    sortRelevance: "Аз рӯи мувофиқат",
    recentSearches: "Ҷустуҷӯҳои охирин",
  },
  states: {
    loading: "Бор шуда истодааст",
    refreshing: "Навсозӣ",
    offlineTitle: "Интернет нест",
    offlineBody: "Маълумоти воридкардаатон нест намешавад.",
    blockError: "Бор кардан нашуд",
    retry: "Аз нав кӯшиш кардан",
    emptyList: "Ҳоло маълумот нест",
    emptyAfterFilter: "Бо ин филтр чизе ёфт нашуд.",
    resetFilter: "Пок кардан",
    noMatchTitle: "Мол ёфт нашуд",
    noMatchBody: "Ин молро аз Чин фармоиш диҳед.",
    noMatchSub: "Мо имкони харидро месанҷем.",
    noMatchCta: "Аз Чин фармоиш додан",
    unknownResult: "Натиҷа ҳоло маълум нест. Мо онро месанҷем.",
    checkStatus: "Санҷидани ҳолат",
    sessionEnded: "Вақти сессия гузашт. Дубора ворид шавед.",
    noPermission: "Ин амал барои шумо дастрас нест.",
    signInRequired: "Бо ҳисоби HSK AI ворид шавед. Баъд ба саҳифаи пешина бармегардед.",
    cancel: "Бекор кардан",
    confirm: "Тасдиқ кардан",
    dismiss: "Пӯшидан",
    quantityDecrease: "Кам кардан",
    quantityIncrease: "Зиёд кардан",
    quantityLabel: "Миқдор",
  },
} as const;

export type LocaleMessages = {
  readonly locale: {
    readonly code: "tj" | "ru";
    readonly label: string;
    readonly htmlLang: "tg" | "ru";
    readonly languageName: string;
    readonly settingLabel: string;
    readonly switchToOther: string;
  };
  readonly nav: Record<keyof typeof tj.nav, string>;
  readonly categories: Record<keyof typeof tj.categories, string>;
  readonly offer: Record<keyof typeof tj.offer, string>;
  readonly card: Record<keyof typeof tj.card, string>;
  readonly search: Record<keyof typeof tj.search, string>;
  readonly states: Record<keyof typeof tj.states, string>;
};

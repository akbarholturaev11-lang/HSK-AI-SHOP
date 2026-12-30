// Modern Edge SEO & GEO configuration for HSK AI Shop (PLAN S01.01, S01.03, S02.04, S04.05).
// Strictly Tajik (tg) primary and Russian (ru) secondary — no Uzbek in Shop SEO copy.

export type SeoLang = "tg" | "ru";

export const SHOP_BRAND = {
  name: "HSK AI Shop",
  legalParentName: "HSK AI",
  parentUrl: "https://hskai.app",
  instagramHandle: "@hskai.shop",
  telegramHandle: "@hskaishop",
  currency: "TJS",
  country: "TJ",
  logoPath: "/icons/shop-icon.svg",
  defaultOgImagePath: "/og-shop.png",
  defaultOgImageWidth: 1200,
  defaultOgImageHeight: 630,
  sameAs: ["https://hskai.app"] as readonly string[],
} as const;

export const PRIVATE_NOINDEX_PREFIXES: readonly string[] = [
  "/admin",
  "/orders",
  "/profile",
  "/favorites",
  "/returns",
  "/payments",
  "/addresses",
  "/settings",
  "/notifications",
  "/rewards",
  "/auth",
  "/legal",
  "/api/",
];

export interface LocalizedText {
  readonly tg: string;
  readonly ru: string;
}

/** Ways to buy that are open now. Search answers never promise a closed one. */
export interface OpenChannels { readonly china: boolean; readonly custom: boolean }
export interface FaqItem {
  readonly question: LocalizedText;
  readonly answer: LocalizedText;
  readonly needs?: keyof OpenChannels;
}
export const openFaqs = (items: readonly FaqItem[], open: OpenChannels) => items.filter((item) => !item.needs || open[item.needs]);

export const STATIC_SEO_COPY = {
  home: {
    title: {
      tg: "HSK AI Shop — Китоб ва молҳои HSK дар Тоҷикистон",
      ru: "HSK AI Shop — Товары для HSK в Таджикистане",
    },
    description: {
      tg: "Китобҳои HSK, дафтарҳои хат ва кортҳои луғат бо TJS. Хариди фаврӣ дар LakLak ё пешфармоиш аз Чин ба Тоҷикистон.",
      ru: "Учебники HSK, прописи и карточки слов в сомони (TJS). В наличии на LakLak или предзаказ из Китая в Таджикистан.",
    },
  },
  catalog: {
    title: {
      tg: "Каталоги HSK AI Shop — Молҳои чинӣ",
      ru: "Каталог HSK AI Shop — Всё для HSK",
    },
    description: {
      tg: "Молҳои санҷидашуда барои HSK: китобҳо, хат, ҳифз ва маҷмуаҳо. Нархи шаффоф бо TJS ва расонидан дар Тоҷикистон.",
      ru: "Проверенные товары для HSK: учебники, прописи, карточки и наборы. Прозрачные цены в TJS, доставка по Таджикистану.",
    },
  },
  order: {
    title: {
      tg: "Фармоиш аз Чин — HSK AI Shop",
      ru: "Заказ из Китая — HSK AI Shop",
    },
    description: {
      tg: "Моли дилхоҳро аз Чин фармоиш диҳед: санҷиши таъминкунанда, ҳисоби дақиқ бо TJS ва пайгирӣ то Тоҷикистон.",
      ru: "Закажите нужный товар из Китая: проверка поставщика, точный расчёт в TJS и отслеживание доставки в Таджикистан.",
    },
  },
  support: {
    title: {
      tg: "Кӯмак ва саволҳо — HSK AI Shop",
      ru: "Помощь и вопросы — HSK AI Shop",
    },
    description: {
      tg: "Ҷавобҳои кӯтоҳ дар бораи LakLak, пешфармоиш аз Чин, расонидан ба Тоҷикистон, пардохт ва баргардонидан.",
      ru: "Короткие ответы о LakLak, предзаказе из Китая, доставке в Таджикистан, оплате и возврате товаров.",
    },
  },
} as const;

export const CATEGORY_SEO_DESCRIPTIONS: Readonly<Record<string, LocalizedText>> = {
  writing: {
    tg: "Дафтарҳои машқи иероглиф, қаламҳо ва тахтаҳои навиштан барои омӯзиши хатти чинӣ дар Тоҷикистон.",
    ru: "Прописи для иероглифов, ручки и доски для практики китайского письма с доставкой в Таджикистан.",
  },
  memorization: {
    tg: "Кортҳои луғат, часпонакҳо ва маркерҳо барои ҳифзи самараноки калимаҳои HSK ва иероглифҳо.",
    ru: "Карточки слов, стикеры и маркеры для эффективного запоминания лексики HSK и иероглифов.",
  },
  books: {
    tg: "Китобҳои дарсии HSK 2.0 ва HSK 3.0, дастурҳои грамматика ва маводи иловагии омӯзиши забони чинӣ.",
    ru: "Учебники HSK 2.0 и HSK 3.0, пособия по грамматике и дополнительные материалы для изучения китайского.",
  },
  sets: {
    tg: "Маҷмуаҳои омодаи таълимӣ барои оғози омӯзиши забони чинӣ ва омодагӣ ба имтиҳони HSK.",
    ru: "Готовые учебные наборы для старта в китайском языке и подготовки к экзамену HSK.",
  },
};

// Truthful, policy-aligned FAQs (PLAN S01.03, S01.05, S07.01a) — zero fabricated guarantees.
export const SUPPORT_FAQS: readonly FaqItem[] = [
  {
    needs: "china",
    question: {
      tg: "Фарқи байни молҳои LakLak ва пешфармоиш аз Чин чист?",
      ru: "В чём разница между товарами на LakLak и предзаказом из Китая?",
    },
    answer: {
      tg: "Молҳои LakLak аллакай дар Тоҷикистон дар фурӯш мебошанд ва хариду расонидани онҳо бевосита тавассути LakLak анҷом мешавад. Пешфармоиш аз Чин бевосита тавассути HSK AI Shop бо нархи дақиқи сомонӣ (TJS) ва мӯҳлати тахминии расонидан тартиб дода мешавад.",
      ru: "Товары на LakLak уже находятся в продаже в Таджикистане, и их оформление проходит на стороне LakLak. Предзаказ из Китая оформляется через HSK AI Shop с фиксированной итоговой ценой в TJS и расчётным сроком доставки.",
    },
  },
  {
    question: {
      tg: "Оё барои харид доштани аккаунти омӯзишии HSK AI ҳатмист?",
      ru: "Нужен ли учебный аккаунт HSK AI для покупки в магазине?",
    },
    answer: {
      tg: "Не. Дидани каталог барои ҳама кушода аст ва шумо метавонед бидуни доштани профили омӯзишӣ тавассути LakLak харед ё дар HSK AI Shop фармоиш диҳед.",
      ru: "Нет. Просмотр каталога открыт для всех, и вы можете покупать на LakLak или оформлять заказы в HSK AI Shop без учебного профиля HSK AI.",
    },
  },
  {
    needs: "china",
    question: {
      tg: "Мӯҳлати расонидани пешфармоиш аз Чин ба Тоҷикистон чанд рӯз аст?",
      ru: "Сколько дней занимает доставка предзаказа из Китая в Таджикистан?",
    },
    answer: {
      tg: "Мӯҳлати тахминии расонидани стандартии карго одатан 25–35 рӯзро ташкил медиҳад. Мӯҳлати дақиқ ва нуқтаи гирифтани мол пеш аз тасдиқи фармоиш нишон дода мешавад.",
      ru: "Ориентировочный срок стандартной карго-доставки обычно составляет 25–35 дней. Точные условия, срок и пункт выдачи показываются до подтверждения заказа.",
    },
  },
  {
    needs: "custom",
    question: {
      tg: "Оё метавонам молеро, ки дар каталог нест, аз Чин фармоиш диҳам?",
      ru: "Можно ли заказать из Китая товар, которого нет в каталоге?",
    },
    answer: {
      tg: "Бале. Дар бахши «Фармоиш додан» номи мол, шумора ва дар сурати мавҷудият акс ё пайвандро фиристед. Мо мавҷудият, мутобиқат ва нархи ниҳоиро месанҷем ва пешниҳодро ба шумо мефиристем.",
      ru: "Да. В разделе «Заказать» укажите название товара, количество и при наличии фото или ссылку. Мы проверим наличие, допустимость и итоговую стоимость, после чего направим расчёт.",
    },
  },
];

export const ORDER_FAQS: readonly FaqItem[] = [
  {
    question: {
      tg: "Оё фиристодани дархости фармоиши инфиродӣ пардохти фаврӣ талаб мекунад?",
      ru: "Нужно ли оплачивать индивидуальный запрос сразу при отправке?",
    },
    answer: {
      tg: "Не. Дар марҳилаи дархост пардохт гирифта намешавад. Аввал таъминкунанда, мутобиқати мол ва нархи ниҳоӣ бо TJS санҷида мешавад, сипас шумо пеш аз пардохт шартҳоро мебинед ва тасдиқ мекунед.",
      ru: "Нет. На этапе запроса оплата не взимается. Сначала проверяются поставщик, допустимость товара и итоговая цена в TJS, после чего вы видите все условия до оплаты.",
    },
  },
  {
    question: {
      tg: "Фармоишро чӣ гуна пайгирӣ кардан мумкин аст?",
      ru: "Как отслеживать статус заказа из Китая?",
    },
    answer: {
      tg: "Ҳолати фармоиш ва рамзи пайгирии ширкати карго дар бахши «Фармоишҳои ман» дар сайт ва тавассути огоҳиномаҳои тасдиқшудаи Telegram ё Web Push нишон дода мешавад.",
      ru: "Статус заказа и трек-код карго-компании отображаются в разделе «Мои заказы» на сайте, а также приходят через подключённые уведомления в Telegram или Web Push.",
    },
  },
];

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Serializes JSON-LD safely for embedding inside <script type="application/ld+json">.
// Escapes `<`, `>`, `&`, and line/paragraph separators so no title/description can break out of <script>.
export function safeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function formatMinorTjsForSchema(minor: number): string {
  const rounded = Math.round(minor);
  const whole = Math.floor(rounded / 100);
  const frac = rounded % 100;
  return `${whole}.${String(frac).padStart(2, "0")}`;
}

export function formatMinorTjsDisplay(minor: number): string {
  const rounded = Math.round(minor);
  const whole = Math.floor(rounded / 100);
  const frac = rounded % 100;
  return frac === 0 ? `${whole} TJS` : `${whole}.${String(frac).padStart(2, "0")} TJS`;
}

export function normalizeBasePath(path: string): { lang: SeoLang; basePath: string } {
  const clean = path === "" ? "/" : path.startsWith("/") ? path : `/${path}`;
  if (clean === "/ru") return { lang: "ru", basePath: "/" };
  if (clean.startsWith("/ru/")) return { lang: "ru", basePath: clean.slice(3) };
  if (clean === "/tg") return { lang: "tg", basePath: "/" };
  if (clean.startsWith("/tg/")) return { lang: "tg", basePath: clean.slice(3) };
  return { lang: "tg", basePath: clean };
}

export function localizedUrl(origin: string, basePath: string, lang: SeoLang): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const cleanBase = basePath === "/" ? "/" : basePath.replace(/\/+$/, "");
  if (lang === "ru") {
    return cleanBase === "/" ? `${cleanOrigin}/ru` : `${cleanOrigin}/ru${cleanBase}`;
  }
  return cleanBase === "/" ? `${cleanOrigin}/` : `${cleanOrigin}${cleanBase}`;
}

export function isPrivatePath(pathname: string): boolean {
  const { basePath } = normalizeBasePath(pathname);
  return PRIVATE_NOINDEX_PREFIXES.some(
    (prefix) => basePath === prefix || basePath.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`),
  );
}

export const HSK_LEVELS = [1, 2, 3, 4, 5, 6] as const;
export type HskLevel = (typeof HSK_LEVELS)[number];

export interface HskLevelSeoCopy {
  readonly heading: LocalizedText;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
}

export interface HowToStepItem {
  readonly name: LocalizedText;
  readonly text: LocalizedText;
}

export interface SeoVerificationCodes {
  readonly googleSite?: string;
  readonly yandexSite?: string;
  readonly bingSite?: string;
}

export const HSK_LEVEL_SEO: Readonly<Record<HskLevel, HskLevelSeoCopy>> = {
  1: {
    heading: { tg: "Молҳо барои HSK 1", ru: "Товары для HSK 1" },
    title: {
      tg: "HSK 1 — Китоб ва молҳо дар Тоҷикистон | HSK AI Shop",
      ru: "HSK 1 — Учебники и товары в Таджикистане | HSK AI Shop",
    },
    description: {
      tg: "Китобҳои HSK 1, дафтарҳои хат ва кортҳои иероглиф барои шурӯъкунандагон бо TJS. LakLak ё пешфармоиш аз Чин.",
      ru: "Учебники HSK 1, прописи и карточки иероглифов для начинающих в TJS. Наличие на LakLak или предзаказ из Китая.",
    },
  },
  2: {
    heading: { tg: "Молҳо барои HSK 2", ru: "Товары для HSK 2" },
    title: {
      tg: "HSK 2 — Китоб ва молҳо дар Тоҷикистон | HSK AI Shop",
      ru: "HSK 2 — Учебники и товары в Таджикистане | HSK AI Shop",
    },
    description: {
      tg: "Китобҳои дарсии HSK 2, дафтарҳои машқ ва кортҳои луғат бо нархи шаффофи TJS ва расонидан ба Тоҷикистон.",
      ru: "Учебники HSK 2, рабочие тетради и карточки слов с прозрачными ценами в TJS и доставкой в Таджикистан.",
    },
  },
  3: {
    heading: { tg: "Молҳо барои HSK 3", ru: "Товары для HSK 3" },
    title: {
      tg: "HSK 3 — Китоб ва молҳо дар Тоҷикистон | HSK AI Shop",
      ru: "HSK 3 — Учебники и товары в Таджикистане | HSK AI Shop",
    },
    description: {
      tg: "Китобҳои HSK 3, дастурҳои грамматика ва маҷмуаҳои омодагӣ ба имтиҳон бо TJS. Харид дар LakLak ё аз Чин.",
      ru: "Учебники HSK 3, пособия по грамматике и наборы для подготовки к экзамену в TJS. LakLak или предзаказ из Китая.",
    },
  },
  4: {
    heading: { tg: "Молҳо барои HSK 4", ru: "Товары для HSK 4" },
    title: {
      tg: "HSK 4 — Китоб ва молҳо дар Тоҷикистон | HSK AI Shop",
      ru: "HSK 4 — Учебники и товары в Таджикистане | HSK AI Shop",
    },
    description: {
      tg: "Китобҳои HSK 4, китобҳои машқ ва луғатҳо барои сатҳи миёна бо TJS ва расонидан ба Тоҷикистон.",
      ru: "Учебники HSK 4, рабочие тетради и словари для среднего уровня в TJS с доставкой по Таджикистану.",
    },
  },
  5: {
    heading: { tg: "Молҳо барои HSK 5", ru: "Товары для HSK 5" },
    title: {
      tg: "HSK 5 — Китоб ва молҳо дар Тоҷикистон | HSK AI Shop",
      ru: "HSK 5 — Учебники и товары в Таджикистане | HSK AI Shop",
    },
    description: {
      tg: "Маводи омодагӣ ба HSK 5: китобҳои дарсӣ, тестҳо ва луғатҳои махсус бо TJS дар HSK AI Shop.",
      ru: "Материалы для подготовки к HSK 5: учебники, тесты и словари в TJS в HSK AI Shop с доставкой в Таджикистан.",
    },
  },
  6: {
    heading: { tg: "Молҳо барои HSK 6", ru: "Товары для HSK 6" },
    title: {
      tg: "HSK 6 — Китоб ва молҳо дар Тоҷикистон | HSK AI Shop",
      ru: "HSK 6 — Учебники и товары в Таджикистане | HSK AI Shop",
    },
    description: {
      tg: "Китобҳо ва маҷмуаҳои сатҳи олии HSK 6 бо нархи TJS — санҷиши таъминкунанда ва расонидан ба Тоҷикистон.",
      ru: "Учебники и комплекты продвинутого уровня HSK 6 в TJS — проверка поставщика и доставка в Таджикистан.",
    },
  },
};

export const ORDER_HOWTO_STEPS: readonly HowToStepItem[] = [
  {
    name: { tg: "Пайванд ё акси молро фиристед", ru: "Отправьте ссылку или фото товара" },
    text: {
      tg: "Дар саҳифаи фармоиш пайванд, акс ё номи моли дилхоҳро аз Чин бо миқдор ва шаҳри гирифтан ворид кунед.",
      ru: "На странице заказа укажите ссылку, фото или название нужного товара из Китая, количество и город получения.",
    },
  },
  {
    name: { tg: "Санҷиш ва ҳисоби дақиқ бо TJS", ru: "Проверка и точный расчёт в TJS" },
    text: {
      tg: "Таъминкунанда, мавҷудият ва нархи ниҳоии расонидан то Тоҷикистон бо сомонӣ (TJS) пеш аз пардохт пешниҳод мешавад.",
      ru: "Проверяем поставщика и наличие, после чего сообщаем итоговую цену с доставкой в Таджикистан в сомони (TJS) до оплаты.",
    },
  },
  {
    name: { tg: "Тасдиқ ва пардохт", ru: "Подтверждение и оплата" },
    text: {
      tg: "Танҳо пас аз тасдиқи шартҳо ва нархи шаффоф фармоиш бо TJS пардохт ва ба харид равона карда мешавад.",
      ru: "Только после вашего согласия с условиями и ценой заказ оплачивается в TJS и передаётся в выкуп.",
    },
  },
  {
    name: { tg: "Пайгирӣ то Тоҷикистон", ru: "Отслеживание до Таджикистана" },
    text: {
      tg: "Ҳар як марҳилаи харид, анбори Чин ва расидани бор ба Тоҷикистон дар саҳифаи фармоишҳо намоён аст.",
      ru: "Каждый этап выкупа, склада в Китае и прибытия груза в Таджикистан отображается в разделе ваших заказов.",
    },
  },
];

export function parseHskLevel(raw: string): HskLevel | null {
  if (!/^[1-6]$/.test(raw)) return null;
  return Number(raw) as HskLevel;
}

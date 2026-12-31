// Client-side SPA SEO metadata & JSON-LD builders for HSK AI Shop (PLAN S01.01, S01.03, S02.04, S04.05).
// Strictly TJ (tg) primary and RU (ru) secondary — no Uzbek in Shop SEO copy.
import type { PublicProductDetailResponse, PublicProductOffer } from "@hsk-ai-shop/shared";
import type { Lang } from "../locales";

export interface ClientSeoAlternates {
  readonly tg: string;
  readonly ru: string;
  readonly xDefault: string;
}

export interface ClientSeoMeta {
  readonly htmlLang: "tg" | "ru" | "uz-Cyrl";
  readonly title: string;
  readonly description: string;
  readonly canonical: string;
  readonly alternates?: ClientSeoAlternates;
  readonly robots: string;
  readonly ogType: "website" | "product";
  readonly ogImage?: string;
  readonly ogImageAlt?: string;
  readonly productPrice?: { readonly amount: string; readonly currency: "TJS" };
  readonly jsonLd?: Record<string, unknown>;
}

const SCHEMA_CONTEXT = "https://schema.org";
const BRAND_NAME = "HSK AI Shop";
const DEFAULT_OG_IMAGE_PATH = "/og-shop.png";

export const PRIVATE_ROUTES: readonly string[] = [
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
];

function cleanOrigin(origin: string): string {
  return origin.replace(/\/+$/, "");
}

export function localizedHref(origin: string, basePath: string, lang: Lang): string {
  const base = basePath === "/" ? "/" : basePath.replace(/\/+$/, "");
  const root = cleanOrigin(origin);
  if (lang === "ru") return base === "/" ? `${root}/ru` : `${root}/ru${base}`;
  return base === "/" ? `${root}/` : `${root}${base}`;
}

export function buildAlternates(origin: string, basePath: string): ClientSeoAlternates {
  const tg = localizedHref(origin, basePath, "tj");
  const ru = localizedHref(origin, basePath, "ru");
  return { tg, ru, xDefault: tg };
}

function formatSchemaPrice(minor: number): string {
  const rounded = Math.round(minor);
  const whole = Math.floor(rounded / 100);
  const frac = rounded % 100;
  return `${whole}.${String(frac).padStart(2, "0")}`;
}

function formatDisplayPrice(minor: number): string {
  const rounded = Math.round(minor);
  const whole = Math.floor(rounded / 100);
  const frac = rounded % 100;
  return frac === 0 ? `${whole} TJS` : `${whole}.${String(frac).padStart(2, "0")} TJS`;
}

function mapAvailability(offer: Pick<PublicProductOffer, "channel" | "availability" | "fresh" | "action">): string {
  if (offer.action === null) return `${SCHEMA_CONTEXT}/OutOfStock`;
  if (offer.channel === "laklak") {
    return offer.fresh && offer.availability === "in_stock"
      ? `${SCHEMA_CONTEXT}/InStock`
      : `${SCHEMA_CONTEXT}/OutOfStock`;
  }
  return offer.channel === "china" ? `${SCHEMA_CONTEXT}/PreOrder` : `${SCHEMA_CONTEXT}/OutOfStock`;
}

export function isPrivateClientRoute(pathname: string): boolean {
  const stripped = pathname.startsWith("/ru/") ? pathname.slice(3) : pathname === "/ru" ? "/" : pathname;
  return PRIVATE_ROUTES.some((p) => stripped === p || stripped.startsWith(`${p}/`));
}

export function buildHomeSeo(origin: string, lang: Lang): ClientSeoMeta {
  const root = cleanOrigin(origin);
  const title =
    lang === "ru"
      ? "HSK AI Shop — Товары для HSK в Таджикистане"
      : "HSK AI Shop — Китоб ва молҳои HSK дар Тоҷикистон";
  const description =
    lang === "ru"
      ? "Учебники HSK, прописи и карточки слов в сомони (TJS). В наличии на LakLak или предзаказ из Китая в Таджикистан."
      : "Китобҳои HSK, дафтарҳои хат ва кортҳои луғат бо TJS. Хариди фаврӣ дар LakLak ё пешфармоиш аз Чин ба Тоҷикистон.";
  return {
    htmlLang: lang === "ru" ? "ru" : "tg",
    title,
    description,
    canonical: localizedHref(root, "/", lang),
    alternates: buildAlternates(root, "/"),
    robots: "index, follow, max-image-preview:large",
    ogType: "website",
    ogImage: `${root}${DEFAULT_OG_IMAGE_PATH}`,
    ogImageAlt: BRAND_NAME,
  };
}

export function buildCategorySeo(
  origin: string,
  lang: Lang,
  category: { readonly slug: string; readonly label_tj: string; readonly label_ru: string },
): ClientSeoMeta {
  const root = cleanOrigin(origin);
  const label = lang === "ru" ? category.label_ru : category.label_tj;
  const basePath = `/catalog/${category.slug}`;
  const title =
    lang === "ru"
      ? `${label} для изучения китайского языка — HSK AI Shop`
      : `${label} барои омӯзиши забони чинӣ — HSK AI Shop`;
  const description =
    lang === "ru"
      ? `Категория «${label}» в HSK AI Shop: товары для HSK и китайского языка с доставкой в Таджикистан.`
      : `Бахши «${label}» дар HSK AI Shop: молҳо барои HSK ва забони чинӣ бо расонидан ба Тоҷикистон.`;
  return {
    htmlLang: lang === "ru" ? "ru" : "tg",
    title,
    description,
    canonical: localizedHref(root, basePath, lang),
    alternates: buildAlternates(root, basePath),
    robots: "index, follow, max-image-preview:large",
    ogType: "website",
    ogImage: `${root}${DEFAULT_OG_IMAGE_PATH}`,
    ogImageAlt: label,
  };
}

export function buildProductSeo(
  origin: string,
  lang: Lang,
  product: PublicProductDetailResponse,
): ClientSeoMeta {
  const root = cleanOrigin(origin);
  const basePath = `/p/${product.slug}`;
  const canonical = localizedHref(root, basePath, lang);
  const name = lang === "ru" ? product.title_ru : product.title_tj;
  const primarySku = product.skus[0];
  const primaryOffer =
    primarySku?.offers.find((o) => o.channel === "laklak" && o.action !== null && o.availability === "in_stock") ??
    primarySku?.offers.find((o) => o.action !== null) ??
    primarySku?.offers[0];

  const priceSuffix =
    primaryOffer && primaryOffer.action !== null && primaryOffer.price_tjs_minor !== null
      ? ` — ${formatDisplayPrice(primaryOffer.price_tjs_minor)}`
      : "";

  const rawDesc = (lang === "ru" ? product.description_ru : product.description_tj)?.trim();
  const description =
    rawDesc && rawDesc.length > 0
      ? rawDesc.slice(0, 160)
      : lang === "ru"
        ? `${name} в HSK AI Shop${priceSuffix}. Доставка по Таджикистану.`
        : `${name} дар HSK AI Shop${priceSuffix}. Расонидан ба Тоҷикистон.`;

  const primaryMedia = primarySku?.media[0];
  const ogImage = primaryMedia ? `${root}${primaryMedia.url}` : `${root}${DEFAULT_OG_IMAGE_PATH}`;
  const ogImageAlt = (lang === "ru" ? primaryMedia?.alt_ru : primaryMedia?.alt_tj) ?? name;

  const offers = product.skus.flatMap((sku) =>
    sku.offers.map((offer) => {
      const node: Record<string, unknown> = {
        "@type": "Offer",
        url: canonical,
        sku: sku.sku_id,
        priceCurrency: "TJS",
        availability: mapAvailability(offer),
      };
      if (offer.action !== null && offer.price_tjs_minor !== null) {
        node["price"] = formatSchemaPrice(offer.price_tjs_minor);
      }
      return node;
    }),
  );

  const jsonLd: Record<string, unknown> = {
    "@context": SCHEMA_CONTEXT,
    "@type": "Product",
    name,
    description,
    url: canonical,
    sku: primarySku?.sku_id ?? product.product_id,
    brand: { "@type": "Brand", name: BRAND_NAME },
    image: primaryMedia ? `${root}${primaryMedia.url}` : undefined,
    offers: offers.length === 1 ? offers[0] : offers.length > 1 ? offers : undefined,
  };

  const productPrice =
    primaryOffer && primaryOffer.action !== null && primaryOffer.price_tjs_minor !== null
      ? { amount: formatSchemaPrice(primaryOffer.price_tjs_minor), currency: "TJS" as const }
      : undefined;

  return {
    htmlLang: lang === "ru" ? "ru" : "tg",
    title: `${name}${priceSuffix} | ${BRAND_NAME}`,
    description,
    canonical,
    alternates: buildAlternates(root, basePath),
    robots: "index, follow, max-image-preview:large",
    ogType: "product",
    ogImage,
    ogImageAlt,
    ...(productPrice ? { productPrice } : {}),
    jsonLd,
  };
}

export function buildPrivateRouteSeo(origin: string, pathname: string, lang: Lang): ClientSeoMeta {
  const root = cleanOrigin(origin);
  return {
    htmlLang: lang === "ru" ? "ru" : "tg",
    title: BRAND_NAME,
    description: "",
    canonical: `${root}${pathname.startsWith("/") ? pathname : `/${pathname}`}`,
    robots: "noindex, nofollow",
    ogType: "website",
  };
}

export function buildHskLevelSeo(origin: string, lang: Lang, level: 1 | 2 | 3 | 4 | 5 | 6): ClientSeoMeta {
  const root = cleanOrigin(origin);
  const basePath = `/hsk/${level}`;
  const title =
    lang === "ru"
      ? `HSK ${level} — Учебники и товары в Таджикистане | ${BRAND_NAME}`
      : `HSK ${level} — Китоб ва молҳо дар Тоҷикистон | ${BRAND_NAME}`;
  const description =
    lang === "ru"
      ? `Учебники, прописи и наборы для подготовки к HSK ${level} в сомони (TJS). Наличие на LakLak или предзаказ из Китая в Таджикистан.`
      : `Китобҳо, дафтарҳои хат ва маҷмуаҳо барои омодагӣ ба HSK ${level} бо сомонӣ (TJS). LakLak ё пешфармоиш аз Чин ба Тоҷикистон.`;
  return {
    htmlLang: lang === "ru" ? "ru" : "tg",
    title,
    description,
    canonical: localizedHref(root, basePath, lang),
    alternates: buildAlternates(root, basePath),
    robots: "index, follow, max-image-preview:large",
    ogType: "website",
    ogImage: `${root}${DEFAULT_OG_IMAGE_PATH}`,
    ogImageAlt: `HSK ${level}`,
  };
}

export function buildOrderSeo(origin: string, lang: Lang): ClientSeoMeta {
  const root = cleanOrigin(origin);
  const basePath = "/order";
  const title =
    lang === "ru"
      ? `Заказ из Китая в Таджикистан — ${BRAND_NAME}`
      : `Фармоиш аз Чин ба Тоҷикистон — ${BRAND_NAME}`;
  const description =
    lang === "ru"
      ? "Индивидуальный заказ товаров из Китая в Таджикистан с проверкой цены в сомони (TJS) до оплаты."
      : "Фармоиши инфиродии молҳо аз Чин ба Тоҷикистон бо санҷиши нарх бо сомонӣ (TJS) пеш аз пардохт.";
  return {
    htmlLang: lang === "ru" ? "ru" : "tg",
    title,
    description,
    canonical: localizedHref(root, basePath, lang),
    alternates: buildAlternates(root, basePath),
    robots: "index, follow, max-image-preview:large",
    ogType: "website",
    ogImage: `${root}${DEFAULT_OG_IMAGE_PATH}`,
    ogImageAlt: title,
  };
}

export function buildSupportSeo(origin: string, lang: Lang): ClientSeoMeta {
  const root = cleanOrigin(origin);
  const basePath = "/support";
  const title =
    lang === "ru"
      ? `Помощь и ответы на вопросы — ${BRAND_NAME}`
      : `Кӯмак ва саволҳои маъмул — ${BRAND_NAME}`;
  const description =
    lang === "ru"
      ? "Частые вопросы о доставке, оплате в сомони (TJS), заказах из Китая и поддержке HSK AI Shop."
      : "Саволҳои маъмул дар бораи расонидан, пардохт бо сомонӣ (TJS), фармоиш аз Чин ва дастгирии HSK AI Shop.";
  return {
    htmlLang: lang === "ru" ? "ru" : "tg",
    title,
    description,
    canonical: localizedHref(root, basePath, lang),
    alternates: buildAlternates(root, basePath),
    robots: "index, follow, max-image-preview:large",
    ogType: "website",
    ogImage: `${root}${DEFAULT_OG_IMAGE_PATH}`,
    ogImageAlt: title,
  };
}

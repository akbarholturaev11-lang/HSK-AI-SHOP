// Truthful, Sharia-compliant Schema.org JSON-LD @graph builders (PLAN S01.03, S04.05, S06.03a).
// Never emits fabricated AggregateRating, fake crossed-out discounts, or unverified stock claims.
import type { PublicCatalogCard, PublicProductDetailResponse, PublicProductOffer } from "@hsk-ai-shop/shared";
import {
  formatMinorTjsForSchema,
  localizedUrl,
  SHOP_BRAND,
  type FaqItem,
  type HowToStepItem,
  type SeoLang,
} from "./config";

const SCHEMA_CONTEXT = "https://schema.org";

export interface BreadcrumbItem {
  readonly name: string;
  readonly path: string;
}

export function mapOfferAvailability(offer: Pick<PublicProductOffer, "channel" | "availability" | "fresh" | "action">): string | undefined {
  // S02.02: a stale observation or missing action does not establish zero stock.
  if (!offer.fresh) return undefined;
  if (offer.channel === "laklak") {
    if (offer.availability === "out_of_stock") return `${SCHEMA_CONTEXT}/OutOfStock`;
    if (offer.availability === "in_stock" && offer.action?.kind === "link_out") return `${SCHEMA_CONTEXT}/InStock`;
  }
  if (offer.channel === "china" && offer.availability === "in_stock" && offer.action?.kind === "preorder") {
    return `${SCHEMA_CONTEXT}/PreOrder`;
  }
  return undefined;
}

export function buildOrganizationNode(origin: string): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return {
    "@type": ["Organization", "OnlineStore"],
    "@id": `${cleanOrigin}/#organization`,
    name: SHOP_BRAND.name,
    url: `${cleanOrigin}/`,
    logo: `${cleanOrigin}${SHOP_BRAND.logoPath}`,
    parentOrganization: {
      "@type": "Organization",
      name: SHOP_BRAND.legalParentName,
      url: SHOP_BRAND.parentUrl,
    },
    areaServed: {
      "@type": "Country",
      name: "Tajikistan",
    },
    currenciesAccepted: SHOP_BRAND.currency,
    sameAs: [...SHOP_BRAND.sameAs],
  };
}

export function buildWebSiteNode(origin: string, lang: SeoLang): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const searchTarget =
    lang === "ru"
      ? `${cleanOrigin}/ru/catalog?q={search_term_string}`
      : `${cleanOrigin}/catalog?q={search_term_string}`;
  return {
    "@type": "WebSite",
    "@id": `${cleanOrigin}/#website`,
    url: `${cleanOrigin}/`,
    name: SHOP_BRAND.name,
    inLanguage: lang,
    publisher: { "@id": `${cleanOrigin}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: searchTarget,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildBreadcrumbNode(
  origin: string,
  lang: SeoLang,
  items: readonly BreadcrumbItem[],
): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: localizedUrl(origin, item.path, lang),
    })),
  };
}

export function buildFaqNode(lang: SeoLang, items: readonly FaqItem[]): Record<string, unknown> {
  return {
    "@type": "FAQPage",
    inLanguage: lang,
    mainEntity: items.map((faq) => ({
      "@type": "Question",
      name: faq.question[lang],
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer[lang],
      },
    })),
  };
}

export function buildCollectionGraph(
  origin: string,
  lang: SeoLang,
  options: {
    basePath: string;
    name: string;
    description: string;
    items: readonly PublicCatalogCard[];
    breadcrumbs?: readonly BreadcrumbItem[];
    faqs?: readonly FaqItem[];
  },
): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const pageUrl = localizedUrl(cleanOrigin, options.basePath, lang);
  const graph: Record<string, unknown>[] = [
    buildOrganizationNode(cleanOrigin),
    buildWebSiteNode(cleanOrigin, lang),
    {
      "@type": "CollectionPage",
      "@id": `${pageUrl}#webpage`,
      url: pageUrl,
      name: options.name,
      description: options.description,
      inLanguage: lang,
      isPartOf: { "@id": `${cleanOrigin}/#website` },
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: options.items.length,
        itemListElement: options.items.slice(0, 24).map((card, idx) => {
          const itemUrl = localizedUrl(cleanOrigin, `/p/${card.slug}`, lang);
          const itemName = lang === "ru" ? card.title_ru : card.title_tj;
          return {
            "@type": "ListItem",
            position: idx + 1,
            url: itemUrl,
            name: itemName,
          };
        }),
      },
    },
  ];

  if (options.breadcrumbs && options.breadcrumbs.length > 0) {
    graph.push(buildBreadcrumbNode(cleanOrigin, lang, options.breadcrumbs));
  }
  if (options.faqs && options.faqs.length > 0) {
    graph.push(buildFaqNode(lang, options.faqs));
  }

  return {
    "@context": SCHEMA_CONTEXT,
    "@graph": graph,
  };
}

function buildOfferSchema(
  origin: string,
  productUrl: string,
  skuId: string,
  offer: PublicProductOffer,
): Record<string, unknown> | null {
  const availability = mapOfferAvailability(offer);
  if (availability === undefined) return null;
  const cleanOrigin = origin.replace(/\/+$/, "");
  const sellerName = offer.sold_by === "laklak" ? "LakLak" : SHOP_BRAND.name;
  const base: Record<string, unknown> = {
    "@type": "Offer",
    url: productUrl,
    sku: skuId,
    priceCurrency: SHOP_BRAND.currency,
    availability,
    itemCondition: `${SCHEMA_CONTEXT}/NewCondition`,
    seller:
      offer.sold_by === "laklak"
        ? { "@type": "Organization", name: sellerName }
        : { "@id": `${cleanOrigin}/#organization` },
    eligibleRegion: {
      "@type": "Country",
      name: "TJ",
    },
  };

  if (offer.action !== null && offer.price_tjs_minor !== null) {
    base["price"] = formatMinorTjsForSchema(offer.price_tjs_minor);
  }

  if (offer.action !== null && offer.eta_min_days !== null && offer.eta_max_days !== null) {
    base["shippingDetails"] = {
      "@type": "OfferShippingDetails",
      shippingDestination: {
        "@type": "DefinedRegion",
        addressCountry: "TJ",
      },
      deliveryTime: {
        "@type": "ShippingDeliveryTime",
        transitTime: {
          "@type": "QuantitativeValue",
          minValue: offer.eta_min_days,
          maxValue: offer.eta_max_days,
          unitCode: "DAY",
        },
      },
    };
  }

  return base;
}

export function buildProductGraph(
  origin: string,
  lang: SeoLang,
  product: PublicProductDetailResponse,
  categoryLabel?: { readonly slug: string; readonly label: string } | null,
): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const pageUrl = localizedUrl(cleanOrigin, `/p/${product.slug}`, lang);
  const title = lang === "ru" ? product.title_ru : product.title_tj;
  const description =
    (lang === "ru" ? product.description_ru : product.description_tj)?.trim() ||
    (lang === "ru"
      ? `${title} — купить в HSK AI Shop с доставкой в Таджикистан.`
      : `${title} — харид дар HSK AI Shop бо расонидан ба Тоҷикистон.`);

  const images: string[] = [];
  const offers: Record<string, unknown>[] = [];
  const seenImages = new Set<string>();

  for (const sku of product.skus) {
    for (const media of sku.media) {
      const absUrl = `${cleanOrigin}${media.url}`;
      if (!seenImages.has(absUrl)) {
        seenImages.add(absUrl);
        images.push(absUrl);
      }
    }
    for (const offer of sku.offers) {
      const structuredOffer = buildOfferSchema(cleanOrigin, pageUrl, sku.sku_id, offer);
      if (structuredOffer !== null) offers.push(structuredOffer);
    }
  }

  const productNode: Record<string, unknown> = {
    "@type": "Product",
    "@id": `${pageUrl}#product`,
    url: pageUrl,
    name: title,
    description,
    sku: product.skus[0]?.sku_id ?? product.product_id,
    brand: {
      "@type": "Brand",
      name: SHOP_BRAND.name,
    },
    inLanguage: lang,
  };

  if (images.length > 0) {
    productNode["image"] = images;
  }
  if (offers.length === 1) {
    productNode["offers"] = offers[0];
  } else if (offers.length > 1) {
    productNode["offers"] = offers;
  }

  const breadcrumbs: BreadcrumbItem[] = [
    { name: lang === "ru" ? "Главная" : "Асосӣ", path: "/" },
    { name: lang === "ru" ? "Каталог" : "Каталог", path: "/catalog" },
  ];
  if (categoryLabel) {
    breadcrumbs.push({ name: categoryLabel.label, path: `/catalog/${categoryLabel.slug}` });
  }
  breadcrumbs.push({ name: title, path: `/p/${product.slug}` });

  return {
    "@context": SCHEMA_CONTEXT,
    "@graph": [
      buildOrganizationNode(cleanOrigin),
      buildWebSiteNode(cleanOrigin, lang),
      buildBreadcrumbNode(cleanOrigin, lang, breadcrumbs),
      productNode,
    ],
  };
}

export function buildHowToNode(
  origin: string,
  lang: SeoLang,
  options: {
    basePath: string;
    name: string;
    description: string;
    steps: readonly HowToStepItem[];
  },
): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const pageUrl = localizedUrl(cleanOrigin, options.basePath, lang);
  return {
    "@type": "HowTo",
    "@id": `${pageUrl}#howto`,
    name: options.name,
    description: options.description,
    inLanguage: lang,
    step: options.steps.map((step, idx) => ({
      "@type": "HowToStep",
      position: idx + 1,
      name: step.name[lang],
      text: step.text[lang],
    })),
  };
}

export function buildStaticPageGraph(
  origin: string,
  lang: SeoLang,
  options: {
    basePath: string;
    name: string;
    description: string;
    breadcrumbs: readonly BreadcrumbItem[];
    faqs?: readonly FaqItem[];
    howTo?: {
      name: string;
      description: string;
      steps: readonly HowToStepItem[];
    };
  },
): Record<string, unknown> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const pageUrl = localizedUrl(cleanOrigin, options.basePath, lang);
  const graph: Record<string, unknown>[] = [
    buildOrganizationNode(cleanOrigin),
    buildWebSiteNode(cleanOrigin, lang),
    buildBreadcrumbNode(cleanOrigin, lang, options.breadcrumbs),
    {
      "@type": "WebPage",
      "@id": `${pageUrl}#webpage`,
      url: pageUrl,
      name: options.name,
      description: options.description,
      inLanguage: lang,
      isPartOf: { "@id": `${cleanOrigin}/#website` },
    },
  ];
  if (options.howTo && options.howTo.steps.length > 0) {
    graph.push(
      buildHowToNode(cleanOrigin, lang, {
        basePath: options.basePath,
        name: options.howTo.name,
        description: options.howTo.description,
        steps: options.howTo.steps,
      }),
    );
  }
  if (options.faqs && options.faqs.length > 0) {
    graph.push(buildFaqNode(lang, options.faqs));
  }
  return {
    "@context": SCHEMA_CONTEXT,
    "@graph": graph,
  };
}

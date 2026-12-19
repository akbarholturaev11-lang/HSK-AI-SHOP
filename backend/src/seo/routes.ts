// Hono routes for HSK AI Shop Edge SEO & GEO (PLAN S01.01, S01.03, S02.04, S04.05).
// Read-only over existing public catalog projections — zero DB migrations, zero private leaks.
import { Hono } from "hono";
import type { PublicCatalogCard } from "@hsk-ai-shop/shared";
import { getPublicProductDetail, listHomeCatalog } from "../catalog/list";
import { fail, type AppContext, type AppEnv } from "../http";
import {
  CATEGORY_SEO_DESCRIPTIONS,
  escapeHtml,
  formatMinorTjsDisplay,
  formatMinorTjsForSchema,
  isPrivatePath,
  localizedUrl,
  normalizeBasePath,
  ORDER_FAQS,
  SHOP_BRAND,
  STATIC_SEO_COPY,
  SUPPORT_FAQS,
  type SeoLang,
} from "./config";
import { renderSeoDocument, type SeoHeadDescriptor } from "./html";
import { buildLlmsTxt, buildRobotsTxt, buildSitemapXml } from "./sitemap";
import {
  buildCollectionGraph,
  buildProductGraph,
  buildStaticPageGraph,
} from "./structured-data";

const CATEGORY_SLUG = /^[a-z][a-z0-9-]{1,47}$/;
const PRODUCT_SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;

export interface ResolvedSeoPage {
  readonly status: 200 | 404;
  readonly head: SeoHeadDescriptor;
  readonly noscriptHtml: string;
}

function buildAlternates(origin: string, basePath: string) {
  const tg = localizedUrl(origin, basePath, "tg");
  const ru = localizedUrl(origin, basePath, "ru");
  return { tg, ru, xDefault: tg };
}

function renderNoscriptProductList(
  origin: string,
  lang: SeoLang,
  heading: string,
  description: string,
  items: readonly PublicCatalogCard[],
): string {
  const listHtml = items
    .slice(0, 24)
    .map((card) => {
      const title = lang === "ru" ? card.title_ru : card.title_tj;
      const href = localizedUrl(origin, `/p/${card.slug}`, lang);
      const price = card.price_tjs_minor !== null ? ` — ${formatMinorTjsDisplay(card.price_tjs_minor)}` : "";
      return `<li><a href="${escapeHtml(href)}">${escapeHtml(title)}${escapeHtml(price)}</a></li>`;
    })
    .join("");
  return `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(description)}</p>${listHtml ? `<ul>${listHtml}</ul>` : ""}</main>`;
}

function buildNotFoundSeo(origin: string, pathname: string, lang: SeoLang): ResolvedSeoPage {
  const title =
    lang === "ru"
      ? "Страница не найдена — HSK AI Shop"
      : "Саҳифа ёфт нашуд — HSK AI Shop";
  const description =
    lang === "ru"
      ? "Запрошенная страница или товар не найдены в каталоге HSK AI Shop."
      : "Саҳифа ё моли дархостшуда дар каталоги HSK AI Shop ёфт нашуд.";
  const canonical = `${origin.replace(/\/+$/, "")}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
  return {
    status: 404,
    head: {
      lang,
      title,
      description,
      canonical,
      robots: "noindex, nofollow",
      ogType: "website",
    },
    noscriptHtml: `<main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></main>`,
  };
}

export async function resolveSeoPage(
  db: D1Database,
  origin: string,
  flags: Readonly<Record<string, boolean>>,
  rawPath: string,
  forcedLang?: SeoLang,
): Promise<ResolvedSeoPage> {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const parsed = normalizeBasePath(rawPath);
  const lang: SeoLang = forcedLang ?? parsed.lang;
  const basePath = parsed.basePath;

  if (isPrivatePath(basePath)) {
    const title = `${SHOP_BRAND.name}`;
    return {
      status: 200,
      head: {
        lang,
        title,
        description: STATIC_SEO_COPY.home.description[lang],
        canonical: localizedUrl(cleanOrigin, basePath, lang),
        robots: "noindex, nofollow",
        ogType: "website",
      },
      noscriptHtml: `<main><h1>${escapeHtml(title)}</h1></main>`,
    };
  }

  // Home ("/") and Catalog ("/catalog")
  if (basePath === "/" || basePath === "/catalog") {
    const home = await listHomeCatalog(db, { flags, surface: "shop" });
    const allItems = [...home.laklak_items, ...home.recommendations];
    const copy = basePath === "/" ? STATIC_SEO_COPY.home : STATIC_SEO_COPY.catalog;
    const title = copy.title[lang];
    const description = copy.description[lang];
    const breadcrumbs =
      basePath === "/catalog"
        ? [
            { name: lang === "ru" ? "Главная" : "Асосӣ", path: "/" },
            { name: "Каталог", path: "/catalog" },
          ]
        : undefined;

    return {
      status: 200,
      head: {
        lang,
        title,
        description,
        canonical: localizedUrl(cleanOrigin, basePath, lang),
        alternates: buildAlternates(cleanOrigin, basePath),
        robots: "index, follow, max-image-preview:large",
        ogType: "website",
        ogImage: `${cleanOrigin}${SHOP_BRAND.defaultOgImagePath}`,
        ogImageAlt: SHOP_BRAND.name,
        jsonLd: buildCollectionGraph(cleanOrigin, lang, {
          basePath,
          name: title,
          description,
          items: allItems,
          ...(breadcrumbs ? { breadcrumbs } : {}),
        }),
      },
      noscriptHtml: renderNoscriptProductList(cleanOrigin, lang, title, description, allItems),
    };
  }

  // Category landing ("/catalog/:category")
  const catMatch = /^\/catalog\/([a-z][a-z0-9-]{1,47})$/.exec(basePath);
  if (catMatch) {
    const slug = catMatch[1] ?? "";
    if (!CATEGORY_SLUG.test(slug)) return buildNotFoundSeo(cleanOrigin, rawPath, lang);

    const home = await listHomeCatalog(db, { flags, surface: "shop", category: slug });
    const category = home.categories.find((c) => c.slug === slug);
    if (!category) return buildNotFoundSeo(cleanOrigin, rawPath, lang);

    const catLabel = lang === "ru" ? category.label_ru : category.label_tj;
    const title =
      lang === "ru"
        ? `${catLabel} для изучения китайского языка — HSK AI Shop`
        : `${catLabel} барои омӯзиши забони чинӣ — HSK AI Shop`;
    const description =
      CATEGORY_SEO_DESCRIPTIONS[slug]?.[lang] ??
      (lang === "ru"
        ? `Категория «${catLabel}» в HSK AI Shop: товары для HSK и китайского языка с доставкой в Таджикистан.`
        : `Бахши «${catLabel}» дар HSK AI Shop: молҳо барои HSK ва забони чинӣ бо расонидан ба Тоҷикистон.`);

    const items = [...home.laklak_items, ...home.recommendations];
    const breadcrumbs = [
      { name: lang === "ru" ? "Главная" : "Асосӣ", path: "/" },
      { name: "Каталог", path: "/catalog" },
      { name: catLabel, path: `/catalog/${slug}` },
    ];

    return {
      status: 200,
      head: {
        lang,
        title,
        description,
        canonical: localizedUrl(cleanOrigin, `/catalog/${slug}`, lang),
        alternates: buildAlternates(cleanOrigin, `/catalog/${slug}`),
        robots: "index, follow, max-image-preview:large",
        ogType: "website",
        ogImage: items[0]?.image_url ? `${cleanOrigin}${items[0].image_url}` : `${cleanOrigin}${SHOP_BRAND.defaultOgImagePath}`,
        ogImageAlt: catLabel,
        jsonLd: buildCollectionGraph(cleanOrigin, lang, {
          basePath: `/catalog/${slug}`,
          name: title,
          description,
          items,
          ...(breadcrumbs ? { breadcrumbs } : {}),
        }),
      },
      noscriptHtml: renderNoscriptProductList(cleanOrigin, lang, title, description, items),
    };
  }

  // Product detail ("/p/:slug")
  const prodMatch = /^\/p\/([a-z0-9][a-z0-9-]{1,79})$/.exec(basePath);
  if (prodMatch) {
    const slug = prodMatch[1] ?? "";
    if (!PRODUCT_SLUG.test(slug)) return buildNotFoundSeo(cleanOrigin, rawPath, lang);

    const product = await getPublicProductDetail(db, slug, { flags, surface: "shop" });
    if (product === null) return buildNotFoundSeo(cleanOrigin, rawPath, lang);

    const productTitle = lang === "ru" ? product.title_ru : product.title_tj;
    const primarySku = product.skus[0];
    const primaryOffer =
      primarySku?.offers.find((o) => o.channel === "laklak" && o.action !== null && o.availability === "in_stock") ??
      primarySku?.offers.find((o) => o.action !== null) ??
      primarySku?.offers[0];

    const priceSnippet =
      primaryOffer && primaryOffer.action !== null && primaryOffer.price_tjs_minor !== null
        ? ` — ${formatMinorTjsDisplay(primaryOffer.price_tjs_minor)}`
        : "";

    const title = `${productTitle}${priceSnippet} | ${SHOP_BRAND.name}`;
    const rawDesc = (lang === "ru" ? product.description_ru : product.description_tj)?.trim();
    const description =
      rawDesc && rawDesc.length > 0
        ? rawDesc.slice(0, 160)
        : lang === "ru"
          ? `${productTitle} в HSK AI Shop${priceSnippet}. Доставка по Таджикистану.`
          : `${productTitle} дар HSK AI Shop${priceSnippet}. Расонидан ба Тоҷикистон.`;

    const primaryMedia = primarySku?.media[0];
    const ogImage = primaryMedia ? `${cleanOrigin}${primaryMedia.url}` : `${cleanOrigin}${SHOP_BRAND.defaultOgImagePath}`;
    const ogImageAlt =
      (lang === "ru" ? primaryMedia?.alt_ru : primaryMedia?.alt_tj) ?? productTitle;

    let categoryLabel: { slug: string; label: string } | null = null;
    if (product.categories[0]) {
      const catRow = await db
        .prepare("SELECT slug, label_tj, label_ru FROM categories WHERE slug = ? AND status = 'ACTIVE'")
        .bind(product.categories[0])
        .first<{ slug: string; label_tj: string; label_ru: string }>();
      if (catRow) {
        categoryLabel = {
          slug: catRow.slug,
          label: lang === "ru" ? catRow.label_ru : catRow.label_tj,
        };
      }
    }

    const productPrice =
      primaryOffer && primaryOffer.action !== null && primaryOffer.price_tjs_minor !== null
        ? { amount: formatMinorTjsForSchema(primaryOffer.price_tjs_minor), currency: "TJS" as const }
        : undefined;

    return {
      status: 200,
      head: {
        lang,
        title,
        description,
        canonical: localizedUrl(cleanOrigin, `/p/${product.slug}`, lang),
        alternates: buildAlternates(cleanOrigin, `/p/${product.slug}`),
        robots: "index, follow, max-image-preview:large",
        ogType: "product",
        ogImage,
        ogImageAlt,
        ...(productPrice ? { productPrice } : {}),
        jsonLd: buildProductGraph(cleanOrigin, lang, product, categoryLabel),
      },
      noscriptHtml: `<main><h1>${escapeHtml(productTitle)}</h1><p>${escapeHtml(description)}</p></main>`,
    };
  }

  // Custom China order landing ("/order")
  if (basePath === "/order") {
    const title = STATIC_SEO_COPY.order.title[lang];
    const description = STATIC_SEO_COPY.order.description[lang];
    const breadcrumbs = [
      { name: lang === "ru" ? "Главная" : "Асосӣ", path: "/" },
      { name: lang === "ru" ? "Заказать" : "Фармоиш додан", path: "/order" },
    ];
    return {
      status: 200,
      head: {
        lang,
        title,
        description,
        canonical: localizedUrl(cleanOrigin, "/order", lang),
        alternates: buildAlternates(cleanOrigin, "/order"),
        robots: "index, follow, max-image-preview:large",
        ogType: "website",
        ogImage: `${cleanOrigin}${SHOP_BRAND.defaultOgImagePath}`,
        ogImageAlt: title,
        jsonLd: buildStaticPageGraph(cleanOrigin, lang, {
          basePath: "/order",
          name: title,
          description,
          breadcrumbs,
          faqs: ORDER_FAQS,
        }),
      },
      noscriptHtml: `<main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></main>`,
    };
  }

  // Public support & FAQ ("/support")
  if (basePath === "/support") {
    const title = STATIC_SEO_COPY.support.title[lang];
    const description = STATIC_SEO_COPY.support.description[lang];
    const breadcrumbs = [
      { name: lang === "ru" ? "Главная" : "Асосӣ", path: "/" },
      { name: lang === "ru" ? "Помощь" : "Кӯмак", path: "/support" },
    ];
    return {
      status: 200,
      head: {
        lang,
        title,
        description,
        canonical: localizedUrl(cleanOrigin, "/support", lang),
        alternates: buildAlternates(cleanOrigin, "/support"),
        robots: "index, follow, max-image-preview:large",
        ogType: "website",
        ogImage: `${cleanOrigin}${SHOP_BRAND.defaultOgImagePath}`,
        ogImageAlt: title,
        jsonLd: buildStaticPageGraph(cleanOrigin, lang, {
          basePath: "/support",
          name: title,
          description,
          breadcrumbs,
          faqs: SUPPORT_FAQS,
        }),
      },
      noscriptHtml: `<main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></main>`,
    };
  }

  return buildNotFoundSeo(cleanOrigin, rawPath, lang);
}

async function handlePublicHtml(c: AppContext, rawPath: string) {
  const origin = c.get("config").origin;
  const langParam = c.req.query("lang");
  const forcedLang: SeoLang | undefined =
    langParam === "ru" ? "ru" : langParam === "tg" || langParam === "tj" ? "tg" : undefined;

  const resolved = await resolveSeoPage(
    c.env.SHOP_DB,
    origin,
    c.get("config").releaseFlags,
    rawPath,
    forcedLang,
  );
  const html = renderSeoDocument(resolved.head, resolved.noscriptHtml);
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Language": resolved.head.lang,
  };
  if (resolved.status === 404 || resolved.head.robots.includes("noindex")) {
    headers["X-Robots-Tag"] = "noindex, nofollow, noarchive";
  }
  return c.body(html, resolved.status, headers);
}

export const seoRoutes = new Hono<AppEnv>();

// robots.txt
seoRoutes.get("/robots.txt", (c) => {
  const body = buildRobotsTxt(c.get("config").origin);
  return c.body(body, 200, { "Content-Type": "text/plain; charset=utf-8" });
});
seoRoutes.all("/robots.txt", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Dynamic bilingual XML Sitemap with image extensions
seoRoutes.get("/sitemap.xml", async (c) => {
  const xml = await buildSitemapXml(c.env.SHOP_DB, c.get("config").origin);
  return c.body(xml, 200, { "Content-Type": "application/xml; charset=utf-8" });
});
seoRoutes.all("/sitemap.xml", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// GEO / AI Search /llms.txt
seoRoutes.get("/llms.txt", async (c) => {
  const txt = await buildLlmsTxt(c.env.SHOP_DB, c.get("config").origin);
  return c.body(txt, 200, { "Content-Type": "text/plain; charset=utf-8" });
});
seoRoutes.all("/llms.txt", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Public JSON metadata endpoint for SPA hydration or external edge pre-renderers
seoRoutes.get("/api/v1/seo/meta", async (c) => {
  const path = c.req.query("path") ?? "/";
  if (!path.startsWith("/") || path.length > 200 || path.includes("..")) {
    return fail(c, "invalid_request");
  }
  const langParam = c.req.query("lang");
  if (langParam !== undefined && langParam !== "" && langParam !== "tg" && langParam !== "tj" && langParam !== "ru") {
    return fail(c, "invalid_request");
  }
  const forcedLang: SeoLang | undefined =
    langParam === "ru" ? "ru" : langParam === "tg" || langParam === "tj" ? "tg" : undefined;

  const resolved = await resolveSeoPage(
    c.env.SHOP_DB,
    c.get("config").origin,
    c.get("config").releaseFlags,
    path,
    forcedLang,
  );
  return c.json({ status: resolved.status, head: resolved.head }, 200);
});
seoRoutes.all("/api/v1/seo/meta", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Edge HTML routes for public storefront pages (TJ primary + RU /ru/* secondary)
const PUBLIC_HTML_ROUTES: readonly string[] = [
  "/",
  "/ru",
  "/catalog",
  "/ru/catalog",
  "/catalog/:category",
  "/ru/catalog/:category",
  "/p/:slug",
  "/ru/p/:slug",
  "/order",
  "/ru/order",
  "/support",
  "/ru/support",
];

for (const pattern of PUBLIC_HTML_ROUTES) {
  seoRoutes.get(pattern, (c) => handlePublicHtml(c, c.req.path));
}

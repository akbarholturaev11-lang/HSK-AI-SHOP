// Hono routes for HSK AI Shop Edge SEO & GEO (PLAN S01.01, S01.03, S02.04, S04.05).
// Read-only over existing public catalog projections — zero DB migrations, zero private leaks.
import { Hono } from "hono";
import type { PublicCatalogCard } from "@hsk-ai-shop/shared";
import { isBotOrPrefetch, productViewVisitorSeed, recordProductView } from "../analytics/product-view";
import { getPublicProductDetail, listHomeCatalog, searchPublicCatalog } from "../catalog/list";
import { CATALOG_FLAGS, publicChannels, type PublicChannels } from "../catalog/offers";
import { fail, type AppContext, type AppEnv } from "../http";
import {
  CATEGORY_SEO_DESCRIPTIONS,
  escapeHtml,
  formatMinorTjsDisplay,
  formatMinorTjsForSchema,
  isPrivatePath,
  localizedUrl,
  normalizeBasePath,
  openFaqs,
  HSK_LEVEL_SEO,
  ORDER_FAQS,
  ORDER_HOWTO_STEPS,
  PRIVATE_NOINDEX_PREFIXES,
  parseHskLevel,
  SHOP_BRAND,
  STATIC_SEO_COPY,
  SUPPORT_FAQS,
  type OpenChannels,
  type SeoLang,
  type SeoVerificationCodes,
} from "./config";
import { firstPaint } from "./first-paint";
import { injectSeoIntoHtml, renderSeoDocument, type FirstScreen, type SeoHeadDescriptor } from "./html";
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

/** What a phone shows without scrolling: two rows of two. */
const firstPhotos = (items: readonly PublicCatalogCard[]) => items.slice(0, 4).map((item) => item.image_url);

/**
 * The answer the page's own script would ask for first, exactly as the public
 * catalog gives it to a guest. It is for the buyer's screen only: what search
 * engines are told stays with resolveSeoPage (PLAN S04.05a).
 */
async function readFirstScreen(db: D1Database, channels: PublicChannels, basePath: string): Promise<Pick<FirstScreen, "data" | "photos"> & { productId?: string }> {
  const shelf = { ...channels, surface: "shop", gallery: true } as const;
  const category = /^\/catalog\/([a-z][a-z0-9-]{1,47})$/.exec(basePath)?.[1] ?? null;
  if (basePath === "/" || basePath === "/catalog" || category !== null) {
    const body = await listHomeCatalog(db, { ...shelf, category });
    if (body.active_category !== category) return {};
    return {
      data: { url: `/api/v1/catalog/home?${category === null ? "" : `category=${category}&`}surface=shop&view=gallery`, body },
      photos: firstPhotos([...body.laklak_items, ...body.recommendations]),
    };
  }
  const slug = /^\/p\/([a-z0-9][a-z0-9-]{1,79})$/.exec(basePath)?.[1];
  const body = slug === undefined ? null : await getPublicProductDetail(db, slug, shelf);
  if (body === null) return {};
  const preferred = body.skus.find((sku) => sku.sku_id === body.default_sku_id)
    ?? body.skus.find((sku) => sku.primary !== null) ?? body.skus[0];
  const hero = preferred?.media[0] ?? body.skus.find((sku) => sku.media.length > 0)?.media[0];
  return {
    data: { url: `/api/v1/catalog/products/${slug}?surface=shop&view=gallery`, body },
    photos: [hero?.url ?? null],
    productId: body.product_id,
  };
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
  /** Custom orders need a customer account, so they open with sign-in. */
  customOrders = false,
): Promise<ResolvedSeoPage> {
  const open: OpenChannels = { china: flags[CATALOG_FLAGS.china] === true, custom: customOrders };
  const cleanOrigin = origin.replace(/\/+$/, "");
  const parsed = normalizeBasePath(rawPath);
  const lang: SeoLang = forcedLang ?? parsed.lang;
  const basePath = parsed.basePath;

  // Do not use a search URL or private route as a discovery landing page.
  // Their HTML shell carries no customer/session data.
  if (basePath === "/search" || isPrivatePath(basePath)) {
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

  // Programmatic HSK 1-6 landing pages ("/hsk/:level")
  if (basePath.startsWith("/hsk/")) {
    const rawLevel = basePath.slice("/hsk/".length);
    const level = parseHskLevel(rawLevel);
    if (!level) return buildNotFoundSeo(cleanOrigin, rawPath, lang);

    const copy = HSK_LEVEL_SEO[level];
    const search = await searchPublicCatalog(db, {
      flags,
      surface: "shop",
      mode: "laklak",
      query: `HSK ${level}`,
      limit: 24,
    });
    const items = search.items;
    const title = copy.title[lang];
    const description = copy.description[lang];
    const heading = copy.heading[lang];
    const canonical = localizedUrl(cleanOrigin, basePath, lang);
    const jsonLd = buildCollectionGraph(cleanOrigin, lang, {
      basePath,
      name: heading,
      description,
      breadcrumbs: [
        { name: lang === "ru" ? "Главная" : "Асосӣ", path: "/" },
        { name: lang === "ru" ? "Каталог" : "Каталог", path: "/catalog" },
        { name: `HSK ${level}`, path: basePath },
      ],
      items,
    });

    return {
      status: 200,
      head: {
        lang,
        title,
        description,
        canonical,
        alternates: buildAlternates(cleanOrigin, basePath),
        robots: "index, follow, max-image-preview:large",
        ogType: "website",
        ogImage: items[0]?.image_url ? `${cleanOrigin}${items[0].image_url}` : `${cleanOrigin}${SHOP_BRAND.defaultOgImagePath}`,
        ogImageAlt: heading,
        jsonLd,
      },
      noscriptHtml: renderNoscriptProductList(cleanOrigin, lang, heading, description, items),
    };
  }

    // Product detail ("/p/:slug")
  const prodMatch = /^\/p\/([a-z0-9][a-z0-9-]{1,79})$/.exec(basePath);
  if (prodMatch) {
    const slug = prodMatch[1] ?? "";
    if (!PRODUCT_SLUG.test(slug)) return buildNotFoundSeo(cleanOrigin, rawPath, lang);

    const [product, catRow] = await Promise.all([
      getPublicProductDetail(db, slug, { flags, surface: "shop" }),
      db.prepare(`
        SELECT c.slug, c.label_tj, c.label_ru FROM products p
        JOIN product_categories pc ON pc.product_id = p.id
        JOIN categories c ON c.id = pc.category_id AND c.status = 'ACTIVE'
        WHERE p.slug = ? ORDER BY c.sort_order, c.slug LIMIT 1`)
        .bind(slug).first<{ slug: string; label_tj: string; label_ru: string }>(),
    ]);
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

    const categoryLabel = catRow ? { slug: catRow.slug, label: lang === "ru" ? catRow.label_ru : catRow.label_tj } : null;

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
          ...(open.custom ? {
            howTo: {
              name: lang === "ru" ? "Как заказать товар из Китая в Таджикистан" : "Чӣ тавр аз Чин ба Тоҷикистон фармоиш додан мумкин аст",
              description, steps: ORDER_HOWTO_STEPS,
            },
            faqs: ORDER_FAQS,
          } : {}),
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
          faqs: openFaqs(SUPPORT_FAQS, open),
        }),
      },
      noscriptHtml: `<main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></main>`,
    };
  }

  return buildNotFoundSeo(cleanOrigin, rawPath, lang);
}

function readVerificationCodes(rawEnv: unknown): SeoVerificationCodes | undefined {
  if (typeof rawEnv !== "object" || rawEnv === null) return undefined;
  const rec = rawEnv as Record<string, unknown>;
  const out: { googleSite?: string; yandexSite?: string; bingSite?: string } = {};
  if (typeof rec["SEO_GOOGLE_VERIFY"] === "string" && rec["SEO_GOOGLE_VERIFY"].trim()) {
    out.googleSite = rec["SEO_GOOGLE_VERIFY"].trim();
  }
  if (typeof rec["SEO_YANDEX_VERIFY"] === "string" && rec["SEO_YANDEX_VERIFY"].trim()) {
    out.yandexSite = rec["SEO_YANDEX_VERIFY"].trim();
  }
  if (typeof rec["SEO_BING_VERIFY"] === "string" && rec["SEO_BING_VERIFY"].trim()) {
    out.bingSite = rec["SEO_BING_VERIFY"].trim();
  }
  return out.googleSite || out.yandexSite || out.bingSite ? out : undefined;
}

async function loadHtmlShell(c: AppContext, origin: string): Promise<string | null> {
  const assets = c.env.ASSETS;
  if (!assets) return null;
  try {
    const res = await assets.fetch(new Request(`${origin.replace(/\/+$/, "")}/index.html`));
    if (!res.ok) return null;
    const html = await res.text();
    return html.includes("</head>") ? html : null;
  } catch {
    return null;
  }
}

// S15.01a: the page runs only the Shop's own files, talks only to the Shop and
// cannot be framed. `wasm-unsafe-eval` is for the photo encoder in the admin;
// JSON-LD is data and needs no exception.
const PAGE_POLICY = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "media-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

async function handlePublicHtml(c: AppContext, rawPath: string) {
  const config = c.get("config");
  const origin = config.origin;
  const langParam = c.req.query("lang");
  const forcedLang: SeoLang | undefined =
    langParam === "ru" ? "ru" : langParam === "tg" || langParam === "tj" ? "tg" : undefined;

  const { basePath } = normalizeBasePath(rawPath);
  const trimmedBase = basePath.length > 1 ? basePath.replace(/\/+$/, "") : basePath;
  // Owner rule (2026-12-30): standalone Shop admin screens redirect to the
  // connected HSK AI Admin Panel once closed, leaving only `/admin/settings`
  // (agent connections) and `/admin/enroll` (passkey enrollment) in the Shop.
  if (
    config.standaloneAdminClosed &&
    config.bridge !== null &&
    (trimmedBase === "/admin" || trimmedBase.startsWith("/admin/")) &&
    trimmedBase !== "/admin/settings" &&
    trimmedBase !== "/admin/enroll"
  ) {
    return c.body(null, 302, {
      Location: `${config.bridge.parentOrigin}/admin/`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    });
  }
  // Side by side: the page waits for the slowest one only.
  const [resolved, first, shellHtml] = await Promise.all([
    resolveSeoPage(c.env.SHOP_DB, origin, c.get("config").releaseFlags, rawPath, forcedLang, c.get("config").customerSignIn !== null),
    readFirstScreen(c.env.SHOP_DB, publicChannels(c.get("config")), basePath),
    loadHtmlShell(c, origin),
  ]);
  const { productId, ...firstScreen } = first;
  if (resolved.status === 200 && productId !== undefined && !isBotOrPrefetch(c.req.raw.headers)) {
    let ctx: Pick<ExecutionContext, "waitUntil"> | null;
    try {
      ctx = c.executionCtx;
    } catch {
      ctx = null;
    }
    if (ctx !== null) {
      const seed = productViewVisitorSeed(c.req.raw.headers);
      ctx.waitUntil(
        recordProductView(c.env.SHOP_DB, {
          productId,
          surface: "web",
          visitorSeed: seed,
        }).catch(() => undefined),
      );
    }
  }
  const verification = readVerificationCodes(c.env);
  const headWithVerify: SeoHeadDescriptor = verification ? { ...resolved.head, verification } : resolved.head;
  const html =
    shellHtml !== null
      ? injectSeoIntoHtml(shellHtml, headWithVerify, resolved.noscriptHtml, {
          paint: firstPaint(basePath, resolved.status === 200, firstScreen.photos), ...firstScreen,
        })
      : renderSeoDocument(headWithVerify, resolved.noscriptHtml);
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Language": resolved.head.lang,
    "Content-Security-Policy": PAGE_POLICY,
  };
  if (resolved.status === 404 || resolved.head.robots.includes("noindex")) {
    headers["X-Robots-Tag"] = "noindex, nofollow, noarchive";
    headers["CDN-Cache-Control"] = "no-store";
  } else {
    headers["CDN-Cache-Control"] = "public, max-age=60, s-maxage=300, stale-while-revalidate=3600";
  }
  return c.body(html, resolved.status, headers);
}

export const seoRoutes = new Hono<AppEnv>();

// robots.txt
seoRoutes.get("/robots.txt", (c) => {
  const body = buildRobotsTxt(c.get("config").origin);
  return c.body(body, 200, { "Content-Type": "text/plain; charset=utf-8", "CDN-Cache-Control": "public, max-age=3600, s-maxage=86400" });
});
seoRoutes.all("/robots.txt", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// Dynamic bilingual XML Sitemap with image extensions
seoRoutes.get("/sitemap.xml", async (c) => {
  const xml = await buildSitemapXml(c.env.SHOP_DB, c.get("config").origin);
  return c.body(xml, 200, { "Content-Type": "application/xml; charset=utf-8", "CDN-Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400" });
});
seoRoutes.all("/sitemap.xml", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

// GEO / AI Search /llms.txt
seoRoutes.get("/llms.txt", async (c) => {
  const txt = await buildLlmsTxt(c.env.SHOP_DB, c.get("config").origin, {
    china: c.get("config").releaseFlags[CATALOG_FLAGS.china] === true,
    custom: c.get("config").customerSignIn !== null,
  });
  return c.body(txt, 200, { "Content-Type": "text/plain; charset=utf-8", "CDN-Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400" });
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
    c.get("config").customerSignIn !== null,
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
  "/hsk/:level",
  "/ru/hsk/:level",
  "/p/:slug",
  "/ru/p/:slug",
  "/order",
  "/ru/order",
  "/support",
  "/ru/support",
  "/search",
  "/ru/search",
];

// Known private pages may load their UI shell on direct navigation. Data
// remains behind the existing API credentials; /api/* is never an HTML route.
const PRIVATE_HTML_ROUTES = PRIVATE_NOINDEX_PREFIXES.filter((path) => !path.endsWith("/"))
  .flatMap((path) => [path, `${path}/*`, `/ru${path}`, `/ru${path}/*`]);

seoRoutes.get("/index.html", (c) => c.redirect("/", 308));

for (const pattern of [...PUBLIC_HTML_ROUTES, ...PRIVATE_HTML_ROUTES]) {
  seoRoutes.get(pattern, (c) => handlePublicHtml(c, c.req.path));
}

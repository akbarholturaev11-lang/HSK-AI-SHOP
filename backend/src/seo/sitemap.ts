// Dynamic robots.txt, bilingual image XML Sitemap, and GEO /llms.txt (PLAN S02.04, S04.05).
import { listPublicSkuMedia } from "../media";
import {
  escapeXml,
  HSK_LEVELS,
  localizedUrl,
  PRIVATE_NOINDEX_PREFIXES,
  type OpenChannels,
  SHOP_BRAND,
} from "./config";

interface CategorySitemapRow {
  slug: string;
  label_tj: string;
  label_ru: string;
}

interface ProductSitemapRow {
  id: string;
  slug: string;
  title_tj: string;
  title_ru: string;
  updated_at: string;
}

interface SkuIdRow {
  id: string;
}

const NS_PROTO = "http://";
const XMLNS_SITEMAP = `${NS_PROTO}www.sitemaps.org/schemas/sitemap/0.9`;
const XMLNS_XHTML = `${NS_PROTO}www.w3.org/1999/xhtml`;
const XMLNS_IMAGE = `${NS_PROTO}www.google.com/schemas/sitemap-image/1.1`;

const STATIC_PUBLIC_PATHS: readonly { path: string; changefreq: string; priority: string }[] = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/catalog", changefreq: "daily", priority: "0.9" },
  { path: "/order", changefreq: "weekly", priority: "0.8" },
  { path: "/support", changefreq: "monthly", priority: "0.6" },
];

export function buildRobotsTxt(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const lines = [
    "User-agent: *",
    "Allow: /",
    "Allow: /catalog",
    "Allow: /hsk/",
    "Allow: /p/",
    "Allow: /order",
    "Allow: /support",
    "Allow: /ru",
    "Allow: /llms.txt",
    ...PRIVATE_NOINDEX_PREFIXES.map((prefix) => `Disallow: ${prefix}`),
    "Disallow: /*?q=",
    "Disallow: /*&q=",
    "Disallow: /*?min_price_tjs=",
    "Disallow: /*?max_price_tjs=",
    "",
    `Sitemap: ${cleanOrigin}/sitemap.xml`,
    "",
  ];
  return lines.join("\n");
}

function buildUrlEntry(options: {
  origin: string;
  basePath: string;
  lastmod?: string;
  changefreq: string;
  priority: string;
  images?: readonly { loc: string; title: string }[];
}): string[] {
  const tgUrl = localizedUrl(options.origin, options.basePath, "tg");
  const ruUrl = localizedUrl(options.origin, options.basePath, "ru");
  const alternates = [
    `    <xhtml:link rel="alternate" hreflang="tg" href="${escapeXml(tgUrl)}" />`,
    `    <xhtml:link rel="alternate" hreflang="ru" href="${escapeXml(ruUrl)}" />`,
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(tgUrl)}" />`,
  ];

  const entries: string[] = [];
  for (const loc of [tgUrl, ruUrl]) {
    const parts = [
      "  <url>",
      `    <loc>${escapeXml(loc)}</loc>`,
      ...alternates,
    ];
    if (options.lastmod) {
      parts.push(`    <lastmod>${escapeXml(options.lastmod)}</lastmod>`);
    }
    parts.push(
      `    <changefreq>${options.changefreq}</changefreq>`,
      `    <priority>${options.priority}</priority>`,
    );
    if (options.images) {
      for (const img of options.images) {
        parts.push(
          "    <image:image>",
          `      <image:loc>${escapeXml(img.loc)}</image:loc>`,
          `      <image:title>${escapeXml(img.title)}</image:title>`,
          "    </image:image>",
        );
      }
    }
    parts.push("  </url>");
    entries.push(parts.join("\n"));
  }
  return entries;
}

export async function buildSitemapXml(db: D1Database, origin: string): Promise<string> {
  const cleanOrigin = origin.replace(/\/+$/, "");

  const categories = (
    await db
      .prepare("SELECT slug, label_tj, label_ru FROM categories WHERE status = 'ACTIVE' ORDER BY sort_order, slug")
      .all<CategorySitemapRow>()
  ).results;

  const products = (
    await db
      .prepare(
        `SELECT id, slug, title_tj, title_ru, updated_at
         FROM products
         WHERE status = 'PUBLISHED' AND scope = 'educational'
         ORDER BY updated_at DESC, slug ASC
         LIMIT 5000`,
      )
      .all<ProductSitemapRow>()
  ).results;

  const urlBlocks: string[] = [];

  for (const route of STATIC_PUBLIC_PATHS) {
    urlBlocks.push(
      ...buildUrlEntry({
        origin: cleanOrigin,
        basePath: route.path,
        changefreq: route.changefreq,
        priority: route.priority,
      }),
    );
  }

  for (const cat of categories) {
    urlBlocks.push(
      ...buildUrlEntry({
        origin: cleanOrigin,
        basePath: `/catalog/${cat.slug}`,
        changefreq: "daily",
        priority: "0.8",
      }),
    );
  }

  for (const level of HSK_LEVELS) {
    urlBlocks.push(
      ...buildUrlEntry({
        origin: cleanOrigin,
        basePath: `/hsk/${level}`,
        changefreq: "daily",
        priority: "0.85",
      }),
    );
  }

  for (const product of products) {
    const firstSku = await db
      .prepare(`SELECT id FROM skus WHERE product_id = ? AND status = 'ACTIVE'
        ORDER BY EXISTS (SELECT 1 FROM offers o WHERE o.sku_id = skus.id AND o.status <> 'DRAFT') DESC, pack_qty, variant_key LIMIT 1`)
      .bind(product.id)
      .first<SkuIdRow>();

    const images: { loc: string; title: string }[] = [];
    if (firstSku) {
      const media = await listPublicSkuMedia(db, firstSku.id);
      if (media[0]) {
        images.push({
          loc: `${cleanOrigin}/api/v1/catalog/media/${media[0].id}.webp`,
          title: product.title_tj,
        });
      }
    }

    urlBlocks.push(
      ...buildUrlEntry({
        origin: cleanOrigin,
        basePath: `/p/${product.slug}`,
        lastmod: product.updated_at,
        changefreq: "daily",
        priority: "0.9",
        images,
      }),
    );
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<urlset xmlns="${XMLNS_SITEMAP}" xmlns:xhtml="${XMLNS_XHTML}" xmlns:image="${XMLNS_IMAGE}">`,
    ...urlBlocks,
    "</urlset>",
    "",
  ].join("\n");
}

// Generative Engine Optimization (GEO): /llms.txt structured overview for AI assistants & search engines.
// Names only the ways to buy that are open now.
export async function buildLlmsTxt(
  db: D1Database,
  origin: string,
  open: OpenChannels,
): Promise<string> {
  const cleanOrigin = origin.replace(/\/+$/, "");

  const categories = (
    await db
      .prepare("SELECT slug, label_tj, label_ru FROM categories WHERE status = 'ACTIVE' ORDER BY sort_order, slug")
      .all<CategorySitemapRow>()
  ).results;

  const products = (
    await db
      .prepare(
        `SELECT id, slug, title_tj, title_ru, updated_at
         FROM products
         WHERE status = 'PUBLISHED' AND scope = 'educational'
         ORDER BY updated_at DESC, slug ASC
         LIMIT 50`,
      )
      .all<ProductSitemapRow>()
  ).results;

  const lines: string[] = [
    `# ${SHOP_BRAND.name}`,
    "",
    `> Official online store of ${SHOP_BRAND.legalParentName} (${SHOP_BRAND.parentUrl}) for Chinese-language learners in Tajikistan. Primary language: Tajik (tg); secondary language: Russian (ru). Currency: TJS (Tajikistani somoni). Delivery: Tajikistan only; public catalog browsing open worldwide.`,
    "",
    "## Channels & Fulfillment",
    "- **LakLak local stock**: Verified in-stock educational items in Tajikistan; checkout and delivery are handled on LakLak.",
    ...(open.china
      ? ["- **China catalog order**: HSK AI Shop buys the item in China on the customer's behalf for a disclosed service fee. The catalog price is approximate; the exact price and fee are shown before payment (typical standard cargo estimate 25-35 days)."]
      : []),
    ...(open.custom
      ? ["- **Custom China order**: Individual sourcing request for eligible educational or non-educational goods with transparent quote before payment."]
      : []),
    "",
    "## Key Public Pages",
    `- [Home (TJ)](${localizedUrl(cleanOrigin, "/", "tg")}) / [Home (RU)](${localizedUrl(cleanOrigin, "/", "ru")})`,
    `- [Catalog (TJ)](${localizedUrl(cleanOrigin, "/catalog", "tg")}) / [Catalog (RU)](${localizedUrl(cleanOrigin, "/catalog", "ru")})`,
    `- [Custom Order from China (TJ)](${localizedUrl(cleanOrigin, "/order", "tg")}) / [Custom Order (RU)](${localizedUrl(cleanOrigin, "/order", "ru")})`,
    `- [Support & FAQ (TJ)](${localizedUrl(cleanOrigin, "/support", "tg")}) / [Support & FAQ (RU)](${localizedUrl(cleanOrigin, "/support", "ru")})`,
    `- [XML Sitemap](${cleanOrigin}/sitemap.xml)`,
    "",
  ];

  lines.push("## HSK Level Guides (HSK 1-6)");
  for (const level of HSK_LEVELS) {
    lines.push(
      `- HSK ${level}: ${localizedUrl(cleanOrigin, `/hsk/${level}`, "tg")} (${localizedUrl(cleanOrigin, `/hsk/${level}`, "ru")})`,
    );
  }
  lines.push("");

  if (categories.length > 0) {
    lines.push("## Categories");
    for (const cat of categories) {
      lines.push(
        `- ${cat.label_tj} / ${cat.label_ru}: ${localizedUrl(cleanOrigin, `/catalog/${cat.slug}`, "tg")} (${localizedUrl(cleanOrigin, `/catalog/${cat.slug}`, "ru")})`,
      );
    }
    lines.push("");
  }

  if (products.length > 0) {
    lines.push("## Published Products");
    for (const p of products) {
      lines.push(
        `- ${p.title_tj} / ${p.title_ru}: ${localizedUrl(cleanOrigin, `/p/${p.slug}`, "tg")}`,
      );
    }
    lines.push("");
  }

  lines.push(
    "## Boundaries",
    `- Social handles: Instagram ${SHOP_BRAND.instagramHandle}, Telegram ${SHOP_BRAND.telegramHandle}`,
    "- Private routes (/admin, /orders, /profile, /api/*) are authenticated and non-indexed.",
    "",
  );

  return lines.join("\n");
}

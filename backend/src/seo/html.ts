// Edge HTML metadata, Open Graph, hreflang and JSON-LD renderer (PLAN S02.04, S04.05).
import { escapeHtml, safeJsonLd, SHOP_BRAND, type SeoLang, type SeoVerificationCodes } from "./config";

export interface SeoAlternates {
  readonly tg: string;
  readonly ru: string;
  readonly xDefault: string;
}

export interface SeoHeadDescriptor {
  readonly lang: SeoLang;
  readonly title: string;
  readonly description: string;
  readonly canonical: string;
  readonly alternates?: SeoAlternates;
  readonly robots: string;
  readonly ogType: "website" | "product";
  readonly ogImage?: string;
  readonly ogImageAlt?: string;
  readonly productPrice?: {
    readonly amount: string;
    readonly currency: "TJS";
  };
  readonly verification?: SeoVerificationCodes;
  readonly jsonLd?: Record<string, unknown>;
}

export function renderSeoHeadTags(meta: SeoHeadDescriptor): string {
  const ogLocale = meta.lang === "ru" ? "ru_RU" : "tg_TJ";
  const ogLocaleAlt = meta.lang === "ru" ? "tg_TJ" : "ru_RU";
  const lines: string[] = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="robots" content="${escapeHtml(meta.robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`,
  ];

  if (meta.verification?.googleSite) {
    lines.push(`<meta name="google-site-verification" content="${escapeHtml(meta.verification.googleSite)}" />`);
  }
  if (meta.verification?.yandexSite) {
    lines.push(`<meta name="yandex-verification" content="${escapeHtml(meta.verification.yandexSite)}" />`);
  }
  if (meta.verification?.bingSite) {
    lines.push(`<meta name="msvalidate.01" content="${escapeHtml(meta.verification.bingSite)}" />`);
  }

  if (meta.alternates) {
    lines.push(
      `<link rel="alternate" hreflang="tg" href="${escapeHtml(meta.alternates.tg)}" data-hsk-seo="true" />`,
      `<link rel="alternate" hreflang="ru" href="${escapeHtml(meta.alternates.ru)}" data-hsk-seo="true" />`,
      `<link rel="alternate" hreflang="x-default" href="${escapeHtml(meta.alternates.xDefault)}" data-hsk-seo="true" />`,
    );
  }

  lines.push(
    `<meta property="og:site_name" content="${escapeHtml(SHOP_BRAND.name)}" />`,
    `<meta property="og:type" content="${meta.ogType}" />`,
    `<meta property="og:locale" content="${ogLocale}" />`,
    `<meta property="og:locale:alternate" content="${ogLocaleAlt}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.canonical)}" />`,
  );

  if (meta.ogImage) {
    lines.push(`<meta property="og:image" content="${escapeHtml(meta.ogImage)}" data-hsk-seo="true" />`);
    if (meta.ogImage.endsWith(SHOP_BRAND.defaultOgImagePath)) {
      lines.push(
        `<meta property="og:image:type" content="image/png" data-hsk-seo="true" />`,
        `<meta property="og:image:width" content="${SHOP_BRAND.defaultOgImageWidth}" data-hsk-seo="true" />`,
        `<meta property="og:image:height" content="${SHOP_BRAND.defaultOgImageHeight}" data-hsk-seo="true" />`,
      );
    }
    if (meta.ogImageAlt) {
      lines.push(`<meta property="og:image:alt" content="${escapeHtml(meta.ogImageAlt)}" data-hsk-seo="true" />`);
    }
  }

  if (meta.productPrice) {
    lines.push(
      `<meta property="product:price:amount" content="${escapeHtml(meta.productPrice.amount)}" data-hsk-seo="true" />`,
      `<meta property="product:price:currency" content="${meta.productPrice.currency}" data-hsk-seo="true" />`,
    );
  }

  lines.push(
    `<meta name="twitter:card" content="${meta.ogImage ? "summary_large_image" : "summary"}" />`,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`,
  );
  if (meta.ogImage) {
    lines.push(`<meta name="twitter:image" content="${escapeHtml(meta.ogImage)}" />`);
  }

  if (meta.jsonLd) {
    lines.push(`<script type="application/ld+json" data-hsk-seo="true">${safeJsonLd(meta.jsonLd)}</script>`);
  }

  return lines.join("\n    ");
}

/** What travels inside the page, so its first screen asks for nothing more. */
export interface FirstScreen {
  /** Shown until the script runs (first-paint.ts). */
  readonly paint: string;
  /** The answer the script would otherwise ask for, under the address it asks. */
  readonly data?: { readonly url: string; readonly body: unknown };
  /** Photos of the first goods in their order; the first two come before the script. */
  readonly photos?: readonly (string | null)[];
}

export function injectSeoIntoHtml(
  shellHtml: string,
  meta: SeoHeadDescriptor,
  noscriptHtml?: string,
  first?: FirstScreen,
): string {
  const headBlock = [
    renderSeoHeadTags(meta),
    ...(first?.photos ?? []).slice(0, 2).filter((url) => url !== null).map((url) => `<link rel="preload" as="image" href="${escapeHtml(url)}" fetchpriority="high" />`),
  ].join("\n    ");
  // Replacements are functions: a `$` in a product name is a plain character.
  let out = shellHtml.replace(/<html\s+lang="[^"]*"/i, `<html lang="${meta.lang}"`);
  if (/<title>[\s\S]*?<\/title>/i.test(out)) {
    out = out.replace(/<title>[\s\S]*?<\/title>/i, () => headBlock);
  } else {
    out = out.replace(/<\/head>/i, () => `    ${headBlock}\n  </head>`);
  }
  if (noscriptHtml || first) {
    out = out.replace(/<div id="root"><\/div>/i, () => [
      `<div id="root">${first?.paint ?? ""}</div>`,
      ...(noscriptHtml ? [`<noscript>${noscriptHtml}</noscript>`] : []),
      ...(first?.data ? [`<script type="application/json" id="shop-first-data" data-url="${escapeHtml(first.data.url)}">${safeJsonLd(first.data.body)}</script>`] : []),
    ].join("\n    "));
  }
  return out;
}

export function renderSeoDocument(meta: SeoHeadDescriptor, bodyHtml: string): string {
  return `<!doctype html>
<html lang="${meta.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#fdf9f0" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" type="image/svg+xml" href="${SHOP_BRAND.logoPath}" />
    ${renderSeoHeadTags(meta)}
  </head>
  <body>
    <div id="root"></div>
    <noscript>${bodyHtml}</noscript>
  </body>
</html>
`;
}

// Frontend SPA SEO head synchronization tests (PLAN S01.01, S01.03, S02.04, S04.05).
import { describe, expect, it } from "vitest";
import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import {
  applySeoHead,
  buildCategorySeo,
  buildHskLevelSeo,
  buildHomeSeo,
  buildPrivateRouteSeo,
  buildProductSeo,
  isPrivateClientRoute,
} from "../src/seo";
import type { SeoDocumentLike, SeoElementLike } from "../src/seo/useSeoHead";

const ORIGIN = "https://shop.hskai.app";

interface MockEl extends SeoElementLike {
  tag: string;
  attrs: Map<string, string>;
}

function matchesSelector(el: MockEl, selector: string): boolean {
  const tagMatch = /^([a-z]+)/.exec(selector);
  if (tagMatch && el.tag !== tagMatch[1]) return false;
  if (selector.includes(":not([hreflang])") && el.attrs.has("hreflang")) return false;
  const attrRegex = /\[([a-zA-Z0-9_-]+)(\^)?="([^"]*)"\]/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(selector)) !== null) {
    const [, key, prefix, val] = m;
    if (!key) continue;
    const actual = el.attrs.get(key);
    if (actual === undefined) return false;
    if (prefix === "^") {
      if (!actual.startsWith(val ?? "")) return false;
    } else if (actual !== val) {
      return false;
    }
  }
  return true;
}

function createMockDocument(): SeoDocumentLike {
  const children: MockEl[] = [];
  return {
    title: "",
    documentElement: { lang: "tg" },
    createElement(tag: string): MockEl {
      const el: MockEl = {
        tag,
        attrs: new Map<string, string>(),
        textContent: null,
        setAttribute(k: string, v: string) {
          this.attrs.set(k, v);
        },
        getAttribute(k: string) {
          return this.attrs.get(k) ?? null;
        },
        remove() {
          const idx = children.indexOf(el);
          if (idx >= 0) children.splice(idx, 1);
        },
      };
      return el;
    },
    head: {
      appendChild(el: SeoElementLike) {
        children.push(el as MockEl);
        return el;
      },
      querySelector(selector: string) {
        return children.find((c) => matchesSelector(c, selector)) ?? null;
      },
      querySelectorAll(selector: string) {
        return children.filter((c) => matchesSelector(c, selector));
      },
    },
  };
}

const SAMPLE_PRODUCT: PublicProductDetailResponse = {
  generated_at: "2026-12-19T00:00:00.000Z",
  market: { currency: "TJS", delivery_country: "TJ", public_browse: true },
  product_id: "prd_hsk4_cards",
  slug: "hsk-4-flashcards",
  title_tj: "Кортҳои луғати HSK 4",
  title_ru: "Карточки слов HSK 4",
  description_tj: "600 калимаи HSK 4 бо пинин ва мисолҳо.",
  description_ru: "600 слов HSK 4 с пиньинем и примерами.",
  categories: ["memorization"],
  skus: [
    {
      sku_id: "sku_hsk4_1",
      pack_qty: 1,
      attributes: {},
      media: [
        {
          id: "med_0123456789012345678901",
          url: "/api/v1/catalog/media/med_0123456789012345678901.webp",
          alt_tj: "Кортҳои HSK 4",
          alt_ru: "Карточки HSK 4",
          width: 800,
          height: 800,
          sort_order: 0,
        },
      ],
      offers: [
        {
          offer_id: "ofr_china_1",
          channel: "china",
          sold_by: "hsk_ai_shop",
          price_tjs_minor: 8900,
          price_preliminary: true,
          availability: "in_stock",
          available_qty: null,
          fresh: true,
          observed_at: "2026-12-19T00:00:00.000Z",
          stale_after: "2026-12-20T00:00:00.000Z",
          eta_min_days: 25,
          eta_max_days: 35,
          action: { kind: "preorder" },
        },
      ],
      primary: "china",
      route_reason: null,
    },
  ],
  similar_items: [],
};

describe("frontend SEO head sync", () => {
  it("builds and applies bilingual TJ/RU Home and Category metadata with hreflang", () => {
    const doc = createMockDocument();
    const homeTj = buildHomeSeo(ORIGIN, "tj");
    applySeoHead(homeTj, doc);

    expect(doc.documentElement.lang).toBe("tg");
    expect(doc.title).toContain("Тоҷикистон");
    expect(doc.head.querySelector('link[rel="canonical"]:not([hreflang])')?.getAttribute("href")).toBe(`${ORIGIN}/`);
    expect(doc.head.querySelector('link[rel="alternate"][hreflang="tg"]')?.getAttribute("href")).toBe(`${ORIGIN}/`);
    expect(doc.head.querySelector('link[rel="alternate"][hreflang="ru"]')?.getAttribute("href")).toBe(`${ORIGIN}/ru`);
    expect(doc.head.querySelector('link[rel="alternate"][hreflang="x-default"]')?.getAttribute("href")).toBe(`${ORIGIN}/`);

    const catRu = buildCategorySeo(ORIGIN, "ru", { slug: "books", label_tj: "Китобҳо", label_ru: "Книги" });
    applySeoHead(catRu, doc);
    expect(doc.documentElement.lang).toBe("ru");
    expect(doc.title).toContain("Книги");
    expect(doc.head.querySelector('link[rel="canonical"]:not([hreflang])')?.getAttribute("href")).toBe(`${ORIGIN}/ru/catalog/books`);
  });

  it("applies Product JSON-LD with PreOrder availability and TJS price, then cleans up on private routes", () => {
    const doc = createMockDocument();
    const edgeTag = (tag: string, attrs: Record<string, string>) => {
      const el = doc.createElement(tag);
      for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
      el.setAttribute("data-hsk-seo", "true");
      doc.head.appendChild(el);
    };
    edgeTag("script", { type: "application/ld+json" });
    edgeTag("meta", { property: "og:image:width", content: "1200" });
    edgeTag("meta", { property: "product:price:amount", content: "31.00" });
    edgeTag("link", { rel: "alternate", hreflang: "tg", href: ORIGIN });
    const prodMeta = buildProductSeo(ORIGIN, "tj", SAMPLE_PRODUCT);
    applySeoHead(prodMeta, doc);

    expect(doc.documentElement.lang).toBe("tg");
    expect(doc.title).toContain("89 TJS");
    expect(doc.head.querySelector('meta[property="product:price:amount"]')?.getAttribute("content")).toBe("89.00");
    expect(doc.head.querySelector('meta[property="product:price:currency"]')?.getAttribute("content")).toBe("TJS");

    const script = doc.head.querySelector('script[type="application/ld+json"][data-hsk-seo="true"]');
    expect(script?.textContent).toContain("https://schema.org/PreOrder");
    expect(script?.textContent).not.toContain("AggregateRating");
    expect([...doc.head.querySelectorAll('script[type="application/ld+json"]')]).toHaveLength(1);
    expect(doc.head.querySelector('meta[property="og:image:width"]')).toBeNull();

    expect(isPrivateClientRoute("/orders")).toBe(true);
    expect(isPrivateClientRoute("/ru/admin/products")).toBe(true);
    expect(isPrivateClientRoute("/p/hsk-4-flashcards")).toBe(false);

    applySeoHead(buildPrivateRouteSeo(ORIGIN, "/orders", "ru"), doc);
    expect(doc.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
    expect(doc.head.querySelector('script[type="application/ld+json"][data-hsk-seo="true"]')).toBeNull();
    expect(doc.head.querySelector('meta[property="product:price:amount"]')).toBeNull();
    expect(doc.head.querySelector('link[rel="alternate"][hreflang="tg"]')).toBeNull();
    expect(doc.head.querySelector('meta[property="og:image:alt"]')).toBeNull();
  });

  it("builds bilingual HSK 1-6 landing metadata with PNG OG card", () => {
    const tj = buildHskLevelSeo(ORIGIN, "tj", 3);
    expect(tj.htmlLang).toBe("tg");
    expect(tj.canonical).toBe(`${ORIGIN}/hsk/3`);
    expect(tj.alternates?.ru).toBe(`${ORIGIN}/ru/hsk/3`);
    expect(tj.ogImage).toBe(`${ORIGIN}/og-shop.png`);

    const ru = buildHskLevelSeo(ORIGIN, "ru", 5);
    expect(ru.htmlLang).toBe("ru");
    expect(ru.canonical).toBe(`${ORIGIN}/ru/hsk/5`);
    expect(ru.title).toContain("HSK 5");
  });
});

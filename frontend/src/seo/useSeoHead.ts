// React hook that synchronizes <head> SEO metadata, hreflang, Open Graph, and JSON-LD
// on client-side SPA route or language changes without touching shared layout components.
import { useEffect } from "react";
import type { ClientSeoMeta } from "./meta";

const MANAGED_ATTR = "data-hsk-seo";

export interface SeoElementLike {
  textContent: string | null;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  remove(): void;
}

export interface SeoHeadLike {
  querySelector(selector: string): SeoElementLike | null;
  querySelectorAll(selector: string): Iterable<SeoElementLike>;
  appendChild(el: SeoElementLike): unknown;
}

export interface SeoDocumentLike {
  title: string;
  documentElement: { lang: string };
  head: SeoHeadLike;
  createElement(tag: string): SeoElementLike;
}

function upsertMeta(doc: SeoDocumentLike, selector: string, attrs: Record<string, string>, content: string): void {
  let el = doc.head.querySelector(selector);
  if (!el) {
    el = doc.createElement("meta");
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.setAttribute(MANAGED_ATTR, "true");
    doc.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function removeManaged(doc: SeoDocumentLike, selector: string): void {
  for (const el of Array.from(doc.head.querySelectorAll(selector))) {
    el.remove();
  }
}

function upsertLink(doc: SeoDocumentLike, rel: string, href: string, hreflang?: string): void {
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = doc.head.querySelector(selector);
  if (!el) {
    el = doc.createElement("link");
    el.setAttribute("rel", rel);
    if (hreflang) el.setAttribute("hreflang", hreflang);
    el.setAttribute(MANAGED_ATTR, "true");
    doc.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function applySeoHead(
  meta: ClientSeoMeta,
  rawDoc: Document | SeoDocumentLike | undefined = typeof document === "undefined" ? undefined : document,
): void {
  const doc = rawDoc as SeoDocumentLike | undefined;
  if (!doc) return;

  doc.documentElement.lang = meta.htmlLang;
  doc.title = meta.title;

  upsertMeta(doc, 'meta[name="description"]', { name: "description" }, meta.description);
  upsertMeta(doc, 'meta[name="robots"]', { name: "robots" }, meta.robots);
  upsertLink(doc, "canonical", meta.canonical);

  if (meta.alternates) {
    upsertLink(doc, "alternate", meta.alternates.tg, "tg");
    upsertLink(doc, "alternate", meta.alternates.ru, "ru");
    upsertLink(doc, "alternate", meta.alternates.xDefault, "x-default");
  } else {
    removeManaged(doc, `link[rel="alternate"][${MANAGED_ATTR}="true"]`);
  }

  upsertMeta(doc, 'meta[property="og:type"]', { property: "og:type" }, meta.ogType);
  upsertMeta(doc, 'meta[property="og:title"]', { property: "og:title" }, meta.title);
  upsertMeta(doc, 'meta[property="og:description"]', { property: "og:description" }, meta.description);
  upsertMeta(doc, 'meta[property="og:url"]', { property: "og:url" }, meta.canonical);
  upsertMeta(doc, 'meta[property="og:locale"]', { property: "og:locale" }, meta.htmlLang === "uz-Cyrl" ? "uz_UZ" : meta.htmlLang === "ru" ? "ru_RU" : "tg_TJ");

  // Edge dimensions/type are not authoritative after a client route change.
  removeManaged(doc, `meta[property^="og:image:"][${MANAGED_ATTR}="true"]`);
  if (meta.ogImage) {
    upsertMeta(doc, 'meta[property="og:image"]', { property: "og:image" }, meta.ogImage);
    if (meta.ogImageAlt) {
      upsertMeta(doc, 'meta[property="og:image:alt"]', { property: "og:image:alt" }, meta.ogImageAlt);
    }
  } else {
    removeManaged(doc, `meta[property="og:image"][${MANAGED_ATTR}="true"]`);
  }

  if (meta.productPrice) {
    upsertMeta(doc, 'meta[property="product:price:amount"]', { property: "product:price:amount" }, meta.productPrice.amount);
    upsertMeta(doc, 'meta[property="product:price:currency"]', { property: "product:price:currency" }, meta.productPrice.currency);
  } else {
    removeManaged(doc, `meta[property^="product:price:"][${MANAGED_ATTR}="true"]`);
  }

  removeManaged(doc, `script[type="application/ld+json"][${MANAGED_ATTR}="true"]`);
  if (meta.jsonLd) {
    const script = doc.createElement("script");
    script.setAttribute("type", "application/ld+json");
    script.setAttribute(MANAGED_ATTR, "true");
    script.textContent = JSON.stringify(meta.jsonLd);
    doc.head.appendChild(script);
  }
}

export function useSeoHead(meta: ClientSeoMeta | null): void {
  useEffect(() => {
    if (meta !== null) applySeoHead(meta);
  }, [meta]);
}

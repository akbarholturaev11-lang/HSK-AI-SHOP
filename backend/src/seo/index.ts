export { seoRoutes, resolveSeoPage, type ResolvedSeoPage } from "./routes";
export {
  buildRobotsTxt,
  buildSitemapXml,
  buildLlmsTxt,
} from "./sitemap";
export {
  renderSeoHeadTags,
  injectSeoIntoHtml,
  renderSeoDocument,
  type SeoHeadDescriptor,
  type SeoAlternates,
} from "./html";
export {
  buildOrganizationNode,
  buildWebSiteNode,
  buildBreadcrumbNode,
  buildFaqNode,
  buildCollectionGraph,
  buildProductGraph,
  buildStaticPageGraph,
  mapOfferAvailability,
  type BreadcrumbItem,
} from "./structured-data";
export {
  SHOP_BRAND,
  PRIVATE_NOINDEX_PREFIXES,
  STATIC_SEO_COPY,
  CATEGORY_SEO_DESCRIPTIONS,
  SUPPORT_FAQS,
  ORDER_FAQS,
  escapeHtml,
  escapeXml,
  safeJsonLd,
  normalizeBasePath,
  localizedUrl,
  isPrivatePath,
  type SeoLang,
  type LocalizedText,
  type FaqItem,
} from "./config";

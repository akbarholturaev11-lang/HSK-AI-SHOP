import { ownerQrProductId, ownerQueueRecordRef, ownerSkuId } from "./admin/queue-record";
import { withCustomerReadDeadline } from "./account/customerRead";
import { ReturnHistoryFrame } from "./account/return-history/ReturnHistoryFrame";
import type { RemedySupportDraft } from "./account/return-history/remedyDraft";
import { useFavoriteActions } from "./account/favorites/favoriteActions";
import { laterView } from "./ui/laterView";
import { RouteLoadBoundary } from "./ui/RouteLoadBoundary";
// Unified Shop App router: mounts /admin operator area and public/private
// customer storefront routes with live SEO head synchronization (TJ primary, RU /ru/*).
import {
  API_VERSION,
  type PublicCatalogCard,
  type PublicHomeResponse,
  type PublicCategory,
  type PublicProductDetailResponse,
  type PublicSearchResponse,
} from "@hsk-ai-shop/shared";
import { lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError } from "./admin/access/api";
import { AdminRouteSkeleton } from "./admin/access/entry";
export { takeGrant } from "./admin/access/entry";
import { createHomeClient, HomeView, toProductCardItem } from "./catalog/home";
import { takeFirstHome } from "./catalog/home/api";
import {
  applyNoMatchPrefill,
  closeCustomRequestDraft,
  createOrderEntryState,
  openCustomRequestDraft,
  updateCustomDraft,
} from "./catalog/order-entry/state";
import type { OrderEntryRecommendationsStatus } from "./catalog/order-entry";
import {
  createInitialProductState,
  createProductDetailClient,
  ProductDetailView,
  selectAttribute,
  selectChannel,
  selectPackQty,
  setQuantity,
  type ProductSelectionState,
} from "./catalog/product";
import { createPublicReadCache } from "./catalog/public-read";
import { useVariantRevalidation, variantOfferBlocked } from "./catalog/product/variant-revalidation";
import { ProductRouteState, type ProductRouteAvailability } from "./catalog/product/ProductRouteState";
import { readCatalogDraft, rememberCatalogDraft, selectCatalogDraft } from "./catalog/product/catalog-draft";
import { createSearchClient, SearchView, type SearchFetchStatus } from "./catalog/search";
import { useCustomerOrderRecords } from "./orders/order-records";
import { parseOrdersTab, type ShopOrdersSession } from "./orders/orders-tab";
import { CheckoutFrame, CheckoutLoading } from "./inquiry/CheckoutFrame";
import { prepareReferencePhoto } from "./inquiry/referencePhoto";
import { MAX_REFERENCE_PHOTOS, sendCustomerRequest, sendCustomReferencePhoto, type CustomerRequestReceipt } from "./inquiry/requests-api";
import { clearRequestDraftResume, consumeRequestDraftResume, customDraftFingerprint, hasRequestDraftContent, markRequestDraftResume, readRequestDraft, saveRequestDraft } from "./inquiry/request-draft-storage";
import { initialLang, languageStorage, saveLang, type Lang } from "./locales";
import { signInNotice } from "./account/shop-customer/notice";
import { parseShopAccountPath, type AccountNavigation, type AccountReturnPath } from "./account/shop-customer/routes";
import { isReturningCustomer, readShopCustomerSession, rememberReturningCustomer, useShopCustomerSession } from "./account/shop-customer/session";
import {
  buildCategorySeo,
  buildHomeSeo,
  buildHskLevelSeo,
  buildOrderSeo,
  buildPrivateRouteSeo,
  buildProductSeo,
  buildSupportSeo,
  isPrivateClientRoute,
  localizedHref,
  useSeoHead,
  type ClientSeoMeta,
} from "./seo";
import {
  createInitialSessionState,
  CustomerNav,
  OfflineBanner,
  IconButton,
  ListRowSkeleton,
  ProductGrid,
  ProductGridSkeleton,
  defaultSearchFilters,
  type BlockState,
  type NavTab,
  type OrderDraft,
  type SearchContext,
} from "./ui";

const DEFAULT_ORIGIN = "https://shop.hskai.app";
const BrowserAdmin = lazy(() => import("./admin/BrowserAdmin"));
// Not in the first download; fetched in the background once the shelf is up, in
// the order a buyer is likely to open them.
const OrderEntryView = laterView(() => import("./catalog/order-entry/OrderEntryView").then((m) => m.OrderEntryView));
const ShopAccountView = laterView(() => import("./account/shop-customer/AccountView").then((m) => m.ShopAccountView));
const ShopFavoritesRoute = laterView(() => import("./account/favorites/ShopFavoritesRoute").then((m) => m.ShopFavoritesRoute));
const ShopOrdersRoute = laterView(() => import("./orders/ShopOrdersRoute").then((m) => m.ShopOrdersRoute));
const OrderRecordPanel = laterView(() => import("./orders/OrderTrackingPanels").then((m) => m.OrderRecordPanel));
const OrderTrackingView = laterView(() => import("./orders/OrderTrackingPanels").then((m) => m.OrderTrackingView));
const C052InquirySubmitted = laterView(() => import("./inquiry/C052InquirySubmitted").then((m) => m.C052InquirySubmitted));
const CatalogOrder = laterView(() => import("./catalog/product/CatalogOrder").then((m) => m.CatalogOrder));
const InboxRoutePanel = laterView(() => import("./inbox/InboxRoutePanel").then((m) => m.InboxRoutePanel));
const ShopAddressBookRoute = laterView(() => import("./account/address-book/ShopAddressBookRoute").then((m) => m.ShopAddressBookRoute));
const ReturnHistory = laterView(() => import("./account/return-history/ReturnHistory").then((m) => m.ReturnHistory));
const PaymentHistoryPanel = laterView(() => import("./account/payment-history/Panel").then((m) => m.PaymentHistoryPanel));
const CustomerCheckout = laterView(() => import("./inquiry/CustomerCustomCheckout").then((m) => m.CustomerCheckout));
const RewardsView = laterView(() => import("./rewards/RewardsView").then((m) => m.RewardsView));

/** A screen on its way: the same frame the page itself shows first. */
function ScreenLoading({ lang, navigation }: { lang: Lang; navigation?: ReactNode }) {
  return <>
    <main className="mx-auto min-h-dvh max-w-[1200px] px-4 pt-[calc(84px+env(safe-area-inset-top))] sm:px-6 lg:px-8"><ListRowSkeleton rows={3} lang={lang} /></main>
    {navigation}
  </>;
}

type PrivateFrameProps = { lang: Lang; title: string; onBack: () => void; grid?: boolean; navigation?: ReactNode };

function PrivateScreenFrame({ lang, title, grid, navigation, onBack, mode }: PrivateFrameProps & {
  mode: "loading" | "offline" | "failed";
}) {
  const width = grid ? "max-w-[1200px]" : "max-w-[1000px]";
  return <div className="min-h-dvh bg-paper-raised text-ink" aria-busy={mode === "loading"}>
    <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
      <div className={`mx-auto flex min-h-[72px] items-center gap-1.5 px-1.5 sm:px-5 ${width}`}>
        <IconButton label={lang === "ru" ? "Назад" : "Бозгашт"} onClick={onBack}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
        </IconButton>
        <h1 className="text-[22px] font-bold leading-tight">{title}</h1>
      </div>
    </header>
    <main className={`mx-auto px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-8 ${width} ${grid ? "pt-1.5" : "pt-5"}`}>
      {mode === "offline" ? <OfflineBanner lang={lang} /> : mode === "failed" ? <SplitRouteError lang={lang} />
        : grid ? <>
          <div className="flex min-h-11 gap-2" aria-hidden="true">
            {[90, 108, 96].map((size) => <span key={size} className="mt-1 h-9 rounded-full bg-card-surface" style={{ width: size }} />)}
          </div>
          <div className="mt-[26px]"><ProductGridSkeleton count={2} lang={lang} /></div>
        </> : <ListRowSkeleton rows={2} lang={lang} />}
    </main>
    {navigation}
  </div>;
}

function PrivateSplitScreen({ offline, children, ...frame }: PrivateFrameProps & { offline: boolean; children: ReactNode }) {
  if (offline) return <PrivateScreenFrame {...frame} mode="offline" />;
  return <RouteLoadBoundary loading={<PrivateScreenFrame {...frame} mode="loading" />}
    failed={<PrivateScreenFrame {...frame} mode="failed" />}>{children}</RouteLoadBoundary>;
}

function SplitRouteError({ lang }: { lang: Lang }) {
  return <section role="alert" className="rounded-md bg-card-surface p-4 text-sm">
    <p>{lang === "ru" ? "Не удалось открыть раздел." : "Бахш кушода нашуд."}</p>
    <button type="button" className="min-h-11 font-semibold text-cinnabar-dark" onClick={() => window.location.reload()}>
      {lang === "ru" ? "Перезагрузить" : "Аз нав бор кардан"}
    </button>
  </section>;
}

type HskLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type StorefrontRoute =
  | { kind: "admin"; path: string; lang: Lang }
  | { kind: "home"; basePath: string; category: string | null; lang: Lang }
  | { kind: "hsk"; basePath: string; level: HskLevel; lang: Lang }
  | { kind: "search"; basePath: string; lang: Lang }
  | { kind: "product"; basePath: string; slug: string; lang: Lang }
  | { kind: "order"; basePath: string; lang: Lang }
  | { kind: "orders"; basePath: string; lang: Lang }
  | { kind: "order-record"; basePath: string; ref: `HSK-${string}`; lang: Lang }
  | { kind: "catalog-review"; basePath: string; lang: Lang }
  | { kind: "checkout"; basePath: string; ref: string; lang: Lang }
  | { kind: "support"; basePath: string; lang: Lang }
  | { kind: "rewards"; basePath: string; lang: Lang }
  | { kind: "profile"; basePath: string; lang: Lang };

export function parseStorefrontRoute(rawPath: string): StorefrontRoute {
  const clean = rawPath.split("?")[0]?.split("#")[0] ?? "/";
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, "") : "/";
  const isRu = normalized === "/ru" || normalized.startsWith("/ru/");
  const lang: Lang = isRu ? "ru" : "tj";
  const basePath = isRu ? (normalized === "/ru" ? "/" : normalized.slice(3)) : normalized;

  if (basePath === "/admin" || basePath.startsWith("/admin/")) {
    const recordPaths = ["/admin/products", "/admin/refunds", "/admin/quotes", "/admin/purchase", "/admin/payments"];
    const ref = basePath === "/admin/media" ? ownerSkuId(ownerQueueRecordRef(rawPath))
      : basePath === "/admin/product-codes" ? ownerQrProductId(ownerQueueRecordRef(rawPath))
      : recordPaths.includes(basePath) ? ownerQueueRecordRef(rawPath) : undefined;
    return { kind: "admin", path: ref ? `${basePath}?record=${encodeURIComponent(ref)}` : basePath, lang };
  }
  if (basePath === "/" || basePath === "/catalog") {
    return { kind: "home", basePath, category: null, lang };
  }
  const catMatch = /^\/catalog\/([a-z][a-z0-9-]{1,47})$/.exec(basePath);
  if (catMatch?.[1]) {
    return { kind: "home", basePath, category: catMatch[1], lang };
  }
  const hskMatch = /^\/hsk\/([1-6])$/.exec(basePath);
  if (hskMatch?.[1]) {
    return { kind: "hsk", basePath, level: Number(hskMatch[1]) as HskLevel, lang };
  }
  if (basePath === "/search") {
    return { kind: "search", basePath, lang };
  }
  const prodMatch = /^\/p\/([a-z0-9][a-z0-9-]{1,79})$/.exec(basePath);
  if (prodMatch?.[1]) {
    return { kind: "product", basePath, slug: prodMatch[1], lang };
  }
  if (basePath === "/order") {
    return { kind: "order", basePath, lang };
  }
  if (basePath === "/orders/catalog/checkout") return { kind: "catalog-review", basePath, lang };
  const checkoutMatch = /^\/orders\/([A-Z0-9-]{8,64})\/checkout$/.exec(basePath);
  if (checkoutMatch?.[1]) return { kind: "checkout", basePath, ref: checkoutMatch[1], lang };
  const orderRef = /^\/orders\/(HSK-[A-Z0-9-]{4,28})$/.exec(basePath)?.[1];
  if (orderRef?.startsWith("HSK-")) return { kind: "order-record", basePath, ref: orderRef as `HSK-${string}`, lang };
  if (basePath === "/orders") {
    return { kind: "orders", basePath, lang };
  }
  if (basePath === "/support") {
    return { kind: "support", basePath, lang };
  }
  if (basePath === "/rewards") {
    return { kind: "rewards", basePath, lang };
  }
  if (isPrivateClientRoute(basePath)) {
    return { kind: "profile", basePath, lang };
  }
  return { kind: "home", basePath: "/", category: null, lang };
}

export function buildStorefrontPath(basePath: string, lang: Lang): string {
  const clean = basePath === "/" ? "/" : basePath.replace(/\/+$/, "");
  if (lang === "ru") return clean === "/" ? "/ru" : `/ru${clean}`;
  return clean;
}

function CustomerStorefront({ initialPath }: { initialPath: string }) {
  const [path, setPath] = useState(initialPath);
  const route = useMemo(() => parseStorefrontRoute(path), [path]);
  const [preferredLang, setPreferredLang] = useState<Lang>(() => {
    if (route.lang === "ru") return "ru";
    if (typeof window !== "undefined") return initialLang(languageStorage());
    return "tj";
  });
  const lang: Lang = route.lang === "ru" ? "ru" : preferredLang;
  const origin = typeof window === "undefined" ? DEFAULT_ORIGIN : window.location.origin;

  const [offline, setOffline] = useState(() => typeof window !== "undefined" && navigator.onLine === false);
  const addressDetail = route.kind === "profile" ? /^\/addresses\/(new|[A-Za-z0-9_-]{10,64})$/.exec(route.basePath)?.[1] ?? null : null;
  const accountPath = route.kind === "profile" || route.kind === "support"
    ? addressDetail ? "/addresses" : parseShopAccountPath(route.basePath) : null;
  const [resumeAccountPath, setResumeAccountPath] = useState<AccountReturnPath>();
  const [sessionStarted, setSessionStarted] = useState(() => typeof window !== "undefined" && isReturningCustomer());
  const sessionWasOpened = useRef(false);
  const [sessionRevision, setSessionRevision] = useState(0);
  const [draftSuspended, setDraftSuspended] = useState(false);
  const privateInquiry = useRef(false);
  const inquirySessionEpoch = useRef(0);
  const refreshCustomerSession = useCallback(() => {
    setSessionStarted(true);
    setSessionRevision((r) => r + 1);
  }, []);
  const revalidateInquirySession = useCallback(() => {
    inquirySessionEpoch.current++;
    setDraftSuspended(false);
    refreshCustomerSession();
  }, [refreshCustomerSession]);
  const customerSession = useShopCustomerSession(sessionStarted && !offline, sessionRevision);
  useEffect(() => rememberReturningCustomer(customerSession.kind), [customerSession.kind]);
  const orderSession: ShopOrdersSession = offline || customerSession.kind === "unavailable" ? { status: "error" }
    : customerSession.kind === "customer" ? { status: "signed-in", ownerKey: customerSession.ownerKey ?? String(sessionRevision) }
      : customerSession.kind === "guest" ? { status: "guest" } : { status: "loading" };
  const routeQuery = new URLSearchParams(path.split("?")[1]);
  const activeOrdersTab = parseOrdersTab(routeQuery.get("tab"));
  // Returns and support for one order. Only a hint: the server checks the owner.
  const orderQuery = routeQuery.get("order");
  const linkedOrderRef = orderQuery && /^HSK-[A-Z0-9-]{4,28}$/.test(orderQuery) ? orderQuery : null;
  const ownerKey = orderSession.status === "signed-in" ? orderSession.ownerKey : null;
  // A single in-memory handoff for Support -> the same order. No customer
  // text leaves the tab or is placed in URLs, history state or storage.
  const [remedySupport, setRemedySupport] = useState<{
    owner: string; session: number; reference: string; snapshot: RemedySupportDraft;
  }>();
  const currentRemedySupport = remedySupport?.owner === ownerKey && remedySupport.session === sessionRevision
    ? remedySupport : undefined;
  useEffect(() => {
    // On return, the freshly mounted order consumes the handoff on first
    // render. Any other destination or auth change discards it.
    if (remedySupport && (route.kind !== "support" || !currentRemedySupport)) setRemedySupport(undefined);
  }, [route.kind, remedySupport, currentRemedySupport]);
  const myOrderRecords = useCustomerOrderRecords(ownerKey, activeOrdersTab, route.kind === "orders");
  // Browser auth returns to the saved page. This marker only requests a
  // session read; it never asserts sign-in or automatically submits a draft.
  const requiresSession = routeQuery.get("auth") === "complete" || accountPath !== null ||
    route.kind === "orders" || route.kind === "order-record" || route.kind === "checkout" || route.kind === "catalog-review" || route.kind === "rewards";
  useEffect(() => { sessionWasOpened.current = sessionStarted; }, [sessionStarted]);
  useEffect(() => {
    if (requiresSession) setSessionStarted(true);
  }, [requiresSession]);
  const currentPath = useRef(initialPath);
  const scrollPositions = useRef(new Map<string, number>());
  const previousProductList = useRef<string | null>(null);
  const previousSearchPath = useRef<string | null>(null);
  const searchDraftReturnPath = useRef<string | null>(null);
  const previousCatalogProduct = useRef<string | null>(null);

  const saveScroll = useCallback(() => {
    if (typeof window === "undefined") return;
    const key = currentPath.current;
    scrollPositions.current.delete(key);
    scrollPositions.current.set(key, window.scrollY);
    if (scrollPositions.current.size > 32) {
      const first = scrollPositions.current.keys().next().value;
      if (first !== undefined) scrollPositions.current.delete(first);
    }
  }, []);

  const navigate = useCallback((nextPath: string, replace = false) => {
    if (nextPath === currentPath.current) return;
    const returnsToPrivateInquiry = privateInquiry.current && parseStorefrontRoute(nextPath).kind === "order"
      && parseStorefrontRoute(currentPath.current).kind !== "order";
    saveScroll();
    if (typeof window !== "undefined") {
      if (replace) window.history.replaceState(null, "", nextPath);
      else window.history.pushState({ shopPrevious: currentPath.current }, "", nextPath);
    }
    currentPath.current = nextPath;
    setPath(nextPath);
    if (returnsToPrivateInquiry) revalidateInquirySession();
  }, [saveScroll, revalidateInquirySession]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const previousMode = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    const onPopState = () => {
      const next = window.location.pathname + window.location.search;
      // With manual restoration the old layout is still present at popstate.
      saveScroll();
      currentPath.current = next;
      setPath(next);
      if (privateInquiry.current && parseStorefrontRoute(next).kind === "order") revalidateInquirySession();
    };
    const updateOffline = () => {
      setOffline(!navigator.onLine);
      if (navigator.onLine && sessionWasOpened.current) setSessionRevision((n) => n + 1);
    };
    const showingPrivateInquiry = () => privateInquiry.current && parseStorefrontRoute(currentPath.current).kind === "order";
    const maskInquiry = () => {
      if (!showingPrivateInquiry()) return;
      inquirySessionEpoch.current++;
      setDraftSuspended(true);
    };
    const refocusInquiry = () => { if (showingPrivateInquiry()) revalidateInquirySession(); };
    const restoreInquiry = (event: PageTransitionEvent) => { if (event.persisted) refocusInquiry(); };
    let hiddenAt = 0;
    const visibility = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); maskInquiry(); }
      else if (showingPrivateInquiry()) { hiddenAt = 0; revalidateInquirySession(); }
      else if (hiddenAt && Date.now() - hiddenAt > 60_000 && sessionWasOpened.current) {
        hiddenAt = 0;
        setSessionRevision((n) => n + 1);
      }
    };
    window.addEventListener("blur", maskInquiry);
    window.addEventListener("focus", refocusInquiry);
    window.addEventListener("pageshow", restoreInquiry);
    window.addEventListener("popstate", onPopState);
    window.addEventListener("online", updateOffline);
    window.addEventListener("offline", updateOffline);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.history.scrollRestoration = previousMode;
      window.removeEventListener("blur", maskInquiry);
      window.removeEventListener("focus", refocusInquiry);
      window.removeEventListener("pageshow", restoreInquiry);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("online", updateOffline);
      window.removeEventListener("offline", updateOffline);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [saveScroll, revalidateInquirySession]);

  const homeClient = useMemo(
    () => createHomeClient({ fetch: (...args) => fetch(...args) }),
    [],
  );
  const searchClient = useMemo(
    () => createSearchClient({ fetch: (...args) => fetch(...args) }),
    [],
  );
  const productClient = useMemo(
    () => createProductDetailClient({ fetch: (...args) => fetch(...args) }),
    [],
  );

  const [firstHome] = useState(() => {
    const data = route.kind === "home" ? takeFirstHome(route.category) : undefined;
    return data && route.kind === "home" ? { key: route.category ?? "", data } : undefined;
  });
  const reads = useMemo(() => ({
    home: createPublicReadCache<PublicHomeResponse>(undefined, undefined, undefined, firstHome),
    search: createPublicReadCache<PublicSearchResponse>(),
    product: createPublicReadCache<PublicProductDetailResponse>(),
  }), []);
  const retryKey = useRef({ home: false, search: false, product: false });

  // Home / Catalog state
  const [categories, setCategories] = useState<readonly PublicCategory[]>(firstHome?.data.categories ?? []);
  const [laklakItems, setLaklakItems] = useState<readonly PublicCatalogCard[]>(firstHome?.data.laklak_items ?? []);
  const [recommendations, setRecommendations] = useState<readonly PublicCatalogCard[]>(firstHome?.data.recommendations ?? []);
  const [hasVerifiedLaklakStock, setHasVerifiedLaklakStock] = useState(firstHome?.data.has_verified_laklak_stock ?? false);
  const [homeState, setHomeState] = useState<BlockState>(firstHome ? "ready" : "loading");
  const [homeLoadedKey, setHomeLoadedKey] = useState<string | null>(firstHome?.key ?? null);
  const [homeReloadTick, setHomeReloadTick] = useState(0);
  const [homeSearchDraft, setHomeSearchDraft] = useState("");
  const [recentSearches, setRecentSearches] = useState<readonly string[]>([]);

  // Search / HSK state
  const [searchContext, setSearchContext] = useState<SearchContext>(() => ({
    query: route.kind === "hsk" ? `HSK ${route.level}` : "",
    mode: "laklak",
    filters: defaultSearchFilters(),
  }));
  // Until the buyer picks a source, the server does: goods that only China has must not read as "not found".
  const [searchModePicked, setSearchModePicked] = useState(false);
  const askedSearchMode = searchModePicked ? searchContext.mode : undefined;
  const [debouncedQuery, setDebouncedQuery] = useState(searchContext.query);
  const [searchStatus, setSearchStatus] = useState<SearchFetchStatus>("idle");
  const [searchResponse, setSearchResponse] = useState<PublicSearchResponse | null>(null);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [editingFilters, setEditingFilters] = useState(defaultSearchFilters);
  const [searchReloadTick, setSearchReloadTick] = useState(0);

  // Product detail state
  const [product, setProduct] = useState<PublicProductDetailResponse | null>(null);
  const [productSelection, setProductSelection] = useState<ProductSelectionState | null>(null);
  const [productStatus, setProductStatus] = useState<ProductRouteAvailability | "ready">("loading");
  const [productScope, setProductScope] = useState("");
  const [productReloadTick, setProductReloadTick] = useState(0);
  const [catalogDraft, setCatalogDraft] = useState(readCatalogDraft);
  const productSlug = route.kind === "product" ? route.slug : route.kind === "catalog-review" ? catalogDraft?.slug : undefined;
  const productReadScope = productSlug ? `${route.kind}:${productSlug}` : "";
  const currentProduct = productScope === productReadScope && product?.slug === productSlug ? product : null;
  const variantRead = useVariantRevalidation(route.kind === "product" ? productReadScope : "", currentProduct, productClient);
  const detailProduct = variantRead.product;
  const [complementaryState, setComplementaryState] = useState<{ slug: string; items: PublicCatalogCard[] }>({ slug: "", items: [] });
  const detailSlug = detailProduct?.slug ?? "";
  useEffect(() => {
    if (route.kind !== "product" || !detailSlug || offline) return;
    const slug = detailSlug;
    const controller = new AbortController();
    void fetch(`/api/v1/catalog/products/${encodeURIComponent(slug)}/complementary`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { status?: string; items?: PublicCatalogCard[] } | null) => {
        if (controller.signal.aborted) return;
        const items = data?.status === "SHOW" && Array.isArray(data.items) ? data.items : [];
        setComplementaryState({ slug, items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setComplementaryState({ slug, items: [] });
      });
    return () => controller.abort();
  }, [route.kind, detailSlug, offline]);
  const complementaryItems = detailProduct && complementaryState.slug === detailProduct.slug ? complementaryState.items : [];
  function changeProductVariant(next: ProductSelectionState) {
    if (!detailProduct || !productSelection ||
        (next.selectedSkuId === productSelection.selectedSkuId && next.selectedPackQty === productSelection.selectedPackQty &&
         Object.keys(next.selectedAttributes).length === Object.keys(productSelection.selectedAttributes).length &&
         Object.entries(next.selectedAttributes).every(([key, value]) => productSelection.selectedAttributes[key] === value))) return;
    // Preserve an explicit channel; a newly eligible channel is a choice, not
    // an automatic substitute for the one that disappeared.
    setProductSelection({ ...next, selectedChannel: productSelection.selectedChannel ?? next.selectedChannel });
    if (next.selectedSkuId === null) variantRead.clear();
    else variantRead.verify(detailProduct);
  }
  const loadingProduct = productScope !== productReadScope || (productStatus === "ready" && !currentProduct) ? "loading" : productStatus;
  const category = route.kind === "home" ? route.category : null;
  const homeSurface = route.kind === "home" || route.kind === "order";
  const visibleHomeState = homeLoadedKey === (category ?? "") ? homeState : "loading";
  // Another category on Home: the goods on the screen stay until the new ones come,
  // so nothing jumps and no photo is thrown away. Categories come with the first goods.
  const homeListState = visibleHomeState === "loading" && categories.length > 0 ? "refreshing" : visibleHomeState;
  const customerRecommendations = accountPath !== null && [
    "/profile", "/favorites", "/returns", "/payments", "/addresses", "/notifications", "/support",
  ].includes(accountPath);
  const catalogMetadataNeeded = homeSurface || route.kind === "search" || route.kind === "hsk" || customerRecommendations || route.kind === "orders" || route.kind === "order-record";

  // Order entry state
  const [savedRequest] = useState(readRequestDraft);
  const [draftOwner, bindDraftOwner] = useState(savedRequest?.ownerKey ?? null);
  const [draftProvenance, setDraftProvenance] = useState<"current" | "unclaimed" | "resuming">(
    savedRequest?.ownerKey === null ? "unclaimed" : "current",
  );
  const savedOwnedIntent = savedRequest?.ownerKey ? savedRequest.intent : null;
  const verifiedGuestReturn = draftProvenance === "resuming" && route.kind === "order" && ownerKey !== null;
  const draftMatchesOwner = draftOwner !== null ? !draftSuspended && draftOwner === ownerKey
    : draftProvenance === "current" || customerSession.kind === "guest" || verifiedGuestReturn;
  const [confirmationPending, setConfirmationPending] = useState(savedOwnedIntent?.confirmationPending === true);
  const [orderEntryState, setOrderEntryState] = useState(() => {
    const entry = createOrderEntryState({ ...createInitialSessionState(), publicDraft: savedRequest?.draft ?? null });
    return savedOwnedIntent?.confirmationPending === true ? openCustomRequestDraft(entry) : entry;
  });
  const canSubmitDraft = draftMatchesOwner && ownerKey !== null && customerSession.kind === "customer" && customerSession.status === "active" && customerSession.documentsAccepted && !offline;
  const guestSignIn = customerSession.kind === "guest";
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const [receivedRequest, setRequestReceipt] = useState<{ ownerKey: string; receipt: CustomerRequestReceipt }>();
  privateInquiry.current = receivedRequest !== undefined || (draftOwner !== null && hasRequestDraftContent(orderEntryState.draft));
  const requestReceipt = !draftSuspended && ownerKey !== null && receivedRequest?.ownerKey === ownerKey
    ? receivedRequest.receipt : undefined;
  const [favoriteIntent, setFavoriteIntent] = useState<{ id: string; path: string }>();
  const favoriteOwner = customerSession.kind === "customer" && customerSession.status === "active" && !offline ? customerSession.ownerKey : null;
  const visibleFavoritesRecommendations = customerRecommendations && accountPath !== "/payments" && accountPath !== "/returns";
  const favorites = useFavoriteActions(favoriteOwner ?? null,
    route.kind === "home" && (homeListState === "ready" || homeListState === "refreshing") ? [...laklakItems, ...recommendations]
      : (route.kind === "search" || route.kind === "hsk") && searchStatus === "ready" && (route.kind === "hsk" || debouncedQuery === searchContext.query.trim()) ? (searchResponse?.items.length ? searchResponse.items : searchResponse?.similar_items ?? [])
      : route.kind === "product" && currentProduct ? [currentProduct, ...currentProduct.similar_items]
      : visibleHomeState === "ready" && ((route.kind === "order" && !orderEntryState.draftOpen && !requestReceipt) || visibleFavoritesRecommendations || route.kind === "orders" || route.kind === "order-record") ? recommendations
      : []);
  const displayedFavoritePending = favoriteIntent?.path === path ? new Set([...favorites.pendingIds, favoriteIntent.id]) : favorites.pendingIds;
  // A heart tapped while the account is still being checked shows red at once.
  const displayedFavoriteIds = favoriteIntent?.path === path ? new Set([...favorites.ids, favoriteIntent.id]) : favorites.ids;
  const changeFavorite = favorites.toggle;
  const activeDraftOwner = useRef(ownerKey);
  activeDraftOwner.current = ownerKey;
  const nextIntent = useRef(savedOwnedIntent);
  // File bytes stay in this tab's memory. Persist only opaque slot IDs and
  // acknowledged private upload refs; a full reload may require only the
  // missing file. The normal auth callback does not post anything.
  const referenceFiles = useRef(new Map<string, { file: File; preview: string }>());
  const dropReferenceFiles = (slots: Iterable<string> = [...referenceFiles.current.keys()]) => {
    for (const slot of slots) {
      const held = referenceFiles.current.get(slot);
      if (held) URL.revokeObjectURL(held.preview);
      referenceFiles.current.delete(slot);
    }
  };
  const isSending = useRef(false);
  useEffect(() => {
    if (!draftMatchesOwner) return;
    const hasDraft = hasRequestDraftContent(orderEntryState.draft);
    const author = draftOwner ?? (hasDraft ? ownerKey : null);
    // An authenticated draft is private before the first submission, too.
    if (draftOwner === null && author !== null) bindDraftOwner(author);
    if (hasDraft && author === null && draftProvenance === "current" && customerSession.kind === "guest") {
      setDraftProvenance("unclaimed");
    }
    saveRequestDraft(orderEntryState.draft, nextIntent.current, undefined, author);
  }, [orderEntryState.draft, draftOwner, draftMatchesOwner, draftProvenance, customerSession.kind, ownerKey]);
  useEffect(() => {
    if (route.kind === "order" && consumeRequestDraftResume()) {
      const stored = readRequestDraft();
      if (stored?.ownerKey === null && draftOwner === null) {
        // Only the existing deliberate /order handoff can claim an unowned
        // persisted draft. A guest has no previous protected operation to replay.
        setDraftProvenance("resuming");
        setOrderEntryState((previous) => openCustomRequestDraft({ ...previous, draft: stored.draft }));
        nextIntent.current = null;
        return;
      }
    }
    if (draftOwner === null && draftProvenance === "resuming" && (route.kind !== "order" || customerSession.kind === "guest")) {
      // The return either left C05 or was confirmed signed out. Keep the guest
      // draft, but don't carry its one-time continuation into another visit.
      setDraftProvenance("unclaimed");
      return;
    }
    const ownerChanged = draftOwner !== null && (customerSession.kind === "guest" || (ownerKey !== null && ownerKey !== draftOwner));
    const orphanedDraft = draftOwner === null && draftProvenance === "unclaimed" && route.kind === "order" && ownerKey !== null;
    if (receivedRequest && (customerSession.kind === "guest" || (ownerKey !== null && ownerKey !== receivedRequest.ownerKey))) {
      setRequestReceipt(undefined);
    }
    if (!ownerChanged && !orphanedDraft) return;
    const cleared = createOrderEntryState(createInitialSessionState());
    saveRequestDraft(cleared.draft, null);
    clearRequestDraftResume();
    nextIntent.current = null;
    dropReferenceFiles();
    setConfirmationPending(false);
    bindDraftOwner(null);
    setDraftSuspended(false);
    setDraftProvenance("current");
    setRequestReceipt(undefined);
    setSubmitError(undefined);
    setOrderEntryState((previous) => ({ ...cleared, draftOpen: previous.draftOpen }));
  }, [route.kind, customerSession.kind, draftOwner, draftProvenance, ownerKey, receivedRequest]);

  useEffect(() => {
    if (route.kind === "order" && (orderEntryState.draftOpen || draftOwner)) setSessionStarted(true);
  }, [route.kind, orderEntryState.draftOpen, draftOwner]);

  const submitDraft = useCallback(async (draft: OrderDraft) => {
    if (isSending.current || !canSubmitDraft || ownerKey === null) return;
    const fingerprint = customDraftFingerprint(draft);
    const prior = nextIntent.current;
    const wasUnconfirmed = prior?.confirmationPending === true;
    // A retry resolves this exact intent through the existing idempotent
    // submit route. A modified draft must not become a second request while
    // the first attempt could already have committed.
    if (wasUnconfirmed && prior.fingerprint !== fingerprint) return;
    let key: string | undefined;
    let uploadedReferences: Record<string, string> = {};
    let orderRequestStarted = false;
    isSending.current = true;
    setSubmittingDraft(true);
    setSubmitError(undefined);
    const epoch = inquirySessionEpoch.current;
    try {
      const read = await withCustomerReadDeadline(new AbortController().signal, (signal) => readShopCustomerSession(undefined, signal));
      if (epoch !== inquirySessionEpoch.current || parseStorefrontRoute(currentPath.current).kind !== "order") return;
      if (read.kind !== "customer" || read.ownerKey !== ownerKey || activeDraftOwner.current !== ownerKey
        || read.status !== "active" || !read.documentsAccepted) {
        setSubmitError("state_conflict");
        revalidateInquirySession();
        return;
      }
      key = prior?.fingerprint === fingerprint ? prior.key : crypto.randomUUID();
      uploadedReferences = prior?.fingerprint === fingerprint ? { ...prior.uploadedReferences } : {};
      bindDraftOwner(ownerKey);
      const slots = draft.referenceSlots ?? [];
      if (slots.length && !read.customReferencePhotos) throw new Error("photo_unavailable");
      for (const slot of slots) {
        if (uploadedReferences[slot]) continue;
        const file = referenceFiles.current.get(slot)?.file;
        if (!file) throw new Error("photo_missing");
        uploadedReferences[slot] = await sendCustomReferencePhoto(file, slot, key, ownerKey);
        if (epoch !== inquirySessionEpoch.current || activeDraftOwner.current !== ownerKey ||
          parseStorefrontRoute(currentPath.current).kind !== "order") return;
        nextIntent.current = { fingerprint, key, uploadedReferences: { ...uploadedReferences } };
        saveRequestDraft(draft, nextIntent.current, undefined, ownerKey);
      }
      nextIntent.current = { fingerprint, key, confirmationPending: true, uploadedReferences };
      // Persist before the POST: a reload during the send can also lose the response.
      saveRequestDraft(draft, nextIntent.current, undefined, ownerKey);
      const photos = slots.map((slot) => {
        const reference = uploadedReferences[slot];
        if (!reference) throw new Error("photo_missing");
        return reference;
      });
      orderRequestStarted = true;
      const receipt = await sendCustomerRequest(draft, key, ownerKey, undefined, photos);
      if (epoch !== inquirySessionEpoch.current || activeDraftOwner.current !== ownerKey) {
        if (nextIntent.current?.key === key) setConfirmationPending(true);
        return;
      }
      setRequestReceipt({ ownerKey, receipt });
      nextIntent.current = null;
      dropReferenceFiles();
      setConfirmationPending(false);
      bindDraftOwner(null);
      setDraftProvenance("current");
      const cleared = createOrderEntryState(createInitialSessionState());
      saveRequestDraft(cleared.draft, null);
      setOrderEntryState(cleared);
    } catch (err) {
      if (activeDraftOwner.current === ownerKey) {
        const code = err instanceof Error ? err.message : "request_unavailable";
        setSubmitError(code);
        if (key === undefined || code === "state_conflict" || code === "unauthorized") revalidateInquirySession();
        if (key === undefined) return;
        const invalidRef = code === "invalid_attachment";
        const pending = !invalidRef && (wasUnconfirmed || (orderRequestStarted &&
          (code === "submission_timeout" || code === "receipt_unconfirmed")));
        nextIntent.current = invalidRef ? null : { fingerprint, key, uploadedReferences, ...(pending ? { confirmationPending: true } : {}) };
        saveRequestDraft(draft, nextIntent.current, undefined, ownerKey);
        setConfirmationPending(pending);
      }
    } finally {
      isSending.current = false;
      setSubmittingDraft(false);
    }
  }, [canSubmitDraft, ownerKey, revalidateInquirySession]);

  // Use one bounded, storefront-scoped public cache, shared by Home/Order and
  // direct Search for category metadata. It never reads or caches an account API.
  useEffect(() => {
    if (!catalogMetadataNeeded) return;
    let active = true;
    const key = category ?? "";
    const cached = reads.home.peek(key);
    setHomeLoadedKey(key);
    const apply = (res: PublicHomeResponse) => {
      setCategories(res.categories);
      setLaklakItems(res.laklak_items);
      setRecommendations(res.recommendations);
      setHasVerifiedLaklakStock(res.has_verified_laklak_stock);
      setHomeState("ready");
    };
    if (cached) apply(cached);
    else setHomeState(offline ? "error" : "loading");
    if (!offline) {
      const revalidate = retryKey.current.home;
      retryKey.current.home = false;
      void reads.home.read(key, () => homeClient.fetchHome({ category, surface: "shop" }), revalidate)
        .then((res) => { if (active) apply(res); })
        .catch(() => { if (active && !cached) setHomeState("error"); });
    }
    return () => { active = false; };
  }, [homeClient, reads, catalogMetadataNeeded, category, homeReloadTick, offline]);

  useEffect(() => {
    if (route.kind !== "hsk") return;
    const query = `HSK ${route.level}`;
    setSearchContext((prev) => ({ ...prev, query }));
    setDebouncedQuery(query);
  }, [route.kind, route.kind === "hsk" ? route.level : null]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchContext.query.trim()), searchContext.query === "" ? 0 : 240);
    return () => window.clearTimeout(timer);
  }, [searchContext.query]);

  const saveSearchTerm = useCallback((term: string) => {
    const clean = term.trim().slice(0, 160);
    if (clean) setRecentSearches((prev) => [clean, ...prev.filter((item) => item.toLocaleLowerCase() !== clean.toLocaleLowerCase())].slice(0, 5));
  }, []);

  useEffect(() => {
    if (route.kind !== "search" && route.kind !== "hsk") return;
    let active = true;
    const query = route.kind === "hsk" ? `HSK ${route.level}` : debouncedQuery;
    // The input renders live while typing; do not request intermediate prefixes.
    if (route.kind === "search" && query !== searchContext.query.trim()) return;
    const params = {
      query, mode: askedSearchMode, category: searchContext.filters.category,
      minPriceTjs: searchContext.filters.minPriceTjs, maxPriceTjs: searchContext.filters.maxPriceTjs,
      inStockOnly: searchContext.filters.inStockOnly, sort: searchContext.filters.sort,
    };
    const key = JSON.stringify(params);
    const cached = reads.search.peek(key);
    const apply = (res: PublicSearchResponse) => {
      setSearchResponse(res);
      setSearchStatus("ready");
      if (askedSearchMode === undefined) setSearchContext((prev) => prev.mode === res.mode ? prev : { ...prev, mode: res.mode });
    };
    if (cached) apply(cached);
    else {
      setSearchResponse(null);
      setSearchStatus(offline ? "error" : "loading");
    }
    if (!offline) {
      const revalidate = retryKey.current.search;
      retryKey.current.search = false;
      void reads.search.read(key, () => searchClient.search(params), revalidate)
        .then((res) => { if (active) apply(res); })
        .catch(() => { if (active && !cached) setSearchStatus("error"); });
    }
    return () => { active = false; };
  }, [
    searchClient, reads, route.kind, route.kind === "hsk" ? route.level : null, debouncedQuery,
    searchContext.query, askedSearchMode, searchContext.filters, searchReloadTick, offline,
  ]);

  useEffect(() => {
    if (!productSlug) return;
    let active = true;
    const review = route.kind === "catalog-review";
    setProductScope(productReadScope);
    const cached = review ? undefined : reads.product.peek(productSlug);
    const apply = (res: PublicProductDetailResponse) => {
      setProduct(res);
      if (!review) {
        setProductSelection((prev) => {
          // Never replace an explicit exact selection if that SKU is no
          // longer eligible in a newer public response.
          if (prev?.productId === res.product_id) return prev;
          const restored = catalogDraft?.productId === res.product_id ? catalogDraft : undefined;
          const initial = createInitialProductState(res, restored);
          const sku = res.skus.find((item) => item.sku_id === restored?.skuId);
          return sku?.offers.some((item) => item.channel === "china") ? { ...initial, selectedChannel: "china" } : initial;
        });
      }
      setProductStatus("ready");
    };
    if (cached) apply(cached);
    else {
      setProduct(null);
      setProductStatus(offline ? "error" : "loading");
    }
    if (!offline) {
      const revalidate = review || retryKey.current.product;
      retryKey.current.product = false;
      void reads.product.read(productSlug, () => productClient.fetchProduct(productSlug, "shop"), revalidate)
        .then((res) => { if (active) apply(res); })
        .catch((err: unknown) => {
          if (!active) return;
          if (err instanceof ApiError && err.status === 404) {
            setProduct(null);
            setProductStatus("missing");
          } else if (!cached) setProductStatus("error");
        });
    }
    return () => { active = false; };
  }, [productClient, reads, productSlug, productReadScope, route.kind, catalogDraft, productReloadTick, offline]);

  const restoredPath = useRef("");
  useEffect(() => {
    if (typeof window === "undefined" || restoredPath.current === path) return;
    if ((homeSurface && visibleHomeState === "loading") ||
        ((route.kind === "search" || route.kind === "hsk") && searchStatus === "loading") ||
        ((route.kind === "product" || route.kind === "catalog-review") && loadingProduct === "loading")) {
      if (!scrollPositions.current.has(path)) window.scrollTo(0, 0);
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo(0, scrollPositions.current.get(path) ?? 0);
      restoredPath.current = path;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [path, route.kind, homeSurface, visibleHomeState, searchStatus, loadingProduct]);

  const retryHome = () => { retryKey.current.home = true; setHomeReloadTick((n) => n + 1); };
  const retrySearch = () => { retryKey.current.search = true; setSearchReloadTick((n) => n + 1); };
  const retryProduct = () => { retryKey.current.product = true; setProductReloadTick((n) => n + 1); };
  const goBackFrom = (fallback: string, allowed: readonly StorefrontRoute["kind"][]) => {
    const prior: unknown = typeof window === "undefined" ? undefined : window.history.state?.shopPrevious;
    if (typeof prior === "string" && prior.startsWith("/") && !prior.startsWith("//") &&
        allowed.includes(parseStorefrontRoute(prior).kind)) {
      window.history.back();
    } else navigate(fallback, true);
  };
  const backFromProduct = () => {
    goBackFrom(previousProductList.current ?? buildStorefrontPath("/", lang), ["home", "search", "hsk", "order", "product", "catalog-review"]);
  };

  // Build route-specific SEO head metadata and synchronize <head>
  const seoMeta: ClientSeoMeta | null = useMemo(() => {
    if (route.kind === "home") {
      if (route.category) {
        const matched = categories.find((c) => c.slug === route.category) ?? {
          slug: route.category,
          label_tj: route.category,
          label_ru: route.category,
        };
        return buildCategorySeo(origin, lang, matched);
      }
      return buildHomeSeo(origin, lang);
    }
    if (route.kind === "hsk") {
      return buildHskLevelSeo(origin, lang, route.level);
    }
    if (route.kind === "product") {
      if (product && product.slug === route.slug) {
        return buildProductSeo(origin, lang, product);
      }
      // The Edge may already have the right product metadata; do not replace
      // it with a home canonical while the product is still loading.
      return productStatus === "error" || productStatus === "missing" ? buildPrivateRouteSeo(origin, path, lang) : null;
    }
    if (route.kind === "order") {
      return buildOrderSeo(origin, lang);
    }
    if (route.kind === "support") {
      return buildSupportSeo(origin, lang);
    }
    if (route.kind === "profile" || route.kind === "rewards" || route.kind === "orders" || route.kind === "order-record" || route.kind === "catalog-review" || route.kind === "checkout" || route.kind === "search") {
      return buildPrivateRouteSeo(origin, buildStorefrontPath(route.basePath, lang), lang);
    }
    return buildHomeSeo(origin, lang);
  }, [route, categories, origin, lang, product, productStatus, path]);

  useSeoHead(seoMeta);

  const handleChangeLang = useCallback(
    (next: Lang) => {
      setPreferredLang(next);
      if (typeof window !== "undefined") saveLang(languageStorage(), next);
      if (route.kind !== "admin") {
        navigate(buildStorefrontPath(route.basePath, next));
      }
    },
    [navigate, route],
  );

  const navigateAccount: AccountNavigation = (target, resume) => {
    if (target === "/auth") setResumeAccountPath(resume);
    navigate(buildStorefrontPath(target, lang));
  };
  const requestFavoriteSession = (id: string) => {
    if (offline) return;
    if (customerSession.kind === "guest") {
      navigateAccount("/auth", "/favorites"); return;
    }
    if (customerSession.kind === "customer" && customerSession.status === "restricted") {
      navigateAccount("/favorites"); return;
    }
    setFavoriteIntent({ id, path });
    if (customerSession.kind === "unavailable") refreshCustomerSession();
    else setSessionStarted(true);
  };
  useEffect(() => {
    if (!favoriteIntent) return;
    if (favoriteIntent.path !== path || offline || favorites.error) { setFavoriteIntent(undefined); return; }
    if (customerSession.kind === "guest") {
      setFavoriteIntent(undefined);
      navigateAccount("/auth", "/favorites");
      return;
    }
    if (customerSession.kind === "customer" && customerSession.status === "restricted") {
      setFavoriteIntent(undefined); navigateAccount("/favorites"); return;
    }
    if (customerSession.kind === "unavailable") { setFavoriteIntent(undefined); return; }
    if (!favoriteOwner || favorites.pendingIds.has(favoriteIntent.id)) return;
    setFavoriteIntent(undefined);
    // The icon was not yet known when tapped. An explicit save action may
    // save, but must not turn into removing a previously saved product.
    if (!favorites.ids.has(favoriteIntent.id)) favorites.toggle(favoriteIntent.id, true);
  }, [favoriteIntent, path, offline, customerSession.kind, favoriteOwner, favorites, navigateAccount]);


  const handleSelectTab = useCallback(
    (tab: NavTab) => {
      const target = tab === "order" ? "/order" : tab === "profile" ? "/profile" : "/";
      navigate(buildStorefrontPath(target, lang));
    },
    [lang, navigate],
  );

  const openProductByIdOrSlug = useCallback(
    (idOrSlug: string) => {
      const pool: readonly PublicCatalogCard[] = [
        ...laklakItems,
        ...recommendations,
        ...(searchResponse?.items ?? []),
        ...(searchResponse?.similar_items ?? []),
        ...(product?.similar_items ?? []),
      ];
      const matched = pool.find((item) => item.product_id === idOrSlug || item.slug === idOrSlug);
      const slug = matched?.slug ?? idOrSlug;
      if (route.kind !== "product") previousProductList.current = currentPath.current;
      navigate(buildStorefrontPath(`/p/${slug}`, lang));
    },
    [laklakItems, recommendations, searchResponse, product, lang, navigate, route.kind],
  );

  const handleShareProduct = useCallback(() => {
    if (!product) return;
    const url = localizedHref(origin, `/p/${product.slug}`, lang);
    const title = lang === "ru" ? product.title_ru : product.title_tj;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      void navigator.share({ title, url }).catch(() => undefined);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).catch(() => undefined);
    }
  }, [lang, origin, product]);

  const customerCatalogRecommendations = visibleHomeState === "loading" ? <ProductGridSkeleton count={2} lang={lang} />
    : recommendations.length > 0 ? <ProductGrid
      items={recommendations.map((item) => toProductCardItem(item, lang, displayedFavoriteIds))}
      lang={lang} authenticated={Boolean(favoriteOwner)} onOpen={openProductByIdOrSlug} pendingFavoriteIds={displayedFavoritePending}
      showFavorite={accountPath !== "/payments" && accountPath !== "/returns"}
      onToggleFavorite={changeFavorite} onRequireAuth={requestFavoriteSession} /> : undefined;
  const openOrderRecord = (ref: string) => navigate(buildStorefrontPath(`/orders/${encodeURIComponent(ref)}`, lang));

  const orderRecommendationsStatus: OrderEntryRecommendationsStatus =
    visibleHomeState === "error" ? "error" : visibleHomeState === "ready" ? "ready" : "loading";

  const backFromAddress = () => goBackFrom(buildStorefrontPath(addressDetail ? "/addresses" : "/profile", lang), ["profile", "checkout"]);
  const backFromReturns = () => goBackFrom(buildStorefrontPath("/profile", lang), ["profile", "support", "order", "orders", "order-record", "home", "product"]);
  const backFromFavorites = () => goBackFrom(buildStorefrontPath("/profile", lang), ["profile", "home", "search", "hsk", "product"]);
  const backFromCheckout = () => navigate(buildStorefrontPath("/orders?tab=requests", lang));
  const checkoutResumeRef = route.kind === "checkout" ? /^HSK-([A-Z0-9-]{4,48})$/.exec(route.ref)?.[1] : undefined;
  const customerDesktopNavigation = <CustomerNav mobile={false} activeTab="profile" lang={lang} onSelectTab={handleSelectTab} onChangeLang={handleChangeLang} />;
  const customerNavigation = <CustomerNav desktop={false} activeTab="profile" lang={lang} onSelectTab={handleSelectTab} onChangeLang={handleChangeLang} />;
  return (
    <div data-testid="app-shell" data-api={API_VERSION} className="min-h-dvh bg-paper-raised">
      {favorites.error && <div role="alert" className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 right-4 z-40 mx-auto flex max-w-lg flex-wrap items-center justify-between gap-2 rounded-xl bg-card-surface p-3 text-sm shadow-md">
        <span>{favorites.error === "write" ? (lang === "ru" ? "Изменение избранного не подтверждено." : "Тағйироти писандидаҳо тасдиқ нашуд.") : (lang === "ru" ? "Не удалось проверить избранное." : "Писандидаҳо санҷида нашуданд.")}</span>
        <button type="button" className="min-h-11 px-2 font-semibold text-cinnabar-dark" onClick={favorites.retry}>{lang === "ru" ? "Обновить избранное" : "Навсозии писандидаҳо"}</button>
      </div>}
      {route.kind === "home" && (
        <HomeView
          lang={lang}
          authenticated={Boolean(favoriteOwner)}
          offline={offline}
          searchQuery={homeSearchDraft}
          categories={categories}
          activeCategory={route.category}
          laklakState={homeListState}
          laklakItems={laklakItems}
          hasVerifiedLaklakStock={hasVerifiedLaklakStock}
          recommendationsState={homeListState}
          recommendations={recommendations}
          favoriteIds={displayedFavoriteIds}
          pendingFavoriteIds={displayedFavoritePending}
          onChangeLang={handleChangeLang}
          onOpenInbox={() => navigateAccount("/notifications")}
          onRequireAuth={(reason, id) => { if (reason === "favorite" && id) requestFavoriteSession(id); else navigateAccount("/auth", "/notifications"); }}
          onSearchChange={setHomeSearchDraft}
          onSearchSubmit={(query) => {
            previousSearchPath.current = currentPath.current;
            setSearchContext((prev) => ({ ...prev, query }));
            setDebouncedQuery(query.trim());
            saveSearchTerm(query);
            navigate(buildStorefrontPath("/search", lang));
          }}
          onSelectCategory={(slug) =>
            navigate(buildStorefrontPath(slug ? `/catalog/${slug}` : "/", lang))
          }
          onSelectHskLevel={(level) => {
            previousSearchPath.current = currentPath.current;
            navigate(buildStorefrontPath(`/hsk/${level}`, lang));
          }}
          onOpenProduct={openProductByIdOrSlug}
          onToggleFavorite={changeFavorite}
          onRetryLaklak={retryHome}
          onRetryRecommendations={retryHome}
          onSelectTab={handleSelectTab}
        />
      )}

      {(route.kind === "search" || route.kind === "hsk") && (
        <SearchView
          lang={lang}
          authenticated={Boolean(favoriteOwner)}
          offline={offline}
          recentSearches={recentSearches}
          context={searchContext}
          categories={categories}
          fetchStatus={route.kind === "search" && debouncedQuery !== searchContext.query.trim() ? "loading" : searchStatus}
          response={searchResponse}
          filterSheetOpen={filterSheetOpen}
          editingFilters={editingFilters}
          favoriteIds={displayedFavoriteIds}
          pendingFavoriteIds={displayedFavoritePending}
          onBack={() => goBackFrom(previousSearchPath.current ?? buildStorefrontPath("/", lang), ["home", "order"])}
          onSelectTab={handleSelectTab}
          onChangeLang={handleChangeLang}
          onQueryChange={(query) => setSearchContext((prev) => ({ ...prev, query }))}
          onClearQuery={() => setSearchContext((prev) => ({ ...prev, query: "" }))}
          onSwitchMode={(mode) => { setSearchModePicked(true); setSearchContext((prev) => ({ ...prev, mode })); }}
          onOpenFilterSheet={() => { setEditingFilters(searchContext.filters); setFilterSheetOpen(true); }}
          onCloseFilterSheet={() => setFilterSheetOpen(false)}
          onFiltersChange={setEditingFilters}
          onResetFilters={() => {
            if (filterSheetOpen) setEditingFilters(defaultSearchFilters());
            else setSearchContext((prev) => ({ ...prev, filters: defaultSearchFilters() }));
          }}
          onApplyFilters={() => {
            setSearchContext((prev) => ({ ...prev, filters: editingFilters }));
            setFilterSheetOpen(false);
          }}
          onRetry={retrySearch}
          onSelectRecent={(query) => {
            setSearchContext((prev) => ({ ...prev, query }));
            setDebouncedQuery(query.trim());
            saveSearchTerm(query);
          }}
          onClearRecent={() => setRecentSearches([])}
          onCommitQuery={(query) => { saveSearchTerm(query); setDebouncedQuery(query.trim()); }}
          onContinueToCustom={(noMatchQuery) => {
            searchDraftReturnPath.current = currentPath.current;
            setSubmitError(undefined);
            if (noMatchQuery !== undefined) saveSearchTerm(noMatchQuery);
            setOrderEntryState((prev) => nextIntent.current?.confirmationPending ? openCustomRequestDraft(prev) : noMatchQuery === undefined
              ? openCustomRequestDraft({ ...prev, origin: "order_tab", sourceSearchQuery: null })
              : applyNoMatchPrefill(prev, noMatchQuery));
            navigate(buildStorefrontPath("/order", lang));
          }}
          onOpenProduct={openProductByIdOrSlug}
          onToggleFavorite={changeFavorite}
          onRequireAuth={requestFavoriteSession}
        />
      )}

      {route.kind === "product" && <CustomerNav mobile={false} activeTab="home" lang={lang} onSelectTab={handleSelectTab} onChangeLang={handleChangeLang} />}
      {route.kind === "product" &&
        (detailProduct && productSelection?.productId === detailProduct.product_id ? (
          <ProductDetailView
            lang={lang}
            authenticated={Boolean(favoriteOwner)}
            product={detailProduct}
            complementaryItems={complementaryItems}
            offline={offline}
            state={productSelection}
            variantVerification={variantRead.status}
            onRetryVariant={() => { if (!offline) variantRead.verify(detailProduct); }}
            favoriteIds={displayedFavoriteIds}
            favoritePending={displayedFavoritePending.has(detailProduct.product_id)}
            pendingFavoriteIds={displayedFavoritePending}
            onBack={backFromProduct}
            onShare={handleShareProduct}
            onToggleFavorite={changeFavorite}
            onRequireAuth={(reason, id) => { if (reason === "favorite") requestFavoriteSession(id); else navigateAccount("/auth", "/order"); }}
            onSelectChannel={(ch) => setProductSelection((prev) => (prev ? selectChannel(prev, ch) : prev))}
            onOpenVariantSheet={() =>
              setProductSelection((prev) => (prev ? { ...prev, sheetOpen: true } : prev))
            }
            onCloseVariantSheet={() =>
              setProductSelection((prev) => (prev ? { ...prev, sheetOpen: false } : prev))
            }
            onSelectAttribute={(key, value) => changeProductVariant(selectAttribute(productSelection, detailProduct, key, value))}
            onSelectPack={(qty) => changeProductVariant(selectPackQty(productSelection, detailProduct, qty))}
            onChangeQuantity={(qty) =>
              setProductSelection((prev) => (prev ? setQuantity(prev, qty) : prev))
            }
            onContinueChina={(intent) => {
              if (variantOfferBlocked(variantRead.status) || intent.skuId !== productSelection.selectedSkuId) return;
              const draft = selectCatalogDraft(detailProduct.slug, intent);
              rememberCatalogDraft(draft);
              setCatalogDraft(draft);
              setProductSelection((prev) => prev ? { ...prev, sheetOpen: false } : prev);
              previousCatalogProduct.current = currentPath.current;
              navigate(buildStorefrontPath("/orders/catalog/checkout", lang));
            }}
            onOpenGallery={(index) =>
              setProductSelection((prev) => (prev ? { ...prev, galleryOpen: true, galleryIndex: index } : prev))
            }
            onCloseGallery={() =>
              setProductSelection((prev) => (prev ? { ...prev, galleryOpen: false } : prev))
            }
            onSelectGalleryIndex={(index) =>
              setProductSelection((prev) => (prev ? { ...prev, galleryIndex: index } : prev))
            }
            onOpenSimilarProduct={openProductByIdOrSlug}
          />
        ) : (
          <ProductRouteState lang={lang} state={loadingProduct === "ready" ? "loading" : loadingProduct}
            onBack={backFromProduct} onRetry={retryProduct} offline={offline} />
        ))}

      {route.kind === "catalog-review" && (
        <RouteLoadBoundary key="catalog-review" loading={<ScreenLoading lang={lang} />} failed={<SplitRouteError lang={lang} />}>
          <CatalogOrder key={catalogDraft?.chosenAt} draft={catalogDraft} product={currentProduct} loadingState={loadingProduct} lang={lang}
          offline={offline}
          account={customerSession.kind === "guest" ? { state: "guest" } : customerSession.kind === "unavailable" ? { state: "unavailable" }
            : customerSession.kind !== "customer" ? { state: "checking" }
            : customerSession.status === "active" && customerSession.documentsAccepted && ownerKey !== null ? { state: "ready", ownerKey } : { state: "closed" }}
          onSignIn={() => navigateAccount("/auth", "/orders/catalog/checkout")} onRetryAccount={refreshCustomerSession}
          onSent={(owner, receipt) => {
            rememberCatalogDraft(null);
            setCatalogDraft(null);
            setRequestReceipt({ ownerKey: owner, receipt });
            navigate(buildStorefrontPath("/order", lang), true);
          }}
          onBack={() => goBackFrom(previousCatalogProduct.current ?? buildStorefrontPath(catalogDraft ? `/p/${catalogDraft.slug}` : "/", lang), ["product"])}
          onRetry={retryProduct} />
        </RouteLoadBoundary>
      )}

      {route.kind === "order" && (requestReceipt ? (
        <main className="bg-paper-raised">
          <RouteLoadBoundary key="order-sent" loading={<ListRowSkeleton rows={2} lang={lang} />} failed={<SplitRouteError lang={lang} />}>
          <C052InquirySubmitted
            locale={lang}
            orderRef={requestReceipt.public_ref}
            onOpenRequests={(to) => {
              setRequestReceipt(undefined);
              navigate(buildStorefrontPath(to, lang));
            }}
          />
        </RouteLoadBoundary>
        </main>
      ) : (
        <RouteLoadBoundary key="order" loading={<ScreenLoading lang={lang}
          navigation={<CustomerNav desktop={false} activeTab="order" lang={lang} onSelectTab={handleSelectTab} onChangeLang={handleChangeLang} />} />} failed={<SplitRouteError lang={lang} />}>
          <OrderEntryView
          lang={lang}
          authenticated={canSubmitDraft}
          offline={offline}
          entryState={draftMatchesOwner ? orderEntryState : {
            ...createOrderEntryState(createInitialSessionState()), draftOpen: orderEntryState.draftOpen,
          }}
          recommendationsStatus={orderRecommendationsStatus}
          recommendations={recommendations}
          favoriteIds={displayedFavoriteIds}
          favoritePendingIds={displayedFavoritePending}
          favoritesAuthenticated={Boolean(favoriteOwner)}
          onSelectTab={handleSelectTab}
          onChangeLang={handleChangeLang}
          onOpenCustomDraft={() => {
            searchDraftReturnPath.current = null;
            setSubmitError(undefined);
            setOrderEntryState((prev) => openCustomRequestDraft(prev));
          }}
          onCloseCustomDraft={() => {
            const fromSearch = searchDraftReturnPath.current;
            searchDraftReturnPath.current = null;
            setOrderEntryState((prev) => closeCustomRequestDraft(prev));
            if (fromSearch) goBackFrom(fromSearch, ["search", "hsk"]);
          }}
          onChangeDraft={(patch) => {
            if (draftMatchesOwner && !nextIntent.current?.confirmationPending) setOrderEntryState((prev) => updateCustomDraft(prev, patch));
          }}
          {...(customerSession.customReferencePhotos && draftMatchesOwner ? { references: {
            available: true,
            availableSlots: new Set((orderEntryState.draft.referenceSlots ?? []).filter((slot) =>
              referenceFiles.current.has(slot) || (nextIntent.current?.fingerprint === customDraftFingerprint(orderEntryState.draft)
                && Boolean(nextIntent.current.uploadedReferences?.[slot])))),
            previews: new Map([...referenceFiles.current].map(([slot, { preview }]) => [slot, preview])),
            add(files: readonly File[], replace?: string) {
              const locked = () => isSending.current || nextIntent.current?.confirmationPending;
              if (locked() || files.length === 0) return;
              const held = orderEntryState.draft.referenceSlots?.length ?? 0;
              if (held + files.length - (replace ? 1 : 0) > MAX_REFERENCE_PHOTOS) { setSubmitError("photo_limit"); return; }
              setSubmitError(undefined);
              const epoch = inquirySessionEpoch.current;
              void Promise.all(files.map(prepareReferencePhoto)).then((ready) => {
                if (locked() || epoch !== inquirySessionEpoch.current) return;
                const added = ready.map((file) => {
                  const slot = crypto.randomUUID();
                  referenceFiles.current.set(slot, { file, preview: URL.createObjectURL(file) });
                  return slot;
                });
                if (replace) dropReferenceFiles([replace]);
                setOrderEntryState((prev) => {
                  const current = prev.draft.referenceSlots ?? [];
                  return updateCustomDraft(prev, {
                    referenceSlots: replace ? current.flatMap((slot) => slot === replace ? added : [slot]) : [...current, ...added],
                  });
                });
              }, () => setSubmitError("photo_invalid"));
            },
            remove(slot: string) {
              if (isSending.current || nextIntent.current?.confirmationPending) return;
              dropReferenceFiles([slot]);
              setSubmitError(undefined);
              setOrderEntryState((prev) => updateCustomDraft(prev, {
                referenceSlots: (prev.draft.referenceSlots ?? []).filter(id => id !== slot),
              }));
            },
          } } : {})}
          {...(canSubmitDraft ? { onSubmitDraft: (draft: OrderDraft) => { void submitDraft(draft); } } : {})}
          {...(draftMatchesOwner && guestSignIn && !offline ? { onRequireAuthForDraft: (draft: OrderDraft) => {
            saveRequestDraft(draft, null);
            markRequestDraftResume();
            navigateAccount("/auth", "/order");
          } } : {})}
          checkingSession={!offline && customerSession.kind !== "unavailable"
            && (!draftMatchesOwner || customerSession.kind === "idle" || customerSession.kind === "loading")}
          {...(customerSession.kind === "unavailable" && !offline ? { onRetrySession: refreshCustomerSession,
            submissionBlocked: lang === "ru" ? "Не удалось проверить аккаунт. Черновик сохранён." : "Ҳисоб санҷида нашуд. Пешнавис нигоҳ дошта шуд.",
          } : {})}
          {...(customerSession.kind === "customer" && !canSubmitDraft && !offline ? { submissionBlocked: lang === "ru"
            ? "С этого аккаунта пока нельзя отправить запрос. Черновик сохранён." : "Аз ин ҳисоб ҳоло дархост фиристода намешавад. Пешнавис нигоҳ дошта шуд." } : {})}
          submitting={submittingDraft}
          confirmationPending={draftMatchesOwner && confirmationPending}
          draftHidden={!draftMatchesOwner}
          {...(submitError || (draftMatchesOwner && confirmationPending) ? { submissionNotice: submitError === "photo_invalid"
              ? (lang === "ru" ? "Этот файл не подошёл. Выберите фото." : "Ин файл мувофиқ нест. Акс интихоб кунед.")
            : submitError === "photo_limit"
              ? (lang === "ru" ? "Можно добавить до 8 фото." : "То 8 акс илова кардан мумкин аст.")
            : submitError?.startsWith("photo_") || submitError === "invalid_attachment"
              ? (lang === "ru" ? "Фото не отправилось. Проверьте вложение и повторите." : "Акс фиристода нашуд. Замимаро санҷед ва боз кӯшиш кунед.")
            : confirmationPending
              ? (lang === "ru" ? "Отправка не подтверждена. Проверьте «Мои запросы» или повторите отправку без изменения черновика." : "Фиристодан тасдиқ нашуд. «Дархостҳои ман»-ро санҷед ё пешнависи бетағйирро дубора фиристед.")
              : (lang === "ru" ? "Не удалось отправить запрос. Черновик не изменён." : "Дархост фиристода нашуд. Маълумоти воридшуда тағйир наёфт.") } : {})}
          onRetryRecommendations={retryHome}
          onOpenProduct={openProductByIdOrSlug}
          onToggleFavorite={changeFavorite}
          onRequireAuthForFavorite={requestFavoriteSession}
        />
        </RouteLoadBoundary>
      ))}

      {route.kind === "orders" && <>
        {customerDesktopNavigation}
        {offline && <OfflineBanner lang={lang} />}
        <RouteLoadBoundary key="orders" loading={<ScreenLoading lang={lang} navigation={customerNavigation} />} failed={<SplitRouteError lang={lang} />}>
          <ShopOrdersRoute lang={lang} tab={activeOrdersTab} session={orderSession}
          onBack={() => goBackFrom(buildStorefrontPath("/profile", lang), ["profile", "order", "home"])}
          onSelectTab={(tab) => navigate(buildStorefrontPath(tab === "active" ? "/orders" : `/orders?tab=${tab}`, lang), true)}
          onOpenQuote={(ref) => navigate(buildStorefrontPath(`/orders/${encodeURIComponent(ref)}/checkout`, lang))}
          onOpenSupport={(ref) => navigate(buildStorefrontPath(`/support?order=${encodeURIComponent(ref)}`, lang))}
          onSignIn={() => navigateAccount("/auth", "/orders")} onRetrySession={refreshCustomerSession}
          records={activeOrdersTab === "requests" ? {} : { [activeOrdersTab]:
            <OrderRecordPanel lang={lang} state={myOrderRecords.state} onRetry={myOrderRecords.retry} onOpen={openOrderRecord} /> }}
          recommendations={customerCatalogRecommendations}
          navigation={customerNavigation}
        />
        </RouteLoadBoundary>
      </>}

      {route.kind === "order-record" && customerDesktopNavigation}
      {route.kind === "order-record" && (
        <RouteLoadBoundary key="order-record" loading={<ScreenLoading lang={lang} />} failed={<SplitRouteError lang={lang} />}>
          <OrderTrackingView key={`${ownerKey ?? "unverified"}:${sessionRevision}:${route.ref}`}
          lang={lang} reference={route.ref} ownerKey={ownerKey} sessionState={orderSession.status}
          onBack={() => goBackFrom(buildStorefrontPath("/orders", lang), ["orders"])}
          onRetrySession={refreshCustomerSession} onSignIn={() => navigateAccount("/auth", `/orders/${route.ref}`)}
          onOpenReturns={(ref) => navigate(buildStorefrontPath(`/returns?order=${encodeURIComponent(ref)}`, lang))}
          resumeRemedy={currentRemedySupport?.reference === route.ref ? currentRemedySupport.snapshot : undefined}
          onRemedySupport={(snapshot) => {
            if (!ownerKey) return;
            setRemedySupport({ owner: ownerKey, session: sessionRevision, reference: route.ref, snapshot });
            navigateAccount("/support");
          }}
          recommendations={customerCatalogRecommendations && <section className="mt-8">
            <h2 className="mb-3 text-xl font-semibold">{lang === "ru" ? "Для вас" : "Барои шумо"}</h2>{customerCatalogRecommendations}
          </section>} />
        </RouteLoadBoundary>
      )}

      {route.kind === "checkout" && (offline ? <CheckoutFrame lang={lang} back={backFromCheckout}><OfflineBanner lang={lang} /></CheckoutFrame>
        : <RouteLoadBoundary key={route.ref}
          loading={<CheckoutFrame lang={lang} back={backFromCheckout}><CheckoutLoading label={lang === "ru" ? "Загрузка предложения…" : "Боргирии пешниҳод…"} /></CheckoutFrame>}
          failed={<CheckoutFrame lang={lang} back={backFromCheckout}><SplitRouteError lang={lang} /></CheckoutFrame>}>
        <CustomerCheckout key={`${route.ref}:${ownerKey ?? "unverified"}:${sessionRevision}`} ref={route.ref} lang={lang}
          checkoutDraftScope={ownerKey && customerSession.kind === "customer" ? customerSession.checkoutDraftScope : undefined}
          access={offline ? "offline" : ownerKey ? "owner" : orderSession.status === "guest" ? "guest" : orderSession.status === "error" ? "error" : "loading"}
          signIn={() => navigateAccount("/auth", checkoutResumeRef ? `/orders/HSK-${checkoutResumeRef}/checkout` : "/orders")}
          retrySession={refreshCustomerSession} back={backFromCheckout}
          support={() => navigate(buildStorefrontPath(`/support?order=${encodeURIComponent(route.ref)}`, lang))}
          addressesPage={() => navigateAccount("/addresses")} />
        </RouteLoadBoundary>
      )}

      {route.kind === "rewards" && <>
        {customerDesktopNavigation}
        <PrivateSplitScreen key="rewards" offline={offline} lang={lang}
          title={lang === "ru" ? "Награды и QR" : "Мукофотҳо ва QR"}
          onBack={() => goBackFrom(buildStorefrontPath("/profile", lang), ["profile", "home"])}
          navigation={customerNavigation}>
          <RewardsView
            lang={lang}
            offline={offline}
            session={offline ? { kind: "unavailable" } : customerSession}
            onBack={() => goBackFrom(buildStorefrontPath("/profile", lang), ["profile", "home"])}
            onSignIn={() => navigateAccount("/auth", "/rewards")}
            navigation={customerNavigation}
          />
        </PrivateSplitScreen>
      </>}

      {accountPath && customerDesktopNavigation}
      {accountPath === "/addresses" && <PrivateSplitScreen key={accountPath} offline={offline} lang={lang}
        title={addressDetail === "new" ? (lang === "ru" ? "Добавить адрес" : "Илова кардани суроға") : addressDetail ? (lang === "ru" ? "Адрес" : "Суроға") : (lang === "ru" ? "Адреса" : "Суроғаҳо")}
        onBack={backFromAddress} navigation={!addressDetail && customerNavigation}>
        <ShopAddressBookRoute lang={lang} editId={addressDetail} session={orderSession} onBack={backFromAddress}
          onOpenAddress={(id) => navigate(buildStorefrontPath(`/addresses/${encodeURIComponent(id)}`, lang))}
          onSignIn={() => navigateAccount("/auth", "/addresses")} onRetrySession={refreshCustomerSession}
          recommendations={customerCatalogRecommendations} navigation={customerNavigation} />
      </PrivateSplitScreen>}
      {accountPath === "/favorites" && <PrivateSplitScreen key={accountPath} offline={offline} lang={lang} grid
        title={lang === "ru" ? "Избранное" : "Писандидаҳо"} onBack={backFromFavorites} navigation={customerNavigation}>
        <ShopFavoritesRoute lang={lang} session={orderSession} onBack={backFromFavorites}
          canRemove={Boolean(favoriteOwner)} onRemoved={favorites.removed}
          onOpenProduct={(slug) => {
            previousProductList.current = currentPath.current;
            navigate(buildStorefrontPath(`/p/${slug}`, lang));
          }}
          onSignIn={() => navigateAccount("/auth", "/favorites")} onRetrySession={refreshCustomerSession}
          recommendations={customerCatalogRecommendations} navigation={customerNavigation} />
      </PrivateSplitScreen>}
      {accountPath && accountPath !== "/addresses" && accountPath !== "/favorites" && <>
        {offline && <OfflineBanner lang={lang} />}
        <RouteLoadBoundary key="account" loading={<ScreenLoading lang={lang} />} failed={<SplitRouteError lang={lang} />}>
          <ShopAccountView key={accountPath} path={accountPath} lang={lang} offline={offline} session={offline ? { kind: "unavailable" } : customerSession}
          navigate={navigateAccount} changeLang={handleChangeLang} refreshSession={refreshCustomerSession}
          back={(fallback) => goBackFrom(buildStorefrontPath(fallback, lang), ["profile", "support", "order", "orders", "order-record", "checkout", "home", "product"])}
          {...(resumeAccountPath ? { resume: resumeAccountPath } : {})}
          supportOrderRef={currentRemedySupport?.reference ?? linkedOrderRef ?? undefined}
          authNotice={accountPath === "/auth" ? signInNotice(routeQuery.get("auth")) : undefined}
          payments={accountPath === "/payments" && ownerKey ? <RouteLoadBoundary loading={<ListRowSkeleton rows={2} lang={lang} />} failed={<SplitRouteError lang={lang} />}>
            <PaymentHistoryPanel key={`${ownerKey}:${sessionRevision}`} lang={lang} onHelp={() => navigateAccount("/support")}
              onOpenOrder={openOrderRecord} onOpenReturns={() => navigateAccount("/returns")}
              recommendations={customerCatalogRecommendations && <section className="mt-10"
                aria-label={lang === "ru" ? "Для вас" : "Барои шумо"}>
                <h2 className="mb-3 text-[21px] font-semibold">{lang === "ru" ? "Для вас" : "Барои шумо"}</h2>
                {customerCatalogRecommendations}
              </section>} />
          </RouteLoadBoundary> : undefined}
          returnHistory={accountPath === "/returns" && ownerKey ? <RouteLoadBoundary
            loading={<ReturnHistoryFrame lang={lang} onBack={backFromReturns} />}
            failed={<ReturnHistoryFrame lang={lang} onBack={backFromReturns} failure={<SplitRouteError lang={lang} />} />}>
            <ReturnHistory key={`${ownerKey}:${sessionRevision}:${linkedOrderRef ?? ""}`} lang={lang} onSupport={() => navigateAccount("/support")}
              onBack={backFromReturns} orderRef={linkedOrderRef}
              recommendations={customerCatalogRecommendations && <section className="mt-10"
                aria-label={lang === "ru" ? "Для вас" : "Барои шумо"}>
                <h2 className="mb-3 text-[21px] font-semibold">{lang === "ru" ? "Для вас" : "Барои шумо"}</h2>
                {customerCatalogRecommendations}
              </section>} />
          </RouteLoadBoundary> : undefined}
          inbox={accountPath === "/notifications" && ownerKey && customerSession.kind === "customer"
            ? <RouteLoadBoundary loading={<ListRowSkeleton rows={2} lang={lang} />} failed={<SplitRouteError lang={lang} />}>
              <InboxRoutePanel key={`${ownerKey}:${customerSession.status}:${sessionRevision}`} lang={lang} navigate={navigateAccount} />
            </RouteLoadBoundary> : undefined}
          recommendations={customerRecommendations && (!ownerKey || (accountPath !== "/payments" && accountPath !== "/returns")) ? customerCatalogRecommendations : undefined}
        />
        </RouteLoadBoundary>
        {customerNavigation}
      </>}
    </div>
  );
}

export function App({ path = typeof window === "undefined" ? "/" : window.location.pathname + window.location.search }: { path?: string }) {
  const route = parseStorefrontRoute(path);
  if (route.kind === "admin") return <RouteLoadBoundary loading={<AdminRouteSkeleton />} failed={<SplitRouteError lang={route.lang} />}><BrowserAdmin initialPath={route.path} /></RouteLoadBoundary>;
  return <CustomerStorefront initialPath={path} />;
}

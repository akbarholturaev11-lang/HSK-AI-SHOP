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
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminApp, ENROLL_PATH } from "./admin/AdminApp";
import { ApiError, createClient, newOperationKey } from "./admin/access/api";
import { createHomeClient, HomeView } from "./catalog/home";
import {
  applyNoMatchPrefill,
  closeCustomRequestDraft,
  createOrderEntryState,
  openCustomRequestDraft,
  OrderEntryView,
  updateCustomDraft,
  type OrderEntryRecommendationsStatus,
} from "./catalog/order-entry";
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
import { CatalogSelectionReview } from "./catalog/product/CatalogSelectionReview";
import { ProductRouteState, type ProductRouteAvailability } from "./catalog/product/ProductRouteState";
import { readCatalogDraft, rememberCatalogDraft, selectCatalogDraft } from "./catalog/product/catalog-draft";
import { createSearchClient, SearchView, type SearchFetchStatus } from "./catalog/search";
import { C052InquirySubmitted } from "./inquiry";
import { CustomerRequestList } from "./inquiry/CustomerRequestList";
import { CustomerCheckout } from "./inquiry/CustomerCustomCheckout";
import { canSubmitCustomerRequest, sendCustomerRequest, type CustomerRequestReceipt } from "./inquiry/requests-api";
import { customDraftFingerprint, readRequestDraft, saveRequestDraft } from "./inquiry/request-draft-storage";
import { initialLang, saveLang, type Lang } from "./locales";
import { C111Profile } from "./profile";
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
import { C155Support, type SupportFaqEntry } from "./support";
import {
  createInitialSessionState,
  CustomerNav,
  defaultSearchFilters,
  type BlockState,
  type NavTab,
  type OrderDraft,
  type SearchContext,
} from "./ui";

const DEFAULT_ORIGIN = "https://shop.hskai.app";

type HskLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type StorefrontRoute =
  | { kind: "admin"; path: string; lang: Lang }
  | { kind: "home"; basePath: string; category: string | null; lang: Lang }
  | { kind: "hsk"; basePath: string; level: HskLevel; lang: Lang }
  | { kind: "search"; basePath: string; lang: Lang }
  | { kind: "product"; basePath: string; slug: string; lang: Lang }
  | { kind: "order"; basePath: string; lang: Lang }
  | { kind: "orders"; basePath: string; lang: Lang }
  | { kind: "catalog-review"; basePath: string; lang: Lang }
  | { kind: "checkout"; basePath: string; ref: string; lang: Lang }
  | { kind: "support"; basePath: string; lang: Lang }
  | { kind: "profile"; basePath: string; lang: Lang };

export function parseStorefrontRoute(rawPath: string): StorefrontRoute {
  const clean = rawPath.split("?")[0]?.split("#")[0] ?? "/";
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, "") : "/";
  const isRu = normalized === "/ru" || normalized.startsWith("/ru/");
  const lang: Lang = isRu ? "ru" : "tj";
  const basePath = isRu ? (normalized === "/ru" ? "/" : normalized.slice(3)) : normalized;

  if (basePath === "/admin" || basePath.startsWith("/admin/")) {
    return { kind: "admin", path: basePath, lang };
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
  if (basePath === "/orders") {
    return { kind: "orders", basePath, lang };
  }
  if (basePath === "/support") {
    return { kind: "support", basePath, lang };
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

const PUBLIC_SUPPORT_FAQ: Record<Lang, SupportFaqEntry[]> = {
  tj: [
    {
      id: "delivery",
      question: "Молҳо ба Тоҷикистон дар чанд рӯз мерасанд?",
      answer: "Молҳои дар фурӯш дар LakLak фавран дастрасанд. Пешфармоиш аз Чин одатан 25–35 рӯзро мегирад.",
    },
    {
      id: "currency",
      question: "Нархҳо бо кадом асъор нишон дода мешаванд?",
      answer: "Ҳамаи нархҳои тасдиқшуда бо сомонӣ (TJS) пеш аз пардохт нишон дода мешаванд.",
    },
    {
      id: "custom",
      question: "Чӣ тавр моли дилхоҳро аз Чин фармоиш диҳам?",
      answer: "Дар бахши «Фармоиш додан» ном ё пайванди молро фиристед — мо нархи ниҳоиро бо TJS ҳисоб карда мефиристем.",
    },
  ],
  ru: [
    {
      id: "delivery",
      question: "Сколько занимает доставка в Таджикистан?",
      answer: "Товары в наличии на LakLak доступны сразу. Предзаказ из Китая обычно занимает 25–35 дней.",
    },
    {
      id: "currency",
      question: "В какой валюте указаны цены?",
      answer: "Все подтверждённые цены указаны в сомони (TJS) до оплаты.",
    },
    {
      id: "custom",
      question: "Как заказать нужный товар из Китая?",
      answer: "Отправьте название или ссылку в разделе «Заказать» — мы проверим наличие и пришлём точный расчёт в TJS.",
    },
  ],
};

// Reads the enrollment grant from the fragment once and removes it from the
// address bar, so the single-use link does not stay in history.
export function takeGrant(loc: { hash: string }, replace: (url: string) => void, path: string): string | null {
  const m = /^#grant=([A-Za-z0-9_-]{10,200})$/.exec(loc.hash);
  if (loc.hash !== "") replace(path);
  return m?.[1] ?? null;
}

function BrowserAdmin({ initialPath }: { initialPath: string }) {
  const [path, setPath] = useState(initialPath);
  const origin = typeof window === "undefined" ? DEFAULT_ORIGIN : window.location.origin;
  const adminSeo = useMemo(() => buildPrivateRouteSeo(origin, path, "tj"), [origin, path]);
  useSeoHead(adminSeo);

  const [grant] = useState(() =>
    initialPath === ENROLL_PATH ? takeGrant(window.location, (u) => window.history.replaceState(null, "", u), initialPath) : null,
  );
  const client = useMemo(
    () =>
      createClient({
        fetch: window.fetch.bind(window),
        newKey: newOperationKey,
        ceremonies: {
          authenticate: (optionsJSON) => startAuthentication({ optionsJSON }),
          register: (optionsJSON) => startRegistration({ optionsJSON }),
        },
      }),
    [],
  );
  const navigate = useMemo(
    () => (p: string) => {
      window.history.replaceState(null, "", p);
      setPath(p);
    },
    [],
  );
  return (
    <AdminApp
      client={client}
      path={path}
      grant={grant}
      supported={browserSupportsWebAuthn()}
      storage={window.localStorage}
      navigate={navigate}
    />
  );
}

function CustomerStorefront({ initialPath }: { initialPath: string }) {
  const [path, setPath] = useState(initialPath);
  const route = useMemo(() => parseStorefrontRoute(path), [path]);
  const [preferredLang, setPreferredLang] = useState<Lang>(() => {
    if (route.lang === "ru") return "ru";
    if (typeof window !== "undefined") return initialLang(window.localStorage);
    return "tj";
  });
  const lang: Lang = route.lang === "ru" ? "ru" : preferredLang;
  const origin = typeof window === "undefined" ? DEFAULT_ORIGIN : window.location.origin;

  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  const currentPath = useRef(initialPath);
  const scrollPositions = useRef(new Map<string, number>());
  const previousProductList = useRef<string | null>(null);
  const previousSearchPath = useRef<string | null>(null);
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
    saveScroll();
    if (typeof window !== "undefined") {
      if (replace) window.history.replaceState(null, "", nextPath);
      else window.history.pushState({ shopPrevious: currentPath.current }, "", nextPath);
    }
    currentPath.current = nextPath;
    setPath(nextPath);
  }, [saveScroll]);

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
    };
    const updateOffline = () => setOffline(!navigator.onLine);
    window.addEventListener("popstate", onPopState);
    window.addEventListener("online", updateOffline);
    window.addEventListener("offline", updateOffline);
    return () => {
      window.history.scrollRestoration = previousMode;
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("online", updateOffline);
      window.removeEventListener("offline", updateOffline);
    };
  }, [saveScroll]);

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

  const reads = useMemo(() => ({
    home: createPublicReadCache<PublicHomeResponse>(),
    search: createPublicReadCache<PublicSearchResponse>(),
    product: createPublicReadCache<PublicProductDetailResponse>(),
  }), []);
  const retryKey = useRef({ home: false, search: false, product: false });

  // Home / Catalog state
  const [categories, setCategories] = useState<readonly PublicCategory[]>([]);
  const [laklakItems, setLaklakItems] = useState<readonly PublicCatalogCard[]>([]);
  const [recommendations, setRecommendations] = useState<readonly PublicCatalogCard[]>([]);
  const [hasVerifiedLaklakStock, setHasVerifiedLaklakStock] = useState(false);
  const [homeState, setHomeState] = useState<BlockState>("loading");
  const [homeLoadedKey, setHomeLoadedKey] = useState<string | null>(null);
  const [homeReloadTick, setHomeReloadTick] = useState(0);
  const [homeSearchDraft, setHomeSearchDraft] = useState("");
  const [recentSearches, setRecentSearches] = useState<readonly string[]>([]);

  // Search / HSK state
  const [searchContext, setSearchContext] = useState<SearchContext>(() => ({
    query: route.kind === "hsk" ? `HSK ${route.level}` : "",
    mode: "laklak",
    filters: defaultSearchFilters(),
  }));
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
  const loadingProduct = productScope !== productReadScope || (productStatus === "ready" && !currentProduct) ? "loading" : productStatus;
  const category = route.kind === "home" ? route.category : null;
  const homeSurface = route.kind === "home" || route.kind === "order";
  const visibleHomeState = homeLoadedKey === (category ?? "") ? homeState : "loading";
  const catalogMetadataNeeded = homeSurface || route.kind === "search" || route.kind === "hsk";

  // Order entry state
  const [savedRequest] = useState(readRequestDraft);
  const [orderEntryState, setOrderEntryState] = useState(() => createOrderEntryState({
    ...createInitialSessionState(), publicDraft: savedRequest?.draft ?? null,
  }));
  const emptyFavorites = useMemo(() => new Set<string>(), []);
  const [canSubmitDraft, setCanSubmitDraft] = useState(false);
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const [requestReceipt, setRequestReceipt] = useState<CustomerRequestReceipt>();
  const nextIntent = useRef(savedRequest?.intent ?? null);
  const isSending = useRef(false);
  useEffect(() => { saveRequestDraft(orderEntryState.draft, nextIntent.current); }, [orderEntryState.draft]);

  useEffect(() => {
    if (route.kind !== "order" || !orderEntryState.draftOpen) return;
    const controller = new AbortController();
    setCanSubmitDraft(false);
    void canSubmitCustomerRequest(controller.signal)
      .then((active) => { if (!controller.signal.aborted) setCanSubmitDraft(active); })
      .catch(() => { if (!controller.signal.aborted) setCanSubmitDraft(false); });
    return () => controller.abort();
  }, [route.kind, orderEntryState.draftOpen]);

  const submitDraft = useCallback(async (draft: OrderDraft) => {
    if (isSending.current || !canSubmitDraft) return;
    isSending.current = true;
    setSubmittingDraft(true);
    setSubmitError(undefined);
    try {
      const fingerprint = customDraftFingerprint(draft);
      if (nextIntent.current?.fingerprint !== fingerprint) {
        nextIntent.current = { fingerprint, key: crypto.randomUUID() };
      }
      saveRequestDraft(draft, nextIntent.current);
      const receipt = await sendCustomerRequest(draft, nextIntent.current.key);
      setRequestReceipt(receipt);
      setOrderEntryState(createOrderEntryState(createInitialSessionState()));
      nextIntent.current = null;
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "request_unavailable");
    } finally {
      isSending.current = false;
      setSubmittingDraft(false);
    }
  }, [canSubmitDraft]);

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
      query, mode: searchContext.mode, category: searchContext.filters.category,
      minPriceTjs: searchContext.filters.minPriceTjs, maxPriceTjs: searchContext.filters.maxPriceTjs,
      inStockOnly: searchContext.filters.inStockOnly, sort: searchContext.filters.sort,
    };
    const key = JSON.stringify(params);
    const cached = reads.search.peek(key);
    if (cached) {
      setSearchResponse(cached);
      setSearchStatus("ready");
    } else {
      setSearchResponse(null);
      setSearchStatus(offline ? "error" : "loading");
    }
    if (!offline) {
      const revalidate = retryKey.current.search;
      retryKey.current.search = false;
      void reads.search.read(key, () => searchClient.search(params), revalidate)
        .then((res) => {
          if (!active) return;
          setSearchResponse(res);
          setSearchStatus("ready");
        }).catch(() => { if (active && !cached) setSearchStatus("error"); });
    }
    return () => { active = false; };
  }, [
    searchClient, reads, route.kind, route.kind === "hsk" ? route.level : null, debouncedQuery,
    searchContext.query, searchContext.mode, searchContext.filters, searchReloadTick, offline,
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
          if (prev?.productId === res.product_id && res.skus.some((sku) => sku.sku_id === prev.selectedSkuId)) return prev;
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
    if (route.kind === "profile" || route.kind === "orders" || route.kind === "catalog-review" || route.kind === "checkout" || route.kind === "search") {
      return buildPrivateRouteSeo(origin, buildStorefrontPath(route.basePath, lang), lang);
    }
    return buildHomeSeo(origin, lang);
  }, [route, categories, origin, lang, product, productStatus, path]);

  useSeoHead(seoMeta);

  const handleChangeLang = useCallback(
    (next: Lang) => {
      setPreferredLang(next);
      if (typeof window !== "undefined") saveLang(window.localStorage, next);
      if (route.kind !== "admin") {
        navigate(buildStorefrontPath(route.basePath, next));
      }
    },
    [navigate, route],
  );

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

  const orderRecommendationsStatus: OrderEntryRecommendationsStatus =
    visibleHomeState === "error" ? "error" : visibleHomeState === "ready" ? "ready" : "loading";

  return (
    <div data-testid="app-shell" data-api={API_VERSION} className="min-h-dvh bg-paper-raised">
      {route.kind === "home" && (
        <HomeView
          lang={lang}
          authenticated={false}
          offline={offline}
          searchQuery={homeSearchDraft}
          categories={categories}
          activeCategory={route.category}
          laklakState={visibleHomeState}
          laklakItems={laklakItems}
          hasVerifiedLaklakStock={hasVerifiedLaklakStock}
          recommendationsState={visibleHomeState}
          recommendations={recommendations}
          favoriteIds={emptyFavorites}
          onChangeLang={handleChangeLang}
          onOpenInbox={() => navigate(buildStorefrontPath("/profile", lang))}
          onRequireAuth={() => navigate(buildStorefrontPath("/profile", lang))}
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
          onToggleFavorite={() => navigate(buildStorefrontPath("/profile", lang))}
          onRetryLaklak={retryHome}
          onRetryRecommendations={retryHome}
          onSelectTab={handleSelectTab}
        />
      )}

      {(route.kind === "search" || route.kind === "hsk") && (
        <SearchView
          lang={lang}
          authenticated={false}
          offline={offline}
          recentSearches={recentSearches}
          context={searchContext}
          categories={categories}
          fetchStatus={route.kind === "search" && debouncedQuery !== searchContext.query.trim() ? "loading" : searchStatus}
          response={searchResponse}
          filterSheetOpen={filterSheetOpen}
          editingFilters={editingFilters}
          favoriteIds={emptyFavorites}
          onBack={() => goBackFrom(previousSearchPath.current ?? buildStorefrontPath("/", lang), ["home", "order"])}
          onQueryChange={(query) => setSearchContext((prev) => ({ ...prev, query }))}
          onClearQuery={() => setSearchContext((prev) => ({ ...prev, query: "" }))}
          onSwitchMode={(mode) => setSearchContext((prev) => ({ ...prev, mode }))}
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
          onContinueToCustom={(query) => {
            saveSearchTerm(query);
            setOrderEntryState((prev) => applyNoMatchPrefill(prev, query));
            navigate(buildStorefrontPath("/order", lang));
          }}
          onOpenProduct={openProductByIdOrSlug}
          onToggleFavorite={() => navigate(buildStorefrontPath("/notifications", lang))}
          onRequireAuth={() => navigate(buildStorefrontPath("/profile", lang))}
        />
      )}

      {route.kind === "product" &&
        (currentProduct && productSelection?.productId === currentProduct.product_id ? (
          <ProductDetailView
            lang={lang}
            authenticated={false}
            product={currentProduct}
            offline={offline}
            state={productSelection}
            favoriteIds={emptyFavorites}
            onBack={backFromProduct}
            onShare={handleShareProduct}
            onToggleFavorite={() => navigate(buildStorefrontPath("/profile", lang))}
            onRequireAuth={() => navigate(buildStorefrontPath("/profile", lang))}
            onSelectChannel={(ch) => setProductSelection((prev) => (prev ? selectChannel(prev, ch) : prev))}
            onOpenVariantSheet={() =>
              setProductSelection((prev) => (prev ? { ...prev, sheetOpen: true } : prev))
            }
            onCloseVariantSheet={() =>
              setProductSelection((prev) => (prev ? { ...prev, sheetOpen: false } : prev))
            }
            onSelectAttribute={(k, v) =>
              setProductSelection((prev) => (prev ? selectAttribute(prev, currentProduct, k, v) : prev))
            }
            onSelectPack={(qty) =>
              setProductSelection((prev) => (prev ? selectPackQty(prev, currentProduct, qty) : prev))
            }
            onChangeQuantity={(qty) =>
              setProductSelection((prev) => (prev ? setQuantity(prev, qty) : prev))
            }
            onContinueChina={(intent) => {
              const draft = selectCatalogDraft(currentProduct.slug, intent);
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
        <CatalogSelectionReview draft={catalogDraft} product={currentProduct} loadingState={loadingProduct} lang={lang}
          offline={offline}
          onBack={() => goBackFrom(previousCatalogProduct.current ?? buildStorefrontPath(catalogDraft ? `/p/${catalogDraft.slug}` : "/", lang), ["product"])}
          onSupport={() => navigate(buildStorefrontPath("/support", lang))} onRetry={retryProduct} />
      )}

      {route.kind === "order" && (requestReceipt ? (
        <main className="mx-auto max-w-[560px] px-4 py-6">
          <C052InquirySubmitted
            locale={lang}
            orderRef={requestReceipt.public_ref}
            description={requestReceipt.request_text}
            quantity={requestReceipt.request_quantity}
            notificationsConfigured={false}
            onOpenRequests={(to) => {
              setRequestReceipt(undefined);
              navigate(buildStorefrontPath(to, lang));
            }}
            onNewInquiry={() => {
              setRequestReceipt(undefined);
              setOrderEntryState((prev) => openCustomRequestDraft(prev));
            }}
          />
        </main>
      ) : (
        <OrderEntryView
          lang={lang}
          authenticated={canSubmitDraft}
          offline={offline}
          entryState={orderEntryState}
          recommendationsStatus={orderRecommendationsStatus}
          recommendations={recommendations}
          favoriteIds={emptyFavorites}
          onSelectTab={handleSelectTab}
          onChangeLang={handleChangeLang}
          onOpenCustomDraft={() => {
            setSubmitError(undefined);
            setOrderEntryState((prev) => openCustomRequestDraft(prev));
          }}
          onCloseCustomDraft={() => setOrderEntryState((prev) => closeCustomRequestDraft(prev))}
          onChangeDraft={(patch) => setOrderEntryState((prev) => updateCustomDraft(prev, patch))}
          {...(canSubmitDraft ? { onSubmitDraft: (draft: OrderDraft) => { void submitDraft(draft); } } : {})}
          submitting={submittingDraft}
          {...(submitError ? { submissionNotice: submitError === "reachability_required"
            ? (lang === "ru" ? "Подключите проверенный канал уведомлений." : "Канали тасдиқшудаи огоҳиномаро пайваст кунед.")
            : (lang === "ru" ? "Не удалось отправить запрос. Черновик не изменён." : "Дархост фиристода нашуд. Маълумоти воридшуда тағйир наёфт.") } : {})}
          onRetryRecommendations={retryHome}
          onOpenProduct={openProductByIdOrSlug}
          onToggleFavorite={() => navigate(buildStorefrontPath("/notifications", lang))}
          onRequireAuthForFavorite={() => navigate(buildStorefrontPath("/profile", lang))}
        />
      ))}

      {route.kind === "orders" && (
        <CustomerRequestList lang={lang} onBack={() => navigate(buildStorefrontPath("/profile", lang))}
          onOpenQuote={(ref) => navigate(buildStorefrontPath(`/orders/${encodeURIComponent(ref)}/checkout`, lang))} />
      )}

      {route.kind === "checkout" && (
        <CustomerCheckout key={route.ref} ref={route.ref} lang={lang}
          back={() => navigate(buildStorefrontPath("/orders?tab=requests", lang))}
          support={() => navigate(buildStorefrontPath("/support", lang))} />
      )}

      {route.kind === "support" && (
        <main className="mx-auto max-w-[900px] px-4 py-6 pb-24">
          <C155Support
            locale={lang}
            isAuthenticated={false}
            telegramChatUnavailable={true}
            telegramBotUrl="#support-web"
            faq={PUBLIC_SUPPORT_FAQ[lang]}
            onBack={() => navigate(buildStorefrontPath("/", lang))}
            onSignInForPrivateSupport={() => navigate(buildStorefrontPath("/profile", lang))}
          />
          <CustomerNav activeTab="profile" lang={lang} onSelectTab={handleSelectTab} onChangeLang={handleChangeLang} />
        </main>
      )}

      {route.kind === "profile" && (
        <main className="mx-auto max-w-[900px] px-4 py-6 pb-24">
          <C111Profile
            locale={lang}
            account={{ isAuthenticated: false }}
            onSelectShortcut={(resolution) => {
              if (resolution.targetPath === "/support" || resolution.targetPath?.startsWith("/orders")) {
                navigate(buildStorefrontPath(resolution.targetPath, lang));
              }
            }}
          />
          <CustomerNav activeTab="profile" lang={lang} onSelectTab={handleSelectTab} onChangeLang={handleChangeLang} />
        </main>
      )}
    </div>
  );
}

export function App({ path = typeof window === "undefined" ? "/" : window.location.pathname + window.location.search }: { path?: string }) {
  const route = parseStorefrontRoute(path);
  if (route.kind === "admin") return <BrowserAdmin initialPath={route.path} />;
  return <CustomerStorefront initialPath={path} />;
}

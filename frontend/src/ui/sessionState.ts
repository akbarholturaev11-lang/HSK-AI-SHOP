// Step 6.1: Navigation, scroll restoration, draft preservation, per-block retry
// operation keys, and strict private-state isolation across sign-out and user
// switch (S04.02b, S04.02c).

export type NavTab = "home" | "order" | "profile";
export const CANONICAL_TABS: readonly NavTab[] = ["home", "order", "profile"];

export type SearchMode = "laklak" | "china";

export interface SearchFilters {
  category: string | null;
  minPriceTjs: number | null;
  maxPriceTjs: number | null;
  inStockOnly: boolean;
  sort: "relevance" | "price_asc" | "price_desc";
}

export interface SearchContext {
  mode: SearchMode;
  query: string;
  filters: SearchFilters;
}

export interface OrderDraft {
  query: string;
  quantity: number;
  notes: string;
  sourceUrl: string;
  updatedAt: number;
  referenceSlots?: string[];
}

export interface SelectedSkuState {
  skuId: string;
  quantity: number;
}

export interface NavigationEntry {
  tab: NavTab;
  route: string;
  scrollY: number;
}

export interface PrivateUserState {
  ownerId: string | null;
  favorites: readonly string[];
  searchHistory: readonly string[];
  privateDrafts: Readonly<Record<string, OrderDraft>>;
}

export interface ShopSessionState {
  activeTab: NavTab;
  history: readonly NavigationEntry[];
  scrollByKey: Readonly<Record<string, number>>;
  search: SearchContext;
  selectedSku: SelectedSkuState | null;
  publicDraft: OrderDraft | null;
  blockOperationKeys: Readonly<Record<string, string>>;
  privateState: PrivateUserState;
}

export const PRIVATE_STORAGE_PREFIX = "hsk_shop_private:";

export function defaultSearchFilters(): SearchFilters {
  return {
    category: null,
    minPriceTjs: null,
    maxPriceTjs: null,
    inStockOnly: false,
    sort: "relevance",
  };
}

export function createInitialSessionState(ownerId: string | null = null): ShopSessionState {
  return {
    activeTab: "home",
    history: [{ tab: "home", route: "/", scrollY: 0 }],
    scrollByKey: { "home:/": 0 },
    search: {
      mode: "laklak",
      query: "",
      filters: defaultSearchFilters(),
    },
    selectedSku: null,
    publicDraft: null,
    blockOperationKeys: {},
    privateState: {
      ownerId,
      favorites: [],
      searchHistory: [],
      privateDrafts: {},
    },
  };
}

function scrollKey(tab: NavTab, route: string): string {
  return `${tab}:${route}`;
}

export function currentEntry(state: ShopSessionState): NavigationEntry {
  return state.history[state.history.length - 1] ?? { tab: state.activeTab, route: "/", scrollY: 0 };
}

export function recordScroll(state: ShopSessionState, scrollY: number): ShopSessionState {
  const safeScroll = Number.isFinite(scrollY) && scrollY >= 0 ? Math.round(scrollY) : 0;
  const top = currentEntry(state);
  const key = scrollKey(top.tab, top.route);
  const history = state.history.slice();
  if (history.length > 0) {
    history[history.length - 1] = { ...top, scrollY: safeScroll };
  }
  return {
    ...state,
    history,
    scrollByKey: { ...state.scrollByKey, [key]: safeScroll },
  };
}

export function switchTab(state: ShopSessionState, nextTab: NavTab, currentScrollY: number): {
  state: ShopSessionState;
  restoreScrollY: number;
} {
  const saved = recordScroll(state, currentScrollY);
  const route = nextTab === "home" ? "/" : `/${nextTab}`;
  const restoreScrollY = saved.scrollByKey[scrollKey(nextTab, route)] ?? 0;
  return {
    state: {
      ...saved,
      activeTab: nextTab,
      history: [...saved.history, { tab: nextTab, route, scrollY: restoreScrollY }],
    },
    restoreScrollY,
  };
}

export function pushRoute(state: ShopSessionState, route: string, currentScrollY: number): ShopSessionState {
  const saved = recordScroll(state, currentScrollY);
  return {
    ...saved,
    history: [...saved.history, { tab: saved.activeTab, route, scrollY: 0 }],
  };
}

export function goBack(state: ShopSessionState): {
  state: ShopSessionState;
  entry: NavigationEntry;
  restoreScrollY: number;
} {
  if (state.history.length <= 1) {
    const entry = currentEntry(state);
    return { state, entry, restoreScrollY: entry.scrollY };
  }
  const nextHistory = state.history.slice(0, -1);
  const previous = nextHistory[nextHistory.length - 1] ?? { tab: "home", route: "/", scrollY: 0 };
  const restoreScrollY = state.scrollByKey[scrollKey(previous.tab, previous.route)] ?? previous.scrollY;
  return {
    state: {
      ...state,
      activeTab: previous.tab,
      history: nextHistory,
    },
    entry: previous,
    restoreScrollY,
  };
}

// Preserves search query into Order custom draft without losing existing edits
// unless explicitly starting from a verified no-match CTA (S03.02).
export function continueNoMatchToOrder(
  state: ShopSessionState,
  query: string,
  currentScrollY: number,
  now = Date.now(),
): ShopSessionState {
  const { state: switched } = switchTab(state, "order", currentScrollY);
  const trimmed = query.trim();
  const existing = switched.publicDraft;
  const draft: OrderDraft = existing
    ? { ...existing, query: trimmed, updatedAt: now }
    : { query: trimmed, quantity: 1, notes: "", sourceUrl: "", updatedAt: now };
  return {
    ...switched,
    publicDraft: draft,
  };
}

// Background refresh may update non-edited catalog metadata, but must NEVER
// overwrite an actively edited customer draft (S04.02b).
export function applyBackgroundRefresh<T>(
  state: ShopSessionState,
  _refreshedPayload: T,
  onCatalogUpdate: (payload: T) => void,
): ShopSessionState {
  onCatalogUpdate(_refreshedPayload);
  return state;
}

// Reuses the same operation key when retrying a failed block (responsive-and-states.md §5).
export function getOrCreateBlockOperationKey(
  state: ShopSessionState,
  blockId: string,
  newKey: () => string,
): { state: ShopSessionState; key: string } {
  const existing = state.blockOperationKeys[blockId];
  if (existing !== undefined) return { state, key: existing };
  const key = newKey();
  return {
    state: {
      ...state,
      blockOperationKeys: { ...state.blockOperationKeys, [blockId]: key },
    },
    key,
  };
}

export function clearBlockOperationKey(state: ShopSessionState, blockId: string): ShopSessionState {
  if (!(blockId in state.blockOperationKeys)) return state;
  const next = Object.fromEntries(Object.entries(state.blockOperationKeys).filter(([k]) => k !== blockId));
  return { ...state, blockOperationKeys: next };
}

// Clears all private user state on sign-out or user switch so no private data,
// favorites, search history, or private drafts ever cross accounts (S04.02b).
export function clearPrivateState(
  state: ShopSessionState,
  nextOwnerId: string | null = null,
  storage?: Pick<Storage, "length" | "key" | "removeItem">,
): ShopSessionState {
  if (storage) {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k !== null && k.startsWith(PRIVATE_STORAGE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      storage.removeItem(k);
    }
  }
  return {
    ...state,
    selectedSku: null,
    publicDraft: null,
    blockOperationKeys: {},
    privateState: {
      ownerId: nextOwnerId,
      favorites: [],
      searchHistory: [],
      privateDrafts: {},
    },
  };
}

export function switchAuthenticatedUser(
  state: ShopSessionState,
  nextOwnerId: string | null,
  storage?: Pick<Storage, "length" | "key" | "removeItem">,
): ShopSessionState {
  if (state.privateState.ownerId === nextOwnerId) return state;
  return clearPrivateState(state, nextOwnerId, storage);
}

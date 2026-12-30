// Step 6.4: Shared exact-variant, single-SKU product state across C03.1,
// C03.2 (gallery), and C04.1 (variant & quantity sheet).
// Enforces S04.01c & S04.02a:
// - Exact SKU matching only. A choice no variant on sale has is disabled. When a
//   tapped choice goes with another pack or color, the picker shows that change
//   too, so every variant can be reached and none is substituted silently.
// - Closing and reopening C04.1 preserves selected SKU, channel, and quantity.
// - Single SKU only (no cart or multi-distinct-SKU basket).
// - Verified external LakLak URL only (never local Shop checkout for LakLak).
import type {
  CatalogChannel,
  PublicProductDetailResponse,
  PublicProductOffer,
  PublicProductSku,
} from "@hsk-ai-shop/shared";

export interface ProductSelectionState {
  productId: string;
  selectedSkuId: string | null;
  selectedAttributes: Readonly<Record<string, string>>;
  selectedPackQty: number | null;
  selectedChannel: CatalogChannel | null;
  quantity: number;
  sheetOpen: boolean;
  galleryOpen: boolean;
  galleryIndex: number;
}

export interface SingleSkuOrderIntent {
  productId: string;
  skuId: string;
  channel: "china";
  quantity: number;
  unitPriceTjsMinor: number;
  estimatedSubtotalTjsMinor: number;
  pricePreliminary: true;
}

export const MAX_SINGLE_SKU_QTY = 99;

export function createInitialProductState(
  product: PublicProductDetailResponse,
  restored?: { skuId?: string | null; quantity?: number },
): ProductSelectionState {
  const restoredSku = restored?.skuId ? product.skus.find((s) => s.sku_id === restored.skuId) : undefined;
  const preferredSku = product.skus.find((s) => s.sku_id === product.default_sku_id);
  const defaultSku = restoredSku ?? preferredSku ?? product.skus.find((s) => s.primary !== null) ?? product.skus[0] ?? null;

  const initialChannel: CatalogChannel | null = defaultSku
    ? defaultSku.primary ?? defaultSku.offers[0]?.channel ?? null
    : null;

  const qty = clampQuantity(restored?.quantity ?? 1);

  return {
    productId: product.product_id,
    selectedSkuId: defaultSku?.sku_id ?? null,
    selectedAttributes: defaultSku ? { ...defaultSku.attributes } : {},
    selectedPackQty: defaultSku?.pack_qty ?? null,
    selectedChannel: initialChannel,
    quantity: qty,
    sheetOpen: false,
    galleryOpen: false,
    galleryIndex: 0,
  };
}

export function clampQuantity(value: number, max = MAX_SINGLE_SKU_QTY): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(Math.round(value), Math.max(1, max)));
}

export function findExactSku(
  skus: readonly PublicProductSku[],
  attributes: Readonly<Record<string, string>>,
  packQty: number | null,
): PublicProductSku | null {
  if (packQty === null) return null;
  const targetKeys = Object.keys(attributes).sort();
  for (const sku of skus) {
    if (sku.pack_qty !== packQty) continue;
    const skuKeys = Object.keys(sku.attributes).sort();
    if (skuKeys.length !== targetKeys.length) continue;
    if (skuKeys.every((k, idx) => k === targetKeys[idx] && sku.attributes[k] === attributes[k])) {
      return sku;
    }
  }
  return null;
}

export function getSelectedSku(
  product: PublicProductDetailResponse,
  state: ProductSelectionState,
): PublicProductSku | null {
  if (state.selectedSkuId === null) return null;
  const sku = product.skus.find((s) => s.sku_id === state.selectedSkuId);
  if (!sku || sku.pack_qty !== state.selectedPackQty) return null;
  const selected = Object.keys(state.selectedAttributes);
  return Object.keys(sku.attributes).length === selected.length &&
    selected.every((key) => sku.attributes[key] === state.selectedAttributes[key]) ? sku : null;
}

export function getSelectedOffer(
  sku: PublicProductSku | null,
  channel: CatalogChannel | null,
  exactChannel = false,
): PublicProductOffer | null {
  if (sku === null) return null;
  if (channel !== null) {
    const exact = sku.offers.find((o) => o.channel === channel);
    if (exact || exactChannel) return exact ?? null;
  }
  if (sku.primary !== null) {
    const primary = sku.offers.find((o) => o.channel === sku.primary);
    if (primary) return primary;
  }
  return sku.offers[0] ?? null;
}

export function collectAttributeOptions(skus: readonly PublicProductSku[]): Array<{ key: string; values: string[] }> {
  const byKey = new Map<string, Set<string>>();
  for (const sku of skus) {
    for (const [k, v] of Object.entries(sku.attributes)) {
      let set = byKey.get(k);
      if (!set) {
        set = new Set<string>();
        byKey.set(k, set);
      }
      set.add(v);
    }
  }
  return Array.from(byKey.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, set]) => ({ key, values: Array.from(set) }));
}

/** What the buyer reads for a value: the variant's short name, or the value itself. */
export function attributeLabel(
  skus: readonly PublicProductSku[],
  key: string,
  value: string,
  packQty: number | null,
  lang: "tj" | "ru",
): string {
  const named = skus.filter((sku) => sku.attributes[key] === value && sku.names?.[key]);
  return (named.find((sku) => sku.pack_qty === packQty) ?? named[0])?.names?.[key]?.[lang] ?? value;
}

/** The chosen values as the buyer reads them. */
export function chosenLabels(product: PublicProductDetailResponse, state: ProductSelectionState, lang: "tj" | "ru"): string[] {
  return Object.entries(state.selectedAttributes).map(([key, value]) => attributeLabel(product.skus, key, value, state.selectedPackQty, lang));
}

export function collectPackOptions(skus: readonly PublicProductSku[]): number[] {
  return Array.from(new Set(skus.map((s) => s.pack_qty))).sort((a, b) => a - b);
}

type Choice = { key: string; value: string } | { packQty: number };

// The variant on sale a tapped choice leads to: with the other current choices
// kept when such a variant exists, otherwise the one that keeps most of them,
// then the nearest pack (owner, 2026-12-30). Null: no variant on sale has the
// choice, and it stays disabled (S04.01c).
function skuForChoice(
  skus: readonly PublicProductSku[],
  state: ProductSelectionState,
  choice: Choice,
): PublicProductSku | null {
  const wanted = "key" in choice ? { ...state.selectedAttributes, [choice.key]: choice.value } : state.selectedAttributes;
  const pack = "key" in choice ? state.selectedPackQty : choice.packQty;
  const candidates = skus.filter((sku) => sku.offers.length > 0 &&
    ("key" in choice ? sku.attributes[choice.key] === choice.value : sku.pack_qty === choice.packQty));
  const kept = (sku: PublicProductSku) => Object.entries(wanted).filter(([key, value]) => sku.attributes[key] === value).length;
  const gap = (sku: PublicProductSku) => Math.abs(sku.pack_qty - (pack ?? sku.pack_qty));
  return findExactSku(candidates, wanted, pack) ??
    [...candidates].sort((a, b) => kept(b) - kept(a) || gap(a) - gap(b))[0] ?? null;
}

export function isAttributeOptionValid(
  skus: readonly PublicProductSku[],
  state: ProductSelectionState,
  key: string,
  value: string,
): boolean {
  return skuForChoice(skus, state, { key, value }) !== null;
}

export function isPackOptionValid(
  skus: readonly PublicProductSku[],
  state: ProductSelectionState,
  packQty: number,
): boolean {
  return skuForChoice(skus, state, { packQty }) !== null;
}

export function selectAttribute(
  state: ProductSelectionState,
  product: PublicProductDetailResponse,
  key: string,
  value: string,
): ProductSelectionState {
  const nextAttrs = { ...state.selectedAttributes, [key]: value };
  return applyMatchedSku(state, nextAttrs, state.selectedPackQty, skuForChoice(product.skus, state, { key, value }));
}

export function selectPackQty(
  state: ProductSelectionState,
  product: PublicProductDetailResponse,
  packQty: number,
): ProductSelectionState {
  return applyMatchedSku(state, state.selectedAttributes, packQty, skuForChoice(product.skus, state, { packQty }));
}

function applyMatchedSku(
  state: ProductSelectionState,
  attributes: Readonly<Record<string, string>>,
  packQty: number | null,
  matched: PublicProductSku | null,
): ProductSelectionState {
  if (matched === null) {
    // No variant on sale has this choice: clear selectedSkuId so Continue is disabled.
    return {
      ...state,
      selectedSkuId: null,
      selectedAttributes: attributes,
      selectedPackQty: packQty,
      galleryIndex: 0,
    };
  }
  const keepChannel =
    state.selectedChannel !== null && matched.offers.some((o) => o.channel === state.selectedChannel)
      ? state.selectedChannel
      : matched.primary ?? matched.offers[0]?.channel ?? null;

  return {
    ...state,
    selectedSkuId: matched.sku_id,
    selectedAttributes: { ...matched.attributes },
    selectedPackQty: matched.pack_qty,
    selectedChannel: keepChannel,
    galleryIndex: 0,
  };
}

export function selectChannel(state: ProductSelectionState, channel: CatalogChannel): ProductSelectionState {
  return { ...state, selectedChannel: channel };
}

export function setQuantity(state: ProductSelectionState, quantity: number, max = MAX_SINGLE_SKU_QTY): ProductSelectionState {
  return { ...state, quantity: clampQuantity(quantity, max) };
}

export function openVariantSheet(state: ProductSelectionState): ProductSelectionState {
  return { ...state, sheetOpen: true };
}

export function closeVariantSheet(state: ProductSelectionState): ProductSelectionState {
  // Closing preserves exact SKU, channel, and quantity (S04.01c, S04.02b).
  return { ...state, sheetOpen: false };
}

export function openGallery(state: ProductSelectionState, index = 0): ProductSelectionState {
  return { ...state, galleryOpen: true, galleryIndex: Math.max(0, index) };
}

export function closeGallery(state: ProductSelectionState): ProductSelectionState {
  return { ...state, galleryOpen: false };
}

/** The photo a sideways scroll of the product page has reached, counted from 0. */
export function photoAtScroll(scrollLeft: number, photoWidth: number, count: number): number {
  if (photoWidth <= 0) return 0;
  return Math.max(0, Math.min(Math.round(scrollLeft / photoWidth), count - 1));
}

type LaklakObservation = Pick<PublicProductOffer, "channel" | "fresh" | "observed_at" | "stale_after">;

export function laklakObservationWindow(offer: LaklakObservation | null): { observedAt: number; expiresAt: number } | null {
  if (!offer || offer.channel !== "laklak" || !offer.fresh || !offer.observed_at || !offer.stale_after) return null;
  const observedAt = Date.parse(offer.observed_at);
  const expiresAt = Date.parse(offer.stale_after);
  return Number.isFinite(observedAt) && Number.isFinite(expiresAt) && observedAt < expiresAt ? { observedAt, expiresAt } : null;
}

export function isFreshLaklakOffer(offer: LaklakObservation | null, now = Date.now()): boolean {
  const window = laklakObservationWindow(offer);
  return window !== null && window.observedAt <= now && now < window.expiresAt;
}

export function verifiedLaklakUrl(offer: PublicProductOffer | null, now = Date.now()): string | null {
  if (!offer || offer.action?.kind !== "link_out" || offer.availability !== "in_stock" || !isFreshLaklakOffer(offer, now)) return null;
  const url = offer.action.url;
  return /^https:\/\/[^/\s]+/i.test(url) ? url : null;
}

export function canContinueChinaOrder(
  product: PublicProductDetailResponse,
  state: ProductSelectionState,
): boolean {
  return buildSingleSkuOrderIntent(product, state) !== null;
}

export function buildSingleSkuOrderIntent(
  product: PublicProductDetailResponse,
  state: ProductSelectionState,
): SingleSkuOrderIntent | null {
  const sku = getSelectedSku(product, state);
  if (sku === null) return null;
  const china = sku.offers.find((o) => o.channel === "china");
  if (!china || china.action?.kind !== "preorder" || china.price_tjs_minor === null || china.price_tjs_minor <= 0) {
    return null;
  }
  const qty = clampQuantity(state.quantity);
  return {
    productId: product.product_id,
    skuId: sku.sku_id,
    channel: "china",
    quantity: qty,
    unitPriceTjsMinor: china.price_tjs_minor,
    estimatedSubtotalTjsMinor: china.price_tjs_minor * qty,
    pricePreliminary: true,
  };
}

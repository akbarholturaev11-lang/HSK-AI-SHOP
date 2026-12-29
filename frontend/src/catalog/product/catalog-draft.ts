import { z } from "zod";
import type { SingleSkuOrderIntent } from "./state";

// A single, public catalog choice for this tab, never a Custom request, cart or accepted quote.
// No credentials, contact, address or payment data. `attempt` is the exact
// request once sent: until its answer is known, only it is sent again.
const KEY = "hsk-shop.catalog-selection.v1";
const MAX_AGE_MS = 30 * 60_000;
const catalogDraft = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/),
  productId: z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/),
  skuId: z.string().regex(/^sku_[A-Za-z0-9_-]{22}$/),
  quantity: z.number().int().min(1).max(99),
  unitPriceTjsMinor: z.number().int().nonnegative().max(100_000_000),
  chosenAt: z.number().int().nonnegative(),
  attempt: z.object({
    ownerKey: z.string().min(1).max(128), key: z.string().uuid(), query: z.string().min(1).max(2000), sourceUrl: z.string().max(1000),
  }).strict().optional(),
}).strict();

export type CatalogDraft = z.infer<typeof catalogDraft>;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function tabStorage(): Store | undefined {
  try { return typeof window === "undefined" ? undefined : window.sessionStorage; }
  catch { return undefined; }
}

export function selectCatalogDraft(slug: string, intent: SingleSkuOrderIntent, now = Date.now()): CatalogDraft {
  return {
    slug, productId: intent.productId, skuId: intent.skuId, quantity: intent.quantity,
    unitPriceTjsMinor: intent.unitPriceTjsMinor, chosenAt: now,
  };
}

export function readCatalogDraft(storage = tabStorage(), now = Date.now()): CatalogDraft | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    const r = catalogDraft.safeParse(JSON.parse(raw));
    if (!r.success || r.data.chosenAt > now || now - r.data.chosenAt >= MAX_AGE_MS) {
      storage?.removeItem(KEY);
      return null;
    }
    return r.data;
  } catch { return null; }
}

export function rememberCatalogDraft(draft: CatalogDraft | null, storage = tabStorage()): void {
  try { if (draft) storage?.setItem(KEY, JSON.stringify(draft)); else storage?.removeItem(KEY); } catch { /* current in-memory choice is still available */ }
}

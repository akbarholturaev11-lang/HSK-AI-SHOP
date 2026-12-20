import { describe, expect, it, vi } from "vitest";
import { createPublicReadCache } from "../src/catalog/public-read";
import { readCatalogDraft, rememberCatalogDraft, selectCatalogDraft } from "../src/catalog/product/catalog-draft";

describe("public storefront read and selection boundaries", () => {
  it("coalesces StrictMode/revisit reads, preserves last meaningful data and limits reruns", async () => {
    let now = 32;
    const cached = createPublicReadCache<string>(20, 2, () => now);
    const original = vi.fn(async () => "same catalog");
    const a = cached.read("home", original);
    const b = cached.read("home", original);
    expect(a).toBe(b);
    expect(await a).toBe("same catalog");
    expect(await cached.read("home", original)).toBe("same catalog");
    expect(original).toHaveBeenCalledTimes(1);
    now = 53;
    const failed = vi.fn(async () => { throw new Error("network unavailable"); });
    await expect(cached.read("home", failed)).rejects.toThrow("network unavailable");
    expect(cached.peek("home")).toBe("same catalog");
    expect(await cached.read("home", async () => "revalidated", true)).toBe("revalidated");
    await cached.read("search one", async () => "one");
    await cached.read("search two", async () => "two");
    expect(cached.peek("home")).toBeUndefined();
  });

  it("isolates a selected SKU/quantity from Custom requests, credentials and payment fields", () => {
    const saved = new Map<string, string>();
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => { saved.set(key, value); },
      removeItem: (key: string) => { saved.delete(key); },
    };
    const draft = selectCatalogDraft("analysis-fixture", {
      productId: `prd_${"a".repeat(22)}`, skuId: `sku_${"b".repeat(22)}`, channel: "china",
      quantity: 2, unitPriceTjsMinor: 2900, estimatedSubtotalTjsMinor: 5800, pricePreliminary: true,
    }, 1_000);
    rememberCatalogDraft(draft, storage);
    expect(readCatalogDraft(storage, 2_000)).toEqual(draft);
    expect(Array.from(saved.values()).join()).not.toMatch(/secret|recipient|order_id|payment|estimatedSubtotal/);
    expect(readCatalogDraft(storage, 1_801_001)).toBeNull();
    expect(saved.size).toBe(0);
  });

  it("rejects forged local quantities without throwing on unavailable tab storage", () => {
    const a = {
      getItem: () => JSON.stringify({ slug: "fixture", productId: `prd_${"a".repeat(22)}`, skuId: `sku_${"b".repeat(22)}`, quantity: 100, unitPriceTjsMinor: 2900, chosenAt: 1_000 }),
      removeItem: vi.fn(), setItem: vi.fn(),
    };
    expect(readCatalogDraft(a, 1_100)).toBeNull();
    expect(a.removeItem).toHaveBeenCalledTimes(1);
  });
});

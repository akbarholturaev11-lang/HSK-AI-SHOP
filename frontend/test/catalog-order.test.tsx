// S01.03 and S04.03a (owner decision 2026-12-29): goods from China are bought
// for the customer, so the catalogue screen sends a request and asks no money.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { CatalogOrder, type CatalogOrderAccount } from "../src/catalog/product/CatalogOrder";
import { readCatalogDraft, rememberCatalogDraft, type CatalogDraft } from "../src/catalog/product/catalog-draft";
import { attributeName } from "../src/catalog/product/VariantSheet";

const productId = `prd_${"a".repeat(22)}`, skuId = `sku_${"b".repeat(22)}`;
const draft: CatalogDraft = { slug: "brush-set", productId, skuId, quantity: 2, unitPriceTjsMinor: 5700, chosenAt: 1 };
const offer = { offer_id: `ofr_${"c".repeat(22)}`, channel: "china", sold_by: "hsk_ai_shop", price_tjs_minor: 5700, price_preliminary: true, availability: "in_stock", available_qty: null,
  fresh: true, observed_at: null, stale_after: null, eta_min_days: 25, eta_max_days: 35, action: { kind: "preorder" } };
const product = (offers: unknown[] = [offer]) => ({ product_id: productId, slug: "brush-set", title_tj: "Маҷмӯи мӯқалам", title_ru: "Набор кистей",
  skus: [{ sku_id: skuId, pack_qty: 5, attributes: { color: "красный" }, media: [], offers }] }) as unknown as PublicProductDetailResponse;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().replace(/^(Назад|Бозгашт) /, "");
const nothing = () => undefined;
const screen = (more: Partial<Parameters<typeof CatalogOrder>[0]> = {}) => renderToStaticMarkup(<CatalogOrder draft={draft} product={product()} loadingState="ready" lang="ru" offline={false}
  account={{ state: "ready", ownerKey: "buyer-1" }} onBack={nothing} onRetry={nothing} onSignIn={nothing} onRetryAccount={nothing} onSent={nothing} {...more} />);

describe("ordering goods from China on the site", () => {
  it("one screen: the goods, an approximate price, one line and one button", () => {
    expect(text(screen())).toBe("Заказ из Китая Набор кистей красный · по 5 шт. Количество 2 Доставка примерно 25–35 дней Примерная цена ≈ 114 TJS " +
      "Услуга и карго отдельно. Сейчас платить не нужно. Заказать");
    expect(text(screen({ lang: "tj" }))).toContain("Нархи тахминӣ ≈ 114 TJS Хизматрасонӣ ва карго алоҳида. Ҳоло пардохт лозим нест. Фармоиш додан");
    expect(screen()).not.toContain('disabled=""');
  });

  it("a variant's short name stands in place of its value, in the buyer's language", () => {
    const goods = product();
    const named = { ...goods, skus: goods.skus.map((sku) => ({ ...sku, attributes: { set: "красный, 72 карточки в блоке" }, names: { set: { tj: "сурх", ru: "красный" } } })) };
    expect(text(screen({ product: named }))).toContain("Набор кистей красный · по 5 шт. Количество");
    expect(text(screen({ product: named, lang: "tj" }))).toContain("Маҷмӯи мӯқалам сурх · 5-донагӣ Миқдор");
  });

  it("a guest signs in from here; an account that cannot order is told so", () => {
    const as = (state: "checking" | "guest" | "closed" | "unavailable") => text(screen({ account: { state } as CatalogOrderAccount }));
    expect(as("guest")).toMatch(/Войти и заказать$/);
    expect(as("unavailable")).toMatch(/Не удалось проверить аккаунт\. Повторить$/);
    expect(as("closed")).toContain("С этого аккаунта пока нельзя заказать.");
    for (const state of ["checking", "closed"] as const) expect(screen({ account: { state } })).toContain('disabled=""');
  });

  it("offers nothing to order when the goods, the choice or the connection is gone", () => {
    expect(text(screen({ product: product([]) }))).toBe("Заказ из Китая Этого товара сейчас нет.");
    expect(text(screen({ draft: null }))).toBe("Заказ из Китая Сначала выберите товар в каталоге.");
    expect(text(screen({ product: null, loadingState: "error" }))).toBe("Заказ из Китая Не удалось проверить товар. Повторить");
    expect(screen({ loadingState: "loading" })).toContain("catalog-order-skeleton");
    expect(screen({ offline: true })).toContain('disabled=""');
  });

  it("keeps the request once sent, so a repeat after a lost answer is the same one", () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
    const attempt = { ownerKey: "buyer-1", key: "6f0f4d6e-6c1c-4c55-9d1c-3f1a2b3c4d5e", query: "Набор кистей", sourceUrl: `https://shop.hskai.app/p/brush-set?sku=${skuId}` };
    rememberCatalogDraft({ ...draft, attempt }, storage);
    expect(readCatalogDraft(storage, 2)).toEqual({ ...draft, attempt });
    rememberCatalogDraft(null, storage);
    expect(kept.size).toBe(0);
  });

  it("names a choice in the buyer's language", () => {
    expect([attributeName("color", "tj"), attributeName("size", "ru"), attributeName("nib_shape", "ru"), attributeName("nib_shape", "tj")]).toEqual(["Ранг", "Размер", "Вариант", "Навъ"]);
  });
});

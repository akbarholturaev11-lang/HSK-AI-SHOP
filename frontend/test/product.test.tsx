// Step 6.4: C03.1 Product detail, C03.2 Gallery lightbox, C04.1 Variant/quantity sheet,
// and single-SKU boundary tests.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import {
  attributeLabel,
  buildSingleSkuOrderIntent,
  canContinueChinaOrder,
  closeGallery,
  closeVariantSheet,
  createInitialProductState,
  createProductDetailClient,
  findExactSku,
  getProductDetailCopy,
  getSelectedOffer,
  getSelectedSku,
  getVariantSheetCopy,
  isAttributeOptionValid,
  isPackOptionValid,
  openGallery,
  openVariantSheet,
  ProductDetailView,
  selectAttribute,
  selectChannel,
  selectPackQty,
  setQuantity,
  verifiedLaklakUrl,
} from "../src/catalog/product";
import { productGallery, variantPhotos } from "../src/catalog/product/photos";
import { needsFold } from "../src/catalog/product/ProductDescription";
import { photoAtScroll } from "../src/catalog/product/state";
import { variantVerificationCopy, type VariantVerification } from "../src/catalog/product/variant-revalidation";

const PRODUCT_ID = "prd_1111111111111111111111";
const SKU_BLUE_1 = "sku_1111111111111111111111";
const SKU_BLACK_2 = "sku_2222222222222222222222";
const MED_BLUE_1 = "med_1111111111111111111111";
const MED_BLUE_2 = "med_2222222222222222222222";
const MED_BLACK_1 = "med_3333333333333333333333";
const OFR_A_LAKLAK = "ofr_1111111111111111111111";
const OFR_A_CHINA = "ofr_2222222222222222222222";
const OFR_B_LAKLAK = "ofr_3333333333333333333333";
const OFR_B_CHINA = "ofr_4444444444444444444444";

const SAMPLE_PRODUCT: PublicProductDetailResponse = {
  generated_at: "2026-12-18T12:00:00.000Z",
  market: { currency: "TJS", delivery_country: "TJ", public_browse: true },
  product_id: PRODUCT_ID,
  slug: "hsk-writing-set",
  title_tj: "Маҷмӯаи машқи хат",
  title_ru: "Набор для прописей HSK",
  description_tj: "Дафтари машқ бо ручка барои омӯзиши иероглифҳо.",
  description_ru: "Прописи и ручка для тренировки иероглифов.",
  categories: ["writing"],
  skus: [
    {
      sku_id: SKU_BLUE_1,
      pack_qty: 1,
      attributes: { color: "Кабуд" },
      media: [
        {
          id: MED_BLUE_1,
          url: `/api/v1/catalog/media/${MED_BLUE_1}.webp`,
          alt_tj: "Маҷмӯаи кабуд 1",
          alt_ru: "Синий набор 1",
          width: 800,
          height: 800,
          sort_order: 0,
        },
        {
          id: MED_BLUE_2,
          url: `/api/v1/catalog/media/${MED_BLUE_2}.webp`,
          alt_tj: "Маҷмӯаи кабуд 2",
          alt_ru: "Синий набор 2",
          width: 800,
          height: 800,
          sort_order: 1,
        },
      ],
      offers: [
        {
          offer_id: OFR_A_LAKLAK,
          channel: "laklak",
          sold_by: "laklak",
          price_tjs_minor: 3900,
          price_preliminary: false,
          availability: "in_stock",
          available_qty: 6,
          fresh: true,
          observed_at: "2026-12-18T10:00:00.000Z",
          stale_after: "2026-12-19T10:00:00.000Z",
          eta_min_days: null,
          eta_max_days: null,
          action: { kind: "link_out", url: "https://laklak.example/item/blue" },
        },
        {
          offer_id: OFR_A_CHINA,
          channel: "china",
          sold_by: "hsk_ai_shop",
          price_tjs_minor: 2800,
          price_preliminary: true,
          availability: "in_stock",
          available_qty: 25,
          fresh: true,
          observed_at: "2026-12-18T10:00:00.000Z",
          stale_after: "2026-12-19T10:00:00.000Z",
          eta_min_days: 20,
          eta_max_days: 30,
          action: { kind: "preorder" },
        },
      ],
      primary: "laklak",
      route_reason: null,
    },
    {
      sku_id: SKU_BLACK_2,
      pack_qty: 2,
      attributes: { color: "Сиёҳ" },
      media: [
        {
          id: MED_BLACK_1,
          url: `/api/v1/catalog/media/${MED_BLACK_1}.webp`,
          alt_tj: "Маҷмӯаи сиёҳ",
          alt_ru: "Чёрный набор",
          width: 800,
          height: 800,
          sort_order: 0,
        },
      ],
      offers: [
        {
          offer_id: OFR_B_LAKLAK,
          channel: "laklak",
          sold_by: "laklak",
          price_tjs_minor: null,
          price_preliminary: false,
          availability: "out_of_stock",
          available_qty: 0,
          fresh: true,
          observed_at: "2026-12-18T10:00:00.000Z",
          stale_after: "2026-12-19T10:00:00.000Z",
          eta_min_days: null,
          eta_max_days: null,
          action: null,
        },
        {
          offer_id: OFR_B_CHINA,
          channel: "china",
          sold_by: "hsk_ai_shop",
          price_tjs_minor: 5200,
          price_preliminary: true,
          availability: "in_stock",
          available_qty: 14,
          fresh: true,
          observed_at: "2026-12-18T10:00:00.000Z",
          stale_after: "2026-12-19T10:00:00.000Z",
          eta_min_days: 22,
          eta_max_days: 32,
          action: { kind: "preorder" },
        },
      ],
      primary: "china",
      route_reason: "local_stockout",
    },
  ],
  similar_items: [],
};

function renderProduct(
  state = createInitialProductState(SAMPLE_PRODUCT),
  lang: "tj" | "ru" = "tj",
  authenticated = false,
  verification: VariantVerification = "idle",
  product = SAMPLE_PRODUCT,
): string {
  return renderToString(
    <ProductDetailView
      lang={lang}
      authenticated={authenticated}
      product={product}
      state={state}
      variantVerification={verification}
      onRetryVariant={() => undefined}
      favoriteIds={new Set()}
      onBack={() => undefined}
      onShare={() => undefined}
      onToggleFavorite={() => undefined}
      onRequireAuth={() => undefined}
      onSelectChannel={() => undefined}
      onOpenVariantSheet={() => undefined}
      onCloseVariantSheet={() => undefined}
      onSelectAttribute={() => undefined}
      onSelectPack={() => undefined}
      onChangeQuantity={() => undefined}
      onContinueChina={() => undefined}
      onOpenGallery={() => undefined}
      onCloseGallery={() => undefined}
      onSelectGalleryIndex={() => undefined}
      onOpenSimilarProduct={() => undefined}
    />,
  );
}

describe("6.4 C03.1-C04.1 product detail, gallery, variant sheet and single-SKU boundary", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T12:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());
  it("treats the cached LakLak observation as unknown at its exact expiry even when its old fresh flag is true", () => {
    const session = createInitialProductState(SAMPLE_PRODUCT);
    const offer = getSelectedOffer(getSelectedSku(SAMPLE_PRODUCT, session), "laklak");
    if (!offer?.stale_after) throw new Error("fixture needs a freshness window");
    const deadline = Date.parse(offer.stale_after);
    vi.setSystemTime(deadline - 1);
    expect(verifiedLaklakUrl(offer)).toBe("https://laklak.example/item/blue");
    expect(verifiedLaklakUrl({ ...offer, stale_after: null })).toBeNull();
    expect(verifiedLaklakUrl({ ...offer, stale_after: "invalid" })).toBeNull();
    expect(verifiedLaklakUrl({ ...offer, observed_at: offer.stale_after })).toBeNull();
    vi.setSystemTime(deadline);
    expect(verifiedLaklakUrl(offer)).toBeNull();
    const html = renderProduct(session, "tj", false);
    expect(html).not.toContain('data-testid="product-cta-laklak"');
    expect(html).not.toContain('data-testid="product-cta-china"');
    expect(html).not.toContain('data-testid="product-price"');
    expect(html).toContain(getProductDetailCopy("tj").availabilityUnknown);
    expect(html).toContain('data-testid="product-last-observed"');
    vi.setSystemTime(deadline + 1);
    expect(verifiedLaklakUrl(offer)).toBeNull();
  });

  it("stops describing a cached verified zero as a stockout when its observation expires", () => {
    const product: PublicProductDetailResponse = { ...SAMPLE_PRODUCT, skus: SAMPLE_PRODUCT.skus.map((sku) => ({
      ...sku, route_reason: "local_stockout", primary: "china",
      offers: sku.offers.map((offer) => offer.channel !== "laklak" ? offer
        : { ...offer, availability: "out_of_stock", action: null }),
    })) };
    const selection = createInitialProductState(product);
    expect(renderProduct(selection, "tj", false, "idle", product)).toContain('data-testid="product-local-stockout"');
    vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
    const html = renderProduct(selection, "tj", false, "idle", product);
    expect(html).not.toContain('data-testid="product-local-stockout"');
    expect(html).toContain('data-testid="product-cta-china"');
  });

  it("renders verified external LakLak link-out, no local cart, and switches cleanly to China CTA", () => {
    const initial = createInitialProductState(SAMPLE_PRODUCT);
    const sku = getSelectedSku(SAMPLE_PRODUCT, initial);
    const offer = getSelectedOffer(sku, initial.selectedChannel);
    expect(verifiedLaklakUrl(offer)).toBe("https://laklak.example/item/blue");

    const laklakHtml = renderProduct(initial, "tj", false);
    expect(laklakHtml).toContain('data-testid="product-cta-laklak"');
    expect(laklakHtml).toContain('href="https://laklak.example/item/blue"');
    expect(laklakHtml).toContain(getProductDetailCopy("tj").buyOnLaklak);
    expect(laklakHtml).toContain(MED_BLUE_1);
    expect(laklakHtml).not.toMatch(/сабад|корзин|cart/i);

    const chinaState = selectChannel(initial, "china");
    const chinaHtml = renderProduct(chinaState, "ru", true);
    expect(chinaHtml).toContain('data-testid="product-cta-china"');
    expect(chinaHtml).toContain(getProductDetailCopy("ru").orderFromChina);
  });

  it("blocks a choice no variant has without silent substitution, updates exact SKU image/subtotal, and preserves selection across C04.1 close/reopen", () => {
    let state = openVariantSheet(createInitialProductState(SAMPLE_PRODUCT));

    // No variant is green -> invalid, Continue disabled
    expect(isAttributeOptionValid(SAMPLE_PRODUCT.skus, state, "color", "Сабз")).toBe(false);
    state = selectAttribute(state, SAMPLE_PRODUCT, "color", "Сабз");
    expect(findExactSku(SAMPLE_PRODUCT.skus, state.selectedAttributes, state.selectedPackQty)).toBeNull();
    expect(canContinueChinaOrder(SAMPLE_PRODUCT, state)).toBe(false);
    expect(buildSingleSkuOrderIntent(SAMPLE_PRODUCT, state)).toBeNull();

    const invalidHtml = renderProduct(state, "tj", true);
    expect(invalidHtml).toContain('data-testid="variant-sheet"');
    expect(invalidHtml).toContain('id="variant-continue-reason"');
    expect(invalidHtml).toContain(getVariantSheetCopy("tj").invalidVariant);

    // Selecting valid pack 2 resolves exact SKU_BLACK_2 (local_stockout -> China)
    expect(isPackOptionValid(SAMPLE_PRODUCT.skus, state, 3)).toBe(false);
    expect(isPackOptionValid(SAMPLE_PRODUCT.skus, state, 2)).toBe(true);
    state = selectPackQty(state, SAMPLE_PRODUCT, 2);
    state = setQuantity(state, 3);
    expect(state.selectedSkuId).toBe(SKU_BLACK_2);
    expect(canContinueChinaOrder(SAMPLE_PRODUCT, state)).toBe(true);

    // Close and reopen C04.1 -> preserves exact SKU, channel, and quantity
    state = closeVariantSheet(state);
    expect(state.sheetOpen).toBe(false);
    expect(state.selectedSkuId).toBe(SKU_BLACK_2);
    expect(state.quantity).toBe(3);

    state = openVariantSheet(state);
    const validHtml = renderProduct(state, "tj", true);
    expect(validHtml).toContain(MED_BLACK_1);
    expect(validHtml).toContain('data-testid="product-local-stockout"');
    expect(validHtml).toContain('data-testid="variant-sheet-subtotal"');
    // Named groups: iPhone Safari gave the sheet a wrong height with a fieldset and its legend.
    expect(validHtml).toMatch(/role="group" aria-labelledby="variant-group-0"><p id="variant-group-0"/);
    expect(validHtml).toMatch(/role="group" aria-labelledby="variant-group-pack"><p id="variant-group-pack"/);
    expect(validHtml).not.toContain("<fieldset");
    expect(validHtml).toContain("156");
    expect(validHtml).not.toContain('id="variant-continue-reason"');

    // Single-SKU intent carries exactly one SKU + quantity + preliminary total
    expect(buildSingleSkuOrderIntent(SAMPLE_PRODUCT, state)).toEqual({
      productId: PRODUCT_ID,
      skuId: SKU_BLACK_2,
      channel: "china",
      quantity: 3,
      unitPriceTjsMinor: 5200,
      estimatedSubtotalTjsMinor: 15600,
      pricePreliminary: true,
    });
  });

  // Like the highlighters: single pens in some colors, sets of 6 and 12 in another.
  const PENS = (() => {
    const [blue, black] = SAMPLE_PRODUCT.skus;
    if (!blue || !black) throw new Error("fixture requires two SKUs");
    const pen = (n: number, set: string, pack_qty: number, minor: number, named: { tj: string; ru: string }) => ({
      ...black, sku_id: `sku_${String(n).repeat(22)}`, pack_qty, attributes: { set }, names: { set: named }, primary: "china" as const,
      offers: black.offers.filter((offer) => offer.channel === "china").map((offer) => ({ ...offer, price_tjs_minor: minor })),
    });
    return { ...SAMPLE_PRODUCT, skus: [
      pen(1, "случайный цвет", 1, 1100, { tj: "ранги тасодуфӣ", ru: "случайный цвет" }), pen(2, "фиолетовый", 1, 1300, { tj: "бунафш", ru: "фиолетовый" }),
      pen(6, "6 цветов", 6, 1200, { tj: "6 ранг", ru: "6 цветов" }), pen(7, "6 цветов", 12, 2400, { tj: "6 ранг", ru: "6 цветов" }),
    ] };
  })();

  it("reaches every variant on sale from any other, and shows every choice that moved with the tap", () => {
    const start = openVariantSheet(createInitialProductState(PENS));
    expect(start.selectedPackQty).toBe(1);
    // Each choice leads somewhere from each variant: nothing on sale is out of reach.
    for (const from of PENS.skus) {
      const at = createInitialProductState(PENS, { skuId: from.sku_id });
      for (const to of PENS.skus) {
        expect(isAttributeOptionValid(PENS.skus, at, "set", to.attributes.set ?? "")).toBe(true);
        expect(isPackOptionValid(PENS.skus, at, to.pack_qty)).toBe(true);
        const there = selectPackQty(selectAttribute(at, PENS, "set", to.attributes.set ?? ""), PENS, to.pack_qty);
        expect(there.selectedSkuId).toBe(to.sku_id);
      }
    }
    // "6 цветов" comes in packs of 6 and 12: the nearest pack to 1 moves with it.
    const six = selectAttribute(start, PENS, "set", "6 цветов");
    expect(six).toMatchObject({ selectedAttributes: { set: "6 цветов" }, selectedPackQty: 6, sheetOpen: true });
    // A tap keeps the other choice whenever such a variant exists.
    expect(selectPackQty(six, PENS, 12)).toMatchObject({ selectedAttributes: { set: "6 цветов" }, selectedPackQty: 12 });
    expect(selectAttribute(start, PENS, "set", "фиолетовый")).toMatchObject({ selectedPackQty: 1 });

    for (const [lang, chosen] of [["ru", "6 цветов · 6 шт."], ["tj", "6 ранг · 6 дона"]] as const) {
      const html = renderProduct(six, lang, false, "ready", PENS).replace(/<!-- -->/g, "");
      expect(html).toMatch(new RegExp(`data-testid="variant-sheet-chosen"[^>]*>${chosen}<`));
      const pressed = [...html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);
      expect(pressed).toEqual(chosen.split(" · "));
      expect(html).toMatch(/data-testid="variant-sheet-unit-price"[^>]*>[^<]*12/);
    }
  });

  it("keeps a choice disabled when every variant that has it was taken off sale", () => {
    const withdrawn = { ...PENS, skus: PENS.skus.map((sku) => sku.pack_qty === 12 || sku.attributes.set === "фиолетовый" ? { ...sku, offers: [], media: [], primary: null } : sku) };
    const start = createInitialProductState(withdrawn);
    expect(isPackOptionValid(withdrawn.skus, start, 12)).toBe(false);
    expect(isAttributeOptionValid(withdrawn.skus, start, "set", "фиолетовый")).toBe(false);
    expect(isAttributeOptionValid(withdrawn.skus, start, "set", "6 цветов")).toBe(true);
    expect(selectPackQty(start, withdrawn, 12).selectedSkuId).toBeNull();
  });

  it("suppresses both old offer actions and purchase amounts while a selected variant is unverified", () => {
    const exact = openVariantSheet(createInitialProductState(SAMPLE_PRODUCT));
    for (const [lang, status] of [["ru", "checking"], ["tj", "failed"]] as const) {
      const html = renderProduct(exact, lang, false, status);
      expect(html).toContain('data-testid="product-variant-check"');
      expect(html).toContain('data-testid="variant-sheet-check"');
      expect(html).toContain('data-testid="product-cta-unavailable"');
      expect(html).toContain('id="variant-continue-reason"');
      expect(html).toContain("Кабуд");
      expect(html).not.toContain('data-testid="product-price"');
      expect(html).not.toContain('data-testid="variant-sheet-unit-price"');
      expect(html).not.toContain('data-testid="product-cta-laklak"');
      expect(html).not.toContain('data-testid="product-cta-china"');
      expect(html.includes('data-testid="variant-sheet-retry"')).toBe(status === "failed");
    }
  });

  it("puts the retry of a failed check in the price's own place, so the picker and the page do not move", () => {
    const exact = openVariantSheet(createInitialProductState(SAMPLE_PRODUCT));
    for (const lang of ["tj", "ru"] as const) {
      const { failed, retry } = variantVerificationCopy(lang), html = renderProduct(exact, lang, false, "failed");
      // 44 px to press, less the margins: 28 px in the picker and 32 px on the page, as the price takes.
      expect(html).toMatch(new RegExp(`<button type="button" data-testid="variant-sheet-retry" class="-my-2 min-h-11 [^"]*">${retry}</button></div></div></div>`));
      expect(html).toMatch(new RegExp(`<button type="button" data-testid="product-variant-retry" class="-my-1.5 min-h-11 [^"]*">${retry}</button><p data-testid="product-availability" class="sr-only">`));
      // Read aloud in its place, seen under each button that is off.
      expect(html).toContain(`<p role="status" data-testid="variant-sheet-check" class="sr-only">${failed}</p>`);
      for (const id of ["variant-continue-reason", "product-cta-disabled-reason"]) expect(html).toContain(`<span id="${id}" class="text-xs text-ink-secondary">${failed}</span>`);
    }
  });

  it("keeps the place of what a check hides, so the picker and the page do not move", () => {
    const exact = openVariantSheet({ ...createInitialProductState(SAMPLE_PRODUCT), selectedChannel: "china" });
    for (const lang of ["tj", "ru"] as const) {
      const eta = lang === "ru" ? "Из Китая  ·  Примерно 20–30 дней" : "Аз Чин  ·  Тақрибан 20–30 рӯз";
      const line = (html: string) => new RegExp(`<p class="shop-product-fulfillment([^"]*)">${eta}</p>`).exec(html)?.[1];
      expect(line(renderProduct(exact, lang, false, "ready"))).not.toContain("invisible");
      const checking = renderProduct(exact, lang, false, "checking");
      expect(line(checking)).toContain("invisible");
      // The check's own words hold the price line open before they are shown.
      const words = variantVerificationCopy(lang).checking;
      expect(renderProduct(exact, lang, false, "ready")).toContain(`<span aria-hidden="true" class="invisible text-sm">${words}</span>`);
      // On a narrow phone the words would take a second line; they stand in full under the button.
      expect(checking).toMatch(/<p data-testid="product-availability" class="[^"]*\btruncate\b/);
      // A button with its reason stays as wide as the button alone.
      expect(checking).toMatch(/<div class="flex min-w-0 flex-1 flex-col gap-1"><button id="variant-continue"/);
    }
  });

  it("shows a variant's short name in the buyer's language, and the value itself where it has none", () => {
    const [blue, black] = SAMPLE_PRODUCT.skus;
    if (!blue || !black) throw new Error("fixture requires two SKUs");
    const long = "голубой, 72 карточки в блоке", names = { color: { tj: "кабуд", ru: "голубой" } };
    const named = { ...SAMPLE_PRODUCT, skus: [{ ...blue, attributes: { color: long }, names }, { ...blue, sku_id: `sku_${"5".repeat(22)}`, pack_qty: 5, attributes: { color: long } }, black] };
    const one = openVariantSheet(createInitialProductState(named));
    const ru = renderProduct(one, "ru", false, "idle", named), tj = renderProduct(one, "tj", false, "idle", named);
    expect(ru).toContain(">голубой</button>");
    expect(tj).toContain(">кабуд</button>");
    // The other choice has no short name yet and reads as before.
    for (const html of [ru, tj]) expect(html).toContain(">Сиёҳ</button>");
    expect(ru).toContain("голубой  ·  1 шт.");
    // Choosing still goes by the exact value, and a pack not named yet borrows the name.
    const five = selectPackQty(one, named, 5);
    expect(five).toMatchObject({ selectedSkuId: `sku_${"5".repeat(22)}`, selectedAttributes: { color: long } });
    expect(attributeLabel(named.skus, "color", long, 5, "tj")).toBe("кабуд");
    expect(attributeLabel(SAMPLE_PRODUCT.skus, "color", "Кабуд", 1, "ru")).toBe("Кабуд");
  });

  it("never reuses a known SKU ID for changed dimensions or silently changes selected channel after verification", () => {
    const exact = createInitialProductState(SAMPLE_PRODUCT);
    const sku = SAMPLE_PRODUCT.skus[0];
    if (!sku) throw new Error("fixture requires an exact SKU");
    const changed = { ...SAMPLE_PRODUCT, skus: [{ ...sku, pack_qty: 3 }] };
    expect(getSelectedSku(changed, exact)).toBeNull();
    expect(buildSingleSkuOrderIntent(changed, exact)).toBeNull();
    expect(getSelectedOffer({ ...sku, offers: sku.offers.filter((offer) => offer.channel === "china") }, "laklak", true)).toBeNull();
  });

  it("renders the C03.2 product collection from the exact selected image and closes cleanly", () => {
    let state = openGallery(createInitialProductState(SAMPLE_PRODUCT), 1);
    const openHtml = renderProduct(state, "tj", true);
    expect(openHtml).toContain('data-testid="product-gallery-modal"');
    expect(openHtml.replace(/<!-- -->/g, "")).toContain("2 / 3");
    expect(openHtml).toContain(MED_BLUE_2);

    state = closeGallery(state);
    const closedHtml = renderProduct(state, "tj", true);
    expect(closedHtml).not.toContain('data-testid="product-gallery-modal"');
  });

  // One photo strip per page: its markup, and the parts that follow the buyer.
  function photoStrip(html: string) {
    const strip = /<div[^>]*data-testid="product-gallery-trigger"[^>]*>(?:<img[^>]*>)*<\/div>/.exec(html)?.[0] ?? "";
    const counter = /<span[^>]*data-testid="product-gallery-counter"[^>]*>(.*?)<\/span>/.exec(html)?.[1]?.replace(/<!-- -->/g, "");
    return { strip, photos: strip.match(/<img[^>]*>/g) ?? [], counter };
  }

  it("opens the full catalog photo set starting with the default SKU, and follows the photo in view", () => {
    const initial = createInitialProductState(SAMPLE_PRODUCT);
    const first = photoStrip(renderProduct(initial, "ru"));
    expect(first.photos).toHaveLength(3);
    expect(first.photos[0]).toContain(MED_BLUE_1);
    expect(first.photos[0]).toContain('data-testid="product-main-image"');
    expect(first.photos[1]).toContain(MED_BLUE_2);
    expect(first.photos[2]).toContain(MED_BLACK_1);
    expect(first.counter).toBe("1 / 3");
    expect(first.strip).toContain('aria-label="Синий набор 1, 1 / 3"');

    const second = photoStrip(renderProduct({ ...initial, galleryIndex: 1 }, "tj"));
    expect(second.photos[1]).toContain('data-testid="product-main-image"');
    expect(second.counter).toBe("2 / 3");
    // The photos of the other variants carry no label (owner, 2026-12-30).
    const other = renderProduct(openVariantSheet(openGallery(initial, 2)), "ru");
    expect(photoStrip(other).counter).toBe("3 / 3");
    expect(other).not.toMatch(/другой вариант/i);
  });

  it("switches the exact hero in both product and sheet without losing the public collection", () => {
    let state = { ...createInitialProductState(SAMPLE_PRODUCT), galleryIndex: 1 };
    state = selectAttribute(state, SAMPLE_PRODUCT, "color", "Сиёҳ");
    state = selectPackQty(state, SAMPLE_PRODUCT, 2);
    const html = renderProduct(openVariantSheet(state), "ru");
    const { photos, counter } = photoStrip(html);
    expect(photos).toHaveLength(3);
    expect(photos[0]).toContain(MED_BLACK_1);
    expect(counter).toBe("1 / 3");
    expect(html).toMatch(/<img[^>]*med_3333333333333333333333[^>]*data-testid="variant-sheet-image"/);
    expect(html.replace(/<!-- -->/g, "").match(/1 \/ 3/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("shows the first lines of the description and folds only a text longer than them", () => {
    for (const lang of ["tj", "ru"] as const) {
      const html = renderProduct(createInitialProductState(SAMPLE_PRODUCT), lang);
      const block = /<section data-testid="product-description".*?<\/section>/.exec(html)?.[0] ?? "";
      expect(block).toContain(getProductDetailCopy(lang).description);
      expect(block).toMatch(new RegExp(`<p [^>]*line-clamp-4[^>]*>${lang === "ru" ? SAMPLE_PRODUCT.description_ru : SAMPLE_PRODUCT.description_tj}</p>`));
      // Nothing to press before the text is known to be longer than what is shown.
      expect(block).not.toContain("<button");
    }
    expect([26, 104, 105, 106, 260].map((height) => needsFold(height, 26))).toEqual([false, false, false, true, true]);
  });

  it("deduplicates a common photo without losing the exact selected SKU attribution", () => {
    const [blue, black] = SAMPLE_PRODUCT.skus;
    if (!blue || !black || !blue.media[1]) throw new Error("fixture requires two variants and a common photo");
    const common = { ...blue.media[1], gallery_id: MED_BLUE_2 };
    const copy = { ...common, id: "med_dddddddddddddddddddddd", url: "/common-copy.webp" };
    const skus = [
      { ...blue, media: [...blue.media.slice(0, 1), common] },
      { ...black, media: [...black.media, copy] },
    ];
    const product = { ...SAMPLE_PRODUCT, skus, default_sku_id: black.sku_id };
    const chosen = getSelectedSku(product, createInitialProductState(product));
    expect(productGallery(product, chosen).map((photo) => photo.id)).toEqual([MED_BLACK_1, copy.id, MED_BLUE_1]);
  });

  it("asks for a photo at one address whatever the variant, so choosing another does not load it again", () => {
    const [blue, black] = SAMPLE_PRODUCT.skus;
    if (!blue || !black || !blue.media[0] || !black.media[0]) throw new Error("fixture requires two variants");
    // The same photo on both variants: one file, stored once for each.
    const shared = { ...black.media[0], id: "med_eeeeeeeeeeeeeeeeeeeeee", url: "/shared-copy.webp", gallery_id: MED_BLUE_1 };
    const product = { ...SAMPLE_PRODUCT, skus: [{ ...blue, media: [{ ...blue.media[0], gallery_id: MED_BLUE_1 }] }, { ...black, media: [shared, { ...black.media[0], gallery_id: MED_BLACK_1 }] }] };
    const addresses = (skuId: string, from: PublicProductDetailResponse = product) => productGallery(from, from.skus.find((sku) => sku.sku_id === skuId) ?? null).map((photo) => photo.url);
    expect(addresses(SKU_BLACK_2)).toEqual([blue.media[0].url, black.media[0].url]);
    expect(new Set([...addresses(SKU_BLUE_1), ...addresses(SKU_BLACK_2)]).size).toBe(2);
    // The variant the page opens on has its photo on the phone already.
    expect(addresses(SKU_BLUE_1, { ...product, default_sku_id: SKU_BLACK_2 })[0]).toBe("/shared-copy.webp");
    expect([...variantPhotos(product)]).toEqual([blue.media[0].url]);
  });

  it("fetches the first photo of every variant ahead once the picker is open", () => {
    const [sku] = SAMPLE_PRODUCT.skus;
    const photo = sku?.media[0];
    if (!sku || !photo) throw new Error("fixture requires a photo");
    const skus = [1, 2, 3, 4, 5].map((n) => ({ ...sku, sku_id: `sku_${String(n).repeat(22)}`, pack_qty: n, media: [{ ...photo, id: `med_${String(n).repeat(22)}`, url: `/photo-${n}.webp` }] }));
    const product = { ...SAMPLE_PRODUCT, skus };
    const page = createInitialProductState(product);
    const loading = (state: typeof page) => photoStrip(renderProduct(state, "tj", false, "idle", product)).photos.map((img) => /loading="(\w+)"/.exec(img)?.[1]);
    expect(loading(page)).toEqual(["eager", "eager", "lazy", "lazy", "lazy"]);
    expect(loading(openVariantSheet(page))).toEqual(["eager", "eager", "eager", "eager", "eager"]);
  });

  it("asks at once only for the photo in view and its neighbours", () => {
    const sku = SAMPLE_PRODUCT.skus[0];
    const photo = sku?.media[0];
    if (!sku || !photo) throw new Error("fixture requires a photo");
    const media = [1, 2, 3, 4, 5].map((n) => ({ ...photo, id: `med_${String(n).repeat(22)}`, url: `/photo-${n}.webp`, sort_order: n }));
    const product = { ...SAMPLE_PRODUCT, skus: [{ ...sku, media }] };
    const initial = createInitialProductState(product);
    const loading = (galleryIndex: number) => photoStrip(renderProduct({ ...initial, galleryIndex }, "tj", false, "idle", product))
      .photos.map((img) => /loading="(\w+)"/.exec(img)?.[1]);
    expect(loading(0)).toEqual(["eager", "eager", "lazy", "lazy", "lazy"]);
    expect(loading(3)).toEqual(["lazy", "lazy", "eager", "eager", "eager"]);
  });

  it("counts the photo a swipe has reached, also past either end", () => {
    expect([0, 170, 190, 358, 716, 1432].map((left) => photoAtScroll(left, 358, 5))).toEqual([0, 0, 1, 1, 2, 4]);
    expect(photoAtScroll(-40, 358, 5)).toBe(0);
    expect(photoAtScroll(1500, 358, 5)).toBe(4);
    expect(photoAtScroll(0, 0, 5)).toBe(0);
  });

  it("fetches canonical product detail via createProductDetailClient and keeps TJ/RU copy Uzbek-free", async () => {
    let capturedUrl = "";
    let capturedOptions: RequestInit | undefined;
    const client = createProductDetailClient({
      fetch: (async (url: string, options?: RequestInit) => {
        capturedUrl = url;
        capturedOptions = options;
        return new Response(JSON.stringify(SAMPLE_PRODUCT), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as unknown as typeof fetch,
    });

    const result = await client.fetchProduct("hsk-writing-set");
    expect(result.product_id).toBe(PRODUCT_ID);
    expect(capturedUrl).toBe("/api/v1/catalog/products/hsk-writing-set?view=gallery");
    expect(capturedOptions?.cache).toBeUndefined();
    const controller = new AbortController();
    expect(await client.fetchProduct("hsk-writing-set", "shop", { fresh: true, signal: controller.signal })).toEqual(result);
    expect(capturedUrl).toBe("/api/v1/catalog/products/hsk-writing-set?surface=shop&view=gallery");
    expect(capturedOptions).toMatchObject({ method: "GET", cache: "no-store", signal: controller.signal });

    const allCopy = JSON.stringify([
      getProductDetailCopy("tj"),
      getProductDetailCopy("ru"),
      getVariantSheetCopy("tj"),
      getVariantSheetCopy("ru"),
    ]);
    expect(allCopy).not.toMatch(/[ўЎʻʼ]/);
  });

  it("renders complementary products section in TJ and RU and deduplicates them from similar items", () => {
    const compCard = {
      product_id: "prd_comp_00000000000000001",
      sku_id: "sku_comp_00000000000000001",
      slug: "hsk1-workbook",
      title_tj: "Дафтари машқи HSK 1",
      title_ru: "Рабочая тетрадь HSK 1",
      categories: ["books"],
      image_url: null,
      image_alt_tj: null,
      image_alt_ru: null,
      channel: "laklak" as const,
      sold_by: "laklak" as const,
      price_tjs_minor: 4500,
      price_preliminary: false,
      availability: "in_stock" as const,
      available_qty: 5,
      fresh: true,
      observed_at: "2026-12-18T10:00:00.000Z",
      stale_after: "2026-12-19T10:00:00.000Z",
      eta_min_days: null,
      eta_max_days: null,
      action: { kind: "link_out" as const, url: "https://laklak.tj/tg/products/50001" },
    };
    const productWithDuplicateSimilar = { ...SAMPLE_PRODUCT, similar_items: [compCard] };
    const state = createInitialProductState(productWithDuplicateSimilar);
    const tjHtml = renderToString(
      <ProductDetailView
        lang="tj"
        authenticated={false}
        product={productWithDuplicateSimilar}
        complementaryItems={[compCard]}
        state={state}
        favoriteIds={new Set()}
        onBack={() => undefined}
        onShare={() => undefined}
        onToggleFavorite={() => undefined}
        onRequireAuth={() => undefined}
        onSelectChannel={() => undefined}
        onOpenVariantSheet={() => undefined}
        onCloseVariantSheet={() => undefined}
        onSelectAttribute={() => undefined}
        onSelectPack={() => undefined}
        onChangeQuantity={() => undefined}
        onContinueChina={() => undefined}
        onOpenGallery={() => undefined}
        onCloseGallery={() => undefined}
        onSelectGalleryIndex={() => undefined}
        onOpenSimilarProduct={() => undefined}
      />,
    );
    expect(tjHtml).toContain('data-testid="product-complementary-section"');
    expect(tjHtml).toContain("Бо ин мол низ мегиранд");
    expect(tjHtml).toContain("Дафтари машқи HSK 1");
    expect(tjHtml).not.toContain('data-testid="product-similar-section"');

    const emptyHtml = renderProduct(createInitialProductState(SAMPLE_PRODUCT), "ru");
    expect(emptyHtml).not.toContain('data-testid="product-complementary-section"');
  });
});

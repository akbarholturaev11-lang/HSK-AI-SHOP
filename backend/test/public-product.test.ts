// Step 6.4: Public C03.1-C04.1 canonical product detail projection and route tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { publicHomeResponseSchema, publicProductDetailResponseSchema, publicSearchResponseSchema } from "@hsk-ai-shop/shared";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, publishProduct, resolveSku } from "../src/catalog";
import { getPublicProductDetail } from "../src/catalog/list";
import { CATALOG_FLAGS } from "../src/catalog/offers";
import { bundleComposition, setBundleComposition } from "../src/catalog/bundles";
import { computePotentialKits, getStockPositionForA024, packPhysicalKits, postStockLot } from "../src/stock";
import type { Env } from "../src/env";
import { app } from "../src/index";
import { applyMigrations, localD1, seedOperators } from "./helpers";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const FRESH_OBS = "2026-12-18T10:00:00.000Z";
const FRESH_EXP = "2026-12-19T10:00:00.000Z";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let seq = 0;
const nextKey = () => `pub-product-test-${String(++seq).padStart(6, "0")}`;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const { token } = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600, scopes: [] });
  const principal = await resolveCredential(db, token);
  if (principal === null) throw new Error("owner principal missing");
  owner = principal;
});

afterEach(async () => {
  await mf?.dispose();
});

function makeEnv(): Env {
  return {
    SHOP_DB: db,
    SHOP_MEDIA: {} as R2Bucket,
    SHOP_ENV: "test",
    RELEASE_FLAGS: "{}",
    SHOP_ORIGIN: "http://localhost:5173",
  };
}

async function seedProductCatalog() {
  // Multi-SKU educational product: SKU A has fresh LakLak + China; SKU B has verified LakLak stockout -> routes to China.
  const main = await createProduct(db, owner, {
    key: nextKey(),
    slug: "hsk-writing-set",
    titleTj: "Маҷмӯаи машқи хат",
    titleRu: "Набор для прописей HSK",
    descriptionTj: "Дафтари машқ бо ручка барои омӯзиши иероглифҳо.",
    descriptionRu: "Прописи и ручка для тренировки иероглифов.",
    scope: "educational",
    categories: ["writing"],
    tags: ["hsk1", "хат"],
  });
  if (main.outcome !== "applied") throw new Error("seed main failed");

  const skuA = await resolveSku(db, owner, {
    key: nextKey(),
    productId: main.productId,
    attributes: { color: "blue", size: "A4" },
    packQty: 1,
  });
  if (skuA.outcome !== "created") throw new Error("seed skuA failed");

  const skuB = await resolveSku(db, owner, {
    key: nextKey(),
    productId: main.productId,
    attributes: { color: "black", size: "A4" },
    packQty: 2,
  });
  if (skuB.outcome !== "created") throw new Error("seed skuB failed");

  await publishProduct(db, owner, { key: nextKey(), productId: main.productId, expectedRevision: 1 });

  // SKU A: fresh LakLak (39 TJS) + eligible China (28 TJS, 20-30d)
  const oALaklak = await createOffer(db, owner, { key: nextKey(), skuId: skuA.skuId, channel: "laklak" });
  const oAChina = await createOffer(db, owner, { key: nextKey(), skuId: skuA.skuId, channel: "china" });
  if (oALaklak.outcome !== "applied" || oAChina.outcome !== "applied") throw new Error("seed skuA offers failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 3900, availability_state = 'in_stock',
           available_qty = 6, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, "https://laklak.example/item/writing-blue", oALaklak.offerId)
    .run();
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 2800, availability_state = 'in_stock',
           available_qty = 25, observed_at = ?, expires_at = ?, eta_min_days = 20, eta_max_days = 30
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, oAChina.offerId)
    .run();

  // SKU B: fresh verified LakLak out_of_stock + eligible China (52 TJS, 22-32d) -> local_stockout routing
  const oBLaklak = await createOffer(db, owner, { key: nextKey(), skuId: skuB.skuId, channel: "laklak" });
  const oBChina = await createOffer(db, owner, { key: nextKey(), skuId: skuB.skuId, channel: "china" });
  if (oBLaklak.outcome !== "applied" || oBChina.outcome !== "applied") throw new Error("seed skuB offers failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 6800, availability_state = 'out_of_stock',
           available_qty = 0, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, "https://laklak.example/item/writing-black", oBLaklak.offerId)
    .run();
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 5200, availability_state = 'in_stock',
           available_qty = 14, observed_at = ?, expires_at = ?, eta_min_days = 22, eta_max_days = 32
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, oBChina.offerId)
    .run();

  // Similar item in the same category
  const sim = await createProduct(db, owner, {
    key: nextKey(),
    slug: "gel-pens-4",
    titleTj: "Ручкаҳои гелӣ",
    titleRu: "Гелевые ручки",
    scope: "educational",
    categories: ["writing"],
    tags: ["ручка"],
  });
  if (sim.outcome !== "applied") throw new Error("seed sim failed");
  const sSim = await resolveSku(db, owner, { key: nextKey(), productId: sim.productId, attributes: {}, packQty: 4 });
  if (sSim.outcome !== "created") throw new Error("seed sSim failed");
  await publishProduct(db, owner, { key: nextKey(), productId: sim.productId, expectedRevision: 1 });
  const oSim = await createOffer(db, owner, { key: nextKey(), skuId: sSim.skuId, channel: "laklak" });
  if (oSim.outcome !== "applied") throw new Error("seed oSim failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 2200, availability_state = 'in_stock',
           available_qty = 5, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, "https://laklak.example/item/gel-pens", oSim.offerId)
    .run();

  // Custom-scope product (must never leak via public product detail)
  const custom = await createProduct(db, owner, {
    key: nextKey(),
    slug: "private-custom-request",
    titleTj: "Фармоиши махсус",
    titleRu: "Индивидуальный заказ",
    scope: "custom",
    categories: [],
    tags: [],
  });
  if (custom.outcome !== "applied") throw new Error("seed custom failed");

  return {
    productId: main.productId,
    skuA: skuA.skuId,
    skuB: skuB.skuId,
    similarProductId: sim.productId,
  };
}


it("returns an opt-in approved gallery and the lowest actionable price without changing the representative SKU", async () => {
  const ids = await seedProductCatalog();
  const now = new Date();
  const observed = new Date(+now - 600_000).toISOString();
  const expires = new Date(+now + 3600_000).toISOString();
  const flags = { [CATALOG_FLAGS.laklak]: true, [CATALOG_FLAGS.china]: true };
  const env = { ...makeEnv(), RELEASE_FLAGS: JSON.stringify(flags) };
  const draft = await resolveSku(db, owner, { key: nextKey(), productId: ids.productId, attributes: { color: "draft" }, packQty: 1 });
  if (draft.outcome !== "created") throw new Error("draft fixture");
  await createOffer(db, owner, { key: nextKey(), skuId: draft.skuId, channel: "china" });
  await db.batch([
    db.prepare("UPDATE offers SET observed_at=?, expires_at=? WHERE sku_id IN (?, ?)").bind(observed, expires, ids.skuA, ids.skuB),
    db.prepare("UPDATE offers SET price_tjs_minor=600 WHERE sku_id=? AND channel='china'").bind(ids.skuA),
    db.prepare("UPDATE offers SET price_tjs_minor=400 WHERE sku_id=? AND channel='china'").bind(ids.skuB),
    db.prepare("UPDATE offers SET price_tjs_minor=100 WHERE sku_id=? AND channel='china'").bind(draft.skuId),
  ]);
  const photo = (sku: string, digit: string, digest: string, sort: number, status = "APPROVED") => {
    const id = digit.repeat(22);
    return [
      db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
        VALUES (?,'listing_capture','owner','fixture','image/png',100,?,?,?)`).bind(`ev_${id}`, "f".repeat(64), `evidence/${id}`, `image-${id}`),
      db.prepare(`INSERT INTO sku_media (id,sku_id,evidence_id,rights_state,accuracy_state,status,alt_tj,alt_ru,webp_object_key,webp_width,webp_height,webp_byte_size,webp_sha256,sort_order,created_by,created_at,updated_at,last_operation_key)
        VALUES (?,?,?,'VERIFIED_OWNED','APPROVED',?,'Акс','Фото',?,512,512,100,?,?,'fixture',?,?,?)`)
        .bind(`med_${id}`, sku, `ev_${id}`, status, `media/${id}.webp`, digest.repeat(64), sort, observed, observed, `media-${id}`),
    ];
  };
  await db.batch([
    ...photo(ids.skuA, "1", "a", 0),
    ...photo(ids.skuA, "2", "b", 1),
    ...photo(ids.skuB, "3", "c", 0),
    ...photo(ids.skuB, "4", "b", 1), // same approved common photo, distinct media row
    ...photo(draft.skuId, "5", "d", 0),
    ...photo(ids.skuB, "6", "e", 2, "RETIRED"),
  ]);
  const get = async (path: string) => {
    const result = await app.request(path, {}, env);
    expect(result.status).toBe(200);
    return result.json();
  };
  const urls = (...digits: string[]) => digits.map((digit) => `/api/v1/catalog/media/med_${digit.repeat(22)}.webp`);
  const china = publicSearchResponseSchema.parse(await get("/api/v1/catalog/search?mode=china&max_price_tjs=4&view=gallery"));
  expect(china.items).toHaveLength(1);
  expect(china.items[0]).toMatchObject({
    sku_id: ids.skuA, image_url: urls("1")[0], price_tjs_minor: 600, channel: "china",
    lowest_price: { price_tjs_minor: 400, expires_at: expires },
  });
  expect(china.items[0]?.gallery?.map((item) => item.url)).toEqual(urls("1", "2", "3"));
  const lk = publicHomeResponseSchema.parse(await get("/api/v1/catalog/home?view=gallery")).laklak_items.find((card) => card.product_id === ids.productId);
  expect(lk?.price_tjs_minor).toBe(3900);
  expect(lk?.lowest_price).toBeUndefined(); // do not advertise the China floor on a LakLak card
  const legacy = publicHomeResponseSchema.parse(await get("/api/v1/catalog/home")).laklak_items.find((card) => card.product_id === ids.productId);
  expect(legacy?.gallery).toBeUndefined();
  const parent = publicHomeResponseSchema.parse(await get("/api/v1/catalog/home?surface=parent&view=gallery"));
  expect(parent.laklak_items.every((card) => card.gallery === undefined)).toBe(true);
  const details = publicProductDetailResponseSchema.parse(await get("/api/v1/catalog/products/hsk-writing-set?view=gallery"));
  expect(details.default_sku_id).toBe(ids.skuA);
  expect(details.skus.map((sku) => sku.sku_id)).toEqual([ids.skuA, ids.skuB]);
  expect(details.skus[0]?.media[1]?.gallery_id).toBe(details.skus[1]?.media[1]?.gallery_id);
  expect(details.skus[1]?.media.map((item) => item.url)).toEqual(urls("3", "4"));
});

describe("6.4 public C03.1-C04.1 canonical product detail projection", () => {
  it("projects multi-SKU offers, exact LakLak link-out, local_stockout routing, similar items, and blocks custom/draft products", async () => {
    const ids = await seedProductCatalog();
    const flags = { [CATALOG_FLAGS.laklak]: true, [CATALOG_FLAGS.china]: true };

    const detail = await getPublicProductDetail(db, "hsk-writing-set", { flags, now: NOW });
    expect(detail).not.toBeNull();
    if (detail === null) return;

    expect(publicProductDetailResponseSchema.safeParse(detail).success).toBe(true);
    expect(detail.product_id).toBe(ids.productId);
    expect(detail.skus).toHaveLength(2);

    const a = detail.skus.find((s) => s.sku_id === ids.skuA);
    const b = detail.skus.find((s) => s.sku_id === ids.skuB);
    expect(a?.primary).toBe("laklak");
    expect(a?.route_reason).toBeNull();
    expect(a?.offers.find((o) => o.channel === "laklak")?.action).toEqual({
      kind: "link_out",
      url: "https://laklak.example/item/writing-blue",
    });
    expect(a?.offers.find((o) => o.channel === "china")?.price_preliminary).toBe(true);

    expect(b?.primary).toBe("china");
    expect(b?.route_reason).toBe("local_stockout");
    expect(b?.offers.find((o) => o.channel === "laklak")?.action).toBeNull();
    expect(b?.offers.find((o) => o.channel === "laklak")?.price_tjs_minor).toBeNull();
    expect(b?.offers.find((o) => o.channel === "china")?.action).toEqual({ kind: "preorder" });

    expect(detail.similar_items.map((x) => x.product_id)).toEqual([ids.similarProductId]);

    // Custom-scope product must never be returned publicly
    const customDetail = await getPublicProductDetail(db, "private-custom-request", { flags, now: NOW });
    expect(customDetail).toBeNull();
  });

  it("exposes GET /api/v1/catalog/products/:slug publicly with strict validation", async () => {
    await seedProductCatalog();
    const env = makeEnv();

    const ok = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/products/hsk-writing-set"), env);
    expect(ok.status).toBe(200);
    const parsed = publicProductDetailResponseSchema.parse(await ok.json());
    expect(parsed.slug).toBe("hsk-writing-set");

    const missing = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/products/no-such-slug"), env);
    expect(missing.status).toBe(404);

    const custom = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/products/private-custom-request"), env);
    expect(custom.status).toBe(404);

    const invalidSlug = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/products/BAD_SLUG!"), env);
    expect(invalidSlug.status).toBe(400);

    const badMethod = await app.fetch(
      new Request("http://localhost:5173/api/v1/catalog/products/hsk-writing-set", { method: "POST" }),
      env,
    );
    expect(badMethod.status).toBe(405);
  });
});

it("S06.01c keeps possible and packed Shop kits separate from marketplace stock and China supply", async () => {
  const now = Date.now();
  const old = new Date(now - 120_000).toISOString();
  const observed = new Date(now - 60_000).toISOString();
  const fresh = new Date(now + 600_000).toISOString();
  const instant = new Date(now).toISOString();
  const location = "dushanbe_warehouse" as const;
  const sku = async (slug: string) => {
    const product = await createProduct(db, owner, { key: nextKey(), slug, titleTj: slug, titleRu: slug,
      scope: "educational", categories: [slug === "channel-isolation-kit" ? "sets" : "writing"] });
    if (product.outcome !== "applied") throw Error("recipe product fixture not created");
    const result = await resolveSku(db, owner, { key: nextKey(), productId: product.productId, attributes: {}, packQty: 1 });
    if (result.outcome !== "created") throw Error("recipe SKU fixture not created");
    return { productId: product.productId, skuId: result.skuId };
  };
  const [{ skuId: a }, { skuId: b }, { productId, skuId: kit }] = await Promise.all([
    sku("channel-isolation-notebook"), sku("channel-isolation-cards"), sku("channel-isolation-kit"),
  ]);
  const parts = [{ skuId: a, quantity: 2 }, { skuId: b, quantity: 1 }];
  expect(await setBundleComposition(db, owner, { key: nextKey(), bundleSkuId: kit, expectedRevision: 1, components: parts }))
    .toMatchObject({ outcome: "applied", version: 1 });
  const original = await bundleComposition(db, kit, 1);
  expect((await publishProduct(db, owner, { key: nextKey(), productId, expectedRevision: 1 })).outcome).toBe("applied");
  const laklak = await createOffer(db, owner, { key: nextKey(), skuId: kit, channel: "laklak" });
  const china = await createOffer(db, owner, { key: nextKey(), skuId: kit, channel: "china" });
  if (laklak.outcome !== "applied" || china.outcome !== "applied") throw Error("kit offer fixture not created");
  const outlet = "https://laklak.tj/tg/products/900000000012";
  await db.batch([
    db.prepare(`UPDATE offers SET status='PUBLISHED', price_tjs_minor=6900, availability_state='in_stock',
      available_qty=1, observed_at=?, expires_at=?, destination_ref=? WHERE id=?`).bind(old, observed, outlet, laklak.offerId),
    db.prepare(`UPDATE offers SET status='PUBLISHED', price_tjs_minor=6400, availability_state='unknown',
      eta_min_days=14, eta_max_days=20, observed_at=?, expires_at=? WHERE id=?`).bind(observed, fresh, china.offerId),
  ]);
  const fixtureFlags = { [CATALOG_FLAGS.laklak]: true };
  const env = { ...makeEnv(), RELEASE_FLAGS: JSON.stringify(fixtureFlags) };
  const read = async () => {
    const response = await app.request("/api/v1/catalog/products/channel-isolation-kit", {}, env);
    expect(response.status).toBe(200);
    return publicProductDetailResponseSchema.parse(await response.json()).skus[0];
  };
  const verifyUnconfirmedChannels = async () => {
    expect(await read()).toMatchObject({ sku_id: kit, primary: null,
      offers: [{ channel: "laklak", availability: "unknown", action: null, available_qty: null }] });
    // A local projection can test the gated channel independently, but the
    // mounted release still has China off. Even with a price and ETA, no
    // source confirmation means no supplier action.
    const internal = await getPublicProductDetail(db, "channel-isolation-kit", {
      now: new Date(now), flags: { ...fixtureFlags, [CATALOG_FLAGS.china]: true },
    });
    expect(internal?.skus[0]?.offers.map(offer => offer.channel)).toEqual(["laklak"]);
  };
  for (const [skuId, qty, unitCostMinor] of [[a, 10, 1500], [b, 3, 2500]] as const) {
    expect((await postStockLot(db, owner, { key: nextKey(), sku: skuId, location, ownershipKind: "shop_owned",
      custodyState: "sellable", titleVerified: true, qty, unitCostMinor, intakeAt: observed,
      evidenceRef: "kit-channel-fixture-" + skuId })).outcome).toBe("applied");
  }
  const recipe = { kitSku: kit, componentVersion: 1, components: parts.map(p => ({ sku: p.skuId, qtyPerKit: p.quantity })) };
  expect(await computePotentialKits(db, recipe, instant, location)).toMatchObject({
    potentialAssemblyKits: 3, isPhysicalStock: false, sellableAsMarketplaceKit: false,
  });
  expect((await getStockPositionForA024(db, kit)).sellableQty).toBe(0);
  await verifyUnconfirmedChannels();
  const packed = await packPhysicalKits(db, owner, { ...recipe, key: nextKey(), packKey: "kit-channel-fixture-packing",
    kitQty: 2, location, occurredAt: instant });
  expect(packed).toMatchObject({ outcome: "applied", provenance: {
    componentVersion: 1, totalComponentCostMinor: 11000, kitUnitCostMinor: 5500, laklakStockMutated: false,
  } });
  expect((await getStockPositionForA024(db, kit)).sellableQty).toBe(2);
  await verifyUnconfirmedChannels();
  expect(await setBundleComposition(db, owner, { key: nextKey(), bundleSkuId: kit, expectedRevision: 2,
    components: [{ skuId: a, quantity: 1 }, { skuId: b, quantity: 1 }] })).toMatchObject({ outcome: "applied", version: 2 });
  expect(await bundleComposition(db, kit, 1)).toEqual(original);
  expect((await getStockPositionForA024(db, kit)).lots).toMatchObject([{ unit_cost_minor: 5500 }]);

  await db.prepare("UPDATE offers SET observed_at=?, expires_at=? WHERE id=?").bind(observed, fresh, laklak.offerId).run();
  expect(await read()).toMatchObject({ sku_id: kit, primary: "laklak",
    offers: [{ channel: "laklak", availability: "in_stock", available_qty: 1, action: { kind: "link_out", url: outlet } }] });
  expect((await getStockPositionForA024(db, kit)).sellableQty).toBe(2);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM orders").first("n")).toBe(0);
});

it("S12.04b serves only owner-reviewed fresh in-stock complementary products on GET /api/v1/catalog/products/:slug/complementary", async () => {
  const { productId: mainId } = await seedProductCatalog();
  const workbook = await createProduct(db, owner, {
    key: nextKey(),
    slug: "hsk1-workbook",
    titleTj: "Дафтари машқи HSK 1",
    titleRu: "Рабочая тетрадь HSK 1",
    scope: "educational",
    categories: ["books"],
  });
  if (workbook.outcome !== "applied") throw new Error("seed workbook failed");
  const wbSku = await resolveSku(db, owner, {
    key: nextKey(),
    productId: workbook.productId,
    attributes: {},
    packQty: 1,
  });
  if (wbSku.outcome !== "created") throw new Error("seed wbSku failed");
  await publishProduct(db, owner, { key: nextKey(), productId: workbook.productId, expectedRevision: 1 });
  const wbOffer = await createOffer(db, owner, { key: nextKey(), skuId: wbSku.skuId, channel: "laklak" });
  if (wbOffer.outcome !== "applied") throw new Error("seed wbOffer failed");
  const futureExp = new Date(Date.now() + 86_400_000).toISOString();
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 4500, availability_state = 'in_stock',
           available_qty = 4, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(nowIso, futureExp, "https://laklak.tj/tg/products/50001", wbOffer.offerId)
    .run();

  const env = { ...makeEnv(), RELEASE_FLAGS: JSON.stringify({ [CATALOG_FLAGS.laklak]: true }) };

  // Unlinked product -> NO_SHOW
  const emptyRes = await app.request("/api/v1/catalog/products/hsk-writing-set/complementary", {}, env);
  expect(emptyRes.status).toBe(200);
  expect(await emptyRes.json()).toEqual({ status: "NO_SHOW", items: [] });

  // Unreviewed link alone -> still NO_SHOW
  await db
    .prepare(
      `INSERT INTO complementary_product_links
         (id, source_product_id, complementary_product_id, relation_kind, active, created_by, created_at, updated_at, revision, last_operation_key)
       VALUES ('cpl_comp_test_00000001', ?, ?, 'workbook_pair', 1, 'owner:akbarshoh', ?, ?, 1, 'op_cpl_0000001')`,
    )
    .bind(mainId, workbook.productId, nowIso, nowIso)
    .run();
  const unreviewedRes = await app.request("/api/v1/catalog/products/hsk-writing-set/complementary", {}, env);
  expect(await unreviewedRes.json()).toEqual({ status: "NO_SHOW", items: [] });

  // Owner-reviewed with valid supplier_document -> SHOW with fresh public card
  await db
    .prepare(
      `INSERT INTO evidence_objects
         (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key)
       VALUES ('ev_comp_doc_00000000000001', 'supplier_document', 'owner', 'akbarshoh', 'application/pdf', 120, ?, 'evidence/comp-1.pdf', 'op_ev_comp_00001')`,
    )
    .bind("b".repeat(64))
    .run();
  await db
    .prepare(
      `INSERT INTO owner_reviewed_complementary_links
         (id, link_id, link_revision, relation_kind, evidence_ref, reviewed_by)
       VALUES ('orcl_comp_test_000001', 'cpl_comp_test_00000001', 1, 'workbook_pair', 'ev_comp_doc_00000000000001', 'akbarshoh')`,
    )
    .run();

  const showRes = await app.request("/api/v1/catalog/products/hsk-writing-set/complementary", {}, env);
  expect(showRes.status).toBe(200);
  const showBody = (await showRes.json()) as { status: string; items: Array<{ product_id: string; slug: string }> };
  expect(showBody.status).toBe("SHOW");
  expect(showBody.items).toHaveLength(1);
  expect(showBody.items[0]).toMatchObject({ product_id: workbook.productId, slug: "hsk1-workbook" });

  // Out-of-stock offer excluded -> NO_SHOW
  await db.prepare("UPDATE offers SET availability_state = 'out_of_stock', available_qty = 0 WHERE id = ?").bind(wbOffer.offerId).run();
  const oosRes = await app.request("/api/v1/catalog/products/hsk-writing-set/complementary", {}, env);
  expect(await oosRes.json()).toEqual({ status: "NO_SHOW", items: [] });
});

describe("Kantent public publication feed", () => {
  it("paginates a burst of product publications without omissions", async () => {
    const ids = await seedProductCatalog();
    // Catalog status transitions, not offer or title edits, cause events.
    for (let i = 0; i < 22; i++) {
      await db.prepare("UPDATE products SET status = 'UNPUBLISHED', revision = revision + 1 WHERE id = ?").bind(ids.productId).run();
      await db.prepare("UPDATE products SET status = 'PUBLISHED', revision = revision + 1 WHERE id = ?").bind(ids.productId).run();
    }
    const a = await app.request("/api/v1/catalog/publication-feed?after=0", {}, makeEnv());
    const first = await a.json() as { products: Array<{ seq: number }>; cursor: number; more: boolean };
    expect(first.products).toHaveLength(20);
    expect(first.more).toBe(true);
    const b = await app.request(`/api/v1/catalog/publication-feed?after=${first.cursor}`, {}, makeEnv());
    const second = await b.json() as { products: Array<{ seq: number }>; cursor: number; more: boolean };
    expect(second.products).toHaveLength(4);
    expect(second.more).toBe(false);
    const all = [...first.products, ...second.products].map(x => x.seq);
    expect(new Set(all).size).toBe(24);
    expect(all).toEqual([...all].sort((x, y) => x - y));
  });
  it("records each publish transition, excludes private drafts, and resumes without duplicates", async () => {
    const ids = await seedProductCatalog();
    const read = async (after: number) => {
      const res = await app.request(`/api/v1/catalog/publication-feed?after=${after}`, {}, makeEnv());
      expect(res.status).toBe(200);
      return await res.json() as { version: number; products: Array<{ seq: number; product_id: string; slug: string }>; cursor: number; more: boolean };
    };
    const first = await read(0);
    expect(first.version).toBe(1);
    expect(first.products.map(p => p.product_id).sort()).toEqual([ids.productId, ids.similarProductId].sort());
    expect(first.more).toBe(false);
    expect((await read(first.cursor)).products).toEqual([]);
    await db.prepare("UPDATE products SET title_ru = ?, revision = revision + 1 WHERE id = ?").bind("Новое название", ids.productId).run();
    expect((await read(first.cursor)).products).toEqual([]);
    await db.prepare("UPDATE products SET status = 'UNPUBLISHED', revision = revision + 1 WHERE id = ?").bind(ids.productId).run();
    expect((await read(0)).products.some(p => p.product_id === ids.productId)).toBe(false);
    await db.prepare("UPDATE products SET status = 'PUBLISHED', revision = revision + 1 WHERE id = ?").bind(ids.productId).run();
    expect((await read(first.cursor)).products.map(p => p.product_id)).toEqual([ids.productId]);
    expect((await app.request("/api/v1/catalog/publication-feed?after=-1", {}, makeEnv())).status).toBe(400);
  });
});

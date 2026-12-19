// Step 6.4: Public C03.1-C04.1 canonical product detail projection and route tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { publicProductDetailResponseSchema } from "@hsk-ai-shop/shared";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, publishProduct, resolveSku } from "../src/catalog";
import { getPublicProductDetail } from "../src/catalog/list";
import { CATALOG_FLAGS } from "../src/catalog/offers";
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

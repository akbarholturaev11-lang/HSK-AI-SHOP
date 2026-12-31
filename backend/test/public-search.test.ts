// Step 6.3: Public C02.1-C02.3 catalog search, filter, sort, and verified no-match tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { publicSearchResponseSchema } from "@hsk-ai-shop/shared";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, publishProduct, resolveSku } from "../src/catalog";
import { searchPublicCatalog } from "../src/catalog/list";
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
const nextKey = () => `pub-search-test-${String(++seq).padStart(6, "0")}`;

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

async function seedSearchCatalog() {
  // 1. LakLak writing notebook (39 TJS)
  const p1 = await createProduct(db, owner, {
    key: nextKey(),
    slug: "writing-notebook",
    titleTj: "Дафтари машқи хат",
    titleRu: "Прописи для иероглифов",
    scope: "educational",
    categories: ["writing"],
    tags: ["#hsk1", "дафтар"],
  });
  if (p1.outcome !== "applied") throw new Error("seed p1 failed");
  const s1 = await resolveSku(db, owner, { key: nextKey(), productId: p1.productId, attributes: {}, packQty: 1 });
  if (s1.outcome !== "created") throw new Error("seed s1 failed");
  await publishProduct(db, owner, { key: nextKey(), productId: p1.productId, expectedRevision: 1 });
  const o1 = await createOffer(db, owner, { key: nextKey(), skuId: s1.skuId, channel: "laklak" });
  if (o1.outcome !== "applied") throw new Error("seed o1 failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 3900, availability_state = 'in_stock',
           available_qty = 8, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, "https://laklak.example/item/1", o1.offerId)
    .run();

  // 2. LakLak gel pens (22 TJS)
  const p2 = await createProduct(db, owner, {
    key: nextKey(),
    slug: "gel-pens",
    titleTj: "Ручкаҳои гелӣ",
    titleRu: "Гелевые ручки",
    scope: "educational",
    categories: ["writing"],
    tags: ["ручка", "хат"],
  });
  if (p2.outcome !== "applied") throw new Error("seed p2 failed");
  const s2 = await resolveSku(db, owner, { key: nextKey(), productId: p2.productId, attributes: {}, packQty: 4 });
  if (s2.outcome !== "created") throw new Error("seed s2 failed");
  await publishProduct(db, owner, { key: nextKey(), productId: p2.productId, expectedRevision: 1 });
  const o2 = await createOffer(db, owner, { key: nextKey(), skuId: s2.skuId, channel: "laklak" });
  if (o2.outcome !== "applied") throw new Error("seed o2 failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 2200, availability_state = 'in_stock',
           available_qty = 5, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, "https://laklak.example/item/2", o2.offerId)
    .run();

  // 3. China preorder flashcards (29 TJS)
  const p3 = await createProduct(db, owner, {
    key: nextKey(),
    slug: "vocab-cards-50",
    titleTj: "Кортҳои луғат · 50 дона",
    titleRu: "Словарные карточки · 50 шт.",
    scope: "educational",
    categories: ["memorization"],
    tags: ["hsk1", "карточки"],
  });
  if (p3.outcome !== "applied") throw new Error("seed p3 failed");
  const s3 = await resolveSku(db, owner, { key: nextKey(), productId: p3.productId, attributes: {}, packQty: 50 });
  if (s3.outcome !== "created") throw new Error("seed s3 failed");
  await publishProduct(db, owner, { key: nextKey(), productId: p3.productId, expectedRevision: 1 });
  const o3 = await createOffer(db, owner, { key: nextKey(), skuId: s3.skuId, channel: "china" });
  if (o3.outcome !== "applied") throw new Error("seed o3 failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 2900, availability_state = 'in_stock',
           available_qty = 20, observed_at = ?, expires_at = ?, eta_min_days = 25, eta_max_days = 35
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, o3.offerId)
    .run();

  return { p1: p1.productId, p2: p2.productId, p3: p3.productId };
}

describe("6.3 public C02 search, filters, sort, and verified no-match", () => {
  it("supports LakLak default & China mode, price/category/availability filters, price sort, and distinguishes filter_empty vs no_match", async () => {
    const ids = await seedSearchCatalog();
    const flags = { [CATALOG_FLAGS.laklak]: true, [CATALOG_FLAGS.china]: true };

    // LakLak default mode + price_asc sort
    const laklakAsc = await searchPublicCatalog(db, {
      flags,
      mode: "laklak",
      query: "хат",
      sort: "price_asc",
      now: NOW,
    });
    expect(publicSearchResponseSchema.safeParse(laklakAsc).success).toBe(true);
    expect(laklakAsc.outcome).toBe("results");
    expect(laklakAsc.items.map((x) => x.product_id)).toEqual([ids.p2, ids.p1]);

    // China mode searches verified China catalog preserving query
    const chinaMode = await searchPublicCatalog(db, {
      flags,
      mode: "china",
      query: "карточки",
      now: NOW,
    });
    expect(chinaMode.outcome).toBe("results");
    expect(chinaMode.items.map((x) => x.product_id)).toEqual([ids.p3]);
    expect(chinaMode.items[0]?.price_preliminary).toBe(true);

    // Filter-empty (query matches, but minPriceTjs excludes it) -> outcome === "filter_empty", NOT "no_match"
    const filterEmpty = await searchPublicCatalog(db, {
      flags,
      mode: "laklak",
      query: "дафтар",
      minPriceTjs: 200,
      now: NOW,
    });
    expect(filterEmpty.outcome).toBe("filter_empty");
    expect(filterEmpty.has_active_filters).toBe(true);
    expect(filterEmpty.items).toEqual([]);

    // Genuine no-match -> outcome === "no_match" with similar eligible items beneath
    const noMatch = await searchPublicCatalog(db, {
      flags,
      mode: "laklak",
      query: "планшет барои хат",
      now: NOW,
    });
    expect(noMatch.outcome).toBe("no_match");
    expect(noMatch.items).toEqual([]);
    expect(noMatch.similar_items.length).toBeGreaterThan(0);
  });

  it("opens under China what only China has, until the buyer picks a source", async () => {
    const ids = await seedSearchCatalog();
    const flags = { [CATALOG_FLAGS.laklak]: true, [CATALOG_FLAGS.china]: true };
    const search = (query: string, more: Partial<Parameters<typeof searchPublicCatalog>[1]> = {}) =>
      searchPublicCatalog(db, { flags, query, now: NOW, ...more });

    // Both shop languages, and part of a word.
    for (const query of ["карточки", "Кортҳои луғат", "корт"]) {
      const found = await search(query);
      expect(found).toMatchObject({ mode: "china", outcome: "results", total_count: 1 });
      expect(found.items.map((x) => x.product_id)).toEqual([ids.p3]);
    }
    // LakLak stays first where it has the goods, and keeps the answer when neither has them.
    expect(await search("хат")).toMatchObject({ mode: "laklak", outcome: "results" });
    expect(await search("планшет барои хат")).toMatchObject({ mode: "laklak", outcome: "no_match" });
    expect(await search("дафтар", { minPriceTjs: 200 })).toMatchObject({ mode: "laklak", outcome: "filter_empty" });
    // China closed: nothing of it shows.
    expect(await search("карточки", { flags: { [CATALOG_FLAGS.laklak]: true } })).toMatchObject({ mode: "laklak", outcome: "no_match" });

    // LakLak picked by the buyer: the same goods stand first among the similar ones.
    const picked = await search("карточки", { mode: "laklak" });
    expect(picked).toMatchObject({ mode: "laklak", outcome: "no_match", items: [] });
    expect(picked.similar_items[0]).toMatchObject({ product_id: ids.p3, channel: "china" });
  });

  it("exposes GET /api/v1/catalog/search publicly and validates parameters", async () => {
    const env = makeEnv();
    const ok = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/search?q=hsk&mode=china"), env);
    expect(ok.status).toBe(200);
    const body = publicSearchResponseSchema.parse(await ok.json());
    expect(body.mode).toBe("china");
    expect(body.query).toBe("hsk");

    const badRange = await app.fetch(
      new Request("http://localhost:5173/api/v1/catalog/search?min_price_tjs=100&max_price_tjs=50"),
      env,
    );
    expect(badRange.status).toBe(400);

    const badMethod = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/search", { method: "POST" }), env);
    expect(badMethod.status).toBe(405);
  });
});

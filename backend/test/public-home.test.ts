// Step 6.2: Public C01.1 Home catalog projection & HTTP route tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { publicHomeResponseSchema } from "@hsk-ai-shop/shared";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, publishProduct, resolveSku } from "../src/catalog";
import { listHomeCatalog } from "../src/catalog/list";
import { CATALOG_FLAGS } from "../src/catalog/offers";
import type { Env } from "../src/env";
import { app } from "../src/index";
import { applyMigrations, localD1, seedOperators } from "./helpers";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const FRESH_OBS = "2026-12-18T10:00:00.000Z";
const FRESH_EXP = "2026-12-19T10:00:00.000Z";
const STALE_OBS = "2026-12-15T10:00:00.000Z";
const STALE_EXP = "2026-12-16T10:00:00.000Z";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let seq = 0;
const nextKey = () => `pub-home-test-${String(++seq).padStart(6, "0")}`;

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

async function seedCatalog() {
  // 1. Verified fresh LakLak product (writing)
  const pLaklak = await createProduct(db, owner, {
    key: nextKey(),
    slug: "hsk-writing-pad",
    titleTj: "Дафтари машқи хат",
    titleRu: "Прописи для иероглифов",
    scope: "educational",
    categories: ["writing"],
  });
  if (pLaklak.outcome !== "applied") throw new Error("seed laklak product failed");
  const sLaklak = await resolveSku(db, owner, {
    key: nextKey(),
    productId: pLaklak.productId,
    attributes: {},
    packQty: 1,
  });
  if (sLaklak.outcome !== "created") throw new Error("seed laklak sku failed");
  await publishProduct(db, owner, { key: nextKey(), productId: pLaklak.productId, expectedRevision: 1 });
  const oLaklak = await createOffer(db, owner, { key: nextKey(), skuId: sLaklak.skuId, channel: "laklak" });
  if (oLaklak.outcome !== "applied") throw new Error("seed laklak offer failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 3900, availability_state = 'in_stock',
           available_qty = 8, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, "https://laklak.example/item/writing-pad", oLaklak.offerId)
    .run();

  // 2. Stale LakLak product (writing) — must show unknown & action: null, disabling CTA only
  const pStale = await createProduct(db, owner, {
    key: nextKey(),
    slug: "gel-pens-4",
    titleTj: "Ручкаҳои гелӣ · 4 дона",
    titleRu: "Гелевые ручки · 4 шт.",
    scope: "educational",
    categories: ["writing"],
  });
  if (pStale.outcome !== "applied") throw new Error("seed stale product failed");
  const sStale = await resolveSku(db, owner, {
    key: nextKey(),
    productId: pStale.productId,
    attributes: {},
    packQty: 4,
  });
  if (sStale.outcome !== "created") throw new Error("seed stale sku failed");
  await publishProduct(db, owner, { key: nextKey(), productId: pStale.productId, expectedRevision: 1 });
  const oStale = await createOffer(db, owner, { key: nextKey(), skuId: sStale.skuId, channel: "laklak" });
  if (oStale.outcome !== "applied") throw new Error("seed stale offer failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 2500, availability_state = 'in_stock',
           available_qty = 3, observed_at = ?, expires_at = ?, destination_ref = ?
       WHERE id = ?`,
    )
    .bind(STALE_OBS, STALE_EXP, "https://laklak.example/item/gel-pens", oStale.offerId)
    .run();

  // 3. Eligible China preorder product (memorization)
  const pChina = await createProduct(db, owner, {
    key: nextKey(),
    slug: "vocab-cards-50",
    titleTj: "Кортҳои луғат · 50 дона",
    titleRu: "Словарные карточки · 50 шт.",
    scope: "educational",
    categories: ["memorization"],
  });
  if (pChina.outcome !== "applied") throw new Error("seed china product failed");
  const sChina = await resolveSku(db, owner, {
    key: nextKey(),
    productId: pChina.productId,
    attributes: {},
    packQty: 50,
  });
  if (sChina.outcome !== "created") throw new Error("seed china sku failed");
  await publishProduct(db, owner, { key: nextKey(), productId: pChina.productId, expectedRevision: 1 });
  const oChina = await createOffer(db, owner, { key: nextKey(), skuId: sChina.skuId, channel: "china" });
  if (oChina.outcome !== "applied") throw new Error("seed china offer failed");
  await db
    .prepare(
      `UPDATE offers
       SET status = 'PUBLISHED', price_tjs_minor = 2900, availability_state = 'in_stock',
           available_qty = 20, observed_at = ?, expires_at = ?, eta_min_days = 25, eta_max_days = 35
       WHERE id = ?`,
    )
    .bind(FRESH_OBS, FRESH_EXP, oChina.offerId)
    .run();

  // 4. Custom-scope item — must NEVER appear publicly
  await createProduct(db, owner, {
    key: nextKey(),
    slug: "custom-tablet-req",
    titleTj: "Планшет барои хат",
    titleRu: "Планшет для письма",
    scope: "custom",
    categories: [],
  });

  return { pLaklak: pLaklak.productId, pStale: pStale.productId, pChina: pChina.productId };
}

describe("6.2 public C01.1 Home catalog projection and route", () => {
  it("lists verified LakLak first, marks stale LakLak non-actionable, places China in recommendations with no duplicates, and filters by category", async () => {
    const ids = await seedCatalog();
    const flags = { [CATALOG_FLAGS.laklak]: true, [CATALOG_FLAGS.china]: true };

    const home = await listHomeCatalog(db, { flags, now: NOW });
    expect(publicHomeResponseSchema.safeParse(home).success).toBe(true);
    expect(home.market).toEqual({ currency: "TJS", delivery_country: "TJ", public_browse: true });
    expect(home.categories.map((c) => c.slug)).toEqual(["writing", "memorization", "books", "sets"]);
    expect(home.has_verified_laklak_stock).toBe(true);

    // Fresh LakLak first, stale LakLak second (with action: null & unknown availability)
    expect(home.laklak_items.map((x) => x.product_id)).toEqual([ids.pLaklak, ids.pStale]);
    expect(home.laklak_items[0]?.action).toEqual({ kind: "link_out", url: "https://laklak.example/item/writing-pad" });
    expect(home.laklak_items[0]?.price_tjs_minor).toBe(3900);
    expect(home.laklak_items[0]?.price_preliminary).toBe(false);

    expect(home.laklak_items[1]?.availability).toBe("unknown");
    expect(home.laklak_items[1]?.fresh).toBe(false);
    expect(home.laklak_items[1]?.action).toBeNull();
    expect(home.laklak_items[1]?.price_tjs_minor).toBeNull();
    expect(home.laklak_items[1]?.observed_at).toBe(STALE_OBS);

    // Eligible China preorder appears in recommendations with preliminary TJS price and ETA
    expect(home.recommendations.map((x) => x.product_id)).toEqual([ids.pChina]);
    expect(home.recommendations[0]?.price_preliminary).toBe(true);
    expect(home.recommendations[0]?.price_tjs_minor).toBe(2900);
    expect(home.recommendations[0]?.eta_min_days).toBe(25);
    expect(home.recommendations[0]?.action).toEqual({ kind: "preorder" });

    // Zero duplicate products across sections and zero custom-scope leaks
    const allSlugs = [...home.laklak_items, ...home.recommendations].map((x) => x.slug);
    expect(new Set(allSlugs).size).toBe(allSlugs.length);
    expect(allSlugs).not.toContain("custom-tablet-req");

    // Category filter
    const memOnly = await listHomeCatalog(db, { flags, category: "memorization", now: NOW });
    expect(memOnly.active_category).toBe("memorization");
    expect(memOnly.laklak_items).toEqual([]);
    expect(memOnly.recommendations.map((x) => x.product_id)).toEqual([ids.pChina]);
  });

  it("allows unauthenticated worldwide visitors (e.g. foreign IP header) on GET /api/v1/catalog/home and rejects invalid category or POST", async () => {
    const env = makeEnv();
    const res = await app.fetch(
      new Request("http://localhost:5173/api/v1/catalog/home", {
        headers: { "CF-IPCountry": "US" },
      }),
      env,
    );
    expect(res.status).toBe(200);
    const body = publicHomeResponseSchema.parse(await res.json());
    expect(body.market).toEqual({ currency: "TJS", delivery_country: "TJ", public_browse: true });
    expect(body.categories.length).toBe(4);

    const badCat = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/home?category=BAD!!"), env);
    expect(badCat.status).toBe(400);

    const postRes = await app.fetch(new Request("http://localhost:5173/api/v1/catalog/home", { method: "POST" }), env);
    expect(postRes.status).toBe(405);
  });
});

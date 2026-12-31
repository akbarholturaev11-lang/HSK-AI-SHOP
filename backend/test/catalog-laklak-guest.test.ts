import { describe, expect, it } from "vitest";
import { publicHomeResponseSchema, publicProductDetailResponseSchema, publicSearchResponseSchema } from "@hsk-ai-shop/shared";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { isDirectLaklakProductUrl } from "../src/catalog/offers";
import { BindingError, SHOP_PRODUCTION_ORIGIN, validateEnv } from "../src/env";
import { app } from "../src/index";
import { applyMigrations, localStack, testEnvBindings } from "./helpers";

const ON = '{"catalog.laklak":true}';
const CANONICAL = "https://laklak.tj/tg/products/900000000001";
const WRONG_HOST = "https://catalog-fixture.invalid/tg/products/900000000002";
const WRONG_PATH = "https://laklak.tj/tg/category/900000000003";
const id = (kind: "prd" | "sku" | "ofr", key: string) => `${kind}_${key.padStart(22, "a")}`;

describe("guest LakLak-only release seam", () => {
  it("accepts only the exact official marketplace product URL shape", () => {
    for (const lang of ["tg", "ru", "en"]) {
      expect(isDirectLaklakProductUrl(`https://laklak.tj/${lang}/products/900000000001`)).toBe(true);
    }
    for (const unsafe of [
      null, "", WRONG_HOST, WRONG_PATH,
      "http://laklak.tj/tg/products/900000000001",
      "https://www.laklak.tj/tg/products/900000000001",
      "https://laklak.tj.catalog-fixture.invalid/tg/products/900000000001",
      "https://sample@laklak.tj/tg/products/900000000001",
      "https://laklak.tj:443/tg/products/900000000001",
      "https://laklak.tj/tg/products/0",
      "https://laklak.tj/products/900000000001",
      "https://laklak.tj/tg/product/900000000001",
      "https://laklak.tj/tg/products/%39",
      "https://laklak.tj/tg/route/../products/900000000001",
      CANONICAL + "?ref=fixture", CANONICAL + "#fixture", CANONICAL + "/", CANONICAL + "\n",
    ]) expect(isDirectLaklakProductUrl(unsafe)).toBe(false);
  });

  it("only opens verified external links via public Shop GETs and preserves a cold Shop deep link", async () => {
    const { mf, db, media } = await localStack();
    try {
      await applyMigrations(db);
      const now = Date.now();
      const observed = new Date(now - 5 * 60_000).toISOString();
      const fresh = new Date(now + 5 * 60_000).toISOString();
      const stale = new Date(now - 60_000).toISOString();
      for (const [key, url, expiry] of [
        ["direct", CANONICAL, fresh],
        ["wrong-host", WRONG_HOST, fresh],
        ["wrong-path", WRONG_PATH, fresh],
        ["stale", "https://laklak.tj/tg/products/900000000004", stale],
      ] as const) {
        const product = id("prd", key);
        const sku = id("sku", key);
        await db.batch([
          db.prepare(`INSERT INTO products (id,slug,title_tj,title_ru,scope,category_ids,status,created_by,created_at,updated_at,last_operation_key)
            VALUES (?,?,?,?,'educational','["cat_writing"]','PUBLISHED','fixture',?,?,?)`)
            .bind(product, `test-${key}`, `Fixture ${key}`, `Товар ${key}`, observed, observed, `op_p_${key}`),
          db.prepare("INSERT INTO product_categories (product_id,category_id) VALUES (?,'cat_writing')").bind(product),
          db.prepare(`INSERT INTO skus (id,product_id,variant_key,pack_qty,status,created_by,created_at,updated_at,last_operation_key)
            VALUES (?,?,'pack=1',1,'ACTIVE','fixture',?,?,?)`).bind(sku, product, observed, observed, `op_s_${key}`),
          db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,destination_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
            VALUES (?,?,'laklak','PUBLISHED',3900,'in_stock',2,?,?,?,'fixture',?,?,?)`)
            .bind(id("ofr", `l-${key}`), sku, url, observed, expiry, observed, observed, `op_l_${key}`),
          db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,eta_min_days,eta_max_days,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
            VALUES (?,?,'china','PUBLISHED',4500,'in_stock',2,7,12,?,?,'fixture',?,?,?)`)
            .bind(id("ofr", `c-${key}`), sku, observed, fresh, observed, observed, `op_c_${key}`),
        ]);
      }
      const { token } = await issueCredential(db, { kind: "customer", ref: "cus_fixture", ttlSeconds: 900 });
      await db.batch([
        db.prepare("INSERT INTO customers (id,status,created_at,updated_at) VALUES ('cus_fixture','active',?,?)").bind(observed, observed),
        db.prepare("INSERT INTO customer_favorites (id,customer_id,product_id,created_at) VALUES ('fav_fixture_direct','cus_fixture',?,?)").bind(id("prd", "direct"), observed),
      ]);

      const config = testEnvBindings({
        SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN, SHOP_DB: db, SHOP_MEDIA: media,
        ASSETS: { fetch: () => new Response('<html><head></head><body><div id="root"></div><script type="module" src="/assets/fixture.js"></script></body></html>') },
      });
      expect(validateEnv(config)).toMatchObject({ guestShopLaklak: false, releaseFlags: {}, bridge: null });
      expect(validateEnv({ ...config, RELEASE_FLAGS: ON })).toMatchObject({ guestShopLaklak: true, releaseFlags: {}, bridge: null });
      expect(validateEnv(testEnvBindings({ RELEASE_FLAGS: ON }))).toMatchObject({
        guestShopLaklak: false, releaseFlags: { "catalog.laklak": true },
      });
      // Goods from China open with their own switch, still outside the ambient flags.
      const BOTH = '{"catalog.laklak":true,"catalog.china":true}';
      expect(validateEnv({ ...config, RELEASE_FLAGS: BOTH })).toMatchObject({ guestShopLaklak: true, guestShopChina: true, releaseFlags: {} });
      expect(() => validateEnv(testEnvBindings({ RELEASE_FLAGS: ON, SHOP_ENV: "local" }))).toThrow(BindingError);
      expect(() => validateEnv(testEnvBindings({ RELEASE_FLAGS: ON, SHOP_ORIGIN: "https://shop.fixture.invalid" }))).toThrow(BindingError);
      for (const flags of [
        '{"catalog.laklak":true,"parent.china":true}',
        '{"catalog.laklak":true,"customer_sign_in":true}',
        '{"catalog.laklak":true,"checkout":true}',
        '{"catalog.laklak":"true"}',
      ]) expect(() => validateEnv({ ...config, RELEASE_FLAGS: flags })).toThrow(BindingError);

      const get = (path: string, flags = ON, headers?: HeadersInit) =>
        app.request(`${SHOP_PRODUCTION_ORIGIN}${path}`, headers === undefined ? {} : { headers }, { ...config, RELEASE_FLAGS: flags });
      const api = "/api/v1/catalog";
      const open = await get(`${api}/home`);
      expect(open.status).toBe(200);
      const home = publicHomeResponseSchema.parse(await open.json());
      expect(home.laklak_items.filter((item) => item.action !== null).map((item) => item.action))
        .toEqual([{ kind: "link_out", url: CANONICAL }]);
      expect(home.recommendations).toEqual([]);
      expect(home.has_verified_laklak_stock).toBe(true);
      const both = publicHomeResponseSchema.parse(await (await get(`${api}/home`, BOTH)).json());
      const fromChina = both.recommendations.filter((item) => item.channel === "china");
      expect(fromChina.length).toBeGreaterThan(0);
      for (const item of fromChina) expect(item).toMatchObject({ price_tjs_minor: 4500, price_preliminary: true, action: { kind: "preorder" } });
      // Search engines and the learning app still get no price from China.
      expect(await (await get("/p/test-wrong-host", BOTH)).text()).not.toContain("product:price:amount");
      expect(JSON.stringify(await (await get(`${api}/home?surface=parent`, BOTH)).json())).not.toContain('"china"');
      const unverified = {
        action: null, availability: "unknown", fresh: false, price_tjs_minor: null, available_qty: null,
      };
      const rejected = { ...unverified, observed_at: null, stale_after: null };
      for (const slug of ["test-wrong-host", "test-wrong-path"]) {
        expect(home.laklak_items.find((item) => item.slug === slug)).toMatchObject(rejected);
      }
      expect(publicHomeResponseSchema.parse(await (await get(`${api}/home`, "{}")).json()).laklak_items).toEqual([]);
      expect(publicHomeResponseSchema.parse(await (await get(`${api}/home?surface=parent`)).json()).laklak_items).toEqual([]);

      const detail = async (key: string, query = "") => publicProductDetailResponseSchema.parse(
        await (await get(`${api}/products/test-${key}${query}`)).json(),
      );
      expect((await detail("direct")).skus[0]?.offers).toMatchObject([{
        channel: "laklak", availability: "in_stock", fresh: true, price_tjs_minor: 3900, available_qty: 2,
        action: { kind: "link_out", url: CANONICAL },
      }]);
      expect((await detail("direct", "?surface=parent")).skus[0]?.offers).toEqual([]);
      for (const key of ["wrong-host", "wrong-path"]) {
        expect((await detail(key)).skus[0]?.offers).toMatchObject([{ channel: "laklak", ...rejected }]);
      }
      expect((await detail("stale")).skus[0]?.offers).toMatchObject([{ channel: "laklak", ...unverified }]);

      const search = async (query: string, flags = ON) => publicSearchResponseSchema.parse(
        await (await get(`${api}/search${query}`, flags)).json(),
      );
      const searchItems = (await search("?q=fixture")).items;
      expect(searchItems.filter((item) => item.action !== null).map((item) => item.action))
        .toEqual([{ kind: "link_out", url: CANONICAL }]);
      for (const slug of ["test-wrong-host", "test-wrong-path"]) {
        expect(searchItems.find((item) => item.slug === slug)).toMatchObject(rejected);
      }
      expect((await search("?q=fixture&surface=parent")).items).toEqual([]);
      const china = await search("?q=fixture&mode=china");
      expect(china.items).toEqual([]);
      expect(china.similar_items.map((item) => item.channel)).not.toContain("china");
      // With China open, a guest's search finds its goods too, and the learning app still gets none.
      const openChina = await search("?q=fixture&mode=china", BOTH);
      expect(openChina).toMatchObject({ mode: "china", outcome: "results", total_count: 4 });
      for (const item of openChina.items) expect(item).toMatchObject({ channel: "china", price_tjs_minor: 4500, action: { kind: "preorder" } });
      expect(await search("?q=fixture", BOTH)).toMatchObject({ mode: "laklak", outcome: "results" });
      expect(await search("?q=stale", BOTH)).toMatchObject({ mode: "china", outcome: "results", total_count: 1 });
      expect(JSON.stringify(await search("?q=fixture&surface=parent", BOTH))).not.toContain('"china"');

      // SSR was already able to serve a published SKU without exposing an
      // offer. Preserve 200 + bootable app markup and keep ambient SEO off.
      for (const path of ["/p/test-direct", "/ru/p/test-direct"]) {
        const deep = await get(path);
        expect(deep.status).toBe(200);
        const html = await deep.text();
        expect(html).toContain('/assets/fixture.js');
        // The answer the page's own script reads travels inside the page; what
        // search engines are told is everything around it.
        const told = html.replace(/<script type="application\/json" id="shop-first-data".*?<\/script>/s, "");
        expect(told).not.toBe(html);
        expect(told).not.toContain(CANONICAL);
        expect(told).not.toContain('product:price:amount');
      }
      expect((await get("/p/does-not-exist")).status).toBe(404);
      const favorites = await get("/api/v1/customer/favorites", ON, { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}` });
      expect(favorites.status).toBe(200);
      // A signed-in buyer sees the same public offer as a guest, and no other channel.
      expect(await favorites.json()).toMatchObject({ total: 1, items: [{ offers: [{ channel: "laklak", price_minor: 3900 }] }] });
      expect((await get("/api/v1/customer/payment-history")).status).toBe(401);
      expect((await get("/api/v1/owner-bridge")).status).toBe(404);
    } finally {
      await mf.dispose();
    }
  }, 30_000);
});

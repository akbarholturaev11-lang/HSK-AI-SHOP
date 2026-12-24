import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { expect, it } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { SHOP_PRODUCTION_ORIGIN, validateEnv, type Env, type ValidatedEnv } from "../src/env";
import { type AppEnv } from "../src/http";
import { customerFavorites } from "../src/routes/customer-favorites";
import { applyMigrations, localD1 } from "./helpers";

it("lists only the owning account, paginates and applies the canonical freshness/flags without exposing raw source data", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const now = new Date();
    const previous = new Date(now.getTime() - 7200_000).toISOString();
    const expired = new Date(now.getTime() - 3600_000).toISOString();
    const future = new Date(now.getTime() + 7200_000).toISOString();
    for (const [id, status] of [["cus_first", "active"], ["cus_second", "active"], ["cus_restricted", "restricted"]]) {
      await db.prepare("INSERT INTO customers (id,status,created_at,updated_at) VALUES (?,?,?,?)").bind(id, status, previous, previous).run();
    }
    for (let i = 0; i < 26; i++) {
      const n = String(i).padStart(2, "0");
      await db.batch([
        db.prepare(`INSERT INTO products (id,slug,title_tj,title_ru,scope,category_ids,status,created_by,created_at,updated_at,last_operation_key)
          VALUES (?, ?, ?, ?, 'educational', '["cat_books"]', ?, 'fixture', ?, ?, ?)`)
          .bind(`prd_fixture_${n}`, `test-product-${n}`, `Tajik title ${n}`, `Russian title ${n}`, i === 2 ? "UNPUBLISHED" : "PUBLISHED", previous, previous, `op_prod_${n}`),
        db.prepare("INSERT INTO customer_favorites (id,customer_id,product_id,created_at) VALUES (?, 'cus_first', ?, ?)")
          .bind(`fav_fixture_${n}`, `prd_fixture_${n}`, previous),
      ]);
    }
    for (const [n, expiry] of [["00", future], ["01", expired]] as const) {
      await db.batch([
        db.prepare(`INSERT INTO skus (id,product_id,variant_key,pack_qty,status,created_by,created_at,updated_at,last_operation_key)
          VALUES (?,?,'pack=1',1,'ACTIVE','fixture',?,?,?)`).bind(`sku_${n.padStart(22, "a")}`, `prd_fixture_${n}`, previous, previous, `op_sku_${n}`),
        db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,destination_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
          VALUES (?,?,'laklak','PUBLISHED',3999,'in_stock',2,'https://synthetic.invalid/private-source',?,?,'fixture',?,?,?)`)
          .bind(`ofr_laklak_fixture_${n}`, `sku_${n.padStart(22, "a")}`, previous, expiry, previous, previous, `op_laklak_${n}`),
        db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,eta_min_days,eta_max_days,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
          VALUES (?,?,'china','PUBLISHED',2599,'in_stock',2,20,30,?,?,'fixture',?,?,?)`)
          .bind(`ofr_china_fixture_${n}`, `sku_${n.padStart(22, "a")}`, previous, expiry, previous, previous, `op_china_${n}`),
      ]);
    }
    const env: Env = { SHOP_DB: db, SHOP_MEDIA: {} as R2Bucket, SHOP_ENV: "test", RELEASE_FLAGS: "{}", SHOP_ORIGIN: "http://localhost:5173" };
    const harness = new Hono<AppEnv>();
    let simulatedCatalogEnabled = true;
    harness.use("*", async (c, next) => {
      c.set("requestId", "favorites-test");
      const config = validateEnv(c.env);
      // Synthetic catalog eligibility exercise even though the deployed flags
      // remain off; use the production parser untouched for the off case.
      c.set("config", simulatedCatalogEnabled ? {
        ...config, releaseFlags: { "catalog.laklak": true, "catalog.china": true },
      } as unknown as ValidatedEnv : config);
      const token = getCookie(c, CUSTOMER_SESSION_COOKIE);
      const principal = token ? await resolveCredential(c.env.SHOP_DB, token) : null;
      if (principal) c.set("principal", principal);
      await next();
    });
    harness.route("/api/v1/customer/favorites", customerFavorites);
    const url = "/api/v1/customer/favorites";
    const withSession = async (id: string) => {
      const { token } = await issueCredential(db, { kind: "customer", ref: id, ttlSeconds: 900 });
      return { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}` };
    };
    const session = await withSession("cus_first");
    expect((await harness.request(url, {}, env)).status).toBe(401);
    const first = await harness.request(url, { headers: session }, env);
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    const raw = await first.text();
    const document = JSON.parse(raw);
    expect(document.total).toBe(26);
    expect(document.items).toHaveLength(24);
    expect(document.items[0].offers).toMatchObject([{ channel: "laklak", price_minor: 3999 }, { channel: "china", price_minor: 2599 }]);
    expect(document.items[0].offers[0].valid_for_ms).toBeGreaterThan(0);
    expect(document.items[1].offers).toEqual([]);
    expect(document.items[2]).toEqual({ id: "fav_fixture_02", product: null, offers: [] });
    expect(raw).not.toContain("private-source");
    expect(raw).not.toContain("observed_at");
    expect(raw).not.toContain("stale_after");
    expect(raw).not.toContain("cus_first");
    const page2 = await harness.request(`${url}?after=${document.next}`, { headers: session }, env);
    expect(await page2.json()).toMatchObject({ total: 26, next: null, items: [{ id: "fav_fixture_24" }, { id: "fav_fixture_25" }] });
    const noRows = await harness.request(url, { headers: await withSession("cus_second") }, env);
    expect(await noRows.json()).toEqual({ total: 0, next: null, items: [] });
    expect((await harness.request(url, { headers: await withSession("cus_restricted") }, env)).status).toBe(404);
    simulatedCatalogEnabled = false;
    const disabled = await harness.request(url, { headers: session }, env);
    expect((await disabled.json() as { items: Array<{ offers: unknown[] }> }).items[0]?.offers).toEqual([]);
    // Production: LakLak is open to guests only, for direct LakLak links only.
    const live = { ...env, SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN, RELEASE_FLAGS: '{"catalog.laklak":true}',
      SHOP_MEDIA: { get: () => Promise.resolve(null) }, ASSETS: { fetch: () => Promise.resolve(new Response()) } } as unknown as Env;
    const liveOffers = async () => ((await (await harness.request(url, { headers: session }, live)).json()) as { items: { offers: { channel: string }[] }[] }).items[0]?.offers;
    expect(await liveOffers()).toEqual([]);
    await db.prepare("UPDATE offers SET destination_ref = 'https://laklak.tj/tg/products/123' WHERE id = 'ofr_laklak_fixture_00'").run();
    expect(await liveOffers()).toMatchObject([{ channel: "laklak", price_minor: 3999 }]);
    expect((await harness.request(url, { method: "DELETE", headers: session }, env)).status).toBe(404);
  } finally {
    await mf.dispose();
  }
}, 30000);

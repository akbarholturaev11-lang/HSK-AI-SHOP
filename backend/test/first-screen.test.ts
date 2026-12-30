// A public page opens fast: one trip to the database whatever the shelf holds,
// and the first screen travels inside the page (owner, 2026-12-28).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { getPublicProductDetail, listHomeCatalog, searchPublicCatalog } from "../src/catalog/list";
import { SHOP_PRODUCTION_ORIGIN } from "../src/env";
import { app } from "../src/index";
import { injectSeoIntoHtml } from "../src/seo";
import { applyMigrations, localStack, testEnvBindings } from "./helpers";

const GOODS = 12;
const SHELL = '<!doctype html><html lang="tg"><head><title>x</title></head><body>\n    <div id="root"></div>\n  </body></html>';
const id = (kind: string, n: number) => `${kind}_${String(n).padStart(22, "0")}`;
let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;

beforeAll(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  await db.batch(Array.from({ length: GOODS }, (_, n) => [
    db.prepare(`INSERT INTO products (id,slug,title_tj,title_ru,scope,category_ids,status,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,?,?,'educational','["cat_writing"]','PUBLISHED','fixture',?,?,?)`)
      .bind(id("prd", n), `pad-${n}`, `Дафтар ${n}`, `Тетрадь $& </script> ${n}`, at(-60), at(-n), `op_p_${n}`),
    db.prepare("INSERT INTO product_categories (product_id,category_id) VALUES (?,'cat_writing')").bind(id("prd", n)),
    db.prepare(`INSERT INTO skus (id,product_id,variant_key,pack_qty,status,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,'pack=1',1,'ACTIVE','fixture',?,?,?)`).bind(id("sku", n), id("prd", n), at(-60), at(-60), `op_s_${n}`),
    db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,destination_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,'laklak','PUBLISHED',3900,'in_stock',2,?,?,?,'fixture',?,?,?)`)
      .bind(id("ofr", n), id("sku", n), `https://laklak.tj/tg/products/90000000${n + 10}`, at(-5), at(60), at(-60), at(-60), `op_o_${n}`),
  ]).flat());
});
afterAll(async () => { await mf?.dispose(); });

/** Counts trips: a batch is one, and so is every statement run on its own. */
function counted() {
  let trips = 0;
  const watch = (statement: D1PreparedStatement): D1PreparedStatement => new Proxy(statement, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const result: unknown = (value as (...a: unknown[]) => unknown).apply(target, args);
        if (key === "bind") return watch(result as D1PreparedStatement);
        trips += 1;
        return result;
      };
    },
  });
  const watched = {
    prepare: (sql: string) => watch(db.prepare(sql)),
    batch: (list: D1PreparedStatement[]) => { trips += 1; return db.batch(list); },
  } as unknown as D1Database;
  return { db: watched, trips: () => trips };
}

const env = () => testEnvBindings({
  SHOP_ENV: "production", SHOP_ORIGIN: SHOP_PRODUCTION_ORIGIN, RELEASE_FLAGS: '{"catalog.laklak":true}', SHOP_DB: db, SHOP_MEDIA: media,
  ASSETS: { fetch: () => Promise.resolve(new Response(SHELL)) },
});
const get = async (path: string) => (await app.request(`${SHOP_PRODUCTION_ORIGIN}${path}`, {}, env())).text();
const carried = (html: string) => {
  const found = /<script type="application\/json" id="shop-first-data" data-url="([^"]+)">(.*?)<\/script>/s.exec(html);
  return found ? { url: (found[1] ?? "").replaceAll("&amp;", "&"), body: JSON.parse(found[2] ?? "") as Record<string, unknown> } : null;
};
const settled = (body: Record<string, unknown> | undefined) => ({ ...body, generated_at: "" });

describe("one trip to the database", () => {
  const shelf = { flags: { "catalog.laklak": true } };
  it("does not grow with the goods on the shelf", async () => {
    const home = counted();
    expect((await listHomeCatalog(home.db, shelf)).laklak_items).toHaveLength(GOODS);
    expect(home.trips()).toBe(1);
    const search = counted();
    expect((await searchPublicCatalog(search.db, { ...shelf, query: "Тетрадь" })).items).toHaveLength(GOODS);
    expect(search.trips()).toBe(1);
    // The product and its neighbours are asked for side by side.
    const product = counted();
    expect((await getPublicProductDetail(product.db, "pad-3", shelf))?.similar_items).toHaveLength(6);
    expect(product.trips()).toBe(2);
  });
});

describe("the first screen inside the page", () => {
  it("carries exactly what the script would ask for", async () => {
    for (const path of ["/", "/ru", "/ru/catalog/writing", "/ru/p/pad-3"]) {
      const page = carried(await get(path));
      expect(page, path).not.toBeNull();
      expect(settled(page?.body)).toEqual(settled(JSON.parse(await get(page?.url ?? "")) as Record<string, unknown>));
    }
    expect(carried(await get("/ru"))?.url).toBe("/api/v1/catalog/home?surface=shop&view=gallery");
    expect(carried(await get("/ru/catalog/writing"))?.url).toBe("/api/v1/catalog/home?category=writing&surface=shop&view=gallery");
    expect(carried(await get("/ru/p/pad-3"))?.url).toBe("/api/v1/catalog/products/pad-3?surface=shop&view=gallery");
  });

  it("keeps a product name as plain text", async () => {
    const html = await get("/ru/p/pad-3");
    expect(html).toContain("<title>Тетрадь $&amp; &lt;/script&gt; 3 | ");
    expect(carried(html)?.body).toMatchObject({ title_ru: "Тетрадь $& </script> 3" });
  });

  it("tells search engines nothing new (PLAN S04.05a)", async () => {
    const head = (await get("/ru/p/pad-3")).split("</head>")[0] ?? "";
    expect(head).toContain("Тетрадь");
    for (const closed of ["39 TJS", "price", "laklak.tj"]) expect(head).not.toContain(closed);
  });

  it("draws the waiting picture on every page and private data on none", async () => {
    for (const path of ["/", "/ru/p/pad-3", "/order", "/profile", "/admin", "/ru/orders"]) {
      const html = await get(path);
      expect(html, path).toMatch(/<div id="root"><style>.+data-first-paint/s);
      // iPhone Safari draws only a page that already holds some 200 characters.
      expect(html, path).toMatch(/·{200,}/);
    }
    for (const path of ["/order", "/profile", "/admin", "/ru/orders", "/ru/p/missing"]) expect(carried(await get(path)), path).toBeNull();
    expect(await get("/admin")).toContain('class="fp fp-a"');
  });

  it("shows as many places as there are goods and asks for two photos early", () => {
    const photos = ["/a.webp", null, "/c.webp"];
    const html = injectSeoIntoHtml(SHELL, { lang: "ru", title: "t", description: "d", canonical: "https://x.test/", robots: "index", ogType: "website" }, "", { paint: "", photos });
    expect(html.match(/rel="preload" as="image"/g)).toHaveLength(1);
    expect(html).toContain('href="/a.webp"');
  });
});

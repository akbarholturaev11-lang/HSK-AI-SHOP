// Edge SEO & GEO tests (PLAN S01.01, S01.03, S02.04, S04.05).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { injectSeoIntoHtml, renderSeoDocument, renderSeoHeadTags, resolveSeoPage, safeJsonLd } from "../src/seo";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

const ORIGIN = "https://shop.hskai.app";

describe("Shop Edge SEO & GEO", () => {
  let mf: Miniflare;
  let db: D1Database;

  beforeAll(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);

    const now = new Date();
    const freshObserved = new Date(now.getTime() - 60_000).toISOString();
    const freshExpiry = new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
    const staleObserved = new Date(now.getTime() - 72 * 60 * 60_000).toISOString();
    const staleExpiry = new Date(now.getTime() - 12 * 60 * 60_000).toISOString();
    const ts = now.toISOString();

    // 1) Published educational product with fresh LakLak offer
    await db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, description_tj, description_ru, scope, category_ids, tags, status, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('prd_hsk3_book', 'hsk-3-textbook', 'Китоби дарсии HSK 3', 'Учебник HSK 3', 'Китоби аслии омӯзиши HSK 3 бо машқҳо.', 'Оригинальный учебник HSK 3 с упражнениями.', 'educational', '["cat_books"]', '["hsk3"]', 'PUBLISHED', 'owner:1', ?, ?, 1, 'op_seo_1')`,
      )
      .bind(ts, ts)
      .run();

    await db
      .prepare(
        `INSERT INTO product_categories (product_id, category_id) VALUES ('prd_hsk3_book', 'cat_books')`,
      )
      .run();

    await db
      .prepare(
        `INSERT INTO skus (id, product_id, pack_qty, variant_attributes, variant_key, status, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('sku_hsk3_book_1', 'prd_hsk3_book', 1, '{}', 'pack=1', 'ACTIVE', 'owner:1', ?, ?, 1, 'op_seo_sku_1')`,
      )
      .bind(ts, ts)
      .run();

    await db
      .prepare(
        `INSERT INTO offers (id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, observed_at, expires_at, eta_min_days, eta_max_days, destination_ref, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('ofr_hsk3_laklak', 'sku_hsk3_book_1', 'laklak', 'PUBLISHED', 12500, 'in_stock', 7, ?, ?, 1, 2, ?, 'owner:1', ?, ?, 1, 'op_seo_ofr_1')`,
      )
      .bind(freshObserved, freshExpiry, `${ORIGIN}/p/hsk-3-textbook`, ts, ts)
      .run();

    // 2) Published product with stale LakLak stock (must NOT claim InStock in JSON-LD!)
    await db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, description_tj, description_ru, scope, category_ids, tags, status, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('prd_stale_pen', 'calligraphy-pen', 'Қалами хатти чинӣ', 'Ручка для каллиграфии', 'Қалами махсус барои машқи иероглиф.', 'Ручка для практики иероглифов.', 'educational', '["cat_writing"]', '["writing"]', 'PUBLISHED', 'owner:1', ?, ?, 1, 'op_seo_2')`,
      )
      .bind(ts, ts)
      .run();

    await db
      .prepare(
        `INSERT INTO product_categories (product_id, category_id) VALUES ('prd_stale_pen', 'cat_writing')`,
      )
      .run();

    await db
      .prepare(
        `INSERT INTO skus (id, product_id, pack_qty, variant_attributes, variant_key, status, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('sku_stale_pen_1', 'prd_stale_pen', 1, '{}', 'pack=1', 'ACTIVE', 'owner:1', ?, ?, 1, 'op_seo_sku_2')`,
      )
      .bind(ts, ts)
      .run();

    await db
      .prepare(
        `INSERT INTO offers (id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, observed_at, expires_at, eta_min_days, eta_max_days, destination_ref, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('ofr_stale_laklak', 'sku_stale_pen_1', 'laklak', 'PUBLISHED', 3500, 'in_stock', 3, ?, ?, 1, 2, ?, 'owner:1', ?, ?, 1, 'op_seo_ofr_2')`,
      )
      .bind(staleObserved, staleExpiry, `${ORIGIN}/p/calligraphy-pen`, ts, ts)
      .run();

    // 3) Draft product (must NEVER appear in sitemap, llms.txt, or /p/ route!)
    await db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, scope, category_ids, tags, status, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('prd_draft_secret', 'secret-draft-item', 'Сирри дохилӣ', 'Внутренний черновик', 'educational', '["cat_books"]', '[]', 'DRAFT', 'owner:1', ?, ?, 1, 'op_seo_3')`,
      )
      .bind(ts, ts)
      .run();

    // 4) Custom scope product (must NEVER appear in sitemap or public SEO!)
    await db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, scope, category_ids, tags, status, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('prd_custom_item', 'private-custom-order', 'Фармоиши хусусӣ', 'Частный заказ', 'custom', '[]', '[]', 'DRAFT', 'owner:1', ?, ?, 1, 'op_seo_4')`,
      )
      .bind(ts, ts)
      .run();

    // 5) XSS title product to verify safe HTML & JSON-LD escaping
    await db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, description_tj, description_ru, scope, category_ids, tags, status, created_by, created_at, updated_at, revision, last_operation_key)
         VALUES ('prd_xss_guard', 'xss-guard-item', 'Маҷмуа </script><script>alert(1)</script>', 'Набор </script><script>alert(1)</script>', 'Санҷиши амният', 'Проверка безопасности', 'educational', '["cat_sets"]', '[]', 'PUBLISHED', 'owner:1', ?, ?, 1, 'op_seo_5')`,
      )
      .bind(ts, ts)
      .run();
  });

  afterAll(async () => {
    if (mf) await mf.dispose();
  });

  function req(path: string, init?: RequestInit) {
    return app.request(path, init, testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN: ORIGIN }));
  }

  it("serves robots.txt allowing public pages, blocking private/admin/api routes, and linking sitemap", async () => {
    const res = await req("/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toContain("Allow: /p/");
    expect(text).toContain("Allow: /llms.txt");
    expect(text).toContain("Disallow: /admin");
    expect(text).toContain("Disallow: /orders");
    expect(text).toContain("Disallow: /profile");
    expect(text).toContain("Disallow: /api/");
    expect(text).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);

    const postRes = await req("/robots.txt", { method: "POST" });
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get("allow")).toBe("GET");
  });

  it("serves dynamic bilingual XML sitemap excluding drafts and custom items", async () => {
    const res = await req("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/xml");
    const xml = await res.text();

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain(`<loc>${ORIGIN}/</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/ru</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/catalog/books</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/ru/catalog/books</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/p/hsk-3-textbook</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/ru/p/hsk-3-textbook</loc>`);
    expect(xml).toContain('hreflang="tg"');
    expect(xml).toContain('hreflang="ru"');
    expect(xml).toContain('hreflang="x-default"');

    // Never leaks drafts or custom-scope items
    expect(xml).not.toContain("secret-draft-item");
    expect(xml).not.toContain("private-custom-order");
    expect(xml).not.toContain("/admin");
    expect(xml).not.toContain("/orders");
  });

  it("serves GEO /llms.txt with live categories and published products only", async () => {
    const res = await req("/llms.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toContain("# HSK AI Shop");
    expect(text).toContain("Tajikistan");
    expect(text).toContain("Китобҳо / Книги");
    expect(text).toContain("Китоби дарсии HSK 3 / Учебник HSK 3");
    expect(text).toContain(`${ORIGIN}/p/hsk-3-textbook`);
    expect(text).not.toContain("secret-draft-item");
    expect(text).not.toContain("private-custom-order");
  });

  it("renders TJ primary and RU secondary Home HTML with canonical, hreflang, and CollectionPage JSON-LD", async () => {
    const tgRes = await req("/");
    expect(tgRes.status).toBe(200);
    expect(tgRes.headers.get("content-language")).toBe("tg");
    const tgHtml = await tgRes.text();
    expect(tgHtml).toContain('<html lang="tg">');
    expect(tgHtml).toContain(`<link rel="canonical" href="${ORIGIN}/" />`);
    expect(tgHtml).toContain(`<link rel="alternate" hreflang="tg" href="${ORIGIN}/" data-hsk-seo="true" />`);
    expect(tgHtml).toContain(`<link rel="alternate" hreflang="ru" href="${ORIGIN}/ru" data-hsk-seo="true" />`);
    expect(tgHtml).toContain(`<link rel="alternate" hreflang="x-default" href="${ORIGIN}/" data-hsk-seo="true" />`);
    expect(tgHtml).toContain('"@type":"CollectionPage"');
    expect(tgHtml).toContain('"@type":"SearchAction"');

    const ruRes = await req("/ru");
    expect(ruRes.status).toBe(200);
    expect(ruRes.headers.get("content-language")).toBe("ru");
    const ruHtml = await ruRes.text();
    expect(ruHtml).toContain('<html lang="ru">');
    expect(ruHtml).toContain(`<link rel="canonical" href="${ORIGIN}/ru" />`);
    expect(ruHtml).toContain('property="og:locale" content="ru_RU"');
  });

  it("renders Product HTML fail-closed when release flags are OFF, and truthful InStock JSON-LD when LakLak flag is ON", async () => {
    // HTTP with RELEASE_FLAGS="{}" (all flags OFF): no premature InStock or price claims
    const offRes = await req("/p/hsk-3-textbook");
    expect(offRes.status).toBe(200);
    const offHtml = await offRes.text();
    expect(offHtml).toContain('<html lang="tg">');
    expect(offHtml).toContain("Китоби дарсии HSK 3");
    expect(offHtml).toContain('"@type":"BreadcrumbList"');
    expect(offHtml).not.toContain("https://schema.org/InStock");

    // With LakLak channel enabled in projection: truthful InStock + TJS price, zero AggregateRating
    const onResolved = await resolveSeoPage(db, ORIGIN, { "catalog.laklak": true }, "/p/hsk-3-textbook");
    expect(onResolved.status).toBe(200);
    const html = renderSeoDocument(onResolved.head, onResolved.noscriptHtml);
    expect(html).toContain('property="og:type" content="product"');
    expect(html).toContain('property="product:price:amount" content="125.00"');
    expect(html).toContain('property="product:price:currency" content="TJS"');
    expect(html).toContain('"availability":"https://schema.org/InStock"');
    expect(html).not.toContain("AggregateRating");
    expect(html).not.toContain("aggregateRating");
  });

  it("production promises no closed way to buy in llms.txt", async () => {
    const res = await app.request(`${ORIGIN}/llms.txt`, {}, testEnvBindings({
      SHOP_ENV: "production", SHOP_ORIGIN: ORIGIN, SHOP_DB: db, RELEASE_FLAGS: '{"catalog.laklak":true}',
      SHOP_MEDIA: { get: () => Promise.resolve(null) }, ASSETS: { fetch: () => Promise.resolve(new Response(null, { status: 404 })) },
    }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("LakLak local stock");
    expect(text).not.toMatch(/China catalog preorder|Custom China order/);
  });

  it("S02.02: the mounted product page suppresses stale offer claims but still shows a verified zero", async () => {
    const env = testEnvBindings({ SHOP_DB: db, RELEASE_FLAGS: '{"catalog.laklak":true}' });
    const read = async (path: string) => {
      const res = await app.request(path, undefined, env);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('"@type":"Product"');
      return html;
    };
    const snapshot = () => db.prepare(`SELECT observed_at, expires_at, availability_state, available_qty FROM offers
      WHERE id='ofr_stale_laklak'`).first<{observed_at:string;expires_at:string;availability_state:string;available_qty:number|null}>();
    const before = await snapshot();
    expect(before).toMatchObject({availability_state:"in_stock",available_qty:3});
    const path = "/ru/p/calligraphy-pen";
    const stale = await read(path);
    expect(stale).toContain('<html lang="ru">');
    expect(stale).toContain("Ручка для каллиграфии");
    expect(stale).not.toMatch(/schema\.org\/(InStock|OutOfStock)|"offers":|"shippingDetails":|product:price:amount/);
    expect(await snapshot()).toEqual(before);
    expect(await read("/p/hsk-3-textbook")).toContain('"availability":"https://schema.org/InStock"');

    const update = (availability:string, quantity:number|null, observed:string, expires:string) => db.prepare(`UPDATE offers
      SET availability_state=?,available_qty=?,observed_at=?,expires_at=? WHERE id='ofr_stale_laklak'`)
      .bind(availability,quantity,observed,expires).run();
    if (!before) throw new Error("missing isolated stale fixture");
    const observed = new Date(Date.now()-60_000).toISOString();
    const expires = new Date(Date.now()+60_000).toISOString();
    try {
      await update("out_of_stock",0,observed,expires);
      const zero = await read(path);
      expect(zero).toContain('"availability":"https://schema.org/OutOfStock"');
      expect(zero).not.toMatch(/schema\.org\/InStock|"shippingDetails":|product:price:amount/);
      await update("unknown",null,observed,expires);
      expect(await read(path)).not.toMatch(/schema\.org\/(InStock|OutOfStock)|"offers":/);
    } finally {
      await update(before.availability_state,before.available_qty,before.observed_at,before.expires_at);
    }
  });

  it("returns 404 with noindex for draft or non-existent products", async () => {
    for (const badPath of ["/p/secret-draft-item", "/p/does-not-exist", "/catalog/unknown-cat"]) {
      const res = await req(badPath);
      expect(res.status).toBe(404);
      expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow, noarchive");
      const html = await res.text();
      expect(html).toContain('name="robots" content="noindex, nofollow"');
    }
  });

  it("answers search questions only about ways to buy that are open", async () => {
    const data = async (path: string, flags: Record<string, boolean>, custom: boolean) =>
      JSON.stringify((await resolveSeoPage(db, ORIGIN, flags, path, undefined, custom)).head.jsonLd);
    const closed = await data("/ru/support", { "catalog.laklak": true }, false);
    expect(closed).toContain("LakLak");
    expect(closed).not.toMatch(/[Пп]редзаказ[а-я]* из Китая (оформляется|в Таджикистан)|25–35/);
    expect(await data("/ru/support", { "catalog.china": true }, false)).toContain("25–35");
    expect(await data("/ru/support", {}, true)).toContain("которого нет в каталоге");
    expect(await data("/order", {}, false)).not.toMatch(/FAQPage|HowTo/);
    expect(await data("/order", {}, true)).toContain('"@type":"FAQPage"');

    const supportRu = await req("/ru/support");
    expect(supportRu.status).toBe(200);
    const html = await supportRu.text();
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain("LakLak");
  });

  it("safely escapes XSS payloads in HTML meta tags and JSON-LD script blocks", async () => {
    const res = await req("/p/xss-guard-item");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("</script><script>alert(1)</script>");
    expect(html).toContain("\\u003c/script\\u003e");
    expect(safeJsonLd({ x: "</script>" })).toBe('{"x":"\\u003c/script\\u003e"}');
  });

  it("serves /api/v1/seo/meta JSON for public routes and rejects invalid paths", async () => {
    const okRes = await req("/api/v1/seo/meta?path=/p/hsk-3-textbook&lang=ru");
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { status: number; head: { lang: string; canonical: string; robots: string } };
    expect(body.status).toBe(200);
    expect(body.head.lang).toBe("ru");
    expect(body.head.canonical).toBe(`${ORIGIN}/ru/p/hsk-3-textbook`);
    expect(body.head.robots).toContain("index, follow");

    const privRes = await req("/api/v1/seo/meta?path=/admin/products");
    expect(privRes.status).toBe(200);
    const privBody = (await privRes.json()) as { head: { robots: string } };
    expect(privBody.head.robots).toBe("noindex, nofollow");

    const badRes = await req("/api/v1/seo/meta?path=../etc/passwd");
    expect(badRes.status).toBe(400);
  });

  it("injects SEO head tags cleanly into Vite SPA index.html shell", () => {
    const shell = `<!doctype html><html lang="tg"><head><title>HSK AI Shop</title></head><body><div id="root"></div></body></html>`;
    const injected = injectSeoIntoHtml(
      shell,
      {
        lang: "ru",
        title: "Учебник HSK 3 | HSK AI Shop",
        description: "Описание товара",
        canonical: `${ORIGIN}/ru/p/hsk-3-textbook`,
        robots: "index, follow",
        ogType: "product",
      },
      "<main><h1>Учебник HSK 3</h1></main>",
    );
    expect(injected).toContain('<html lang="ru">');
    expect(injected).toContain("<title>Учебник HSK 3 | HSK AI Shop</title>");
    expect(injected).toContain("<noscript><main><h1>Учебник HSK 3</h1></main></noscript>");
  });

  it("serves programmatic HSK 1-6 landing pages (TJ & RU) with CollectionPage, hreflang, and Edge cache", async () => {
    const resTj = await req("/hsk/3");
    expect(resTj.status).toBe(200);
    expect(resTj.headers.get("CDN-Cache-Control")).toContain("s-maxage=300");
    // S15.01a: a page runs only the Shop's own files and cannot be framed.
    const policy = resTj.headers.get("Content-Security-Policy") ?? "";
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(/script-src [^;]*/.exec(policy)?.[0]).not.toMatch(/unsafe-inline|'unsafe-eval'|https?:|\*/);
    const htmlTj = await resTj.text();
    expect(htmlTj).toContain('<html lang="tg">');
    expect(htmlTj).toContain("HSK 3");
    expect(htmlTj).toContain('"@type":"CollectionPage"');
    expect(htmlTj).toContain('hreflang="ru"');

    // When LakLak channel flag is enabled, matching HSK 3 products populate the ItemList
    const enabledHsk3 = await resolveSeoPage(db, ORIGIN, { "catalog.laklak": true }, "/hsk/3");
    expect(enabledHsk3.status).toBe(200);
    expect(renderSeoDocument(enabledHsk3.head, enabledHsk3.noscriptHtml)).toContain("hsk-3-textbook");

    const resRu = await req("/ru/hsk/3");
    expect(resRu.status).toBe(200);
    const htmlRu = await resRu.text();
    expect(htmlRu).toContain('<html lang="ru">');
    expect(htmlRu).toContain("Товары для HSK 3");

    const resBad = await req("/hsk/9");
    expect(resBad.status).toBe(404);
    expect(resBad.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(resBad.headers.get("CDN-Cache-Control")).toBe("no-store");
  });

  it("includes HowTo JSON-LD on an open /order and HSK 1-6 entries in sitemap.xml & llms.txt", async () => {
    const order = JSON.stringify((await resolveSeoPage(db, ORIGIN, {}, "/order", undefined, true)).head.jsonLd);
    expect(order).toContain('"@type":"HowTo"');
    expect(order).toContain('"@type":"HowToStep"');

    const smRes = await req("/sitemap.xml");
    expect(smRes.headers.get("CDN-Cache-Control")).toContain("stale-while-revalidate");
    const smXml = await smRes.text();
    expect(smXml).toContain(`${ORIGIN}/hsk/1`);
    expect(smXml).toContain(`${ORIGIN}/ru/hsk/6`);

    const llmsRes = await req("/llms.txt");
    expect(llmsRes.headers.get("CDN-Cache-Control")).toContain("s-maxage=3600");
    const llms = await llmsRes.text();
    expect(llms).toContain("## HSK Level Guides (HSK 1-6)");
    expect(llms).toContain(`${ORIGIN}/hsk/3`);
  });

  it("renders Google, Yandex, and Bing verification meta tags when configured", () => {
    const tags = renderSeoHeadTags({
      lang: "tg",
      title: "HSK AI Shop",
      description: "Test",
      canonical: `${ORIGIN}/`,
      robots: "index, follow",
      ogType: "website",
      verification: { googleSite: "g-code-1", yandexSite: "y-code-2", bingSite: "b-code-3" },
    });
    expect(tags).toContain('name="google-site-verification" content="g-code-1"');
    expect(tags).toContain('name="yandex-verification" content="y-code-2"');
    expect(tags).toContain('name="msvalidate.01" content="b-code-3"');
  });

  it("injects SEO head into Vite ASSETS index.html shell when ASSETS binding is present", async () => {
    const viteShell = `<!doctype html><html lang="tg"><head><title>HSK AI Shop</title><script type="module" src="/assets/main-abc.js"></script></head><body><div id="root"></div></body></html>`;
    const envWithAssets = {
      ...testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN: ORIGIN }),
      ASSETS: {
        fetch: async () => new Response(viteShell, { status: 200, headers: { "Content-Type": "text/html" } }),
      },
    };
    const res = await app.request("/ru", undefined, envWithAssets);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="ru">');
    expect(html).toContain('<script type="module" src="/assets/main-abc.js"></script>');
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/ru" />`);
    expect(html).toContain("<noscript><main>");
    expect(html).toContain('<script type="application/ld+json" data-hsk-seo="true">');

    for (const path of ["/search", "/ru/search", "/profile", "/ru/orders", "/admin/settings", "/ru/admin/settings"]) {
      const page = await app.request(path, undefined, envWithAssets);
      expect(page.status, path).toBe(200);
      expect(page.headers.get("X-Robots-Tag"), path).toContain("noindex");
      expect(page.headers.get("Cache-Control"), path).toBe("no-store");
      expect(page.headers.get("CDN-Cache-Control"), path).toBe("no-store");
      const body = await page.text();
      expect(body, path).toContain('src="/assets/main-abc.js"');
      expect(body, path).not.toContain("application/ld+json");
    }
    for (const path of ["/nothing-here", "/assets/missing.js", "/api/v1/missing"]) {
      const missing = await app.request(path, undefined, envWithAssets);
      expect(missing.status, path).toBe(404);
      expect(missing.headers.get("Content-Type"), path).toContain("application/json");
    }
    const privateData = await app.request("/api/v1/owner/intake", undefined, envWithAssets);
    expect(privateData.status).toBe(401);
    expect(privateData.headers.get("Content-Type")).toContain("application/json");

    const oldShellPath = await app.request("/index.html", undefined, envWithAssets);
    expect(oldShellPath.status).toBe(308);
    expect(oldShellPath.headers.get("Location")).toBe("/");
  });

  it("records one daily deduplicated non-bot product_view on direct SSR /p/:slug and /ru/p/:slug opens via waitUntil", async () => {
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(p: Promise<unknown>) { pending.push(p); },
      passThroughOnException() {},
    } as unknown as ExecutionContext;
    const env = testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN: ORIGIN });
    const browser = {
      "User-Agent": "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
      "CF-Connecting-IP": "203.0.113.17",
      "Accept-Language": "tg,ru;q=0.9",
    };

    const visit = async (path: string, headers: Record<string, string>) => {
      const res = await app.request(path, { headers }, env, ctx);
      await Promise.all(pending.splice(0));
      return res;
    };

    // Bot and 404 product opens do not count.
    expect((await visit("/p/hsk-3-textbook", { ...browser, "User-Agent": "TelegramBot (like TwitterBot)" })).status).toBe(200);
    expect((await visit("/p/missing-slug-404", browser)).status).toBe(404);

    // Direct TJ open + RU open + JSON API open by the same visitor on the same day deduplicate to 1.
    expect((await visit("/p/hsk-3-textbook", browser)).status).toBe(200);
    expect((await visit("/ru/p/hsk-3-textbook", browser)).status).toBe(200);
    expect((await visit("/api/v1/catalog/products/hsk-3-textbook", browser)).status).toBe(200);

    // Distinct visitor on /ru/p/:slug increments to 2.
    expect((await visit("/ru/p/hsk-3-textbook", { ...browser, "CF-Connecting-IP": "203.0.113.88" })).status).toBe(200);

    const row = await db
      .prepare("SELECT COUNT(*) AS n FROM analytics_canonical_events WHERE event_kind = 'product_view' AND product_id = 'prd_hsk3_book' AND dedupe_scope = 'source' AND dedupe_key GLOB 'product-view:*'")
      .first<{ n: number }>();
    expect(row?.n).toBe(2);
  });
});

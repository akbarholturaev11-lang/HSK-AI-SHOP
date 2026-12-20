// Opt-in built-browser fixture. Requires a test personal certificate, synthetic
// square WebP, and Playwright path. No external network is used by the browser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:https";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import app from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { createProduct, resolveSku } from "../src/catalog";
import { updateFinanceSettings } from "../src/finance/capacity";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";

const deps = process.env.PLAYWRIGHT_MODULE;
const files = process.env.SHOP_LAKLAK_BROWSER_ASSETS;
if (!deps || !files) throw new Error("Set PLAYWRIGHT_MODULE and SHOP_LAKLAK_BROWSER_ASSETS");
const { chromium } = createRequire(import.meta.url)(deps);
const { mf, db, media } = await localStack();
const listing = "https://laklakmarket.tj/item/hsk-shop-synthetic-fixture-not-a-real-listing";
const slug = "hsk-synthetic-laklak-card";
const shopName = /Дафтари озмоишӣ|Учебная тетрадь для теста/;
const key = () => `op_laklak_${crypto.randomUUID().replaceAll("-", "")}`;
let server: Server | undefined;

try {
  const migrations = await applyMigrations(db);
  const now = Date.now();
  const observed = new Date(now - 60_000).toISOString();
  const expires = new Date(now + 3_600_000).toISOString();
  await seedOperators(db, ["synthetic-laklak-owner"]);
  const { token } = await issueCredential(db, { kind: "owner", ref: "synthetic-laklak-owner", ttlSeconds: 900 });
  const owner = await resolveCredential(db, token);
  assert(owner);
  const product = await createProduct(db, owner, { key: key(), slug, titleTj: "Дафтари озмоишӣ",
    titleRu: "Учебная тетрадь для теста", descriptionTj: "Дафтар барои омӯзиши забони чинӣ.",
    descriptionRu: "Тетрадь для изучения китайского языка.", scope: "educational", categories: ["writing"] });
  assert.equal(product.outcome, "applied");
  const sku = await resolveSku(db, owner, { key: key(), productId: product.productId, packQty: 1, attributes: { level: "hsk1" } });
  assert.equal(sku.outcome, "created");
  const finance = await updateFinanceSettings(db, owner, { key: key(), expectedVersion: 0, budgetTjsMinor: null,
    protectedReserveTjsMinor: null, minMarginBps: 2000, targetMarginBps: 3000, effectiveAt: observed });
  assert.equal(finance.outcome, "applied");
  const photo = await readFile(resolve(files, "card.webp"));
  const mediaHash = createHash("sha256").update(photo).digest("hex");
  const mediaKey = "media/laklak-browser.webp";
  const eid = "ev_laklak_browser_fixture";
  await media.put(mediaKey, new Uint8Array(photo), { httpMetadata: { contentType: "image/webp" } });
  await db.batch([
    db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,'listing_capture','owner',?,'image/webp',?,?,?,'laklak_fixture_evidence')`)
      .bind(eid, owner.ref, photo.byteLength, mediaHash, "evidence/laklak-browser.webp"),
    db.prepare(`INSERT INTO sku_media (id,sku_id,evidence_id,rights_state,accuracy_state,status,alt_tj,alt_ru,webp_object_key,
      webp_width,webp_height,webp_byte_size,webp_sha256,sort_order,created_by,created_at,updated_at,last_operation_key)
      VALUES ('med_laklak_browser_fixture',?,?,'VERIFIED_OWNED','APPROVED','APPROVED','Дафтар','Тетрадь',?,800,800,?,?,0,?,?,?,'laklak_fixture_media')`)
      .bind(sku.skuId, eid, mediaKey, photo.byteLength, mediaHash, `owner:${owner.ref}`, observed, observed),
  ]);

  const assetsRoot = resolve("frontend/dist");
  const assets = async (input: Request | string) => {
    const path = new URL(typeof input === "string" ? input : input.url).pathname;
    if (path !== "/index.html" && !/^\/assets\/[\w.-]+$/.test(path)) return new Response(null, { status: 404 });
    const type = path.endsWith(".html") ? "text/html" : path.endsWith(".css") ? "text/css" : "application/javascript";
    try {
      return new Response(await readFile(resolve(assetsRoot, path.slice(1))), { headers: { "Content-Type": type } });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
  let origin = "";
  const calls: Array<{ method: string; path: string; status: number; owner: boolean }> = [];
  const cert = await readFile(resolve(files, "cert.pem"));
  const sslKey = await readFile(resolve(files, "key.pem"));
  server = createServer({ cert, key: sslKey }, async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", origin);
      assert.equal(url.origin, origin);
      const parts = [];
      for await (const chunk of req) parts.push(Buffer.from(chunk));
      const headers = new Headers(Object.fromEntries(Object.entries(req.headers).filter((entry): entry is [string, string] => typeof entry[1] === "string")));
      const method = req.method ?? "GET";
      const request = new Request(url, { method, headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}) });
      const r = url.pathname.startsWith("/assets/") ? await assets(request) : await app.fetch(request, testEnvBindings({
        SHOP_DB: db, SHOP_MEDIA: media, SHOP_ORIGIN: origin, RELEASE_FLAGS: '{"catalog.laklak":true}', ASSETS: { fetch: assets },
      }));
      if (url.pathname.startsWith("/api/")) calls.push({ method, path: url.pathname, status: r.status, owner: headers.has("cookie") });
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
    } catch (err) {
      console.error(err);
      res.writeHead(500).end();
    }
  });
  await new Promise<void>((done) => { server?.listen(0, "127.0.0.1", done); });
  origin = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const fileBlocked: string[] = [];
  let acknowledgeAbort: () => void = () => undefined;
  const listingAborted = new Promise<void>((resolveAbort) => { acknowledgeAbort = resolveAbort; });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const ctxOptions = { ignoreHTTPSErrors: true, serviceWorkers: "block", timezoneId: "UTC", viewport: { width: 1280, height: 900 } };
    const admin = await browser.newContext(ctxOptions);
    const guest = await browser.newContext(ctxOptions);
    const routeContext = async (context: typeof guest) => context.route("**/*", async (route: {
      request(): { url(): string }; abort(): Promise<void>; continue(): Promise<void>;
    }) => {
      const url = route.request().url();
      if (new URL(url).origin === origin) return route.continue();
      fileBlocked.push(url);
      await route.abort();
      if (url === listing) acknowledgeAbort();
    });
    await routeContext(admin);
    await routeContext(guest);
    await admin.addCookies([{ name: "__Host-hsk_shop_owner", value: token, url: origin, httpOnly: true, secure: true, sameSite: "Strict" }]);
    const a = await admin.newPage();
    a.setDefaultTimeout(12_000);
    await a.goto(origin + "/admin/products");
    await a.getByRole("button", { name: shopName }).click();
    const tab = () => a.getByRole("button", { name: "LakLak", exact: true }).click();
    await tab();
    const created = a.waitForResponse((r: { url(): string; status(): number }) => r.url().endsWith("/api/v1/owner/offers") && r.status() === 201);
    await a.getByRole("button", { name: /Лоиҳаи LakLak илова кунед|Добавить черновик LakLak/ }).click();
    const { offer_id: id } = await (await created).json();
    await tab();
    const edit = a.getByTestId("offer-editor-laklak");
    const publish = edit.getByRole("button", { name: /Дар мағоза нашр кунед|Опубликовать в магазине/ });
    assert.equal(await publish.isDisabled(), true);
    await edit.getByRole("spinbutton", { name: /Нарх \(дирам\)|Цена \(дирам\)/ }).fill("4200");
    await edit.getByLabel(/Мавҷудият|Наличие/).selectOption("in_stock");
    await edit.getByRole("spinbutton", { name: /Миқдор|Количество/ }).fill("7");
    await edit.getByLabel(/Пайванди LakLak|Ссылка LakLak/).fill(listing);
    await edit.getByLabel(/Вақти санҷиш|Проверено в/).fill(observed.slice(0, 16));
    await edit.getByLabel(/Санҷиш то кай эътибор дорад|Проверка действительна до/).fill(expires.slice(0, 16));
    const saved = a.waitForResponse((r: { url(): string; status(): number }) => r.url().endsWith(`/api/v1/owner/offers/${id}`) && r.status() === 200);
    await edit.getByRole("button", { name: /^(Захира кардан|Сохранить)$/ }).click();
    const state = (await (await saved).json()).offer;
    assert.equal(state.price_tjs_minor, 4200);
    assert.equal(state.available_qty, 7);
    assert.equal(state.destination_ref, listing);
    assert.ok(state.fresh);
    const published = a.waitForResponse((r: { url(): string; status(): number }) => r.url().endsWith(`/api/v1/owner/offers/${id}/publish`) && r.status() === 200);
    await publish.click();
    const receipt = (await (await published).json()).receipt;
    assert.equal(receipt.website_published, true);
    const p = await guest.newPage();
    p.setDefaultTimeout(12_000);
    await p.goto(origin);
    const card = p.getByTestId(`product-card-${product.productId}`);
    await card.waitFor();
    assert.equal(await card.getAttribute("data-actionable"), "true");
    await card.getByRole("link", { name: shopName }).click();
    const cta = p.locator('[data-testid="product-cta-laklak"]:visible');
    await cta.waitFor();
    assert.equal(await cta.getAttribute("href"), listing);
    assert.equal(await cta.getAttribute("target"), "_blank");
    assert.equal(await p.getByTestId("product-cta-china").count(), 0);
    const intercepted = guest.waitForEvent("request", { predicate: (r: {url(): string}) => r.url() === listing });
    await cta.click();
    await intercepted;
    await listingAborted;
    assert.ok(new URL(p.url()).pathname.endsWith(slug));
    assert.deepEqual(fileBlocked, [listing]);
    assert.equal((await guest.cookies()).some((cookie: { name: string }) => cookie.name.includes("customer")), false);

    // A changed owner observation must not inherit a prior freshness window.
    await tab();
    const invalidated = a.waitForResponse((r: { url(): string; status(): number }) =>
      r.url().endsWith(`/api/v1/owner/offers/${id}`) && r.status() === 200);
    await edit.getByRole("spinbutton", { name: /Нарх \(дирам\)|Цена \(дирам\)/ }).fill("4300");
    await edit.getByRole("button", { name: /^(Захира кардан|Сохранить)$/ }).click();
    const changed = (await (await invalidated).json()).offer;
    assert.equal(changed.price_tjs_minor, 4300);
    assert.equal(changed.observed_at, null);
    assert.equal(changed.expires_at, null);
    assert.equal(changed.fresh, false);
    await p.reload();
    await p.locator('[data-testid="product-cta-unavailable"]:visible').waitFor();
    assert.equal(await p.getByTestId("product-cta-laklak").count(), 0);

    // Defensive ordinary read checks using only isolated verified/published fixtures.
    const disallow = async (sql: string, availability: string | null) => {
      await db.prepare(sql).bind(id).run();
      const response = await guest.request.get(origin + "/api/v1/catalog/products/" + slug);
      assert.equal(response.status(), 200);
      const offer = (await response.json()).skus[0]?.offers[0];
      assert.equal(offer?.availability ?? null, availability);
      if (offer) assert.equal(offer.action, null);
      await p.reload();
      await p.locator('[data-testid="product-cta-unavailable"]:visible').waitFor();
      assert.equal(await p.getByTestId("product-cta-laklak").count(), 0);
    };
    await disallow("UPDATE offers SET availability_state='unknown',available_qty=NULL WHERE id=?", "unknown");
    await disallow("UPDATE offers SET availability_state='in_stock',available_qty=7,observed_at='2026-01-01T00:00:00.000Z',expires_at='2026-01-01T01:00:00.000Z' WHERE id=?", "unknown");
    await disallow("UPDATE offers SET status='UNPUBLISHED' WHERE id=?", null);
    assert.ok(calls.filter((c) => !c.owner).every((c) => c.method === "GET" && !/\/auth\/start|\/customer\/orders|checkout/.test(c.path)));
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>())?.n, 0);
    await admin.close();
    await guest.close();
    console.log(JSON.stringify({ result: "PASS", migrations: migrations.length, guestWrites: 0, shopOrders: 0,
      ownerPosts: calls.filter((c) => c.owner && c.method === "POST").map((c) => c.path.replace(id, ":id")),
      externalRequestsBlockedBeforeNetwork: fileBlocked.length, suppressed: ["unknown","stale","unpublished"] }));
  } finally {
    await browser.close();
  }
} finally {
  if (server) await new Promise<void>((done) => { server?.close(() => done()); });
  await mf.dispose();
}

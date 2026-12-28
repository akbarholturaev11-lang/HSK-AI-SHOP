// Step 4.6: A02.1 product list and A02.2 offer editor on the same domain
// services (S06.01a, S11.02a). Verifies:
//   - Saving two independent channel offers (laklak + china) for one SKU
//   - Stale admin edit returns 409 revision_conflict with zero writes and no
//     stock mutation on LakLak
//   - Pending evidence (unverified supplier sources and open agent jobs) is
//     preserved intact across offer edits and surfaced in A02.1/A02.2
//   - Idempotency replay & key_reused, channel-specific invariants, and
//     unauthorized/non-owner denials
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { adminOfferSchema, adminProductDetailSchema, adminProductSummarySchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, resolveSku } from "../src/catalog";
import { getAdminProduct, listAdminProducts } from "../src/catalog/admin";
import { attachSource } from "../src/catalog/sources";
import { createJob } from "../src/jobs";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

const SHOP = "http://localhost:5173";
let mf: Miniflare;
let db: D1Database;
let ownerCookie = "";
let owner: Principal;
let agentToken = "";
let n = 0;
const key = () => `adm-cat-key-${String(++n).padStart(6, "0")}`;

const env = () => testEnvBindings({ SHOP_DB: db });

function ownerReq(method: string, path: string, body?: unknown, opKey?: string) {
  const headers: Record<string, string> = { Cookie: `__Host-hsk_shop_owner=${ownerCookie}` };
  if (method !== "GET") headers.Origin = SHOP;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (opKey !== undefined) headers["Idempotency-Key"] = opKey;
  return app.request(
    `/api/v1/owner${path}`,
    { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    env(),
  );
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  ownerCookie = (await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 })).token;
  const p = await resolveCredential(db, ownerCookie);
  if (p === null) throw new Error("no owner");
  owner = p;
  agentToken = (await issueCredential(db, { kind: "agent", ref: "codex-a", ttlSeconds: 3600, scopes: ["catalog.prepare"] })).token;
});
afterEach(async () => {
  await mf?.dispose();
});

async function seedProductWithSku() {
  const prod = await createProduct(db, owner, {
    key: key(),
    slug: "hsk1-workbook",
    titleTj: "Дафтари машқи HSK 1",
    titleRu: "Рабочая тетрадь HSK 1",
    scope: "educational",
    categories: ["books"],
  });
  if (prod.outcome !== "applied") throw new Error(prod.outcome);

  const sku = await resolveSku(db, owner, {
    key: key(),
    productId: prod.productId,
    attributes: { edition: "2024" },
    packQty: 1,
  });
  if (sku.outcome !== "created") throw new Error(sku.outcome);

  // Attach an unverified (pending evidence) supplier source to the SKU.
  const src = await attachSource(db, owner, {
    key: key(),
    skuId: sku.skuId,
    provider: "1688",
    listingRef: "item-8801",
    exactVariantRef: "var-1",
    packQty: 1,
    attributes: { edition: "2024" },
    terms: { verifiedUrl: "https://supplier.example/offer/8801", originCountry: "CN", priceMinor: 1500, currency: "CNY" },
  });
  if (src.outcome !== "applied") throw new Error(src.outcome);

  // Also queue a pending catalog job targeting this SKU.
  const job = await createJob(db, owner, {
    key: key(),
    kind: "catalog.prepare_offer",
    targetKind: "sku",
    targetRef: sku.skuId,
    businessKey: `prepare:${sku.skuId}`,
    runner: "agent",
    agentScope: "catalog.prepare",
    priority: "intake",
  });
  if (job.outcome !== "applied") throw new Error(job.outcome);

  return { productId: prod.productId, skuId: sku.skuId, sourceId: src.sourceId, jobId: job.job.id };
}

describe("4.6 A02.1 product list & A02.2 offer editor", () => {
  it("saves two independent offers (laklak and china) for one SKU and preserves pending evidence", async () => {
    const { productId, skuId, sourceId, jobId } = await seedProductWithSku();

    // Create both channel offers via the owner route.
    const createLaklak = await ownerReq("POST", "/offers", { sku_id: skuId, channel: "laklak" }, key());
    expect(createLaklak.status).toBe(201);
    const laklakId = ((await createLaklak.json()) as { offer_id: string }).offer_id;

    const createChina = await ownerReq("POST", "/offers", { sku_id: skuId, channel: "china" }, key());
    expect(createChina.status).toBe(201);
    const chinaId = ((await createChina.json()) as { offer_id: string }).offer_id;

    const now = new Date();
    const observed = new Date(now.getTime() - 60_000).toISOString();
    const expires = new Date(now.getTime() + 24 * 3600_000).toISOString();

    // Edit LakLak offer (verified observation only; Shop never mutates stock on LakLak).
    const editLaklak = await ownerReq(
      "POST",
      `/offers/${laklakId}`,
      {
        expected_revision: 1,
        status: "PUBLISHED",
        price_tjs_minor: 8500,
        availability_state: "in_stock",
        available_qty: 7,
        observed_at: observed,
        expires_at: expires,
        destination_ref: "https://laklak.example/item/hsk1-workbook",
        reason: "Verified on LakLak",
      },
      key(),
    );
    expect(editLaklak.status).toBe(200);
    const laklakOffer = ((await editLaklak.json()) as { offer: unknown }).offer;
    expect(adminOfferSchema.parse(laklakOffer)).toMatchObject({
      id: laklakId,
      channel: "laklak",
      status: "PUBLISHED",
      price_tjs_minor: 8500,
      availability_state: "in_stock",
      available_qty: 7,
      destination_ref: "https://laklak.example/item/hsk1-workbook",
      fresh: true,
      revision: 2,
    });

    // Edit China offer independently on the same SKU.
    const editChina = await ownerReq(
      "POST",
      `/offers/${chinaId}`,
      {
        expected_revision: 1,
        status: "PUBLISHED",
        price_tjs_minor: 6200,
        availability_state: "in_stock",
        observed_at: observed,
        expires_at: expires,
        eta_min_days: 12,
        eta_max_days: 18,
        reason: "China preorder pricing",
      },
      key(),
    );
    expect(editChina.status).toBe(200);
    const chinaOffer = ((await editChina.json()) as { offer: unknown }).offer;
    expect(adminOfferSchema.parse(chinaOffer)).toMatchObject({
      id: chinaId,
      channel: "china",
      status: "PUBLISHED",
      price_tjs_minor: 6200,
      eta_min_days: 12,
      eta_max_days: 18,
      destination_ref: null,
      fresh: true,
      revision: 2,
    });

    // A02.1 list reflects both offers and preserves pending evidence count (1 unverified source + 1 queued job = 2).
    const listRes = await ownerReq("GET", "/products");
    expect(listRes.status).toBe(200);
    const { products } = (await listRes.json()) as { products: unknown[] };
    expect(products).toHaveLength(1);
    expect(adminProductSummarySchema.parse(products[0])).toMatchObject({
      id: productId,
      sku_count: 1,
      offer_count: 2,
      published_offer_count: 2,
      stale_offer_count: 0,
      pending_evidence_count: 2,
    });

    // A02.2 detail preserves the unverified supplier source and open job intact.
    const detailRes = await ownerReq("GET", `/products/${productId}`);
    expect(detailRes.status).toBe(200);
    const detail = adminProductDetailSchema.parse(((await detailRes.json()) as { product: unknown }).product);
    expect(detail.skus).toHaveLength(1);
    expect(detail.skus[0]?.offers.map((o) => o.channel).sort()).toEqual(["china", "laklak"]);
    expect(detail.skus[0]?.sources).toMatchObject([{ id: sourceId, verification_state: "UNVERIFIED", usable: false }]);
    expect(detail.pending_jobs).toMatchObject([{ id: jobId, state: "QUEUED", target_ref: skuId }]);

    // Both edits recorded immutable material revisions in catalog_revisions.
    const revs = await db
      .prepare("SELECT entity_id, material_revision, kind FROM catalog_revisions WHERE entity_type = 'offer' ORDER BY entity_id, material_revision")
      .all<{ entity_id: string; material_revision: number; kind: string }>();
    expect(revs.results).toHaveLength(2);
  });

  it("detects stale admin edits with 409 revision_conflict and leaves LakLak offer untouched", async () => {
    const { skuId } = await seedProductWithSku();
    const made = await createOffer(db, owner, { key: key(), skuId, channel: "laklak" });
    if (made.outcome !== "applied") throw new Error(made.outcome);
    const offerId = made.offerId;

    const now = new Date();
    const observed = new Date(now.getTime() - 60_000).toISOString();
    const expires = new Date(now.getTime() + 24 * 3600_000).toISOString();

    // First edit advances revision 1 -> 2.
    const first = await ownerReq(
      "POST",
      `/offers/${offerId}`,
      {
        expected_revision: 1,
        availability_state: "in_stock",
        available_qty: 4,
        price_tjs_minor: 9000,
        observed_at: observed,
        expires_at: expires,
        destination_ref: "https://laklak.example/item/1",
      },
      key(),
    );
    expect(first.status).toBe(200);

    // Stale edit still passes expected_revision: 1 -> 409 revision_conflict, zero writes.
    const stale = await ownerReq(
      "POST",
      `/offers/${offerId}`,
      {
        expected_revision: 1,
        availability_state: "out_of_stock",
        available_qty: 0,
      },
      key(),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: { code: "revision_conflict" } });

    // Confirm LakLak offer state and revision were not mutated by the stale edit.
    const row = await db
      .prepare("SELECT revision, availability_state, available_qty, price_tjs_minor FROM offers WHERE id = ?")
      .bind(offerId)
      .first<{ revision: number; availability_state: string; available_qty: number | null; price_tjs_minor: number | null }>();
    expect(row).toEqual({ revision: 2, availability_state: "in_stock", available_qty: 4, price_tjs_minor: 9000 });

    // No extra catalog_revisions or outbox_events rows were written.
    const revCount = await db
      .prepare("SELECT COUNT(*) AS n FROM catalog_revisions WHERE entity_type = 'offer' AND entity_id = ?")
      .bind(offerId)
      .first<{ n: number }>();
    expect(revCount?.n).toBe(1);
    const outboxCount = await db.prepare("SELECT COUNT(*) AS n FROM outbox_events").first<{ n: number }>();
    expect(outboxCount?.n).toBe(0);
  });

  it("enforces idempotency replay, key_reused, channel invariants, and owner-only access", async () => {
    const { skuId } = await seedProductWithSku();
    const made = await createOffer(db, owner, { key: key(), skuId, channel: "china" });
    if (made.outcome !== "applied") throw new Error(made.outcome);
    const offerId = made.offerId;

    // China offer rejects destination_ref (LakLak only).
    const badDest = await ownerReq(
      "POST",
      `/offers/${offerId}`,
      { expected_revision: 1, destination_ref: "https://laklak.example/wrong" },
      key(),
    );
    expect(badDest.status).toBe(400);

    // Replay returns the exact prior result; same key with different body returns 409 operation_key_reused.
    const opKey = key();
    const body = { expected_revision: 1, price_tjs_minor: 5500, eta_min_days: 10, eta_max_days: 15 };
    const first = await ownerReq("POST", `/offers/${offerId}`, body, opKey);
    expect(first.status).toBe(200);
    const firstJson = await first.json();
    const replay = await ownerReq("POST", `/offers/${offerId}`, body, opKey);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(firstJson);

    const reused = await ownerReq("POST", `/offers/${offerId}`, { ...body, price_tjs_minor: 5600 }, opKey);
    expect(reused.status).toBe(409);
    expect(await reused.json()).toEqual({ error: { code: "operation_key_reused" } });

    // Agent credential is refused on owner catalog routes.
    const agentAttempt = await app.request(
      "/api/v1/owner/products",
      { headers: { Authorization: `Bearer ${agentToken}` } },
      env(),
    );
    expect(agentAttempt.status).toBe(401);
  });
});

it("creates precisely one owner-only private catalog draft through the actual owner route", async () => {
  const old = await seedProductWithSku();
  const path = "/api/v1/owner/products";
  const body = {
    slug: "owner-form-hsk-workbook",
    title_tj: "Дафтари нав", title_ru: "Новая тетрадь",
    description_tj: "Дафтари машқ", categories: ["books"],
  };
  const post = (headers: Record<string, string>) => app.request(path, {
    method: "POST", headers: { Origin: SHOP, "Content-Type": "application/json", "Idempotency-Key": key(), ...headers },
    body: JSON.stringify(body),
  }, env());

  expect((await post({})).status).toBe(401);
  expect((await post({ Cookie: `__Host-hsk_shop_owner=${agentToken}` })).status).toBe(403);
  expect((await post({ Authorization: `Bearer ${agentToken}` })).status).toBe(401);
  expect((await post({ Cookie: `__Host-hsk_shop_owner=${ownerCookie}`, Origin: "https://foreign.test.invalid" })).status).toBe(403);
  expect((await ownerReq("POST", "/products", body)).status).toBe(400);
  expect((await ownerReq("POST", "/products", { ...body, categories: ["inactive-not-found"] }, key())).status).toBe(400);
  expect((await ownerReq("POST", "/products", { ...body, slug: "x" }, key())).status).toBe(400);
  expect((await ownerReq("POST", "/products", { ...body, status: "PUBLISHED", price_tjs_minor: 1000 }, key())).status).toBe(400);

  const opKey = key();
  const [a, b] = await Promise.all([
    ownerReq("POST", "/products", body, opKey),
    ownerReq("POST", "/products", body, opKey),
  ]);
  expect([a.status, b.status].sort()).toEqual([200, 201]);
  const saved = await a.json() as { product_id: string };
  expect(await b.json()).toEqual(saved);
  expect(saved.product_id).toMatch(/^prd_[A-Za-z0-9_-]{22}$/);
  expect((await ownerReq("POST", "/products", body, key())).status).toBe(409);
  expect((await ownerReq("POST", "/products", { ...body, slug: "different-draft" }, opKey)).status).toBe(409);
  const detail = await ownerReq("GET", `/products/${saved.product_id}`);
  expect(await detail.json()).toMatchObject({ product: {
    slug: body.slug, title_tj: body.title_tj, title_ru: body.title_ru, description_tj: body.description_tj,
    scope: "educational", status: "DRAFT", categories: ["books"], skus: [],
  } });
  expect((await app.request("/api/v1/catalog/products/" + body.slug, {}, env())).status).toBe(404);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM products").first("n")).toBe(2);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM skus WHERE product_id = ?").bind(old.productId).first("n")).toBe(1);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM offers").first("n")).toBe(0);
}, 30_000);

it("resolves a direct owner's exact product variant without modifying stock, offers or an older SKU", async () => {
  const original = await seedProductWithSku();
  const path = `/products/${original.productId}/variants`;
  const input = { pack_qty: 2, attributes: { model: "Ａ５" }, barcode: "123456789012" };
  const malformed = (body: unknown) => ownerReq("POST", path, body, key());
  expect((await ownerReq("POST", path, input)).status).toBe(400);
  expect((await malformed({ ...input, price_tjs_minor: 2000 })).status).toBe(400);
  expect((await malformed({ ...input, attributes: { model: "" } })).status).toBe(400);
  expect((await app.request("/api/v1/owner" + path, { method: "POST", headers: {
    Origin: SHOP, "Content-Type": "application/json", "Idempotency-Key": key(),
    Cookie: `__Host-hsk_shop_owner=${agentToken}`,
  }, body: JSON.stringify(input) }, env())).status).toBe(403);

  const op = key();
  const [a,b] = await Promise.all([ownerReq("POST",path,input,op),ownerReq("POST",path,input,op)]);
  expect([a.status,b.status].sort()).toEqual([200,201]);
  const resolved = await a.json() as {sku_id:string};
  expect(await b.json()).toMatchObject({ sku_id: resolved.sku_id });
  const match = await ownerReq("POST",path,{ ...input, attributes: { model: "a5" } },key());
  expect(match.status).toBe(200);
  expect(await match.json()).toEqual({ sku_id: resolved.sku_id, outcome:"matched" });
  const conflict = await ownerReq("POST",path,{ ...input, attributes: { model: "a6" } },op);
  expect(conflict.status).toBe(409);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM skus").first("n")).toBe(2);
  expect(await db.prepare("SELECT revision FROM skus WHERE id=?").bind(original.skuId).first("revision")).toBe(1);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM offers").first("n")).toBe(0);
  await db.prepare("UPDATE skus SET status='RETIRED' WHERE id=?").bind(resolved.sku_id).run();
  expect((await ownerReq("POST",path,input,key())).status).toBe(409);
  expect((await ownerReq("POST",path,{ pack_qty: 2, attributes: {model:"a5"} },key())).status).toBe(409);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM skus").first("n")).toBe(2);
}, 30_000);

it("reads exact Shop-owned SKU movement evidence without treating neighboring or unsupported stock as sellable", async () => {
  const { productId, skuId } = await seedProductWithSku();
  const other = await resolveSku(db, owner, { key: key(), productId, packQty: 3, attributes: { edition: "2025" } });
  if (other.outcome !== "created") throw Error("no neighbor fixture");
  const source = "ev_fixture_stock_title_proof";
  const stamp = new Date().toISOString();
  await db.prepare(`INSERT INTO evidence_objects
    (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
    VALUES (?,'supplier_document','owner',?,'application/pdf',1,?,?,?)`)
    .bind(source, owner.ref, "a".repeat(64), `evidence/${source}`, key()).run();
  for (const [id, sku, proof, ownership, available] of [
    ["lot_stock_a", skuId, source, "shop_owned", 7],
    ["lot_stock_b", skuId, "ev_missing_record_a", "shop_owned", 80],
    ["lot_stock_c", skuId, "ev_missing_record_b", "principal_owned", 99],
    ["lot_stock_d", other.skuId, "ev_missing_record_c", "shop_owned", 125],
  ] as const) {
    await db.prepare(`INSERT INTO stock_lots
      (id,sku,location,ownership_kind,custody_state,title_verified,qty_initial,qty_available,unit_cost_minor,intake_at,evidence_ref,actor_ref,last_operation_key)
      VALUES (?,?,'dushanbe_warehouse',?,'sellable',1,?,?,100,?,?,?,?)`)
      .bind(id, sku, ownership, available, available, stamp, proof, owner.ref, key()).run();
    await db.prepare(`INSERT INTO stock_movements
      (id,movement_key,lot_id,sku,kind,qty,unit_cost_minor,total_cost_minor,source_path,reference_id,actor_ref,occurred_at)
      VALUES (?, ?, ?, ?, 'intake', ?, 100, ?, 'manual_owner','hidden_fixture_reference','hidden_fixture_actor',?)`)
      .bind(`fixture_move_${id}`, key(), id, sku, available, available * 100, stamp).run();
  }
  const path = `/skus/${skuId}/stock-ledger`;
  const response = await ownerReq("GET", path);
  expect(response.status).toBe(200);
  const raw = await response.text();
  expect(raw).not.toMatch(/hidden_fixture|evidence_ref|unit_cost/);
  expect(JSON.parse(raw)).toMatchObject({
    counts: { lots: 2, unsupported_lots: 1, sellable: 7, reserved: 0, inbound: 0, damaged: 0 },
    movements: expect.arrayContaining([{ kind: "intake", qty: 7, source_path: "manual_owner", occurred_at: stamp, location: "dushanbe_warehouse" }]),
  });
  expect(JSON.parse(raw).movements.map((record: { qty: number }) => record.qty).sort((a: number,b:number)=>a-b)).toEqual([7, 80]);
  expect((await app.request(`/api/v1/owner${path}`, { headers: { Cookie: `__Host-hsk_shop_owner=${agentToken}` } }, env())).status).toBe(403);
  expect((await ownerReq("GET", "/skus/sku_bbbbbbbbbbbbbbbbbbbbbb/stock-ledger")).status).toBe(404);
  expect((await ownerReq("POST", path, {}, key())).status).toBe(404);
});

it("reads the owner's list and one product in one database trip, however many products there are", async () => {
  const first = await seedProductWithSku();
  const made = (await ownerReq("POST", "/offers", { sku_id: first.skuId, channel: "laklak" }, key()));
  const { offer_id } = (await made.json()) as { offer_id: string };
  await ownerReq("POST", `/offers/${offer_id}`, { expected_revision: 1, price_tjs_minor: 8500 }, key());
  const second = await createProduct(db, owner, {
    key: key(), slug: "second", titleTj: "Дуюм", titleRu: "Второй", scope: "educational", categories: ["books"],
  });
  expect(second.outcome).toBe("applied");
  let trips = 0;
  const counted = new Proxy(db, { get(target, name) {
    if (name === "batch") return (statements: D1PreparedStatement[]) => { trips += 1; return target.batch(statements); };
    const value = Reflect.get(target, name) as unknown;
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
  } });
  const list = await listAdminProducts(counted, owner);
  if (list.outcome !== "ok") throw new Error(list.outcome);
  expect(trips).toBe(1);
  expect(list.products).toHaveLength(2);
  expect(list.products.find((p) => p.id === first.productId)).toMatchObject({
    sku_count: 1, offer_count: 1, stale_offer_count: 1, pending_evidence_count: 2, photo_id: null, price_tjs_minor: 8500,
  });
  expect(list.products.find((p) => p.slug === "second")).toMatchObject({ sku_count: 0, offer_count: 0, pending_evidence_count: 0, price_tjs_minor: null });
  const one = await getAdminProduct(counted, owner, first.productId);
  expect(trips).toBe(2);
  if (one.outcome !== "ok") throw new Error(one.outcome);
  expect(one.product.skus[0]).toMatchObject({ id: first.skuId, offers: [{ id: offer_id, price_tjs_minor: 8500 }], sources: [{ id: first.sourceId }] });
  expect(one.product.pending_jobs.map((job) => job.id)).toEqual([first.jobId]);
});

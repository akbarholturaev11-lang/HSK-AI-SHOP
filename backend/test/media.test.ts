// Step 5.2. SKU media provenance, rights and approved square 1:1 WebP
// integration tests (PLAN S06.05a).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import {
  publicHomeResponseSchema,
  publicProductDetailResponseSchema,
  publicSearchResponseSchema,
  publicSkuMediaSchema,
  skuMediaSchema,
} from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, resolveSku } from "../src/catalog";
import { editOffer } from "../src/catalog/admin";
import { publishWebsiteOffer } from "../src/catalog/publication";
import { attachSource } from "../src/catalog/sources";
import { loadEvidence } from "../src/evidence/store";
import { listPublicSkuMedia } from "../src/media";
import { exportFixture, resolveQuarantine, restoreFixture } from "../src/recovery";
import { readWebpSize } from "../src/media/webp";
import { encodeSquareVp8lWebp, inspectWebpSquare } from "./webp-fixture";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";

const ORIGIN = "http://localhost:5173";

// Minimal valid PDF bytes for testing non-image rejection.
const TINY_PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

// Build a valid 2x2 uncompressed-filter-0 RGB PNG with an exact RGB color.
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

async function solidRgbPng(r: number, g: number, b: number): Promise<Uint8Array> {
  const width = 2;
  const height = 2;
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width);
  iv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3);
    raw[row] = 0; // filter None
    for (let x = 0; x < width; x++) {
      raw[row + 1 + x * 3] = r;
      raw[row + 1 + x * 3 + 1] = g;
      raw[row + 1 + x * 3 + 2] = b;
    }
  }
  const cs = new CompressionStream("deflate");
  const w = cs.writable.getWriter();
  void w.write(raw);
  void w.close();
  const idat = new Uint8Array(await new Response(cs.readable).arrayBuffer());

  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;
let ownerCookie = "";
let owner: Principal;
let keySeq = 0;
const key = (tag: string) => `media_52_${tag}_${String(++keySeq).padStart(4, "0")}`;

const env = (database = db) => testEnvBindings({ SHOP_DB: database, SHOP_MEDIA: media });

function ownerReq(method: string, path: string, body?: unknown, opKey?: string, database = db) {
  const headers: Record<string, string> = { Cookie: `__Host-hsk_shop_owner=${ownerCookie}` };
  if (method !== "GET") headers.Origin = ORIGIN;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (opKey !== undefined) headers["Idempotency-Key"] = opKey;
  return app.request(
    `/api/v1/owner${path}`,
    { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    env(database),
  );
}

async function uploadFile(bytes: Uint8Array, contentType: string, kind: "listing_capture" | "supplier_document") {
  const res = await app.request(
    `/api/v1/owner/evidence?kind=${kind}`,
    {
      method: "POST",
      headers: {
        Cookie: `__Host-hsk_shop_owner=${ownerCookie}`,
        Origin: ORIGIN,
        "Content-Type": contentType,
        "Idempotency-Key": key("ev"),
      },
      body: bytes,
    },
    env(),
  );
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string };
}

async function seedSkuWithSource() {
  const prod = await createProduct(db, owner, {
    key: key("prd"),
    slug: "hsk-notebook-red",
    titleTj: "Дафтари HSK сурх",
    titleRu: "Тетрадь HSK красная",
    descriptionTj: "Дафтар барои машқи навиштан.",
    descriptionRu: "Тетрадь для практики письма.",
    scope: "educational",
    categories: ["writing"],
  });
  if (prod.outcome !== "applied") throw new Error("expected product");
  const sku = await resolveSku(db, owner, {
    key: key("sku"),
    productId: prod.productId,
    attributes: { color: "cinnabar" },
    packQty: 1,
  });
  if (sku.outcome !== "created") throw new Error("expected sku");
  const srcEv = await uploadFile(encodeSquareVp8lWebp(512, { r: 200, g: 62, b: 43 }), "image/webp", "listing_capture");
  const src = await attachSource(db, owner, {
    key: key("src"),
    skuId: sku.skuId,
    provider: "1688",
    listingRef: "9901",
    exactVariantRef: "cinnabar-1",
    packQty: 1,
    attributes: { color: "cinnabar" },
    terms: {
      verifiedUrl: "https://1688.example/offer/9901.html",
      originCountry: "CN",
      priceMinor: 1200,
      currency: "CNY",
      availability: "in_stock",
      qty: 50,
    },
    observation: {
      evidenceRef: srcEv.id,
      // Observations expire; this fixture represents a freshly captured listing.
      observedAt: new Date(),
    },
  });
  if (src.outcome !== "applied") throw new Error(`expected source: ${src.outcome}`);
  return { productId: prod.productId, skuId: sku.skuId, sourceId: src.sourceId, evidenceId: srcEv.id };
}

function publicMediaEnv(database: D1Database, bucket: R2Bucket, enabled = true) {
  return testEnvBindings({
    SHOP_DB: database, SHOP_MEDIA: bucket, RELEASE_FLAGS: enabled ? '{"catalog.laklak":true}' : "{}",
  });
}

async function guestFavoriteReader(database: D1Database, bucket: R2Bucket, productId: string, now: Date) {
  const customer = "cus_guest_webp_fixture";
  await database.batch([
    database.prepare("INSERT INTO customers (id,status,created_at,updated_at) VALUES (?,'active',?,?)")
      .bind(customer, now.toISOString(), now.toISOString()),
    database.prepare("INSERT INTO customer_favorites (id,customer_id,product_id,created_at) VALUES ('fav_guest_webp_fixture',?,?,?)")
      .bind(customer, productId, now.toISOString()),
  ]);
  const buyer = await issueCredential(database, { kind: "customer", ref: customer, ttlSeconds: 900 });
  return (enabled = true) => app.request("/api/v1/customer/favorites", {
    headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${buyer.token}` },
  }, publicMediaEnv(database, bucket, enabled));
}

async function publishGuestWebpFixture() {
  const { productId, skuId, sourceId, evidenceId } = await seedSkuWithSource();
  const catalogEnv = (enabled = true) => publicMediaEnv(db, media, enabled);
  const guest = (path: string, enabled = true) => app.request(path, {}, catalogEnv(enabled));
  const detailPath = "/api/v1/catalog/products/hsk-notebook-red";
  const detail = async (enabled = true) => {
    const response = await guest(detailPath, enabled);
    expect(response.status).toBe(200);
    return publicProductDetailResponseSchema.parse(await response.json());
  };
  const boundResponse = await ownerReq("POST", "/media", {
    sku_id: skuId, source_id: sourceId, evidence_id: evidenceId, rights_state: "VERIFIED_OWNED",
  }, key("guest_webp_bind"));
  expect(boundResponse.status).toBe(201);
  const pending = skuMediaSchema.parse(((await boundResponse.json()) as { media: unknown }).media);
  const imagePath = `/api/v1/catalog/media/${pending.id}.webp`;
  expect((await guest(imagePath)).status).toBe(404);
  const reviewPath = `/media/${pending.id}/review`;
  const review = await ownerReq("POST", reviewPath, {
    expected_revision: pending.revision, rights_state: "VERIFIED_OWNED", accuracy_state: "APPROVED",
    accuracy_blocker: null, alt_tj: "Дафтари сурх", alt_ru: "Красная тетрадь",
  }, key("guest_webp_approve"));
  expect(review.status).toBe(200);
  const approved = skuMediaSchema.parse(((await review.json()) as { media: unknown }).media);
  expect((await ownerReq("GET", `/media/${approved.id}/webp`)).status).toBe(200);
  expect((await guest(imagePath)).status).toBe(404);

  const created = await createOffer(db, owner, { key: key("guest_webp_offer"), skuId, channel: "laklak" });
  if (created.outcome !== "applied") throw new Error("fixture offer was not created");
  const now = new Date();
  const edited = await editOffer(db, owner, {
    key: key("guest_webp_offer_terms"), offerId: created.offerId, expectedRevision: 1,
    priceTjsMinor: 3900, availabilityState: "in_stock", availableQty: 2,
    destinationRef: "https://laklak.tj/tg/products/900000000001",
    observedAt: now.toISOString(), expiresAt: new Date(now.getTime() + 12 * 3_600_000).toISOString(), now,
  });
  if (edited.outcome !== "applied") throw new Error("fixture offer did not pass verified settings");
  const published = await publishWebsiteOffer(db, owner, {
    key: key("guest_webp_publish"), offerId: created.offerId, expectedRevision: edited.offer.revision, now,
    pricePolicy: () => ({ ok: true, policyRevision: 1, contributionMarginBps: 3000 }),
  });
  expect(published).toMatchObject({ outcome: "published", receipt: { website_published: true, channel: "laklak" } });
  return { productId, skuId, evidenceId, catalogEnv, guest, detailPath, detail, imagePath, reviewPath, approved, offerId: created.offerId, now };
}

beforeEach(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  ownerCookie = (await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 })).token;
  const p = await resolveCredential(db, ownerCookie);
  if (p === null) throw new Error("no owner");
  owner = p;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("step 5.2 — SKU media provenance, rights and square 1:1 WebP (S06.05a)", () => {
  it("preserves exact RGB color in square 1:1 WebP and localized TJ/RU alt text only after rights & accuracy approval", async () => {
    const { skuId, sourceId, evidenceId } = await seedSkuWithSource();

    // 1. Bind original evidence + versioned supplier source -> starts PENDING, NOT publicly renderable.
    const bindRes = await ownerReq(
      "POST",
      "/media",
      {
        sku_id: skuId,
        evidence_id: evidenceId,
        source_id: sourceId,
        rights_state: "VERIFIED_OWNED",
        exact_color: "#c83e2b",
      },
      key("bind"),
    );
    expect(bindRes.status).toBe(201);
    const bound = skuMediaSchema.parse(((await bindRes.json()) as { media: unknown }).media);
    expect(bound.status).toBe("PENDING");
    expect(bound.source_id).toBe(sourceId);
    expect(bound.source_material_revision).toBe(1);
    expect(bound.public_renderable).toBe(false);
    expect(bound.webp_sha256).toBeNull();

    // Before approval: public list is empty and /webp returns 404.
    expect(await listPublicSkuMedia(db, skuId)).toEqual([]);
    const preWebp = await ownerReq("GET", `/media/${bound.id}/webp`);
    expect(preWebp.status).toBe(404);

    // Approving without localized TJ/RU alt text is refused.
    const missingAlt = await ownerReq(
      "POST",
      `/media/${bound.id}/review`,
      {
        expected_revision: bound.revision,
        rights_state: "VERIFIED_OWNED",
        accuracy_state: "APPROVED",
        accuracy_blocker: null,
        alt_tj: "Дафтари сурхи HSK",
      },
      key("no_ru_alt"),
    );
    expect(missingAlt.status).toBe(400);

    // 2. Owner approves rights + accuracy with TJ & RU alt text -> generates lossless square 1:1 WebP.
    const approveRes = await ownerReq(
      "POST",
      `/media/${bound.id}/review`,
      {
        expected_revision: bound.revision,
        rights_state: "VERIFIED_OWNED",
        accuracy_state: "APPROVED",
        accuracy_blocker: null,
        alt_tj: "Дафтари HSK бо муқоваи сурх (#c83e2b)",
        alt_ru: "Тетрадь HSK в красной обложке (#c83e2b)",
      },
      key("approve"),
    );
    expect(approveRes.status).toBe(200);
    const approved = skuMediaSchema.parse(((await approveRes.json()) as { media: unknown }).media);
    expect(approved.status).toBe("APPROVED");
    expect(approved.public_renderable).toBe(true);
    expect(approved.webp_width).toBe(512);
    expect(approved.webp_height).toBe(512);
    expect(approved.preserved_rgb).toBeNull();
    expect(approved.webp_sha256).not.toBeNull();

    // Verify served WebP bytes are square 1:1 and preserve exact RGB (200, 62, 43).
    const webpRes = await ownerReq("GET", `/media/${approved.id}/webp`);
    expect(webpRes.status).toBe(200);
    expect(webpRes.headers.get("Content-Type")).toBe("image/webp");
    const webpBytes = new Uint8Array(await webpRes.arrayBuffer());
    const inspected = inspectWebpSquare(webpBytes);
    expect(inspected).toEqual({ width: 512, height: 512, rgb: { r: 200, g: 62, b: 43 } });

    // Public rendering list includes only approved square WebP + TJ/RU alt text, never evidence_id.
    const pub = await listPublicSkuMedia(db, skuId);
    expect(pub).toHaveLength(1);
    const pubItem = publicSkuMediaSchema.parse(pub[0]);
    expect(pubItem.alt_tj).toBe("Дафтари HSK бо муқоваи сурх (#c83e2b)");
    expect(pubItem.alt_ru).toBe("Тетрадь HSK в красной обложке (#c83e2b)");
    expect(pubItem.width).toBe(512);
    expect(pubItem.height).toBe(512);
    expect("evidence_id" in pubItem).toBe(false);
  });

  it("publishes the owner's square picture of the bound photo, never a made-up one", async () => {
    const { skuId } = await seedSkuWithSource();
    const photo = await uploadFile(await solidRgbPng(10, 120, 60), "image/png", "listing_capture");
    const bound = skuMediaSchema.parse(((await (await ownerReq("POST", "/media", {
      sku_id: skuId, evidence_id: photo.id, rights_state: "VERIFIED_OWNED",
    }, key("photo_bind"))).json()) as { media: unknown }).media);
    const approve = (square?: string, tag = "photo_approve") => ownerReq("POST", `/media/${bound.id}/review`, {
      expected_revision: bound.revision, rights_state: "VERIFIED_OWNED", accuracy_state: "APPROVED", accuracy_blocker: null,
      alt_tj: "Дафтар", alt_ru: "Тетрадь", ...(square === undefined ? {} : { square_evidence_id: square }),
    }, key(tag));
    // A plain photo alone has no square picture, so there is nothing to publish.
    expect((await approve()).status).toBe(400);
    const small = await uploadFile(encodeSquareVp8lWebp(100, { r: 1, g: 2, b: 3 }), "image/webp", "listing_capture");
    const document = await uploadFile(encodeSquareVp8lWebp(600, { r: 1, g: 2, b: 3 }), "image/webp", "supplier_document");
    for (const wrong of [small.id, document.id, photo.id, "ev_AAAAAAAAAAAAAAAAAAAAAA"]) expect((await approve(wrong)).status).toBe(400);
    expect((await media.list({ prefix: "media/" })).objects).toHaveLength(0);

    const picture = encodeSquareVp8lWebp(1080, { r: 11, g: 121, b: 61 });
    const square = await uploadFile(picture, "image/webp", "listing_capture");
    expect((await approve(square.id)).status).toBe(200);
    const served = await ownerReq("GET", `/media/${bound.id}/webp`);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(picture);
    expect(await listPublicSkuMedia(db, skuId)).toMatchObject([{ width: 1080, height: 1080 }]);
  });

  it("reads the size of every still WebP form", () => {
    const file = (form: string, data: number[]) => new Uint8Array([
      ...new TextEncoder().encode("RIFF"), 0, 0, 0, 0, ...new TextEncoder().encode("WEBP" + form), data.length, 0, 0, 0, ...data,
    ]);
    expect(readWebpSize(file("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x38, 0x04, 0x38, 0x04, 0]))).toEqual({ width: 1080, height: 1080 });
    expect(readWebpSize(file("VP8X", [0, 0, 0, 0, 0x37, 0x04, 0, 0xcf, 0x02, 0]))).toEqual({ width: 1080, height: 720 });
    expect(readWebpSize(file("VP8X", [0x02, 0, 0, 0, 0x37, 0x04, 0, 0x37, 0x04, 0]))).toBeNull();
    expect(readWebpSize(encodeSquareVp8lWebp(1080, { r: 0, g: 0, b: 0 }))).toEqual({ width: 1080, height: 1080 });
  });

  it("retains the approved image when the D1 review commits but its response is lost", async () => {
    const { skuId, sourceId, evidenceId } = await seedSkuWithSource();
    const boundResponse = await ownerReq("POST", "/media", {
      sku_id: skuId, source_id: sourceId, evidence_id: evidenceId, rights_state: "VERIFIED_OWNED",
    }, key("lost_review_bind"));
    expect(boundResponse.status).toBe(201);
    const bound = skuMediaSchema.parse(((await boundResponse.json()) as { media: unknown }).media);
    const path = `/media/${bound.id}/review`;
    const imagePath = `/media/${bound.id}/webp`;
    const operationKey = key("lost_review_approve");
    const review = {
      expected_revision: bound.revision, rights_state: "VERIFIED_OWNED", accuracy_state: "APPROVED",
      accuracy_blocker: null, alt_tj: "Дафтари сурх", alt_ru: "Красная тетрадь",
    };
    expect((await ownerReq("GET", imagePath)).status).toBe(404);
    expect(await listPublicSkuMedia(db, skuId)).toEqual([]);

    let lostAfterCommit = false;
    const lostResponseDb = new Proxy(db, {
      get(target, property) {
        if (property === "batch") return async (statements: D1PreparedStatement[]) => {
          await target.batch(statements);
          lostAfterCommit = true;
          throw new Error("synthetic lost D1 media review response");
        };
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const lost = await ownerReq("POST", path, review, operationKey, lostResponseDb);
    expect(lost.status).toBe(500);
    expect(lostAfterCommit).toBe(true);
    const current = await db.prepare("SELECT status,revision,webp_object_key FROM sku_media WHERE id = ?")
      .bind(bound.id).first<{ status: string; revision: number; webp_object_key: string }>();
    if (!current) throw new Error("committed review not found");
    expect(current).toMatchObject({ status: "APPROVED", revision: bound.revision + 1 });
    expect(await listPublicSkuMedia(db, skuId)).toMatchObject([{ id: bound.id, alt_tj: review.alt_tj, alt_ru: review.alt_ru }]);
    const served = await ownerReq("GET", imagePath);
    expect({ status: served.status, retained: (await media.head(current.webp_object_key)) !== null })
      .toEqual({ status: 200, retained: true });
    expect(served.headers.get("Content-Type")).toBe("image/webp");
    expect(inspectWebpSquare(new Uint8Array(await served.arrayBuffer())))
      .toEqual({ width: 512, height: 512, rgb: { r: 200, g: 62, b: 43 } });

    const replay = await ownerReq("POST", path, review, operationKey);
    expect(replay.status).toBe(200);
    expect(skuMediaSchema.parse(((await replay.json()) as { media: unknown }).media).revision).toBe(current.revision);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM operation_journal WHERE operation_key = ?").bind(operationKey).first("n")).toBe(1);

    const conflict = await ownerReq("POST", path, review, key("known_review_conflict"));
    expect(conflict.status).toBe(409);
    expect((await media.list({ prefix: "media/" })).objects.map((object) => object.key)).toEqual([current.webp_object_key]);
    expect((await ownerReq("GET", imagePath)).status).toBe(200);
    const original = await loadEvidence(db, evidenceId);
    if (!original) throw new Error("fixture original missing");
    expect(await media.head(original.object_key)).not.toBeNull();
  }, 20_000);

  it("keeps a photo's bytes next to the buyer but asks every time whether it may be shown", async () => {
    const { catalogEnv, imagePath, offerId } = await publishGuestWebpFixture();
    const kept = new Map<string, Response>();
    vi.stubGlobal("caches", { default: {
      match: (place: string) => Promise.resolve(kept.get(place)?.clone()),
      put: (place: string, response: Response) => { kept.set(place, response); return Promise.resolve(); },
    } });
    try {
      const later: Promise<unknown>[] = [];
      const ctx = { waitUntil: (work: Promise<unknown>) => { later.push(work); }, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
      let reads = 0;
      const store = { get: (name: string) => { reads += 1; return media.get(name); } } as unknown as R2Bucket;
      const ask = async () => {
        const response = await app.request(imagePath, {}, { ...catalogEnv(), SHOP_MEDIA: store }, ctx);
        await Promise.all(later);
        return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
      };
      const first = await ask();
      const second = await ask();
      expect([first.status, second.status, reads, kept.size]).toEqual([200, 200, 1, 1]);
      expect(second.bytes).toEqual(first.bytes);
      expect(inspectWebpSquare(second.bytes)).toMatchObject({ width: 512, height: 512 });
      await db.prepare("UPDATE offers SET status='UNPUBLISHED' WHERE id=?").bind(offerId).run();
      expect((await ask()).status).toBe(404);
    } finally { vi.unstubAllGlobals(); }
  }, 20_000);

  it("serves the exact advertised guest WebP only while its approved SKU is publicly visible", async () => {
    const { productId, skuId, evidenceId, catalogEnv, guest, detailPath, detail, imagePath, reviewPath, approved, offerId, now }
      = await publishGuestWebpFixture();
    const item = (await detail()).skus[0];
    expect(item?.media).toMatchObject([{ id: approved.id, url: imagePath, alt_tj: "Дафтари сурх", alt_ru: "Красная тетрадь" }]);
    const advertisedUrl = item?.media[0]?.url;
    if (!advertisedUrl) throw new Error("published fixture did not advertise the derivative");
    const rendered = await guest(advertisedUrl);
    expect(rendered.status).toBe(200);
    expect(rendered.headers.get("Content-Type")).toBe("image/webp");
    expect(rendered.headers.get("Cache-Control")).toBe("public, max-age=86400");
    expect(rendered.headers.get("Cross-Origin-Resource-Policy")).toBe("cross-origin");
    expect(rendered.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect((await app.request(advertisedUrl, { method: "POST" }, catalogEnv())).status).toBe(405);
    expect(inspectWebpSquare(new Uint8Array(await rendered.arrayBuffer())))
      .toEqual({ width: 512, height: 512, rgb: { r: 200, g: 62, b: 43 } });
    expect(await (await guest(`/api/v1/catalog/media/${evidenceId}.webp`)).json()).toMatchObject({ error: { code: "not_found" } });
    expect((await guest(`/api/v1/owner/media/${approved.id}/webp`)).status).toBe(401);
    expect((await guest(`/api/v1/owner/evidence/${evidenceId}`)).status).toBe(401);

    const home = publicHomeResponseSchema.parse(await (await guest("/api/v1/catalog/home")).json());
    expect(home.laklak_items.find((row) => row.sku_id === skuId)?.image_url).toBe(imagePath);
    const search = publicSearchResponseSchema.parse(await (await guest("/api/v1/catalog/search?q=HSK")).json());
    expect(search.items.find((row) => row.sku_id === skuId)?.image_url).toBe(imagePath);

    const favorites = await guestFavoriteReader(db, media, productId, now);
    expect(await (await favorites()).json()).toMatchObject({ items: [{ offers: [{ image: { url: imagePath } }] }] });

    expect((await guest(imagePath, false)).status).toBe(404);
    expect((await detail(false)).skus[0]?.media).toEqual([]);
    expect(await (await favorites(false)).json()).toMatchObject({ items: [{ offers: [] }] });
    await db.prepare("UPDATE offers SET status='UNPUBLISHED' WHERE id=?").bind(offerId).run();
    expect((await guest(imagePath)).status).toBe(404);
    expect((await detail()).skus[0]?.media).toEqual([]);
    await db.prepare("UPDATE offers SET status='PUBLISHED' WHERE id=?").bind(offerId).run();
    await db.prepare("UPDATE skus SET status='RETIRED' WHERE id=?").bind(skuId).run();
    expect((await guest(imagePath)).status).toBe(404);
    expect((await detail()).skus).toEqual([]);
    await db.prepare("UPDATE skus SET status='ACTIVE' WHERE id=?").bind(skuId).run();
    await db.prepare("UPDATE products SET status='UNPUBLISHED' WHERE id=?").bind(productId).run();
    expect((await guest(detailPath)).status).toBe(404);
    expect((await guest(imagePath)).status).toBe(404);
    await db.prepare("UPDATE products SET status='PUBLISHED' WHERE id=?").bind(productId).run();
    expect((await ownerReq("POST", reviewPath, {
      expected_revision: approved.revision, rights_state: "DENIED", accuracy_state: "PENDING",
    }, key("guest_webp_deny"))).status).toBe(200);
    expect((await detail()).skus[0]?.media).toEqual([]);
    expect((await guest(imagePath)).status).toBe(404);
  }, 25_000);

  it.each(["missing_media", "media_mismatch"] as const)(
    "withholds restored public media while source evidence has an open %s quarantine",
    async (kind) => {
      const { productId, skuId, evidenceId, approved, imagePath, detailPath, guest, now } = await publishGuestWebpFixture();
      expect((await guest(imagePath)).status).toBe(200);
      const raw = await loadEvidence(db, evidenceId);
      const derivativeKey = await db.prepare("SELECT webp_object_key FROM sku_media WHERE id=?")
        .bind(approved.id).first<string>("webp_object_key");
      if (!raw || !derivativeKey) throw new Error("expected verified source and derivative");
      const [original, derivative] = await Promise.all([media.get(raw.object_key), media.get(derivativeKey)]);
      if (!original || !derivative) throw new Error("expected both fixture objects");
      const originalBytes = new Uint8Array(await original.arrayBuffer());
      const approvedBytes = await derivative.arrayBuffer();
      const copy = await localStack();
      try {
        await applyMigrations(copy.db);
        await copy.media.put(derivativeKey, approvedBytes, { httpMetadata: { contentType: "image/webp" } });
        if (kind === "media_mismatch") {
          const wrong = originalBytes.slice();
          wrong.set([(wrong[0] ?? 0) ^ 1], 0);
          await copy.media.put(raw.object_key, wrong, { httpMetadata: { contentType: raw.content_type } });
        }
        const restored = await restoreFixture(copy.db, {
          fixture: await exportFixture(db), media: copy.media, restoredBy: "fixture owner", revocations: { revoked: [] },
        });
        expect(restored).toMatchObject({ outcome: "restored", report: { quarantined: { [kind]: 1 } } });
        const hold = await copy.db.prepare("SELECT id,revision,state,kind FROM recovery_quarantine WHERE ref_id=?")
          .bind(evidenceId).first<{ id: string; revision: number; state: string; kind: string }>();
        expect(hold).toMatchObject({ state: "OPEN", kind });
        if (!hold) throw new Error("expected native restore quarantine");
        expect(await loadEvidence(copy.db, evidenceId)).toBeNull();
        expect(await copy.media.head(derivativeKey)).not.toBeNull();
        const copyGuest = (path: string) => app.request(path, {}, publicMediaEnv(copy.db, copy.media));
        const favorites = await guestFavoriteReader(copy.db, copy.media, productId, now);
        const metadata = async () => {
          const [d,h,s,f] = await Promise.all([
            copyGuest(detailPath), copyGuest("/api/v1/catalog/home"), copyGuest("/api/v1/catalog/search?q=HSK"), favorites(),
          ]);
          const detail = publicProductDetailResponseSchema.parse(await d.json());
          const home = publicHomeResponseSchema.parse(await h.json());
          const search = publicSearchResponseSchema.parse(await s.json());
          return {
            detail: detail.skus[0]?.media,
            homeImage: home.laklak_items.find((row) => row.sku_id === skuId)?.image_url,
            searchImage: search.items.find((row) => row.sku_id === skuId)?.image_url,
            favorites: await f.json(),
          };
        };
        expect((await copyGuest(imagePath)).status).toBe(404);
        expect(await metadata()).toMatchObject({
          detail: [], homeImage: null, searchImage: null, favorites: { items: [{ offers: [{ image: null }] }] },
        });
        expect(await resolveQuarantine(copy.db, copy.media, owner, {
          key: key("recover_media_early"), id: hold.id, expectedRevision: hold.revision, resolution: "media_recovered",
        })).toEqual({ outcome: "unresolved" });
        await copy.media.put(raw.object_key, originalBytes, { httpMetadata: { contentType: raw.content_type } });
        expect((await copyGuest(imagePath)).status).toBe(404);
        expect(await resolveQuarantine(copy.db, copy.media, owner, {
          key: key("recover_media_verified"), id: hold.id, expectedRevision: hold.revision, resolution: "media_recovered",
        })).toMatchObject({ outcome: "applied" });
        expect((await copyGuest(imagePath)).status).toBe(200);
        expect(await metadata()).toMatchObject({
          detail: [{ url: imagePath }], homeImage: imagePath, searchImage: imagePath,
          favorites: { items: [{ offers: [{ image: { url: imagePath } }] }] },
        });
      } finally {
        await copy.mf.dispose();
      }
    },
    40_000,
  );

  it("blocks mismatched or unlicensed images from public rendering without losing original evidence", async () => {
    const { skuId, evidenceId } = await seedSkuWithSource();

    const bindRes = await ownerReq(
      "POST",
      "/media",
      { sku_id: skuId, evidence_id: evidenceId, rights_state: "VERIFIED_SUPPLIER_LICENSE" },
      key("bind1"),
    );
    const bound = skuMediaSchema.parse(((await bindRes.json()) as { media: unknown }).media);

    // Approve first, then catch an added accessory mismatch on re-review.
    const approveRes = await ownerReq(
      "POST",
      `/media/${bound.id}/review`,
      {
        expected_revision: bound.revision,
        rights_state: "VERIFIED_SUPPLIER_LICENSE",
        accuracy_state: "APPROVED",
        accuracy_blocker: null,
        alt_tj: "Тасвири дафтар",
        alt_ru: "Фото тетради",
      },
      key("app1"),
    );
    const approved = skuMediaSchema.parse(((await approveRes.json()) as { media: unknown }).media);
    expect(approved.status).toBe("APPROVED");

    const mismatchRes = await ownerReq(
      "POST",
      `/media/${approved.id}/review`,
      {
        expected_revision: approved.revision,
        rights_state: "VERIFIED_SUPPLIER_LICENSE",
        accuracy_state: "MISMATCHED",
        accuracy_blocker: "accessory_added",
      },
      key("mismatch"),
    );
    expect(mismatchRes.status).toBe(200);
    const blocked = skuMediaSchema.parse(((await mismatchRes.json()) as { media: unknown }).media);
    expect(blocked.status).toBe("BLOCKED");
    expect(blocked.accuracy_blocker).toBe("accessory_added");
    expect(blocked.public_renderable).toBe(false);
    expect(blocked.webp_sha256).toBeNull();
    expect(blocked.evidence_id).toBe(evidenceId);

    // Public rendering is blocked (empty list + 404 on /webp).
    expect(await listPublicSkuMedia(db, skuId)).toEqual([]);
    expect((await ownerReq("GET", `/media/${blocked.id}/webp`)).status).toBe(404);

    // Original evidence_objects row and R2 bytes remain completely intact!
    const evRow = await loadEvidence(db, evidenceId);
    expect(evRow).not.toBeNull();
    if (evRow === null) throw new Error("expected evidence row");
    const r2Original = await media.get(evRow.object_key);
    expect(r2Original).not.toBeNull();

    // Unlicensed (DENIED / UNKNOWN) second image is also blocked without losing original evidence.
    const ev2 = await uploadFile(encodeSquareVp8lWebp(512, { r: 30, g: 90, b: 160 }), "image/webp", "listing_capture");
    const bind2 = skuMediaSchema.parse(
      ((await (await ownerReq("POST", "/media", { sku_id: skuId, evidence_id: ev2.id }, key("bind2"))).json()) as {
        media: unknown;
      }).media,
    );
    const denyRes = await ownerReq(
      "POST",
      `/media/${bind2.id}/review`,
      {
        expected_revision: bind2.revision,
        rights_state: "DENIED",
        rights_note: "No supplier license for storefront use",
        accuracy_state: "APPROVED",
        accuracy_blocker: null,
        alt_tj: "Тасвир",
        alt_ru: "Фото",
      },
      key("deny"),
    );
    expect(denyRes.status).toBe(200);
    const denied = skuMediaSchema.parse(((await denyRes.json()) as { media: unknown }).media);
    expect(denied.status).toBe("BLOCKED");
    expect(denied.public_renderable).toBe(false);
    expect(denied.evidence_id).toBe(ev2.id);
    expect(await loadEvidence(db, ev2.id)).not.toBeNull();
  });

  it("prevents duplicate bindings (no inflated image count) and rejects non-image PDFs", async () => {
    const { skuId, evidenceId } = await seedSkuWithSource();

    const first = await ownerReq("POST", "/media", { sku_id: skuId, evidence_id: evidenceId }, key("dup_a"));
    expect(first.status).toBe(201);

    // Duplicate (sku_id, evidence_id) with a new operation key returns 409 state_conflict.
    const dup = await ownerReq("POST", "/media", { sku_id: skuId, evidence_id: evidenceId }, key("dup_b"));
    expect(dup.status).toBe(409);

    const listed = (await (await ownerReq("GET", `/skus/${skuId}/media`)).json()) as { media: unknown[] };
    expect(listed.media).toHaveLength(1);

    // PDF evidence cannot be bound as SKU media.
    const pdfEv = await uploadFile(TINY_PDF, "application/pdf", "supplier_document");
    const pdfBind = await ownerReq("POST", "/media", { sku_id: skuId, evidence_id: pdfEv.id }, key("pdf"));
    expect(pdfBind.status).toBe(400);
  });
});

it("accepts evidence-only media from the exact product card without granting rendering rights", async () => {
  const original = await seedSkuWithSource();
  const originalPath = `/skus/${original.skuId}/media`;
  const wrongKind = await uploadFile(TINY_PDF, "application/pdf", "supplier_document");
  expect((await ownerReq("POST", originalPath, { evidence_id: wrongKind.id }, key("wrong_kind"))).status).toBe(404);
  const extra = { evidence_id: original.evidenceId, rights_state: "VERIFIED_OWNED" };
  expect((await ownerReq("POST", originalPath, extra, key("rights"))).status).toBe(400);
  const spoof = await app.request(`/api/v1/owner${originalPath}`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json", "Idempotency-Key": key("guest") },
    body: JSON.stringify({ evidence_id: original.evidenceId }),
  }, env());
  expect(spoof.status).toBe(401);
  const body = { evidence_id: original.evidenceId, alt_tj: "Дафтар", alt_ru: "Тетрадь" };
  const stable = key("attach");
  const first = await ownerReq("POST", originalPath, body, stable);
  expect(first.status).toBe(201);
  const saved = skuMediaSchema.parse((await first.json() as { media: unknown }).media);
  expect(saved).toMatchObject({
    sku_id: original.skuId, evidence_id: original.evidenceId, rights_state: "UNKNOWN", accuracy_state: "PENDING", public_renderable: false,
  });
  const replay = await ownerReq("POST", originalPath, body, stable);
  expect(replay.status).toBe(200);
  expect((await replay.json() as { media: unknown }).media).toEqual(saved);
  expect((await ownerReq("POST", originalPath, { ...body, alt_ru: "Другое" }, stable)).status).toBe(409);
  expect((await ownerReq("GET", `/media/${saved.id}/webp`)).status).toBe(404);
  expect(await listPublicSkuMedia(db, original.skuId)).toEqual([]);
  expect((await db.prepare("SELECT count(*) AS n FROM sku_media WHERE sku_id = ?").bind(original.skuId).first())?.n).toBe(1);
});

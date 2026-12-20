// Step 5.1. A02.3 verified owner intake integration tests (PLAN S06.02a, S06.06).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { intakeDraftSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createProduct, resolveSku } from "../src/catalog";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";

const ORIGIN = "http://localhost:5173";

// Minimal valid 1x1 PNG bytes for evidence upload.
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
  0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;
let ownerCookie = "";
let owner: Principal;
let keySeq = 0;
const key = (tag: string) => `intake_51_${tag}_${String(++keySeq).padStart(4, "0")}`;

const env = () => testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media });

function ownerReq(method: string, path: string, body?: unknown, opKey?: string) {
  const headers: Record<string, string> = { Cookie: `__Host-hsk_shop_owner=${ownerCookie}` };
  if (method !== "GET") headers.Origin = ORIGIN;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (opKey !== undefined) headers["Idempotency-Key"] = opKey;
  return app.request(
    `/api/v1/owner${path}`,
    { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    env(),
  );
}

async function uploadIntakePhoto(bytes = TINY_PNG): Promise<string> {
  const res = await app.request(
    "/api/v1/owner/evidence?kind=listing_capture",
    {
      method: "POST",
      headers: {
        Cookie: `__Host-hsk_shop_owner=${ownerCookie}`,
        Origin: ORIGIN,
        "Content-Type": "image/png",
        "Idempotency-Key": key("photo"),
      },
      body: bytes,
    },
    env(),
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function readDraft(res: Response, status: number) {
  expect(res.status).toBe(status);
  return intakeDraftSchema.parse(((await res.json()) as { draft: unknown }).draft);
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

describe("step 5.1 — A02.3 verified owner intake", () => {
  it("completes a previously started job when the owner supplies a screenshot, without scraping or auto-publishing", async () => {
    const prod = await createProduct(db, owner, {
      key: key("prd"),
      slug: "hsk1-copybook",
      titleTj: "Дафтари HSK1",
      titleRu: "Прописи HSK1",
      scope: "educational",
      categories: ["writing"],
    });
    expect(prod.outcome).toBe("applied");
    if (prod.outcome !== "applied") throw new Error("expected product");

    // 1. Reuse existing catalog search before creating a draft.
    const searchRes = await ownerReq("GET", "/intake/search?q=HSK1");
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as { products: Array<{ id: string; slug: string }> };
    expect(searchBody.products.map((p) => p.id)).toContain(prod.productId);

    // 2. Start China intake with an approved link, missing screenshot evidence.
    const startRes = await ownerReq(
      "POST",
      "/intake",
      {
        channel: "china",
        product_id: prod.productId,
        source_url: "https://1688.example/offer/1001.html",
        listing_ref: "1001",
        exact_variant_ref: "a5-pack10",
        pack_qty: 10,
        attributes: { size: "A5" },
        price_minor: 2500,
        currency: "CNY",
        price_basis: "normal_payable",
        cargo_cost_minor: 600,
        availability_state: "in_stock",
        available_qty: 40,
      },
      key("start"),
    );
    expect(startRes.status).toBe(201);
    const started = intakeDraftSchema.parse(((await startRes.json()) as { draft: unknown }).draft);
    expect(started.state).toBe("BLOCKED");
    expect(started.blocker_code).toBe("missing_evidence");
    expect(started.missing_fields).toEqual(["evidence"]);
    expect(started.chinese_keywords.length).toBeGreaterThan(0);
    expect(started.sku_id).toBeNull();
    expect(started.offer_id).toBeNull();

    // The owner can still correct a not-yet-evidenced pack normally.
    const edited = await readDraft(await ownerReq("POST", `/intake/${started.job_id}/resume`, {
      expected_revision: started.revision, pack_qty: 12, exact_variant_ref: "a5-pack12", price_minor: 3000,
    }, key("editbeforephoto")), 200);
    expect(edited).toMatchObject({
      state: "BLOCKED", pack_qty: 12, mismatch_warning: null, blocker_code: "missing_evidence", offer_id: null,
    });

    // 3. Owner uploads a real screenshot via the existing private evidence route.
    const upRes = await app.request(
      "/api/v1/owner/evidence?kind=listing_capture",
      {
        method: "POST",
        headers: {
          Cookie: `__Host-hsk_shop_owner=${ownerCookie}`,
          Origin: ORIGIN,
          "Content-Type": "image/png",
          "Idempotency-Key": key("ev"),
        },
        body: TINY_PNG,
      },
      env(),
    );
    expect(upRes.status).toBe(201);
    const ev = (await upRes.json()) as { id: string };

    // 4. Resume the SAME job with the uploaded screenshot -> completes cleanly.
    const resumeRes = await ownerReq(
      "POST",
      `/intake/${started.job_id}/resume`,
      {
        expected_revision: edited.revision,
        evidence_ids: [ev.id],
      },
      key("resume"),
    );
    expect(resumeRes.status).toBe(200);
    const completed = intakeDraftSchema.parse(((await resumeRes.json()) as { draft: unknown }).draft);
    expect(completed.job_id).toBe(started.job_id);
    expect(completed.state).toBe("SUCCEEDED");
    expect(completed.blocker_code).toBeNull();
    expect(completed.missing_fields).toEqual([]);
    expect(completed.sku_id).not.toBeNull();
    expect(completed.offer_id).not.toBeNull();
    expect(completed.source_id).not.toBeNull();

    // Offer stays DRAFT (never auto-published) and supplier_source is VERIFIED with the owner screenshot.
    const offerRow = await db
      .prepare("SELECT status, channel FROM offers WHERE id = ?")
      .bind(completed.offer_id)
      .first<{ status: string; channel: string }>();
    expect(offerRow).toEqual({ status: "DRAFT", channel: "china" });

    const srcRow = await db
      .prepare("SELECT verification_state, evidence_ref FROM supplier_sources WHERE id = ?")
      .bind(completed.source_id)
      .first<{ verification_state: string; evidence_ref: string }>();
    expect(srcRow).toEqual({ verification_state: "VERIFIED", evidence_ref: ev.id });
  });

  it("keeps missing channel, ambiguous pack, and discounted floor prices as blocked drafts with no duplicate SKUs", async () => {
    const prod = await createProduct(db, owner, {
      key: key("prd"),
      slug: "hsk2-cards",
      titleTj: "Кортҳои HSK2",
      titleRu: "Карточки HSK2",
      scope: "educational",
      categories: ["memorization"],
    });
    if (prod.outcome !== "applied") throw new Error("expected product");
    const sku = await resolveSku(db, owner, {
      key: key("sku"),
      productId: prod.productId,
      attributes: { edition: "2026" },
      packQty: 1,
    });
    if (sku.outcome !== "created") throw new Error("expected sku");

    // Missing channel: NEVER silently inferred from laklak.example URL.
    const noChannelRes = await ownerReq(
      "POST",
      "/intake",
      {
        product_id: prod.productId,
        source_url: "https://laklak.example/item/55",
        pack_qty: 1,
      },
      key("nochan"),
    );
    expect(noChannelRes.status).toBe(201);
    const noChannel = intakeDraftSchema.parse(((await noChannelRes.json()) as { draft: unknown }).draft);
    expect(noChannel.state).toBe("BLOCKED");
    expect(noChannel.channel).toBeNull();
    expect(noChannel.blocker_code).toBe("missing_channel");
    expect(noChannel.missing_fields).toContain("channel");
    expect(noChannel.offer_id).toBeNull();

    // Ambiguous pack: pack_qty omitted on product with existing SKU -> stays draft with candidate SKU.
    const ambigRes = await ownerReq(
      "POST",
      "/intake",
      {
        channel: "china",
        product_id: prod.productId,
        source_url: "https://supplier.example/item/77",
        attributes: { edition: "2026" },
      },
      key("ambig"),
    );
    expect(ambigRes.status).toBe(201);
    const ambig = intakeDraftSchema.parse(((await ambigRes.json()) as { draft: unknown }).draft);
    expect(ambig.state).toBe("BLOCKED");
    expect(ambig.blocker_code).toBe("ambiguous_pack");
    expect(ambig.candidate_sku_ids).toEqual([sku.skuId]);
    expect(ambig.sku_id).toBeNull();

    // Discounted floor price: holds costing (S06.02a).
    const discRes = await ownerReq(
      "POST",
      "/intake",
      {
        channel: "china",
        product_id: prod.productId,
        source_url: "https://1688.example/offer/88.html",
        listing_ref: "88",
        exact_variant_ref: "pack1",
        pack_qty: 1,
        attributes: { edition: "2026" },
        price_minor: 990,
        currency: "CNY",
        price_basis: "discounted_floor",
        cargo_cost_minor: 300,
        availability_state: "in_stock",
      },
      key("disc"),
    );
    expect(discRes.status).toBe(201);
    const disc = intakeDraftSchema.parse(((await discRes.json()) as { draft: unknown }).draft);
    expect(disc.state).toBe("BLOCKED");
    expect(disc.blocker_code).toBe("unsupported_costing");
    expect(disc.missing_fields).toContain("non_discounted_price");
    expect(disc.chinese_keywords.length).toBeGreaterThan(0);

    // Zero duplicate SKUs were created across all three blocked drafts.
    const skuCount = await db
      .prepare("SELECT COUNT(*) AS n FROM skus WHERE product_id = ?")
      .bind(prod.productId)
      .first<{ n: number }>();
    expect(skuCount?.n).toBe(1);
  });

  it("holds the same source and photo when a repeat changes the pack, until the owner explicitly confirms it", async () => {
    const prod = await createProduct(db, owner, {
      key: key("packprd"),
      slug: "hsk-copybook-pack-check",
      titleTj: "Дафтари HSK",
      titleRu: "Прописи HSK",
      scope: "educational",
      categories: ["writing"],
    });
    if (prod.outcome !== "applied") throw new Error("expected product");
    const sku = await resolveSku(db, owner, {
      key: key("packsku"), productId: prod.productId, attributes: { size: "A5" }, packQty: 1,
    });
    if (sku.outcome !== "created") throw new Error("expected SKU");
    const photoId = await uploadIntakePhoto();
    const input = {
      channel: "china",
      product_id: prod.productId,
      source_url: "https://1688.example/offer/470001.html",
      listing_ref: "470001",
      exact_variant_ref: "fixture-pack1",
      attributes: { size: "A5" },
      pack_qty: 1,
      evidence_ids: [photoId],
      price_basis: "discounted_floor",
    };
    const first = await readDraft(await ownerReq("POST", "/intake", input, key("packfirst")), 201);
    const conflict = await readDraft(await ownerReq("POST", "/intake", {
      ...input, pack_qty: 2, attributes: { size: "A6" },
    }, key("packrepeat")), 200);
    expect(conflict).toMatchObject({
      job_id: first.job_id, state: "BLOCKED", blocker_code: "ambiguous_pack", mismatch_warning: "pack_mismatch",
      pack_qty: 1, exact_variant_ref: input.exact_variant_ref, attributes: input.attributes, evidence_ids: [photoId],
      sku_id: null, offer_id: null, source_id: null, missing_fields: expect.arrayContaining(["pack_qty"]),
    });
    const resumePath = `/intake/${first.job_id}/resume`;
    const costPatch = {
      price_minor: 1900, currency: "CNY", price_basis: "normal_payable",
      cargo_cost_minor: 100, availability_state: "in_stock", available_qty: 30,
    };
    // A repeat of the original request is not an explicit review of the mismatch.
    const stillHeld = await readDraft(await ownerReq("POST", "/intake", input, key("packretry")), 200);
    expect(stillHeld).toMatchObject({ job_id: first.job_id, state: "BLOCKED", mismatch_warning: "pack_mismatch" });
    expect((await ownerReq("POST", resumePath, {
      expected_revision: conflict.revision, ...costPatch, pack_qty: 1,
    }, key("packstale"))).status).toBe(409);
    // Supplying normal costing alone, or choosing the new pack with only the old photo, cannot clear review.
    const omitted = await readDraft(await ownerReq("POST", resumePath, {
      expected_revision: stillHeld.revision, ...costPatch,
    }, key("packomitted")), 200);
    expect(omitted).toMatchObject({ state: "BLOCKED", pack_qty: 1, mismatch_warning: "pack_mismatch" });
    const unproven = await readDraft(await ownerReq("POST", resumePath, {
      expected_revision: omitted.revision, ...costPatch, pack_qty: 2, exact_variant_ref: input.exact_variant_ref,
      evidence_ids: [photoId],
    }, key("packunproven")), 200);
    expect(unproven).toMatchObject({ state: "BLOCKED", pack_qty: 1, mismatch_warning: "pack_mismatch" });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM skus WHERE product_id = ?").bind(prod.productId).first())
      .toEqual({ n: 1 });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM offers").first()).toEqual({ n: 0 });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM supplier_sources").first()).toEqual({ n: 0 });

    const confirmed = await readDraft(await ownerReq("POST", resumePath, {
      expected_revision: unproven.revision, ...costPatch, pack_qty: 1,
    }, key("packconfirm")), 200);
    expect(confirmed).toMatchObject({
      job_id: first.job_id, state: "SUCCEEDED", mismatch_warning: null, pack_qty: 1, sku_id: sku.skuId,
      evidence_ids: [photoId], missing_fields: [],
    });
    expect(await db.prepare("SELECT status FROM offers WHERE id = ?").bind(confirmed.offer_id).first())
      .toEqual({ status: "DRAFT" });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM agent_jobs WHERE kind = 'catalog.intake'").first())
      .toEqual({ n: 1 });
  });

  it("accepts an explicitly reviewed pack with new evidence without carrying the old pack's costing", async () => {
    const prod = await createProduct(db, owner, {
      key: key("repackprd"), slug: "hsk-explicit-repack", titleTj: "Дафтари HSK", titleRu: "Прописи HSK",
      scope: "educational", categories: ["writing"],
    });
    if (prod.outcome !== "applied") throw new Error("expected product");
    const oldPhoto = await uploadIntakePhoto();
    const input = {
      channel: "china", product_id: prod.productId, source_url: "https://1688.example/offer/470002.html",
      listing_ref: "470002", exact_variant_ref: "fixture-pack1", pack_qty: 1, evidence_ids: [oldPhoto],
      price_minor: 1900, currency: "CNY", price_basis: "normal_payable", cargo_cost_minor: 100,
    };
    const first = await readDraft(await ownerReq("POST", "/intake", input, key("repackfirst")), 201);
    expect(first).toMatchObject({ state: "BLOCKED", missing_fields: ["availability"] });
    const flagged = await readDraft(await ownerReq("POST", "/intake", {
      ...input, pack_qty: 2,
    }, key("repackflag")), 200);
    expect(flagged).toMatchObject({ state: "BLOCKED", pack_qty: 1, mismatch_warning: "pack_mismatch" });
    const newPhoto = await uploadIntakePhoto(Uint8Array.from(Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC", "base64",
    )));
    const path = `/intake/${first.job_id}/resume`;
    const corrected = await readDraft(await ownerReq("POST", path, {
      expected_revision: flagged.revision, pack_qty: 2, exact_variant_ref: "fixture-pack2", evidence_ids: [newPhoto],
      availability_state: "in_stock", available_qty: 10,
    }, key("repackreview")), 200);
    expect(corrected).toMatchObject({
      job_id: first.job_id, state: "BLOCKED", mismatch_warning: null, pack_qty: 2,
      exact_variant_ref: "fixture-pack2", evidence_ids: [newPhoto, oldPhoto],
      price_minor: null, currency: null, cargo_cost_minor: null,
      missing_fields: expect.arrayContaining(["non_discounted_price", "currency", "cargo_cost"]), offer_id: null,
    });
    const done = await readDraft(await ownerReq("POST", path, {
      expected_revision: corrected.revision,
      price_minor: 3100, currency: "CNY", price_basis: "normal_payable", cargo_cost_minor: 140,
    }, key("repackcost")), 200);
    expect(done).toMatchObject({ job_id: first.job_id, state: "SUCCEEDED", pack_qty: 2, mismatch_warning: null });
    expect(await db.prepare("SELECT evidence_ref FROM supplier_sources WHERE id = ?").bind(done.source_id).first())
      .toEqual({ evidence_ref: newPhoto });
    expect(await db.prepare("SELECT status FROM offers WHERE id = ?").bind(done.offer_id).first())
      .toEqual({ status: "DRAFT" });
  });

  it("flags repeated submissions with conflicting channel on the same draft and rejects unapproved domains", async () => {
    // Unapproved domain stays blocked.
    const badDomRes = await ownerReq(
      "POST",
      "/intake",
      {
        channel: "china",
        source_url: "https://unapproved-shop.example/product/1",
      },
      key("baddom"),
    );
    expect(badDomRes.status).toBe(201);
    const badDom = intakeDraftSchema.parse(((await badDomRes.json()) as { draft: unknown }).draft);
    expect(badDom.state).toBe("BLOCKED");
    expect(badDom.blocker_code).toBe("unapproved_domain");

    // First submission on LakLak.
    const firstRes = await ownerReq(
      "POST",
      "/intake",
      {
        channel: "laklak",
        source_url: "https://laklak.example/item/900",
      },
      key("dup1"),
    );
    expect(firstRes.status).toBe(201);
    const first = intakeDraftSchema.parse(((await firstRes.json()) as { draft: unknown }).draft);

    // Repeated submission with the SAME URL but conflicting channel ("china") updates/flags the SAME job.
    const conflictRes = await ownerReq(
      "POST",
      "/intake",
      {
        channel: "china",
        source_url: "https://laklak.example/item/900",
      },
      key("dup2"),
    );
    expect(conflictRes.status).toBe(200);
    const flagged = intakeDraftSchema.parse(((await conflictRes.json()) as { draft: unknown }).draft);
    expect(flagged.job_id).toBe(first.job_id);
    expect(flagged.channel).toBe("laklak");
    expect(flagged.blocker_code).toBe("channel_mismatch");
    expect(flagged.mismatch_warning).toBe("channel_mismatch");

    // Unauthenticated requests are denied.
    const unauth = await app.request("/api/v1/owner/intake", { method: "GET" }, env());
    expect(unauth.status).toBe(401);
  });
});

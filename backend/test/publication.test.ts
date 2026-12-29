// Step 5.4. Scoped autonomous website publication eligibility & fail-closed
// price policy gate (PLAN S06.03a, S06.03b, S01.03, S01.04).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { app } from "../src/index";
import { createOffer, createProduct, resolveSku, setProductCategories } from "../src/catalog";
import { setBundleComposition } from "../src/catalog/bundles";
import { editOffer } from "../src/catalog/admin";
import {
  createD1PricePolicy,
  evaluateWebsitePublication,
  FAIL_CLOSED_PRICE_POLICY,
  publishWebsiteOffer,
  type PricePolicyChecker,
} from "../src/catalog/publication";
import { updateFinanceSettings } from "../src/finance/capacity";
import { recordVerifiedFxRate } from "../src/pricing/quote";
import { attachSource } from "../src/catalog/sources";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

const NOW = new Date("2026-12-18T08:00:00.000Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * 3600_000);

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let seq = 0;
const key = (tag: string) => `pub_${tag}_${String(++seq).padStart(14, "0")}`;

async function issue(kind: Principal["kind"], ref: string, scopes: string[] = []): Promise<Principal> {
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 3600 * 24 * 30, scopes });
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no principal");
  return p;
}

async function seedEvidence(tag: string, ownerKind = "owner", ownerRef = "akbarshoh"): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', ?, ?, 'image/png', 10, ?, ?, 'seed')",
    )
    .bind(id, ownerKind, ownerRef, "a".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedApprovedMedia(skuId: string, evidenceId: string, rightsState = "VERIFIED_OWNED", status = "APPROVED"): Promise<string> {
  const id = `med_${String(++seq).padStart(22, "0")}`;
  await db
    .prepare(
      `INSERT INTO sku_media (
         id, sku_id, evidence_id, rights_state, accuracy_state, status,
         alt_tj, alt_ru, webp_object_key, webp_width, webp_height, webp_byte_size, webp_sha256,
         sort_order, created_by, created_at, updated_at, last_operation_key
       ) VALUES (?, ?, ?, ?, 'APPROVED', ?, 'Кортҳои HSK', 'Карточки HSK', 'media/ok.webp', 800, 800, 1234, ?, 0, 'owner:akbarshoh', ?, ?, 'seed')`,
    )
    .bind(id, skuId, evidenceId, rightsState, status, "b".repeat(64), NOW.toISOString(), NOW.toISOString())
    .run();
  return id;
}

interface SeedEligibleOptions {
  slug?: string;
  channel?: "china" | "laklak";
  titleTj?: string;
  titleRu?: string;
  descriptionTj?: string;
  descriptionRu?: string;
  withApprovedMedia?: boolean;
  withVerifiedSource?: boolean;
  destinationRef?: string;
}

async function seedOffer(opts: SeedEligibleOptions = {}) {
  const channel = opts.channel ?? "china";
  const p = await createProduct(db, owner, {
    key: key("prd"),
    slug: opts.slug ?? `hsk-cards-${++seq}`,
    titleTj: opts.titleTj ?? "Кортҳои HSK 1",
    titleRu: opts.titleRu ?? "Карточки HSK 1",
    descriptionTj: opts.descriptionTj ?? "Кортҳои омӯзишии забони чинӣ барои сатҳи HSK 1.",
    descriptionRu: opts.descriptionRu ?? "Учебные карточки китайского языка для уровня HSK 1.",
    scope: "educational",
    categories: ["memorization"],
    now: NOW,
  });
  if (p.outcome !== "applied") throw new Error(`product failed: ${p.outcome}`);

  const s = await resolveSku(db, owner, {
    key: key("sku"),
    productId: p.productId,
    packQty: 1,
    attributes: { level: "hsk1" },
    now: NOW,
  });
  if (s.outcome !== "created") throw new Error(`sku failed: ${s.outcome}`);

  const ev = await seedEvidence(`ev${++seq}`);
  if (opts.withVerifiedSource ?? true) {
    const src = await attachSource(db, owner, {
      key: key("src"),
      skuId: s.skuId,
      provider: "1688",
      listingRef: `list-${seq}`,
      exactVariantRef: "hsk1-v1",
      packQty: 1,
      attributes: { level: "hsk1" },
      terms: {
        verifiedUrl: `https://supplier.example/offer/${seq}`,
        originCountry: "CN",
        priceMinor: 1200,
        priceBasis: "normal_payable",
        currency: "CNY",
        moq: 1,
        availability: "in_stock",
        qty: 50,
      },
      observation: { evidenceRef: ev, observedAt: NOW, expiresAt: later(48) },
      now: NOW,
    });
    if (src.outcome !== "applied") throw new Error(`source failed: ${src.outcome}`);
  }

  let mediaId: string | null = null;
  if (opts.withApprovedMedia ?? true) {
    mediaId = await seedApprovedMedia(s.skuId, ev);
  }

  const o = await createOffer(db, owner, {
    key: key("ofr"),
    skuId: s.skuId,
    channel,
    now: NOW,
  });
  if (o.outcome !== "applied") throw new Error(`offer failed: ${o.outcome}`);

  const edited = await editOffer(db, owner, {
    key: key("edit"),
    offerId: o.offerId,
    expectedRevision: 1,
    priceTjsMinor: 4500,
    availabilityState: "in_stock",
    availableQty: 25,
    observedAt: NOW.toISOString(),
    expiresAt: later(48).toISOString(),
    ...(channel === "laklak" ? { destinationRef: opts.destinationRef ?? "https://laklak.tj/tg/products/10000001" } : {}),
    now: NOW,
  });
  if (edited.outcome !== "applied") throw new Error(`editOffer failed: ${edited.outcome}`);

  return { productId: p.productId, skuId: s.skuId, offerId: o.offerId, mediaId, offerRevision: edited.offer.revision };
}

const APPROVED_MARGIN_POLICY: PricePolicyChecker = (input) => {
  if (input.channel === "china" && input.verifiedSourceCost === null) {
    return { ok: false, reason: "missing_source_cost" };
  }
  return { ok: true, policyRevision: 1, contributionMarginBps: 3000 };
};

describe("step 5.4 — scoped autonomous website publication", () => {
  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
    await seedOperators(db, ["akbarshoh"]);
    owner = await issue("owner", "akbarshoh");
    agent = await issue("agent", "codex-pub", ["catalog.prepare"]);
    seq = 0;
  });

  afterEach(async () => {
    await mf?.dispose();
  });

  it("fails closed by default when real margin policy is not wired, then publishes synthetic eligible draft once in isolation when policy passes", async () => {
    const seeded = await seedOffer({ slug: "hsk1-deck" });

    // 1. Default fail-closed price policy blocks publication and preserves DRAFT.
    const blocked = await publishWebsiteOffer(db, agent, {
      key: key("pub-default"),
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision,
      now: NOW,
    });
    expect(blocked.outcome).toBe("blocked");
    if (blocked.outcome !== "blocked") return;
    expect(blocked.evaluation.blockers).toContain("price_policy_unwired");

    const stillDraft = await db.prepare("SELECT status FROM offers WHERE id = ?").bind(seeded.offerId).first<{ status: string }>();
    expect(stillDraft?.status).toBe("DRAFT");

    // 2. Dry-run with injected reviewed price policy reports eligible without writing.
    const dry = await publishWebsiteOffer(db, agent, {
      key: key("pub-dry"),
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision,
      dryRun: true,
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(dry.outcome).toBe("dry_run");
    if (dry.outcome !== "dry_run") return;
    expect(dry.evaluation.eligible).toBe(true);
    expect(dry.evaluation.canonicalUrl).toBe("/p/hsk1-deck");
    const previous = await publishWebsiteOffer(db, agent, {
      key: key("dry-stale"),
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision + 1,
      dryRun: true,
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(previous.outcome).toBe("conflict");
    expect((await db.prepare("SELECT status FROM offers WHERE id = ?").bind(seeded.offerId).first())?.status).toBe("DRAFT");


    // 3. Real publish succeeds once in isolation (scoped agent needs no owner approval loop).
    const pubKey = key("pub-live");
    const published = await publishWebsiteOffer(db, agent, {
      key: pubKey,
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision,
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(published.outcome).toBe("published");
    if (published.outcome !== "published") return;
    expect(published.receipt).toMatchObject({
      offer_id: seeded.offerId,
      product_id: seeded.productId,
      canonical_url: "/p/hsk1-deck",
      website_published: true,
      policy_revision: 1,
      contribution_margin_bps: 3000,
      social_status: "not_dispatched",
      social_job_id: null,
    });

    // 4. Retrying with the same operation key replays cleanly without duplicating anything.
    const replayed = await publishWebsiteOffer(db, agent, {
      key: pubKey,
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision,
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(replayed.outcome).toBe("replayed");
    if (replayed.outcome !== "replayed") return;
    expect(replayed.receipt.canonical_url).toBe("/p/hsk1-deck");
  });

  it("blocks publication when media rights are revoked, margin is missing/below minimum, goods are prohibited, or claims are unsupported", async () => {
    // A. Revoked media rights blocks publication.
    const revoked = await seedOffer({ slug: "revoked-media" });
    await db
      .prepare("UPDATE sku_media SET rights_state = 'DENIED', status = 'BLOCKED', webp_object_key = NULL WHERE id = ?")
      .bind(revoked.mediaId)
      .run();
    const resRevoked = await publishWebsiteOffer(db, owner, {
      key: key("pub-revoked"),
      offerId: revoked.offerId,
      expectedRevision: revoked.offerRevision,
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(resRevoked.outcome).toBe("blocked");
    if (resRevoked.outcome === "blocked") {
      expect(resRevoked.evaluation.blockers).toContain("missing_or_revoked_media_rights");
    }

    // B. Below minimum margin blocks publication.
    const lowMargin = await seedOffer({ slug: "low-margin" });
    const resLow = await publishWebsiteOffer(db, owner, {
      key: key("pub-low"),
      offerId: lowMargin.offerId,
      expectedRevision: lowMargin.offerRevision,
      pricePolicy: () => ({ ok: false, reason: "below_min_margin" }),
      now: NOW,
    });
    expect(resLow.outcome).toBe("blocked");
    if (resLow.outcome === "blocked") {
      expect(resLow.evaluation.blockers).toContain("below_min_margin");
    }

    // C. Prohibited/non-halal goods & unsupported claim both block publication.
    const badClaims = await seedOffer({
      slug: "bad-claims",
      titleRu: "Карточки HSK — гарантия 100% сдачи, free PRO и вино в подарок",
    });
    const evalBad = await evaluateWebsitePublication(db, {
      offerId: badClaims.offerId,
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(evalBad.outcome).toBe("ok");
    if (evalBad.outcome === "ok") {
      expect(evalBad.evaluation.eligible).toBe(false);
      expect(evalBad.evaluation.blockers).toEqual(
        expect.arrayContaining(["prohibited_or_unlawful_goods", "unsupported_claim"]),
      );
    }

    // D. Enhancer requiring paid entitlement blocks; base item with kind "none" succeeds (S06.03b).
    const baseItem = await seedOffer({ slug: "enhancer-check" });
    const blockedEnhancer = await publishWebsiteOffer(db, owner, {
      key: key("pub-enh-bad"),
      offerId: baseItem.offerId,
      expectedRevision: baseItem.offerRevision,
      enhancer: {
        kind: "digital_guide",
        requires_paid_entitlement: true,
        verified_rights: true,
        verified_access: true,
      },
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(blockedEnhancer.outcome).toBe("blocked");
    if (blockedEnhancer.outcome === "blocked") {
      expect(blockedEnhancer.evaluation.blockers).toContain("enhancer_requires_owner_authority");
    }

    const basePublished = await publishWebsiteOffer(db, owner, {
      key: key("pub-enh-none"),
      offerId: baseItem.offerId,
      expectedRevision: baseItem.offerRevision,
      enhancer: { kind: "none" },
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(basePublished.outcome).toBe("published");
  });

  it("S06.03a: persists website publication with stable URL even when isolated social dispatch fails, and respects automation kill switch", async () => {
    const seeded = await seedOffer({ slug: "social-isolated" });

    // Website publish succeeds while social dispatch fails in isolation.
    const res = await publishWebsiteOffer(db, agent, {
      key: key("pub-soc-fail"),
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision,
      dispatchSocial: true,
      pricePolicy: APPROVED_MARGIN_POLICY,
      socialDispatcher: async () => ({ ok: false, reason: "channel_down" }),
      now: NOW,
    });
    expect(res.outcome).toBe("published");
    if (res.outcome !== "published") return;
    expect(res.receipt.website_published).toBe(true);
    expect(res.receipt.canonical_url).toBe("/p/social-isolated");
    expect(res.receipt.social_status).toBe("failed_isolated");
    expect(res.receipt.social_job_id).toBeNull();

    // Automation pause stops agent publication without touching anything.
    const pausedTarget = await seedOffer({ slug: "paused-agent" });
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    const pausedRes = await publishWebsiteOffer(db, agent, {
      key: key("pub-paused"),
      offerId: pausedTarget.offerId,
      expectedRevision: pausedTarget.offerRevision,
      pricePolicy: APPROVED_MARGIN_POLICY,
      now: NOW,
    });
    expect(pausedRes.outcome).toBe("paused");
    expect(FAIL_CLOSED_PRICE_POLICY({
      offerId: pausedTarget.offerId,
      skuId: pausedTarget.skuId,
      channel: "china",
      priceTjsMinor: 4500,
      verifiedSourceCost: null,
      now: NOW,
    })).toEqual({ ok: false, reason: "price_policy_unwired" });
  });

  it("China needs a verified supplier price, and no target is reported as an actual margin", async () => {
    const seeded = await seedOffer({ slug: "d1-policy-check" });
    const d1Policy = createD1PricePolicy(db);

    // 1. No reviewed finance_settings_versions row -> fail closed with missing_margin_policy
    const noPolicy = await publishWebsiteOffer(db, owner, {
      key: key("d1-no-policy"),
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision,
      pricePolicy: d1Policy,
      now: NOW,
    });
    expect(noPolicy.outcome).toBe("blocked");
    if (noPolicy.outcome === "blocked") {
      expect(noPolicy.evaluation.blockers).toContain("missing_margin_policy");
    }

    // 2. Seed reviewed finance settings (min 20%, target 35%) + verified CNY->TJS FX (1.50 TJS/CNY)
    const settingsRes = await updateFinanceSettings(db, owner, {
      key: key("fin-set"),
      expectedVersion: 0,
      budgetTjsMinor: 500_000,
      protectedReserveTjsMinor: 100_000,
      minMarginBps: 2000,
      targetMarginBps: 3500,
      note: "audit policy",
      effectiveAt: NOW.toISOString(),
    });
    expect(settingsRes.outcome).toBe("applied");

    const fxRes = await recordVerifiedFxRate(db, owner, {
      requestId: key("fx-cny"),
      baseCurrency: "CNY",
      rateMicros: 1_500_000,
      sourceName: "nbt",
      evidenceRef: "ev_fx_000000000000000001",
      observedAt: NOW.toISOString(),
      expiresAt: later(48).toISOString(),
    });
    expect(fxRes.outcome).toBe("ok");

    // Bought for the customer (S01.03, 2026-12-29): a verified supplier price is
    // enough for an approximate price, and no resale margin is reported.
    expect(await d1Policy({ offerId: seeded.offerId, skuId: seeded.skuId, channel: "china", priceTjsMinor: 4500, verifiedSourceCost: null, now: NOW }))
      .toEqual({ ok: false, reason: "missing_source_cost" });
    const shown = await publishWebsiteOffer(db, owner, {
      key: key("d1-approximate"),
      offerId: seeded.offerId,
      expectedRevision: seeded.offerRevision,
      pricePolicy: d1Policy,
      now: NOW,
    });
    expect(shown).toMatchObject({ outcome: "published" });
    expect(await d1Policy({
      offerId: seeded.offerId,
      skuId: seeded.skuId,
      channel: "laklak",
      priceTjsMinor: 4500,
      verifiedSourceCost: null,
      now: NOW,
    })).toEqual({ ok: true, policyRevision: 1, contributionMarginBps: null });
  });
  it("matches the public LakLak link, known-zero versus unknown quantity, and observation windows before dry or real publish", async () => {
    const seeded = await seedOffer({ slug: "official-laklak-parity", channel: "laklak" });
    const actual = (dryRun: boolean, keyId: string) => publishWebsiteOffer(db, owner, {
      key: key(keyId), offerId: seeded.offerId, expectedRevision: seeded.offerRevision,
      dryRun, pricePolicy: APPROVED_MARGIN_POLICY, now: NOW,
    });
    const validUrl = "https://laklak.tj/tg/products/10000001";
    const validPast = new Date(+NOW - 1_000).toISOString();
    const future = new Date(+NOW + 1_000).toISOString();
    const late = new Date(+NOW + 3_600_000).toISOString();
    const update = (url: string, qty: number | null, observed: string, expires: string) => db.prepare(
      "UPDATE offers SET destination_ref = ?, available_qty = ?, observed_at = ?, expires_at = ? WHERE id = ?",
    ).bind(url, qty, observed, expires, seeded.offerId).run();
    for (const [label, url, qty, observed, expires, blocker] of [
      ["external", "https://another.example/products/9281", 5, validPast, late, "missing_channel_destination"],
      ["host-search", "https://laklak.tj/tg/search?product=10000001", 5, validPast, late, "missing_channel_destination"],
      ["host-query", `${validUrl}?ref=42`, 5, validPast, late, "missing_channel_destination"],
      ["zero", validUrl, 0, validPast, late, "not_available"],
      ["future", validUrl, null, future, late, "stale_availability"],
      ["exact-expiry", validUrl, null, validPast, NOW.toISOString(), "stale_availability"],
    ] as const) {
      await update(url, qty, observed, expires);
      expect(await actual(true, `${label}-dry`)).toMatchObject({ outcome: "dry_run", evaluation: { eligible: false, blockers: expect.arrayContaining([blocker]) } });
      expect(await actual(false, `${label}-commit`)).toMatchObject({ outcome: "blocked", evaluation: { eligible: false, blockers: expect.arrayContaining([blocker]) } });
      expect(await db.prepare("SELECT status, revision FROM offers WHERE id = ?").bind(seeded.offerId).first()).toEqual(
        { status: "DRAFT", revision: seeded.offerRevision });
    }
    // A verified in-stock observation may not carry an exact count; that is
    // distinct from a verified count of zero.
    await update(validUrl, null, NOW.toISOString(), late);
    expect(await actual(true, "unknown-qty-dry")).toMatchObject({ outcome: "dry_run", evaluation: { eligible: true, blockers: [] } });
    expect(await actual(false, "unknown-qty-commit")).toMatchObject({ outcome: "published" });
  });

  it("lets the owner correct a product's text, keeps its address and holds a published one to the publication rules", async () => {
    const { productId, offerId, offerRevision } = await seedOffer({ channel: "laklak", descriptionTj: "Кортҳо" });
    const { token } = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
    const text = { title_tj: "Дафтари HSK 1", title_ru: "Тетрадь HSK 1", description_tj: "Дафтар, 60 варақ", description_ru: "Тетрадь, 60 листов", categories: ["writing"] };
    const edit = (revision: number, change: object = {}, operation = key("text"), cookie = token) => app.request(`/api/v1/owner/products/${productId}`, {
      method: "POST", body: JSON.stringify({ expected_revision: revision, ...text, ...change }),
      headers: { Cookie: `__Host-hsk_shop_owner=${cookie}`, Origin: "http://localhost:5173", "Content-Type": "application/json", "Idempotency-Key": operation },
    }, testEnvBindings({ SHOP_DB: db }));
    const row = () => db.prepare("SELECT slug, title_ru, status, revision FROM products WHERE id = ?").bind(productId).first<{ slug: string; title_ru: string; status: string; revision: number }>();
    const slug = (await row())?.slug;

    const first = key("text_first");
    for (let n = 0; n < 2; n++) expect(await (await edit(1, {}, first)).json()).toEqual({ product_id: productId, revision: 2 });
    expect(await row()).toMatchObject({ slug, title_ru: "Тетрадь HSK 1", revision: 2 });
    expect(await db.prepare("SELECT group_concat(c.slug) AS s FROM product_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.product_id = ?").bind(productId).first("s")).toBe("writing");
    expect(await db.prepare("SELECT changed_fields, row_revision FROM catalog_revisions WHERE entity_type = 'product'").all().then((r) => r.results))
      .toEqual([{ changed_fields: '["title_tj","title_ru","description_tj","description_ru","category_ids"]', row_revision: 2 }]);
    expect((await edit(1)).status).toBe(409);
    for (const wrong of [{ slug: "new-address" }, { categories: [] }, { categories: ["nope"] }, { title_ru: " " }]) expect((await edit(2, wrong)).status).toBe(400);
    const { token: agentToken } = await issueCredential(db, { kind: "agent", ref: "codex-pub", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
    expect((await edit(2, {}, key("text_agent"), agentToken)).status).toBe(403);

    // A draft may still miss a description; a published product may not.
    expect((await edit(2, { description_ru: null })).status).toBe(200);
    expect((await edit(3)).status).toBe(200);
    expect((await publishWebsiteOffer(db, owner, { key: key("text_pub"), offerId, expectedRevision: offerRevision, pricePolicy: APPROVED_MARGIN_POLICY, now: NOW })).outcome).toBe("published");
    for (const wrong of [{ description_ru: null }, { title_ru: "Красное вино" }, { title_ru: "Тетрадь, бесплатный PRO" }]) expect((await edit(5, wrong)).status).toBe(409);
    expect((await edit(5, { title_ru: "Тетрадь HSK 1, 60 листов" })).status).toBe(200);
    expect(await row()).toMatchObject({ slug, title_ru: "Тетрадь HSK 1, 60 листов", status: "PUBLISHED", revision: 6 });
  });

  it("commits product visibility, offer visibility and the journal together or not at all", async () => {
    const pick = await seedOffer({ slug: "atomic-website-product", channel: "laklak" });
    const product = () => db.prepare("SELECT status, revision FROM products WHERE id = ?").bind(pick.productId).first();
    const offer = () => db.prepare("SELECT status, revision FROM offers WHERE id = ?").bind(pick.offerId).first();
    const startProduct = await product();
    const startOffer = await offer();
    const call = (k: string, revision = pick.offerRevision, pricePolicy = APPROVED_MARGIN_POLICY) =>
      publishWebsiteOffer(db, owner, { key: k, offerId: pick.offerId, expectedRevision: revision, pricePolicy, now: NOW });
    let changed = false;
    const lockedKey = key("atomic-offer-conflict");
    expect(await call(lockedKey, pick.offerRevision, async (request) => {
      if (!changed) {
        changed = true;
        await db.prepare("UPDATE offers SET revision = revision + 1 WHERE id = ?").bind(pick.offerId).run();
      }
      return APPROVED_MARGIN_POLICY(request);
    })).toEqual({ outcome: "conflict" });
    expect(await product()).toEqual(startProduct);
    expect(await offer()).toEqual({ ...startOffer, revision: pick.offerRevision + 1 });
    expect(await db.prepare("SELECT 1 FROM operation_journal WHERE operation_key = ?").bind(lockedKey).first()).toBeNull();

    const productKey = key("atomic-product-conflict");
    expect(await call(productKey, pick.offerRevision + 1, async (request) => {
      await db.prepare("UPDATE products SET revision = revision + 1 WHERE id = ?").bind(pick.productId).run();
      return APPROVED_MARGIN_POLICY(request);
    })).toEqual({ outcome: "conflict" });
    expect(await product()).toMatchObject({ status: "DRAFT" });
    expect(await offer()).toMatchObject({ status: "DRAFT" });
    expect(await db.prepare("SELECT 1 FROM operation_journal WHERE operation_key = ?").bind(productKey).first()).toBeNull();

    // Force failure in the *second* visibility statement: native SQLite batch
    // rolls back the earlier offer write and its journal.
    await db.prepare(`CREATE TRIGGER qa_reject_product_transition BEFORE UPDATE OF status ON products
      WHEN NEW.status = 'PUBLISHED' BEGIN SELECT RAISE(ABORT, 'fixture product update rejected'); END;`).run();
    const denied = key("atomic-trigger-conflict");
    const productBeforeFault = await product();
    const offerBeforeFault = await offer();
    await expect(call(denied, pick.offerRevision + 1)).rejects.toThrow("fixture product update rejected");
    expect(await product()).toEqual(productBeforeFault);
    expect(await offer()).toEqual(offerBeforeFault);
    expect(await db.prepare("SELECT 1 FROM operation_journal WHERE operation_key = ?").bind(denied).first()).toBeNull();
    await db.prepare("DROP TRIGGER qa_reject_product_transition").run();

    const finalKey = key("atomic-good-commit");
    const success = await call(finalKey, pick.offerRevision + 1);
    expect(success.outcome).toBe("published");
    expect(await call(finalKey, pick.offerRevision + 1)).toMatchObject({ ...success, outcome: "replayed" });
    expect(await product()).toMatchObject({ status: "PUBLISHED" });
    expect(await offer()).toMatchObject({ status: "PUBLISHED", revision: pick.offerRevision + 2 });
    expect(await db.prepare("SELECT result FROM operation_journal WHERE operation_key = ?").bind(finalKey).first()).toBeTruthy();
  });

  it.each(["product", "sku"] as const)("mounts the owner route and refuses a changed reviewed %s before any publication", async (scope) => {
    const now = new Date();
    const expires = new Date(now.getTime() + 3600_000);
    const { token } = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
    const headers = { Cookie: `__Host-hsk_shop_owner=${token}`, Origin: "http://localhost:5173", "Content-Type": "application/json" };
    const env = testEnvBindings({ SHOP_DB: db });
    const seeded = await seedOffer({ channel: "laklak", slug: `fixture-reviewed-${scope}`, withVerifiedSource: false });
    const component = await resolveSku(db, owner, {
      key: key("fixture-component"), productId: seeded.productId, packQty: 1, attributes: { level: "hsk2" }, now,
    });
    if (component.outcome !== "created") throw new Error("fixture component missing");
    expect((await updateFinanceSettings(db, owner, {
      key: key("fixture-price-policy"), expectedVersion: 0, budgetTjsMinor: null, protectedReserveTjsMinor: null,
      minMarginBps: 2000, targetMarginBps: 3000, effectiveAt: now.toISOString(),
    })).outcome).toBe("applied");
    const fresh = await editOffer(db, owner, {
      key: key("fresh-reviewed-offer"), offerId: seeded.offerId, expectedRevision: seeded.offerRevision,
      priceTjsMinor: 4500, availabilityState: "in_stock", availableQty: 25,
      destinationRef: "https://laklak.tj/tg/products/10000001", observedAt: now.toISOString(), expiresAt: expires.toISOString(), now,
    });
    if (fresh.outcome !== "applied") throw new Error("fixture offer missing");
    const product = async () => {
      const response = await app.request(`/api/v1/owner/products/${seeded.productId}`, { headers }, env);
      expect(response.status).toBe(200);
      return (await response.json() as {product: {revision: number; status: string; categories: string[];
        skus: Array<{ id: string; revision: number }> }}).product;
    };
    const skuRevision = (row: Awaited<ReturnType<typeof product>>) => {
      const sku = row.skus.find((item) => item.id === seeded.skuId);
      if (!sku) throw new Error("reviewed SKU missing");
      return sku.revision;
    };
    const offer = () => db.prepare("SELECT status,revision FROM offers WHERE id=?").bind(seeded.offerId).first();
    const audit = () => db.prepare("SELECT count(*) AS n FROM audit_events WHERE action IN ('offer.publish_website','product.publish')").first("n");
    const path = `/api/v1/owner/offers/${seeded.offerId}/publish`;
    const body = { expected_revision: fresh.offer.revision, dispatch_social: false };
    const post = (id: string, extra: object) => app.request(path, {
      method: "POST", headers: { ...headers, "Idempotency-Key": id }, body: JSON.stringify({ ...body, ...extra }),
    }, env);

    const reviewed = await product();
    expect(reviewed).toMatchObject({ status: "DRAFT", categories: ["memorization"] });
    const reviewedGuards = { expected_product_revision: reviewed.revision, expected_sku_revision: skuRevision(reviewed) };
    const before = await post(key("reviewed-dry"), { ...reviewedGuards, dry_run: true });
    expect(before.status).toBe(200);
    expect(await before.json()).toMatchObject({ evaluation: { eligible: true } });
    if (scope === "product") {
      expect(await setProductCategories(db, owner, {
        key: key("changed-product"), productId: seeded.productId, expectedRevision: reviewed.revision, categories: ["writing"], now,
      })).toEqual({ outcome: "applied", revision: reviewed.revision + 1 });
    } else {
      expect(await setBundleComposition(db, owner, {
        key: key("changed-sku"), bundleSkuId: seeded.skuId, expectedRevision: skuRevision(reviewed),
        components: [{ skuId: component.skuId, quantity: 2 }], now,
      })).toMatchObject({ outcome: "applied", revision: skuRevision(reviewed) + 1 });
    }
    const revised = await product();
    expect([revised.revision, skuRevision(revised)]).toEqual([
      reviewed.revision + (scope === "product" ? 1 : 0), skuRevision(reviewed) + (scope === "sku" ? 1 : 0),
    ]);
    const uncommitted = { status: "DRAFT", revision: fresh.offer.revision };
    expect(await offer()).toEqual(uncommitted);

    const auditBefore = await audit();
    const staleCheck = await post(key("stale-reviewed-dry"), { ...reviewedGuards, dry_run: true });
    expect(staleCheck.status).toBe(409);
    const staleKey = key("stale-reviewed-commit");
    const stale = await post(staleKey, reviewedGuards);
    const result = await stale.json();
    expect([stale.status, (await product()).status, await offer()], JSON.stringify(result)).toEqual([409, "DRAFT", uncommitted]);
    expect(await audit()).toBe(auditBefore);
    expect(await db.prepare("SELECT 1 FROM operation_journal WHERE operation_key=?").bind(staleKey).first()).toBeNull();

    const currentGuards = { expected_product_revision: revised.revision, expected_sku_revision: skuRevision(revised) };
    const acceptedCheck = await post(key("fresh-reviewed-dry"), { ...currentGuards, dry_run: true });
    expect(acceptedCheck.status).toBe(200);
    expect(await acceptedCheck.json()).toMatchObject({ evaluation: { eligible: true } });
    const sameKey = key("fresh-reviewed-commit");
    const published = await post(sameKey, currentGuards);
    expect(published.status).toBe(200);
    const receipt = await published.json();
    expect(receipt).toMatchObject({ receipt: { offer_id: seeded.offerId, product_id: seeded.productId,
      offer_revision: fresh.offer.revision + 1, product_revision: revised.revision + 1,
      website_published: true, social_status: "not_dispatched", social_job_id: null } });
    expect(await offer()).toEqual({ status: "PUBLISHED", revision: fresh.offer.revision + 1 });
    const replay = await post(sameKey, currentGuards);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(receipt);
    const wrongGuard = await post(sameKey, {
      ...currentGuards, ...(scope === "product" ? { expected_product_revision: revised.revision + 1 }
        : { expected_sku_revision: skuRevision(revised) + 1 }),
    });
    expect(wrongGuard.status).toBe(409);
    expect(await db.prepare("SELECT count(*) AS n FROM operation_journal WHERE operation_key=?").bind(sameKey).first("n")).toBe(1);
    expect(await db.prepare("SELECT count(*) AS n FROM agent_jobs WHERE kind='marketing.social_post'").first("n")).toBe(0);
  });

  it("rechecks the reviewed SKU revision at the visibility commit if composition changes inside evaluation", async () => {
    const seeded = await seedOffer({ channel: "laklak", slug: "fixture-sku-cas", withVerifiedSource: false });
    const other = await resolveSku(db, owner, {
      key: key("cas-component"), productId: seeded.productId, packQty: 1, attributes: { level: "hsk2" }, now: NOW,
    });
    if (other.outcome !== "created") throw new Error("fixture component missing");
    const op = key("reviewed-sku-cas");
    const guarded = await publishWebsiteOffer(db, owner, {
      key: op, offerId: seeded.offerId, expectedRevision: seeded.offerRevision,
      expectedProductRevision: 1, expectedSkuRevision: 1, now: NOW,
      pricePolicy: async (input) => {
        expect(await setBundleComposition(db, owner, {
          key: key("sku-cas-proof"), bundleSkuId: seeded.skuId, expectedRevision: 1,
          components: [{ skuId: other.skuId, quantity: 2 }], now: NOW,
        })).toMatchObject({ outcome: "applied", revision: 2 });
        return APPROVED_MARGIN_POLICY(input);
      },
    });
    expect(guarded).toEqual({ outcome: "conflict" });
    expect(await db.prepare("SELECT status,revision FROM offers WHERE id=?").bind(seeded.offerId).first())
      .toEqual({ status: "DRAFT", revision: seeded.offerRevision });
    expect(await db.prepare("SELECT status,revision FROM products WHERE id=?").bind(seeded.productId).first())
      .toEqual({ status: "DRAFT", revision: 1 });
    expect(await db.prepare("SELECT 1 FROM operation_journal WHERE operation_key=?").bind(op).first()).toBeNull();
  });

});

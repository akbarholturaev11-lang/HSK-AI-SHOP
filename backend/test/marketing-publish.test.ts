import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { app } from "../src/index";
import { advertisedTextPrice } from "../src/marketing/advertised-price";
import {
  continuePublicationByOwner,
  createMarketingMaterial,
  dispatchMarketingPublications,
  guardAgentExternalPublish,
  listPublicationsForMaterial,
  queueMarketingPublication,
  registerSocialDestination,
  revalidatePublicationGate,
  type ZernioLookupResult,
  type ZernioPublishAdapter,
  type ZernioPublishRequest,
  type ZernioPublishResult,
} from "../src/marketing";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;

const T0 = new Date();

async function makeOwner(): Promise<Principal> {
  const { token } = await issueCredential(db, {
    kind: "owner",
    ref: "op_owner",
    ttlSeconds: 86400 * 30,
    scopes: [],
    now: new Date(T0.getTime() - 60_000),
  });
  const principal = await resolveCredential(db, token, T0);
  if (principal === null) throw new Error("failed to resolve owner");
  return principal;
}

async function makeAgent(): Promise<Principal> {
  const { token } = await issueCredential(db, {
    kind: "agent",
    ref: "agent_marketing_1",
    ttlSeconds: 86400 * 30,
    scopes: ["marketing.publish", "jobs.run"],
    now: new Date(T0.getTime() - 60_000),
  });
  const principal = await resolveCredential(db, token, T0);
  if (principal === null) throw new Error("failed to resolve agent");
  return principal;
}

async function seedCatalogAndChannels(owner: Principal): Promise<{
  productId: string;
  skuId: string;
  primaryOfferId: string;
  fallbackOfferId: string;
  mediaId: string;
  igDestId: string;
  tgDestId: string;
  materialId: string;
}> {
  const now = T0.toISOString();
  const productId = "prd_hsk3_kitob_0000000001";
  const skuId = "sku_hsk3_kitob_0000000001";
  const primaryOfferId = "ofr_hsk3_laklak_000000001";
  const fallbackOfferId = "ofr_hsk3_china_0000000002";
  const evId = "ev_hsk3_media_00000000001";
  const mediaId = "med_hsk3_approved_00000001";

  await db.batch([
    db
      .prepare(
        `INSERT INTO products (
          id, slug, title_tj, title_ru, scope, category_ids, status,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, 'hsk-3-kitob', 'Китоби HSK 3', 'Учебник HSK 3', 'educational', '["cat_books"]', 'PUBLISHED', 'owner:op_owner', ?, ?, 1, 'seed-prd-hsk3')`,
      )
      .bind(productId, now, now),
    db
      .prepare(
        `INSERT INTO skus (
          id, product_id, variant_key, variant_attributes, pack_qty, status,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, 'pack=1', '{}', 1, 'ACTIVE', 'owner:op_owner', ?, ?, 1, 'seed-sku-hsk3')`,
      )
      .bind(skuId, productId, now, now),
    db
      .prepare(
        `INSERT INTO offers (
          id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, 'laklak', 'PUBLISHED', 12000, 'in_stock', 5, 'owner:op_owner', ?, ?, 1, 'seed-ofr-1')`,
      )
      .bind(primaryOfferId, skuId, now, now),
    db
      .prepare(
        `INSERT INTO offers (
          id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, 'china', 'PUBLISHED', 11000, 'in_stock', 20, 'owner:op_owner', ?, ?, 1, 'seed-ofr-2')`,
      )
      .bind(fallbackOfferId, skuId, now, now),
    db
      .prepare(
        `INSERT INTO evidence_objects (
          id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, created_at, revision, last_operation_key
        ) VALUES (?, 'listing_capture', 'owner', 'op_owner', 'image/png', 1024, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'evidence/hsk3-1.png', ?, 1, 'seed-ev-hsk3')`,
      )
      .bind(evId, now),
    db
      .prepare(
        `INSERT INTO sku_media (
          id, sku_id, evidence_id, rights_state, accuracy_state, status,
          alt_tj, alt_ru, webp_object_key, webp_width, webp_height, webp_byte_size, webp_sha256,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, ?, 'VERIFIED_OWNED', 'APPROVED', 'APPROVED',
          'Китоби HSK 3', 'Учебник HSK 3', 'media/hsk3.webp', 800, 800, 12000,
          'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
          'owner:op_owner', ?, ?, 1, 'seed-med-hsk3')`,
      )
      .bind(mediaId, skuId, evId, now, now),
  ]);

  const ig = await registerSocialDestination(db, owner, {
    platform: "instagram",
    provider: "zernio",
    handle: "@hskai.shop",
    externalAccountRef: "zernio_ig_hskaishop_verified",
    enabled: true,
    capabilityState: "VERIFIED",
    now: T0,
  });
  const tg = await registerSocialDestination(db, owner, {
    platform: "telegram",
    provider: "zernio",
    handle: "@hskaishop",
    externalAccountRef: "zernio_tg_hskaishop_verified",
    enabled: true,
    capabilityState: "VERIFIED",
    now: T0,
  });
  if (ig.outcome !== "created" || tg.outcome !== "created") {
    throw new Error("failed to register test destinations");
  }

  const mat = await createMarketingMaterial(db, owner, {
    creativeKey: "hsk3_launch_post",
    locale: "tg",
    headline: "Китоби HSK 3 барои омӯзиш",
    bodyCopy: "Маводи таълимии HSK 3 бо дастрасии расмӣ дар shop.hskai.app",
    mediaRefs: [mediaId],
    products: [{ productId, skuId, offerId: primaryOfferId }],
    destinationId: ig.destination.id,
    now: T0,
  });
  if (mat.outcome !== "created") throw new Error("failed to create test material");

  return {
    productId,
    skuId,
    primaryOfferId,
    fallbackOfferId,
    mediaId,
    igDestId: ig.destination.id,
    tgDestId: tg.destination.id,
    materialId: mat.material.id,
  };
}

describe("bounded exact text price recognition", () => {
  it("recognizes one explicit fixed TJS amount and never guesses ambiguous notation", () => {
    expect(advertisedTextPrice("Китоби HSK 3", "Арзиш — 120 TJS.")).toEqual({ kind: "fixed", minor: 12_000 });
    expect(advertisedTextPrice("120 сомонӣ", "Цена: TJS 120,00.")).toEqual({ kind: "fixed", minor: 12_000 });
    expect(advertisedTextPrice("Китоби HSK 3", "2 дафтар")).toEqual({ kind: "none" });
    for (const body of ["120 USD", "аз 120 TJS", "120–150 TJS", "1 200 TJS", "120 TJS и 150 TJS", "120 TJS – 150", "1,200 TJS", "TJS"]) {
      expect(advertisedTextPrice("Китоби HSK 3", body), body).toEqual({ kind: "unverified" });
    }
  });
});

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["op_owner"]);
});

afterEach(async () => {
  await mf.dispose();
});

describe("16.3 Automatic gated publishing via existing jobs, outbox, and Zernio receipts", () => {
  it("never duplicates publication across one confirmed and one unknown channel, and reconciles via lookup", async () => {
    const owner = await makeOwner();
    const { materialId, igDestId, tgDestId } = await seedCatalogAndChannels(owner);

    const queued = await queueMarketingPublication(db, owner, {
      materialId,
      destinationIds: [igDestId, tgDestId],
      now: T0,
    });
    expect(queued.outcome).toBe("queued");
    if (queued.outcome !== "queued") return;
    expect(queued.publications).toHaveLength(2);

    const publishCalls: Record<string, number> = { instagram: 0, telegram: 0 };
    const lookupCalls: string[] = [];
    let tgLookupOutcome: ZernioLookupResult = { status: "unknown" };

    const adapter: ZernioPublishAdapter = {
      isLiveNetwork: false,
      async publish(req: ZernioPublishRequest): Promise<ZernioPublishResult> {
        publishCalls[req.channel] = (publishCalls[req.channel] ?? 0) + 1;
        if (req.channel === "instagram") {
          return {
            status: "confirmed",
            receiptRef: "zernio_rcpt_ig_001",
            externalPostId: "ig_post_1001",
          };
        }
        return { status: "unknown", code: "gateway_timeout" };
      },
      async lookupByOperationKey(opKey: string): Promise<ZernioLookupResult> {
        lookupCalls.push(opKey);
        return tgLookupOutcome;
      },
    };

    // Run 1: Instagram confirmed, Telegram unknown
    const run1 = await dispatchMarketingPublications(db, owner, { adapter, now: T0 });
    expect(run1.outcome).toBe("completed");
    expect(publishCalls.instagram).toBe(1);
    expect(publishCalls.telegram).toBe(1);

    const afterRun1 = await listPublicationsForMaterial(db, materialId);
    const ig1 = afterRun1.find((p) => p.channel === "instagram");
    const tg1 = afterRun1.find((p) => p.channel === "telegram");
    expect(ig1?.state).toBe("PUBLISHED");
    expect(ig1?.zernioReceiptRef).toBe("zernio_rcpt_ig_001");
    expect(tg1?.state).toBe("UNKNOWN");
    expect(tg1?.resumable).toBe(true);

    // Run 2 while Telegram lookup is still unknown: ZERO new publish calls on either channel!
    const run2 = await dispatchMarketingPublications(db, owner, {
      adapter,
      now: new Date(T0.getTime() + 60_000),
    });
    expect(run2.outcome).toBe("completed");
    expect(publishCalls.instagram).toBe(1);
    expect(publishCalls.telegram).toBe(1);
    expect(lookupCalls.length).toBe(1);

    // Run 3 when Zernio lookup confirms Telegram receipt: settles cleanly with ZERO duplicate publish calls!
    tgLookupOutcome = {
      status: "confirmed",
      receiptRef: "zernio_rcpt_tg_002",
      externalPostId: "tg_msg_2002",
    };
    const run3 = await dispatchMarketingPublications(db, owner, {
      adapter,
      now: new Date(T0.getTime() + 120_000),
    });
    expect(run3.outcome).toBe("completed");
    expect(publishCalls.instagram).toBe(1);
    expect(publishCalls.telegram).toBe(1);

    const afterRun3 = await listPublicationsForMaterial(db, materialId);
    const tg3 = afterRun3.find((p) => p.channel === "telegram");
    expect(tg3?.state).toBe("PUBLISHED");
    expect(tg3?.zernioReceiptRef).toBe("zernio_rcpt_tg_002");
    expect(tg3?.reconciledAt).not.toBeNull();
  });

  it("blocks a genuine 120 TJS queued claim after the exact offer moves to 150 TJS", async () => {
    const owner = await makeOwner();
    const { productId, skuId, primaryOfferId, mediaId, igDestId } = await seedCatalogAndChannels(owner);
    const at = (offset: number) => new Date(T0.getTime() + offset).toISOString();
    await db.prepare("UPDATE offers SET observed_at=?,expires_at=? WHERE id=?")
      .bind(at(-60_000), at(3_600_000), primaryOfferId).run();
    const body = "Нарх: 120 TJS.";
    const entry = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk3_fixed_price_test", locale: "tg", headline: "Китоби HSK 3", bodyCopy: body,
      mediaRefs: [mediaId], products: [{ productId, skuId, offerId: primaryOfferId }], destinationId: igDestId, now: T0,
    });
    if (entry.outcome !== "created") throw new Error("fixture material missing");
    const materialId = entry.material.id;
    const { token } = await issueCredential(db, { kind: "owner", ref: "op_owner", ttlSeconds: 3600 });
    const queue = (op: string) => app.request("http://localhost:5173/api/v1/owner/marketing/publications", {
      method: "POST", headers: {
        Cookie: '__Host-hsk_shop_owner=' + token, Origin: "http://localhost:5173", "Content-Type": "application/json",
      },
      body: JSON.stringify({ material_id: materialId, destination_ids: [igDestId], scheduled_for: at(60_000), operation_key: op }),
    }, testEnvBindings({ SHOP_DB: db }));

    expect(await revalidatePublicationGate(db, owner, materialId, igDestId, T0))
      .toMatchObject({ allowed: true, activeOfferId: primaryOfferId });
    expect((await queue("fixture_shop_claim_initial_queue")).status).toBe(201);
    await db.prepare("UPDATE offers SET price_tjs_minor=15000,observed_at=?,revision=revision+1 WHERE id=?")
      .bind(at(60_000), primaryOfferId).run();
    const sendTime = new Date(at(120_000));
    expect(await revalidatePublicationGate(db, owner, materialId, igDestId, sendTime))
      .toMatchObject({ allowed: false, blockerCode: "offer_price_changed", activeOfferId: null });

    let attempts = 0;
    const adapter: ZernioPublishAdapter = {
      isLiveNetwork: false,
      async publish() { attempts += 1; throw new Error("must not call the isolated provider"); },
      async lookupByOperationKey() { attempts += 1; throw new Error("must not call the isolated provider"); },
    };
    await dispatchMarketingPublications(db, owner, { adapter, now: sendTime });
    expect(attempts).toBe(0);
    const pubs = await listPublicationsForMaterial(db, materialId);
    const publication = pubs[0];
    if (!publication) throw new Error("fixture publication missing");
    expect(publication).toMatchObject({ state: "HELD", blockerCode: "offer_price_changed", publishedAt: null, externalPostId: null });
    expect(await continuePublicationByOwner(db, owner, { publicationId: publication.id, action: "resume_held", now: sendTime }))
      .toMatchObject({ outcome: "blocked", blockerCode: "offer_price_changed" });
    // A new scheduling attempt cannot bypass the same guard. At real wall
    // time the fixture's newest observed_at must already be considered valid.
    await db.prepare("UPDATE offers SET observed_at=? WHERE id=?").bind(at(-30_000), primaryOfferId).run();
    const rejected = await queue("fixture_shop_claim_blocked_queue");
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ error: { code: "offer_price_changed" } });
    expect(await db.prepare("SELECT body_copy,state FROM marketing_materials WHERE id=?").bind(materialId).first())
      .toEqual({ body_copy: body, state: "READY" });
    expect(await db.prepare("SELECT count(*) n FROM marketing_publications WHERE material_id=?").bind(materialId).first("n")).toBe(1);
  });

  it("holds declined price evidence without treating another channel or uncertain currency as the claimed offer", async () => {
    const owner = await makeOwner();
    const { productId, skuId, primaryOfferId, fallbackOfferId, mediaId, igDestId, materialId } = await seedCatalogAndChannels(owner);
    let pricedMaterial: string | undefined;
    for (const [tag, body, offer] of [
      ["unbound", "Нарх: 120 TJS", null],
      ["foreign", "Нарх: 120 USD", primaryOfferId],
      ["range", "Нарх: 120–150 TJS", primaryOfferId],
      ["undated", "Нарх: 120 TJS", primaryOfferId],
    ] as const) {
      const entry = await createMarketingMaterial(db, owner, {
        creativeKey: "hsk3_price_" + tag, locale: "tg", headline: "Китоби HSK 3", bodyCopy: body,
        mediaRefs: [mediaId], products: [{ productId, skuId, offerId: offer }], destinationId: igDestId, now: T0,
      });
      if (entry.outcome !== "created") throw new Error("fixture material missing");
      expect(await queueMarketingPublication(db, owner, { materialId: entry.material.id, destinationIds: [igDestId], now: T0 }))
        .toMatchObject({ outcome: "blocked", blockerCode: "offer_price_unverified", publications: [] });
      if (tag === "undated") pricedMaterial = entry.material.id;
    }
    if (!pricedMaterial) throw new Error("fixture price material missing");
    const expires = new Date(T0.getTime() + 60_000).toISOString();
    await db.prepare("UPDATE offers SET price_tjs_minor=NULL,observed_at=?,expires_at=? WHERE id=?")
      .bind(T0.toISOString(), expires, primaryOfferId).run();
    expect(await revalidatePublicationGate(db, owner, pricedMaterial, igDestId, T0))
      .toMatchObject({ allowed: false, blockerCode: "offer_price_unverified" });

    await db.batch([
      db.prepare("UPDATE offers SET price_tjs_minor=12000,availability_state='out_of_stock',available_qty=0 WHERE id=?")
        .bind(primaryOfferId),
      db.prepare("UPDATE offers SET price_tjs_minor=12000,observed_at=?,expires_at=? WHERE id=?")
        .bind(T0.toISOString(), expires, fallbackOfferId),
    ]);
    expect(await revalidatePublicationGate(db, owner, pricedMaterial, igDestId, T0))
      .toMatchObject({ allowed: false, blockerCode: "offer_price_unverified" });
    expect(await revalidatePublicationGate(db, owner, materialId, igDestId, T0))
      .toMatchObject({ allowed: true, activeOfferId: fallbackOfferId, adaptedFromOfferId: primaryOfferId });
    expect(await db.prepare("SELECT count(*) n FROM marketing_publications").first("n")).toBe(0);
  });

  it("revalidates stock before dispatch: adapts to eligible fallback offer, or holds when all offers are out of stock", async () => {
    const owner = await makeOwner();
    const { materialId, igDestId, primaryOfferId, fallbackOfferId } = await seedCatalogAndChannels(owner);

    // Queue while primaryOfferId is in stock
    const queued = await queueMarketingPublication(db, owner, {
      materialId,
      destinationIds: [igDestId],
      now: T0,
    });
    expect(queued.outcome).toBe("queued");

    // Primary offer goes out of stock BEFORE dispatch, while fallbackOfferId is still in_stock
    await db
      .prepare("UPDATE offers SET availability_state = 'out_of_stock', available_qty = 0 WHERE id = ?")
      .bind(primaryOfferId)
      .run();

    const seenOffers: Array<string | null> = [];
    const adapter: ZernioPublishAdapter = {
      isLiveNetwork: false,
      async publish(req: ZernioPublishRequest): Promise<ZernioPublishResult> {
        seenOffers.push(req.activeOfferId);
        return {
          status: "confirmed",
          receiptRef: "zernio_rcpt_adapted_1",
          externalPostId: "ig_adapted_1",
        };
      },
      async lookupByOperationKey(): Promise<ZernioLookupResult> {
        return { status: "not_found" };
      },
    };

    await dispatchMarketingPublications(db, owner, { adapter, now: T0 });
    expect(seenOffers).toEqual([fallbackOfferId]);

    // Now test full stockout (BOTH offers out_of_stock) on a second material -> must HOLD with 0 Zernio calls
    const { tgDestId, productId, skuId, mediaId } = await (async () => {
      const dests = await db
        .prepare("SELECT id FROM social_destinations WHERE platform = 'telegram'")
        .first<{ id: string }>();
      const prod = await db.prepare("SELECT id FROM products LIMIT 1").first<{ id: string }>();
      const sku = await db.prepare("SELECT id FROM skus LIMIT 1").first<{ id: string }>();
      const med = await db.prepare("SELECT id FROM sku_media LIMIT 1").first<{ id: string }>();
      return {
        tgDestId: dests?.id ?? "",
        productId: prod?.id ?? "",
        skuId: sku?.id ?? "",
        mediaId: med?.id ?? "",
      };
    })();

    const mat2 = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk3_stockout_test",
      locale: "ru",
      headline: "Учебник HSK 3",
      bodyCopy: "Официальные учебные материалы HSK 3 в shop.hskai.app",
      mediaRefs: [mediaId],
      products: [{ productId, skuId, offerId: fallbackOfferId }],
      destinationId: tgDestId,
      now: T0,
    });
    expect(mat2.outcome).toBe("created");
    if (mat2.outcome !== "created") return;

    const q2 = await queueMarketingPublication(db, owner, {
      materialId: mat2.material.id,
      destinationIds: [tgDestId],
      now: T0,
    });
    expect(q2.outcome).toBe("queued");

    // Exhaust fallback offer too before dispatch
    await db
      .prepare("UPDATE offers SET availability_state = 'out_of_stock', available_qty = 0 WHERE id = ?")
      .bind(fallbackOfferId)
      .run();

    let stockoutCalls = 0;
    const stockoutAdapter: ZernioPublishAdapter = {
      isLiveNetwork: false,
      async publish(): Promise<ZernioPublishResult> {
        stockoutCalls += 1;
        return { status: "confirmed", receiptRef: "should_not_fire", externalPostId: "none" };
      },
      async lookupByOperationKey(): Promise<ZernioLookupResult> {
        return { status: "not_found" };
      },
    };

    await dispatchMarketingPublications(db, owner, { adapter: stockoutAdapter, now: T0 });
    expect(stockoutCalls).toBe(0);

    const heldList = await listPublicationsForMaterial(db, mat2.material.id);
    expect(heldList[0]?.state).toBe("HELD");
    expect(heldList[0]?.blockerCode).toBe("offer_out_of_stock");
    expect(heldList[0]?.resumable).toBe(true);
  });

  it("blocks direct agent writes and scheduled dispatch when paused, preserves partial owner continuation, and never fires live posts in tests", async () => {
    const owner = await makeOwner();
    const agent = await makeAgent();
    const { materialId, igDestId, tgDestId } = await seedCatalogAndChannels(owner);

    // Queue both channels before pause
    const queued = await queueMarketingPublication(db, owner, {
      materialId,
      destinationIds: [igDestId, tgDestId],
      now: T0,
    });
    expect(queued.outcome).toBe("queued");

    // 1. Live network adapter is ALWAYS refused by default in tests
    let liveCalls = 0;
    const liveAdapter: ZernioPublishAdapter = {
      isLiveNetwork: true,
      async publish(): Promise<ZernioPublishResult> {
        liveCalls += 1;
        return { status: "confirmed", receiptRef: "live_forbidden", externalPostId: "live_1" };
      },
      async lookupByOperationKey(): Promise<ZernioLookupResult> {
        return { status: "unknown" };
      },
    };
    const liveGuard = await guardAgentExternalPublish(db, agent, {
      materialId,
      destinationId: igDestId,
      adapter: liveAdapter,
      now: T0,
    });
    expect(liveGuard.allowed).toBe(false);
    expect(liveGuard.blockerCode).toBe("live_publish_disabled");
    expect(liveCalls).toBe(0);

    // 2. Activate automation pause
    await db.prepare("UPDATE shop_pauses SET active = 1, reason = 'owner_maintenance' WHERE id = 'automation'").run();

    let mockCalls = 0;
    const mockAdapter: ZernioPublishAdapter = {
      isLiveNetwork: false,
      async publish(): Promise<ZernioPublishResult> {
        mockCalls += 1;
        return { status: "confirmed", receiptRef: "zernio_rcpt_resumed_1", externalPostId: "post_resumed_1" };
      },
      async lookupByOperationKey(): Promise<ZernioLookupResult> {
        return { status: "not_found" };
      },
    };

    // Direct agent external write is blocked while paused
    const agentGuard = await guardAgentExternalPublish(db, agent, {
      materialId,
      destinationId: igDestId,
      adapter: mockAdapter,
      now: T0,
    });
    expect(agentGuard.allowed).toBe(false);
    expect(agentGuard.blockerCode).toBe("automation_paused");

    // Scheduled dispatch is also blocked while paused (0 external calls, drafts held & resumable)
    await dispatchMarketingPublications(db, agent, { adapter: mockAdapter, now: T0 });
    expect(mockCalls).toBe(0);

    const heldPubs = await listPublicationsForMaterial(db, materialId);
    expect(heldPubs.every((p) => p.state === "HELD" && p.blockerCode === "automation_paused")).toBe(true);

    // 3. Owner unpauses and resumes ONLY Instagram while reconciling Telegram with an external receipt
    await db.prepare("UPDATE shop_pauses SET active = 0 WHERE id = 'automation'").run();
    const igPub = heldPubs.find((p) => p.channel === "instagram");
    const tgPub = heldPubs.find((p) => p.channel === "telegram");
    if (!igPub || !tgPub) throw new Error("expected both channels");

    const resumedIg = await continuePublicationByOwner(db, owner, {
      publicationId: igPub.id,
      action: "resume_held",
      now: T0,
    });
    expect(resumedIg.outcome).toBe("updated");
    if (resumedIg.outcome === "updated") expect(resumedIg.publication.state).toBe("QUEUED");

    const reconciledTg = await continuePublicationByOwner(db, owner, {
      publicationId: tgPub.id,
      action: "reconcile_confirmed",
      zernioReceiptRef: "zernio_manual_tg_999",
      externalPostId: "tg_manual_999",
      now: T0,
    });
    expect(reconciledTg.outcome).toBe("updated");

    // Dispatch now publishes ONLY Instagram (mockCalls === 1); Telegram is already PUBLISHED and untouched!
    await dispatchMarketingPublications(db, owner, { adapter: mockAdapter, now: new Date(T0.getTime() + 1000) });
    expect(mockCalls).toBe(1);

    // Trying to overwrite an already PUBLISHED channel returns already_published without duplicating
    const dupAttempt = await continuePublicationByOwner(db, owner, {
      publicationId: tgPub.id,
      action: "cancel",
      now: T0,
    });
    expect(dupAttempt.outcome).toBe("already_published");
  });

  it("revalidates tracked public_links.state (allows ACTIVE, blocks PAUSED with public_link_paused)", async () => {
    const owner = await makeOwner();
    const { productId, skuId, primaryOfferId, mediaId, igDestId } = await seedCatalogAndChannels(owner);
    const now = T0.toISOString();
    const linkId = "lnk_hsk3_track_0000000001";

    await db
      .prepare(
        `INSERT INTO public_links (
          id, slug, target_kind, product_id, destination, state, revision, created_by, created_at, updated_at
        ) VALUES (?, 'hsk3-promo', 'product', ?, '/p/hsk-3-kitob', 'ACTIVE', 1, 'owner:op_owner', ?, ?)`,
      )
      .bind(linkId, productId, now, now)
      .run();

    const mat = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk3_with_public_link",
      locale: "tg",
      headline: "Китоби HSK 3",
      bodyCopy: "Тафсилот дар shop.hskai.app/go/hsk3-promo",
      mediaRefs: [mediaId],
      products: [{ productId, skuId, offerId: primaryOfferId }],
      publicLinkId: linkId,
      destinationId: igDestId,
      now: T0,
    });
    expect(mat.outcome).toBe("created");
    if (mat.outcome !== "created") return;

    // ACTIVE link -> queues cleanly (verifies SELECT state FROM public_links works)
    const queued = await queueMarketingPublication(db, owner, {
      materialId: mat.material.id,
      destinationIds: [igDestId],
      now: T0,
    });
    expect(queued.outcome).toBe("queued");

    // Pause public link before dispatch -> holds with public_link_paused
    await db
      .prepare("UPDATE public_links SET state = 'PAUSED', updated_at = ? WHERE id = ?")
      .bind(now, linkId)
      .run();

    let calls = 0;
    const adapter: ZernioPublishAdapter = {
      isLiveNetwork: false,
      async publish(): Promise<ZernioPublishResult> {
        calls += 1;
        return { status: "confirmed", receiptRef: "rcpt_should_not_send", externalPostId: "post_1" };
      },
      async lookupByOperationKey(): Promise<ZernioLookupResult> {
        return { status: "not_found" };
      },
    };
    await dispatchMarketingPublications(db, owner, { adapter, now: T0 });
    expect(calls).toBe(0);

    const pubs = await listPublicationsForMaterial(db, mat.material.id);
    expect(pubs[0]?.state).toBe("HELD");
    expect(pubs[0]?.blockerCode).toBe("public_link_paused");
  });
});

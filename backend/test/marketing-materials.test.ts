// Step 16.2: Bilingual marketing materials, reusable product media rights check,
// authorized Instagram/Telegram destinations separate from transactional bot,
// voluntary organic sharing without personalized identifiers, and draft-scoped blocking.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createPublicLink } from "../src/links";
import {
  containsPersonalizedIdentifier,
  createMarketingMaterial,
  INITIAL_AUTHORIZED_HANDLES,
  isTransactionalBotIdentity,
  registerSocialDestination,
  updateMarketingMaterial,
} from "../src/marketing";
import { applyMigrations, localD1, seedOperators } from "./helpers";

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

async function seedCatalogAndMedia(): Promise<{
  productId: string;
  skuId: string;
  approvedMediaId: string;
  unlicensedMediaId: string;
}> {
  const now = T0.toISOString();
  const productId = "prd_hsk2_kitob_0000000001";
  const skuId = "sku_hsk2_kitob_0000000001";
  const evApproved = "ev_media_approved_00000001";
  const evPending = "ev_media_pending_000000002";
  const approvedMediaId = "med_approved_0000000000001";
  const unlicensedMediaId = "med_unlicens_0000000000002";

  await db.batch([
    db
      .prepare(
        `INSERT INTO products (
          id, slug, title_tj, title_ru, scope, category_ids, status,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, 'hsk-2-kitob', 'Китоби HSK 2', 'Учебник HSK 2', 'educational', '["cat_books"]', 'PUBLISHED', 'owner:op_owner', ?, ?, 1, 'seed-prd-hsk2')`,
      )
      .bind(productId, now, now),
    db
      .prepare(
        `INSERT INTO skus (
          id, product_id, variant_key, variant_attributes, pack_qty, status,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, 'pack=1', '{}', 1, 'ACTIVE', 'owner:op_owner', ?, ?, 1, 'seed-sku-hsk2')`,
      )
      .bind(skuId, productId, now, now),
    db
      .prepare(
        `INSERT INTO evidence_objects (
          id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, created_at, revision, last_operation_key
        ) VALUES (?, 'listing_capture', 'owner', 'op_owner', 'image/png', 1024, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'evidence/hsk2-1.png', ?, 1, 'seed-ev-1')`,
      )
      .bind(evApproved, now),
    db
      .prepare(
        `INSERT INTO evidence_objects (
          id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, created_at, revision, last_operation_key
        ) VALUES (?, 'listing_capture', 'owner', 'op_owner', 'image/png', 1024, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'evidence/hsk2-2.png', ?, 1, 'seed-ev-2')`,
      )
      .bind(evPending, now),
    db
      .prepare(
        `INSERT INTO sku_media (
          id, sku_id, evidence_id, rights_state, accuracy_state, status,
          alt_tj, alt_ru, webp_object_key, webp_width, webp_height, webp_byte_size, webp_sha256,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, ?, 'VERIFIED_OWNED', 'APPROVED', 'APPROVED',
          'Китоби HSK 2', 'Учебник HSK 2', 'media/hsk2.webp', 800, 800, 12000,
          'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
          'owner:op_owner', ?, ?, 1, 'seed-med-1')`,
      )
      .bind(approvedMediaId, skuId, evApproved, now, now),
    db
      .prepare(
        `INSERT INTO sku_media (
          id, sku_id, evidence_id, rights_state, accuracy_state, status,
          created_by, created_at, updated_at, revision, last_operation_key
        ) VALUES (?, ?, ?, 'UNKNOWN', 'PENDING', 'PENDING',
          'owner:op_owner', ?, ?, 1, 'seed-med-2')`,
      )
      .bind(unlicensedMediaId, skuId, evPending, now, now),
  ]);

  return { productId, skuId, approvedMediaId, unlicensedMediaId };
}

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

describe("16.2 A07.3 bilingual marketing materials & authorized organic channels", () => {
  it("separates organic Instagram/Telegram channels from transactional bot identity", async () => {
    const owner = await makeOwner();

    // Transactional bot handle/ref is strictly rejected
    expect(isTransactionalBotIdentity("@hskaishop_bot", "tg_bot_123")).toBe(true);
    const botCollision = await registerSocialDestination(db, owner, {
      platform: "telegram",
      provider: "telegram_channel",
      handle: "@hskaishop_bot",
      externalAccountRef: "tg_orders_bot",
      transactionalBotRef: "@hskaishop_bot",
      enabled: true,
      capabilityState: "VERIFIED",
    });
    expect(botCollision.outcome).toBe("transactional_bot_collision");

    // Authorized organic Instagram @hskai.shop & Telegram @hskaishop succeed
    const ig = await registerSocialDestination(db, owner, {
      platform: "instagram",
      provider: "zernio",
      handle: INITIAL_AUTHORIZED_HANDLES.instagram,
      externalAccountRef: "ig_hskai_shop_001",
      transactionalBotRef: "@hskaishop_bot",
      enabled: true,
      capabilityState: "VERIFIED",
      now: T0,
    });
    expect(ig.outcome).toBe("created");
    if (ig.outcome === "created") {
      expect(ig.destination.channelRole).toBe("organic_marketing");
      expect(ig.destination.enabled).toBe(true);
      expect(ig.destination.formatContract.maxCaptionChars).toBe(2200);
    }

    // Newly discovered unverified channel cannot be auto-enabled
    const unverifiedTg = await registerSocialDestination(db, owner, {
      platform: "telegram",
      provider: "telegram_channel",
      handle: INITIAL_AUTHORIZED_HANDLES.telegram,
      externalAccountRef: "tg_hskaishop_channel_001",
      enabled: true,
      capabilityState: "UNVERIFIED",
      now: T0,
    });
    expect(unverifiedTg.outcome).toBe("created");
    if (unverifiedTg.outcome === "created") {
      expect(unverifiedTg.destination.enabled).toBe(false);
      expect(unverifiedTg.destination.capabilityState).toBe("UNVERIFIED");
    }
  });

  it("blocks ONLY the affected draft on missing media rights or unapproved account, and blocks personalized voluntary shares", async () => {
    const owner = await makeOwner();
    const { productId, skuId, approvedMediaId, unlicensedMediaId } = await seedCatalogAndMedia();

    const linkRes = await createPublicLink(db, owner, {
      slug: "hsk2-post-01",
      targetKind: "product",
      productId,
      source: "instagram",
      medium: "organic_post",
      destination: "/p/hsk-2-kitob",
      packagingRightsVerified: true,
      now: T0,
    });
    expect(linkRes.outcome).toBe("created");
    if (linkRes.outcome !== "created") return;

    const verifiedIg = await registerSocialDestination(db, owner, {
      platform: "instagram",
      provider: "zernio",
      handle: "@hskai.shop",
      externalAccountRef: "ig_verified_01",
      enabled: true,
      capabilityState: "VERIFIED",
      now: T0,
    });
    const unapprovedTg = await registerSocialDestination(db, owner, {
      platform: "telegram",
      provider: "telegram_channel",
      handle: "@hskaishop",
      externalAccountRef: "tg_unverified_01",
      enabled: false,
      capabilityState: "UNVERIFIED",
      now: T0,
    });
    expect(verifiedIg.outcome).toBe("created");
    expect(unapprovedTg.outcome).toBe("created");
    if (verifiedIg.outcome !== "created" || unapprovedTg.outcome !== "created") return;

    // 1. Valid TJ & RU bilingual drafts with verified media + verified IG -> READY
    const validTj = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk2-launch",
      locale: "tg",
      headline: "Китоби нави HSK 2 дар HSK AI Shop",
      bodyCopy: "Барои омӯзиши пайдарпайи забони чинӣ: shop.hskai.app/q/hsk2-post-01",
      mediaRefs: [approvedMediaId],
      products: [{ productId, skuId }],
      publicLinkId: linkRes.link.id,
      destinationId: verifiedIg.destination.id,
      isVoluntaryShare: true,
      now: T0,
    });
    expect(validTj.outcome).toBe("created");
    if (validTj.outcome !== "created") return;
    expect(validTj.material.state).toBe("READY");
    expect(validTj.material.blockerCode).toBeNull();

    const validRu = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk2-launch",
      locale: "ru",
      headline: "Новый учебник HSK 2 в HSK AI Shop",
      bodyCopy: "Для системного изучения китайского: shop.hskai.app/q/hsk2-post-01",
      mediaRefs: [approvedMediaId],
      products: [{ productId, skuId }],
      publicLinkId: linkRes.link.id,
      destinationId: verifiedIg.destination.id,
      isVoluntaryShare: true,
      now: T0,
    });
    expect(validRu.outcome).toBe("created");
    if (validRu.outcome === "created") expect(validRu.material.state).toBe("READY");

    // 2. Missing usage rights on media -> blocks ONLY this draft
    const blockedMedia = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk2-unlicensed",
      locale: "tg",
      headline: "Акси санҷиданашуда",
      bodyCopy: "Маводи озмоишӣ",
      mediaRefs: [unlicensedMediaId],
      products: [{ productId, skuId }],
      destinationId: verifiedIg.destination.id,
      now: T0,
    });
    expect(blockedMedia.outcome).toBe("created");
    if (blockedMedia.outcome === "created") {
      expect(blockedMedia.material.state).toBe("BLOCKED");
      expect(blockedMedia.material.blockerCode).toBe("missing_media_rights");
    }

    // 3. Unapproved account -> blocks ONLY this draft (draft is retained!)
    const blockedDest = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk2-unverified-tg",
      locale: "ru",
      headline: "Пост для Telegram",
      bodyCopy: "Черновик до подтверждения канала",
      mediaRefs: [approvedMediaId],
      products: [{ productId, skuId }],
      destinationId: unapprovedTg.destination.id,
      now: T0,
    });
    expect(blockedDest.outcome).toBe("created");
    if (blockedDest.outcome === "created") {
      expect(blockedDest.material.state).toBe("BLOCKED");
      expect(blockedDest.material.blockerCode).toBe("unapproved_destination");
    }

    // 4. Voluntary share with personalized identifier -> blocked (S17.03g)
    expect(containsPersonalizedIdentifier("shop.hskai.app/q/hsk2?user_id=123")).toBe(true);
    const blockedPiiShare = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk2-bad-share",
      locale: "tg",
      headline: "Бо дӯстон мубодила кунед",
      bodyCopy: "Пайванди шахсӣ: shop.hskai.app/q/hsk2-post-01?customer_id=cust_998877",
      mediaRefs: [approvedMediaId],
      products: [{ productId, skuId }],
      destinationId: verifiedIg.destination.id,
      isVoluntaryShare: true,
      now: T0,
    });
    expect(blockedPiiShare.outcome).toBe("created");
    if (blockedPiiShare.outcome === "created") {
      expect(blockedPiiShare.material.state).toBe("BLOCKED");
      expect(blockedPiiShare.material.blockerCode).toBe("personalized_share_identifier");
    }

    // 5. Customer story without explicit marketing consent -> blocked (S17.03g)
    const blockedStory = await createMarketingMaterial(db, owner, {
      creativeKey: "hsk2-story-noconsent",
      locale: "ru",
      headline: "История ученика",
      bodyCopy: "Отзыв покупателя о книге HSK 2",
      mediaRefs: [approvedMediaId],
      products: [{ productId, skuId }],
      destinationId: verifiedIg.destination.id,
      isVoluntaryShare: true,
      includesCustomerStory: true,
      now: T0,
    });
    expect(blockedStory.outcome).toBe("created");
    if (blockedStory.outcome === "created") {
      expect(blockedStory.material.state).toBe("BLOCKED");
      expect(blockedStory.material.blockerCode).toBe("missing_share_consent");
    }

    // 6. Published revision is immutable (cannot be mutated in place)
    const pub = await updateMarketingMaterial(db, owner, {
      materialId: validTj.material.id,
      expectedRevision: validTj.material.revision,
      markPublished: true,
      now: T0,
    });
    expect(pub.outcome).toBe("updated");
    if (pub.outcome === "updated") {
      expect(pub.material.state).toBe("PUBLISHED");
      const mutatePub = await updateMarketingMaterial(db, owner, {
        materialId: pub.material.id,
        expectedRevision: pub.material.revision,
        headline: "Attempted overwrite",
      });
      expect(mutatePub.outcome).toBe("immutable_published");
    }
  });
});

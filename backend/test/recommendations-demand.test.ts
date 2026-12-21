import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { app } from "../src/index";
import type { Principal } from "../src/auth/policy";
import { recordCanonicalEvent } from "../src/analytics";
import {
  openAbandonmentEpisode,
  recordCustomerNeedInsight,
  recordFeedbackReply,
  setFeedbackEnabled,
  suppressFeedbackEpisode,
} from "../src/feedback";
import {
  classifyInterestSignal,
  getDemandDashboardEvidence,
  linkComplementaryProduct,
  rankComplementaryRecommendations,
  recordRecommendationExclusion,
  type DemandDashboardEvidence,
} from "../src/recommendations";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let ownerPrincipal: Principal;

const NOW = "2026-12-19T12:00:00.000Z";
const NOW_DATE = new Date(NOW);
const DAY_START = "2026-12-19T00:00:00.000Z";
const DAY_END = "2026-12-20T00:00:00.000Z";

async function seedProductWithOffer(args: {
  productId: string;
  slug: string;
  titleTj: string;
  titleRu: string;
  skuId: string;
  offerId: string;
  channel: "laklak" | "china";
  priceTjsMinor: number;
  availabilityState: "in_stock" | "out_of_stock" | "unknown";
  availableQty?: number | null;
  offerStatus?: "PUBLISHED" | "DRAFT" | "UNPUBLISHED";
  expiresAt?: string | null;
}): Promise<void> {
  await db
    .prepare(
      `INSERT INTO products (
        id, slug, title_tj, title_ru, scope, category_ids, status,
        created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, ?, ?, ?, 'educational', '["cat_books"]', 'PUBLISHED', 'owner:op_owner', ?, ?, 1, ?)`,
    )
    .bind(args.productId, args.slug, args.titleTj, args.titleRu, DAY_START, DAY_START, `seed-${args.productId}`)
    .run();

  await db
    .prepare(
      `INSERT INTO skus (
        id, product_id, variant_key, variant_attributes, pack_qty, status,
        created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, ?, 'pack=1', '{}', 1, 'ACTIVE', 'owner:op_owner', ?, ?, 1, ?)`,
    )
    .bind(args.skuId, args.productId, DAY_START, DAY_START, `seed-${args.skuId}`)
    .run();

  await db
    .prepare(
      `INSERT INTO offers (
        id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty,
        observed_at, expires_at, created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'owner:op_owner', ?, ?, 1, ?)`,
    )
    .bind(
      args.offerId,
      args.skuId,
      args.channel,
      args.offerStatus ?? "PUBLISHED",
      args.priceTjsMinor,
      args.availabilityState,
      args.availableQty === undefined ? 10 : args.availableQty,
      DAY_START,
      args.expiresAt ?? null,
      DAY_START,
      DAY_START,
      `seed-${args.offerId}`,
    )
    .run();
}

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["op_owner"]);
  const issued = await issueCredential(db, {
    kind: "owner",
    ref: "op_owner",
    ttlSeconds: 3600,
    now: NOW_DATE,
  });
  const resolved = await resolveCredential(db, issued.token, NOW_DATE);
  if (!resolved) throw new Error("failed to resolve owner principal");
  ownerPrincipal = resolved;
});

afterEach(async () => {
  await mf.dispose();
});

describe("16.6 Demand/evidence dashboard & eligible complementary recommendations", () => {
  it("keeps single view as weak signal (never confirmed need) and pending payment / external click != completed purchase", () => {
    const singleView = classifyInterestSignal({ viewCount: 1 });
    expect(singleView.tier).toBe("weak_single_view");
    expect(singleView.isConfirmedNeed).toBe(false);
    expect(singleView.isCompletedPurchase).toBe(false);

    const externalClick = classifyInterestSignal({ viewCount: 1, hasExternalClick: true });
    expect(externalClick.isConfirmedNeed).toBe(false);
    expect(externalClick.isCompletedPurchase).toBe(false);

    const pendingPayment = classifyInterestSignal({
      viewCount: 2,
      hasCheckoutStarted: true,
      hasPendingPayment: true,
    });
    expect(pendingPayment.tier).toBe("strong_intent");
    expect(pendingPayment.isCompletedPurchase).toBe(false);

    const verifiedSale = classifyInterestSignal({ viewCount: 2, hasVerifiedSale: true });
    expect(verifiedSale.tier).toBe("observed_demand");
    expect(verifiedSale.isConfirmedNeed).toBe(true);
    expect(verifiedSale.isCompletedPurchase).toBe(true);
  });

  it("returns NO_SHOW in checkout, on unknown eligibility, privacy opt-out, or unavailable offers, and excludes dismissed items", async () => {
    await seedProductWithOffer({
      productId: "prd_hsk1_textbook_0001",
      slug: "hsk-1-textbook",
      titleTj: "Китоби дарсии HSK 1",
      titleRu: "Учебник HSK 1",
      skuId: "sku_hsk1_tb_000001",
      offerId: "ofr_hsk1_tb_000001",
      channel: "laklak",
      priceTjsMinor: 9500,
      availabilityState: "in_stock",
    });
    await seedProductWithOffer({
      productId: "prd_hsk1_workbook_0002",
      slug: "hsk-1-workbook",
      titleTj: "Дафтари машқи HSK 1",
      titleRu: "Рабочая тетрадь HSK 1",
      skuId: "sku_hsk1_wb_000002",
      offerId: "ofr_hsk1_wb_000002",
      channel: "laklak",
      priceTjsMinor: 6500,
      availabilityState: "in_stock",
      expiresAt: DAY_END,
    });
    await seedProductWithOffer({
      productId: "prd_hsk1_cards_0003",
      slug: "hsk-1-flashcards",
      titleTj: "Кортҳои HSK 1",
      titleRu: "Карточки HSK 1",
      skuId: "sku_hsk1_fc_000003",
      offerId: "ofr_hsk1_fc_000003",
      channel: "china",
      priceTjsMinor: 5000,
      availabilityState: "out_of_stock",
      availableQty: 0,
      expiresAt: DAY_END,
    });

    await linkComplementaryProduct(db, {
      sourceProductId: "prd_hsk1_textbook_0001",
      complementaryProductId: "prd_hsk1_workbook_0002",
      relationKind: "workbook_pair",
      actor: "owner:op_owner",
      operationKey: "link-wb-1",
      now: NOW,
    });
    await linkComplementaryProduct(db, {
      sourceProductId: "prd_hsk1_textbook_0001",
      complementaryProductId: "prd_hsk1_cards_0003",
      relationKind: "flashcards_pair",
      actor: "owner:op_owner",
      operationKey: "link-fc-1",
      now: NOW,
    });

    // 1. Checkout placement -> strictly NO_SHOW
    const inCheckout = await rankComplementaryRecommendations(db, {
      sourceProductId: "prd_hsk1_textbook_0001",
      placement: "checkout",
      signal: { viewCount: 3, hasCheckoutStarted: true },
      now: NOW,
    });
    expect(inCheckout.decision).toBe("NO_SHOW");
    expect(inCheckout.reason).toBe("checkout_placement_forbidden");
    expect(inCheckout.items).toHaveLength(0);
    expect(inCheckout.secondaryPersonalizationControl).toBe("not_applicable");

    // 2. Unknown eligibility -> strictly NO_SHOW
    const unknownElig = await rankComplementaryRecommendations(db, {
      sourceProductId: "prd_hsk1_textbook_0001",
      placement: "product_detail",
      eligibilityState: "unknown",
      signal: { viewCount: 2 },
      now: NOW,
    });
    expect(unknownElig.decision).toBe("NO_SHOW");
    expect(unknownElig.reason).toBe("eligibility_unknown");

    // 3. Product detail -> SHOW only in-stock workbook (out-of-stock flashcards excluded)
    const shown = await rankComplementaryRecommendations(db, {
      sourceProductId: "prd_hsk1_textbook_0001",
      placement: "product_detail",
      actorHash: "actor_hash_0001",
      signal: { viewCount: 2 },
      now: NOW,
    });
    expect(shown.decision).toBe("SHOW");
    expect(shown.items).toHaveLength(1);
    expect(shown.items[0]?.productId).toBe("prd_hsk1_workbook_0002");
    expect(shown.items[0]?.availabilityState).toBe("in_stock");

    // 4. Dismiss workbook -> NO_SHOW
    await recordRecommendationExclusion(db, {
      actorHash: "actor_hash_0001",
      productId: "prd_hsk1_workbook_0002",
      exclusionKind: "dismissed",
      now: NOW,
    });
    const afterDismiss = await rankComplementaryRecommendations(db, {
      sourceProductId: "prd_hsk1_textbook_0001",
      placement: "product_detail",
      actorHash: "actor_hash_0001",
      signal: { viewCount: 2 },
      now: NOW,
    });
    expect(afterDismiss.decision).toBe("NO_SHOW");
    expect(afterDismiss.reason).toBe("no_eligible_complementary_offer");

    // 5. Privacy opt-out -> NO_SHOW
    await recordRecommendationExclusion(db, {
      actorHash: "actor_hash_optout",
      productId: null,
      exclusionKind: "privacy_opt_out",
      now: NOW,
    });
    const optedOut = await rankComplementaryRecommendations(db, {
      sourceProductId: "prd_hsk1_textbook_0001",
      placement: "product_detail",
      actorHash: "actor_hash_optout",
      signal: { viewCount: 3, hasVerifiedSale: true },
      now: NOW,
    });
    expect(optedOut.decision).toBe("NO_SHOW");
    expect(optedOut.reason).toBe("privacy_opt_out");
  });

  it("requires a current observation before ranking or displacing a fresh offer for the same product", async () => {
    const source = "prd_freshness_source01";
    const product = "prd_freshness_target01";
    const sku = "sku_freshness_target01";
    const cheap = "ofr_freshness_cheap01";
    const alternative = "ofr_freshness_fresh01";
    await seedProductWithOffer({
      productId: source, slug: "freshness-source", titleTj: "Китоб", titleRu: "Учебник",
      skuId: "sku_freshness_source01", offerId: "ofr_freshness_source01", channel: "laklak",
      priceTjsMinor: 8000, availabilityState: "in_stock", expiresAt: DAY_END,
    });
    await seedProductWithOffer({
      productId: product, slug: "freshness-target", titleTj: "Дафтар", titleRu: "Тетрадь",
      skuId: sku, offerId: cheap, channel: "laklak", priceTjsMinor: 4000,
      availabilityState: "in_stock", expiresAt: DAY_END,
    });
    await db.prepare(`INSERT INTO offers (
        id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty,
        observed_at, expires_at, eta_min_days, eta_max_days, created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, ?, 'china', 'PUBLISHED', 6500, 'in_stock', 4, ?, ?, 10, 15, 'owner:op_owner', ?, ?, 1, ?)`)
      .bind(alternative, sku, DAY_START, DAY_END, DAY_START, DAY_START, "fresh-ordinary-alternative").run();
    await linkComplementaryProduct(db, {
      sourceProductId: source, complementaryProductId: product, relationKind: "writing_practice",
      actor: "owner:op_owner", operationKey: "freshness-link", now: NOW,
    });

    const rank = (allowedChannels: readonly ("laklak" | "china")[]) => rankComplementaryRecommendations(db, {
      sourceProductId: source, placement: "product_detail", signal: { viewCount: 2 }, now: NOW, allowedChannels, limit: 1,
    });
    const setWindow = (observed: string | null, expires: string | null) => db
      .prepare("UPDATE offers SET observed_at=?,expires_at=? WHERE id=?").bind(observed, expires, cheap).run();

    for (const [observed, expires] of [
      [null, null], [null, DAY_END], [DAY_START, null],
      ["2026-12-19T12:00:00.001Z", DAY_END], [DAY_START, NOW], [DAY_START, "2026-12-19T11:59:59.999Z"],
    ] as const) {
      await setWindow(observed, expires);
      expect(await rank(["laklak"])).toMatchObject({
        decision: "NO_SHOW", reason: "no_eligible_complementary_offer", items: [],
      });
      expect((await rank(["laklak", "china"])).items).toMatchObject([
        { offerId: alternative, availabilityState: "in_stock", priceTjsMinor: 6500 },
      ]);
    }

    await setWindow(NOW, "2026-12-19T12:00:00.001Z");
    expect(await rank(["laklak", "china"])).toMatchObject({
      decision: "SHOW", items: [{ offerId: cheap, availabilityState: "in_stock", priceTjsMinor: 4000 }],
    });
  });

  it("builds A07.1 demand evidence separating external clicks from sales, reported vs operational causes, and search error != stockout", async () => {
    await seedProductWithOffer({
      productId: "prd_hsk2_textbook_0001",
      slug: "hsk-2-textbook",
      titleTj: "Китоби дарсии HSK 2",
      titleRu: "Учебник HSK 2",
      skuId: "sku_hsk2_tb_000001",
      offerId: "ofr_hsk2_tb_000001",
      channel: "laklak",
      priceTjsMinor: 10500,
      availabilityState: "in_stock",
    });

    await recordCanonicalEvent(db, {
      eventKind: "product_view",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "first_entry",
      dedupeKey: "view_hsk2_buyer_01",
      sourceRef: "qr_print",
      productId: "prd_hsk2_textbook_0001",
      observedAt: "2026-12-19T09:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "external_click",
      cohortDomain: "shop_commerce",
      surface: "laklak_external",
      direction: "laklak_local",
      dedupeScope: "campaign",
      dedupeKey: "ext_hsk2_buyer_01",
      sourceRef: "qr_print",
      productId: "prd_hsk2_textbook_0001",
      observedAt: "2026-12-19T09:05:00.000Z",
    });

    // Abandonment feedback episodes: 1 voluntary reply (stock_or_variant), 1 verified operational stop (payment_pending_or_uncertain)
    await setFeedbackEnabled(db, ownerPrincipal, true, NOW_DATE);
    const ep1 = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_hsk2_00001",
      customerId: "cust_0001",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      locale: "tg",
      feedbackConsent: true,
      abandonedAt: new Date("2026-12-19T10:00:00.000Z"),
    });
    expect(ep1.outcome).toBe("created");
    if (ep1.outcome === "created") {
      await recordFeedbackReply(db, {
        episodeId: ep1.episode.id,
        replyCategory: "stock_or_variant",
        replyNote: "Нужна рабочая тетрадь тоже",
        now: new Date("2026-12-19T10:15:00.000Z"),
      });
    }

    const ep2 = await openAbandonmentEpisode(db, {
      abandonmentRef: "abn_hsk2_00002",
      customerId: "cust_0002",
      isGuest: false,
      purchaseKind: "direct_purchase",
      channel: "telegram",
      locale: "ru",
      feedbackConsent: true,
      abandonedAt: new Date("2026-12-19T11:00:00.000Z"),
    });
    expect(ep2.outcome).toBe("created");
    if (ep2.outcome === "created") {
      await suppressFeedbackEpisode(
        db,
        ep2.episode.id,
        "payment_pending_or_uncertain",
        new Date("2026-12-19T11:05:00.000Z"),
      );
    }

    await recordCustomerNeedInsight(db, ownerPrincipal, {
      evidenceKind: "voluntary_motivation",
      topic: "HSK 2 workbook pairing",
      summary: "Buyer asked for matching workbook alongside HSK 2 textbook.",
      sampleSize: 1,
      limitationsNote: "Small sample (n=1), requires further observation.",
      now: NOW_DATE,
    });

    // Search source unavailable -> unmetDemand must be unknown (null), NEVER 0/stockout
    const unavailableEvidence = await getDemandDashboardEvidence(db, {
      periodStart: DAY_START,
      periodEnd: DAY_END,
      sourceRef: "qr_print",
      searchSourceStatus: "unavailable",
    });
    expect(unavailableEvidence.unmetDemand.status).toBe("unknown");
    expect(unavailableEvidence.unmetDemand.stockoutRequestsCount).toBeNull();
    expect(unavailableEvidence.unmetDemand.note).toBe("search_source_unavailable_not_stockout");

    // Normal search status -> external clicks separated from verified sales; single view != confirmed need
    const evidence = await getDemandDashboardEvidence(db, {
      periodStart: DAY_START,
      periodEnd: DAY_END,
      sourceRef: "qr_print",
      searchSourceStatus: "ok",
    });
    expect(evidence.funnel.productViews).toBe(1);
    expect(evidence.funnel.externalClicks).toBe(1);
    expect(evidence.funnel.verifiedSales).toBe(0);
    expect(evidence.products).toHaveLength(1);
    expect(evidence.products[0]?.signalTier).toBe("weak_single_view");
    expect(evidence.products[0]?.isConfirmedNeed).toBe(false);
    expect(evidence.abandonmentReasons.reportedVoluntary.stock_or_variant).toBe(1);
    expect(evidence.abandonmentReasons.verifiedOperational.payment_pending_or_uncertain).toBe(1);
    expect(evidence.customerInsights.voluntaryMotivationCount).toBe(1);
    expect(evidence.customerInsights.smallSampleCount).toBe(1);
    expect(evidence.secondaryPersonalizationControl).toBe("not_applicable");
  });

  it("S11.05a: keeps price feedback separate from verified checkout stops and excludes follow-up lifecycle states", async () => {
    await setFeedbackEnabled(db, ownerPrincipal, true, NOW_DATE);
    const stopReasons = [
      "completed_purchase",
      "opted_out",
      "account_deleted",
      "channel_blocked",
      "feature_disabled",
      "expired_48h",
      "max_attempts_reached",
      "payment_pending_or_uncertain",
    ] as const;
    for (const [i, reason] of [...stopReasons, "replied" as const].entries()) {
      const entry = await openAbandonmentEpisode(db, {
        abandonmentRef: `abn_s1105a_${i}`,
        customerId: `fixture_buyer_s1105a_${i}`,
        isGuest: false,
        purchaseKind: "direct_purchase",
        channel: "telegram",
        locale: "ru",
        feedbackConsent: true,
        abandonedAt: NOW_DATE,
      });
      if (entry.outcome !== "created") throw new Error("expected synthetic abandonment episode");
      if (reason === "replied") {
        await recordFeedbackReply(db, {
          episodeId: entry.episode.id,
          replyCategory: "price_unclear",
          replyNote: "S11.05a private reply fixture",
          now: NOW_DATE,
        });
      } else {
        const updated = await suppressFeedbackEpisode(db, entry.episode.id, reason, NOW_DATE);
        expect(updated?.stopReason).toBe(reason);
      }
    }

    // Exercise the same mounted owner endpoint that the dashboard reads.
    const { token } = await issueCredential(db, { kind: "owner", ref: "op_owner", ttlSeconds: 3600 });
    for (const searchSourceStatus of ["unavailable", "ok"] as const) {
      const query = new URLSearchParams({ periodStart: DAY_START, periodEnd: DAY_END, searchSourceStatus });
      const response = await app.request(
        `/api/v1/owner/recommendations/demand?${query}`,
        { headers: { Cookie: `__Host-hsk_shop_owner=${token}` } },
        testEnvBindings({ SHOP_DB: db }),
      );
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain("S11.05a private reply fixture");
      expect(body).not.toContain("fixture_buyer_s1105a_");
      const evidence = JSON.parse(body) as DemandDashboardEvidence;
      expect(evidence.abandonmentReasons).toEqual({
        reportedVoluntary: { price_unclear: 1 },
        verifiedOperational: { payment_pending_or_uncertain: 1 },
      });
      expect(evidence.funnel.verifiedSales).toBe(0);
      expect(evidence.products).toEqual([]);
      expect(evidence.unmetDemand).toMatchObject(
        searchSourceStatus === "unavailable"
          ? { status: "unknown", stockoutRequestsCount: null }
          : { status: "observed", stockoutRequestsCount: 0 },
      );
    }
  });
});

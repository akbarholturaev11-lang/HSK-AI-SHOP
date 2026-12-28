import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getPeriodAggregate,
  getVerifiedDemandSummary,
  rebuildPeriodAggregate,
  recordCanonicalEvent,
  type ParentLearningCohortMetrics,
  type ShopCommerceMetrics,
} from "../src/analytics";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;

const DAY_START = "2026-12-19T00:00:00.000Z";
const DAY_END = "2026-12-20T00:00:00.000Z";

async function seedProduct(): Promise<string> {
  const productId = "prd_hsk4_set_000000000001";
  await db
    .prepare(
      `INSERT INTO products (
        id, slug, title_tj, title_ru, scope, category_ids, status,
        created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, 'hsk-4-set', 'Маҷмӯи HSK 4', 'Набор HSK 4', 'educational', '["cat_sets"]', 'PUBLISHED', 'owner:op_owner', ?, ?, 1, 'seed-prd-hsk4')`,
    )
    .bind(productId, DAY_START, DAY_START)
    .run();
  return productId;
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

describe("16.4 Canonical analytics facts, verified demand, and isolated learner cohorts", () => {
  it("separates external clicks and uncontracted funds from verified sales and deduplicates campaign, source, first_entry, and actual_sale independently", async () => {
    const productId = await seedProduct();

    // 1. Multiple external clicks to LakLak -> NEVER a sale
    const click1 = await recordCanonicalEvent(db, {
      eventKind: "external_click",
      cohortDomain: "shop_commerce",
      surface: "laklak_external",
      direction: "laklak_local",
      dedupeScope: "campaign",
      dedupeKey: "cmp_winter_2026_buyer_01",
      campaignRef: "winter_2026",
      sourceRef: "instagram",
      productId,
      observedAt: "2026-12-19T08:00:00.000Z",
    });
    expect(click1.outcome).toBe("recorded");

    // Duplicate campaign click is ignored
    const click1Dup = await recordCanonicalEvent(db, {
      eventKind: "external_click",
      cohortDomain: "shop_commerce",
      surface: "laklak_external",
      direction: "laklak_local",
      dedupeScope: "campaign",
      dedupeKey: "cmp_winter_2026_buyer_01",
      campaignRef: "winter_2026",
      sourceRef: "instagram",
      productId,
      observedAt: "2026-12-19T08:01:00.000Z",
    });
    expect(click1Dup.outcome).toBe("duplicate");

    // Separate dedupe scopes: source & first_entry recorded independently
    const srcVisit = await recordCanonicalEvent(db, {
      eventKind: "visit",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "china_agency",
      dedupeScope: "source",
      dedupeKey: "src_instagram_buyer_01",
      sourceRef: "instagram",
      observedAt: "2026-12-19T08:05:00.000Z",
    });
    expect(srcVisit.outcome).toBe("recorded");

    const firstEntry = await recordCanonicalEvent(db, {
      eventKind: "product_view",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "china_agency",
      dedupeScope: "first_entry",
      dedupeKey: "entry_buyer_01_20261219",
      productId,
      sourceRef: "instagram",
      observedAt: "2026-12-19T08:06:00.000Z",
    });
    expect(firstEntry.outcome).toBe("recorded");

    // 2. Verified funds received WITHOUT a valid contract -> NOT a sale, NOT recognized revenue
    const fundsOnly = await recordCanonicalEvent(db, {
      eventKind: "funds_received",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "china_agency",
      dedupeScope: "actual_sale",
      dedupeKey: "funds_ord_pending_0001",
      orderRef: "ord_pending_0001",
      amountTjsMinor: 50000,
      observedAt: "2026-12-19T09:00:00.000Z",
    });
    expect(fundsOnly.outcome).toBe("recorded");

    // 3. One actual valid_contract_sale for china_agency (principal 50000, agency fee 7500)
    // Even if re-submitted for a second campaign attribution, actual_sale deduplicates to ONCE!
    const sale1 = await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "china_agency",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_ord_verified_0002",
      orderRef: "ord_verified_0002",
      productId,
      sourceRef: "instagram",
      amountTjsMinor: 50000,
      agencyFeeTjsMinor: 7500,
      observedAt: "2026-12-19T10:00:00.000Z",
    });
    expect(sale1.outcome).toBe("recorded");

    const sale1Dup = await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "china_agency",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_ord_verified_0002",
      orderRef: "ord_verified_0002",
      productId,
      sourceRef: "telegram",
      amountTjsMinor: 50000,
      agencyFeeTjsMinor: 7500,
      observedAt: "2026-12-19T10:01:00.000Z",
    });
    expect(sale1Dup.outcome).toBe("duplicate");

    const agg = await rebuildPeriodAggregate(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      cohortDomain: "shop_commerce",
      now: new Date("2026-12-19T23:59:00.000Z"),
    });

    const m = agg.metrics as ShopCommerceMetrics;
    expect(m.externalClicks).toBe(1);
    expect(m.fundsReceivedCount).toBe(1);
    expect(m.verifiedSalesCount).toBe(1);
    // For china_agency, recognized revenue is agency fee (7500), NOT principal (50000)
    expect(m.agencyFeeRevenueTjsMinor).toBe(7500);
    expect(m.netRecognizedRevenueTjsMinor).toBe(7500);
    expect(m.uniqueCampaignAttributions).toBe(1);
    expect(m.uniqueSourceAttributions).toBe(1);
    expect(m.uniqueFirstEntries).toBe(1);
    expect(m.uniqueActualSales).toBe(2); // 1 funds_received + 1 valid_contract_sale

    // Demand summary keeps externalClicks separate from verifiedSales
    const demand = await getVerifiedDemandSummary(db, {
      periodStart: DAY_START,
      periodEnd: DAY_END,
    });
    expect(demand).toHaveLength(1);
    expect(demand[0]?.externalClicks).toBe(1);
    expect(demand[0]?.verifiedSales).toBe(1);
  });

  it("keeps learner cohorts isolated: login is not enrollment, Web Push readiness does not trigger learner activation, and small cohorts block causal claims", async () => {
    // Domain isolation: shop event in parent_learning rejected, parent event in shop_commerce rejected
    const cross1 = await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "parent_learning",
      surface: "web",
      dedupeScope: "actual_sale",
      dedupeKey: "cross_domain_invalid_1",
      observedAt: "2026-12-19T11:00:00.000Z",
    });
    expect(cross1.outcome).toBe("domain_mismatch");

    const cross2 = await recordCanonicalEvent(db, {
      eventKind: "shop_account_login",
      cohortDomain: "shop_commerce",
      surface: "web",
      dedupeScope: "cohort_milestone",
      dedupeKey: "cross_domain_invalid_2",
      observedAt: "2026-12-19T11:00:00.000Z",
    });
    expect(cross2.outcome).toBe("domain_mismatch");

    // Buyer verifies Web Push and completes checkout without Telegram -> channel_ready counted in shop_commerce ONLY
    const webPushReady = await recordCanonicalEvent(db, {
      eventKind: "channel_ready",
      cohortDomain: "shop_commerce",
      surface: "web",
      dedupeScope: "channel_readiness",
      dedupeKey: "webpush_buyer_hash_a1b2c3",
      actorHash: "h_a1b2c3d4e5f6",
      observedAt: "2026-12-19T12:00:00.000Z",
    });
    expect(webPushReady.outcome).toBe("recorded");

    // 5 Shop logins, only 2 verified parent enrollments, 1 first lesson activation
    for (let i = 1; i <= 5; i++) {
      await recordCanonicalEvent(db, {
        eventKind: "shop_account_login",
        cohortDomain: "parent_learning",
        surface: "parent_app",
        dedupeScope: "cohort_milestone",
        dedupeKey: `login_learner_000${i}`,
        cohortGroup: "shop_origin_2026_12",
        exposureMode: "observational",
        observedAt: "2026-12-19T13:00:00.000Z",
      });
    }
    for (let i = 1; i <= 2; i++) {
      await recordCanonicalEvent(db, {
        eventKind: "parent_enrollment_verified",
        cohortDomain: "parent_learning",
        surface: "parent_app",
        dedupeScope: "cohort_milestone",
        dedupeKey: `enroll_learner_000${i}`,
        cohortGroup: "shop_origin_2026_12",
        exposureMode: "observational",
        observedAt: "2026-12-19T13:10:00.000Z",
      });
    }
    await recordCanonicalEvent(db, {
      eventKind: "learner_first_lesson",
      cohortDomain: "parent_learning",
      surface: "parent_app",
      dedupeScope: "cohort_milestone",
      dedupeKey: "first_lesson_learner_0001",
      cohortGroup: "shop_origin_2026_12",
      exposureMode: "observational",
      observedAt: "2026-12-19T13:30:00.000Z",
    });

    const parentAgg = await rebuildPeriodAggregate(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      cohortDomain: "parent_learning",
      sourceCoverage: { parentLearningFeedAvailable: true },
    });
    const pm = parentAgg.metrics as ParentLearningCohortMetrics;
    expect(pm.shopAccountLogins).toBe(5);
    expect(pm.verifiedEnrollments).toBe(2);
    expect(pm.firstLessonActivations).toBe(1);
    expect(pm.activationRate).toBe(0.5);
    expect(pm.causalClaimAllowed).toBe(false);
    expect(pm.interpretation).toBe("descriptive_only");

    // Shop aggregate counts channelReadyBuyers = 1 without touching parent_learning
    const shopAgg = await rebuildPeriodAggregate(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      cohortDomain: "shop_commerce",
    });
    const sm = shopAgg.metrics as ShopCommerceMetrics;
    expect(sm.channelReadyBuyers).toBe(1);
  });

  it("keeps unsupported analytics as explicit unknown (null), yields identical totals on rebuild, reconciles late refunds, and rejects raw PII", async () => {
    // Reject raw PII (email / phone / auth_key)
    const piiRes = await recordCanonicalEvent(db, {
      eventKind: "visit",
      cohortDomain: "shop_commerce",
      surface: "web",
      dedupeScope: "first_entry",
      dedupeKey: "visit_buyer_992901234567",
      actorHash: "buyer@example.com",
      observedAt: "2026-12-19T14:00:00.000Z",
    });
    expect(piiRes.outcome).toBe("rejected_pii");

    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_book_000001",
      orderRef: "order_book_000001",
      amountTjsMinor: 12000,
      observedAt: "2026-12-19T15:00:00.000Z",
    });

    // Rebuild 1 with missing LakLak & Telegram reach sources -> explicit null (unknown), completeness = partial
    const rebuild1 = await rebuildPeriodAggregate(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      cohortDomain: "shop_commerce",
      sourceCoverage: {
        shopCanonicalEventsAvailable: true,
        laklakVerifiedSalesAvailable: false,
        telegramChannelMetricsAvailable: false,
      },
      now: new Date("2026-12-19T20:00:00.000Z"),
    });
    expect(rebuild1.completeness).toBe("partial");
    expect(rebuild1.missingSources).toContain("laklak_verified_sales");
    expect(rebuild1.missingSources).toContain("telegram_channel_reach");

    const m1 = rebuild1.metrics as ShopCommerceMetrics;
    expect(m1.laklakVerifiedSalesCount).toBeNull();
    expect(m1.telegramPostReach).toBeNull();
    expect(m1.netVerifiedSalesCount).toBe(1);
    expect(m1.netRecognizedRevenueTjsMinor).toBe(12000);

    // Rebuild 2 of the exact same period -> byte-for-byte identical totals!
    const rebuild2 = await rebuildPeriodAggregate(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      cohortDomain: "shop_commerce",
      sourceCoverage: {
        shopCanonicalEventsAvailable: true,
        laklakVerifiedSalesAvailable: false,
        telegramChannelMetricsAvailable: false,
      },
      now: new Date("2026-12-19T21:00:00.000Z"),
    });
    expect(rebuild2.metrics).toEqual(rebuild1.metrics);
    expect(rebuild2.revision).toBe(2);

    // Late refund arrives for that period -> rebuild reconciles net totals cleanly
    await recordCanonicalEvent(db, {
      eventKind: "refunded",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "refund_book_000001",
      orderRef: "order_book_000001",
      amountTjsMinor: 12000,
      observedAt: "2026-12-19T22:00:00.000Z",
    });

    const rebuild3 = await rebuildPeriodAggregate(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      periodStart: DAY_START,
      periodEnd: DAY_END,
      cohortDomain: "shop_commerce",
      now: new Date("2026-12-19T23:00:00.000Z"),
    });
    const m3 = rebuild3.metrics as ShopCommerceMetrics;
    expect(m3.verifiedSalesCount).toBe(1);
    expect(m3.refundedCount).toBe(1);
    expect(m3.netVerifiedSalesCount).toBe(0);
    expect(m3.netRecognizedRevenueTjsMinor).toBe(0);

    const fetched = await getPeriodAggregate(db, {
      grain: "daily",
      periodKey: "2026-12-19",
      cohortDomain: "shop_commerce",
    });
    expect(fetched?.metrics).toEqual(rebuild3.metrics);
  });
});

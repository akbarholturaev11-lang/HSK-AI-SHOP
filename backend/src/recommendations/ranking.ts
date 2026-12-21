// Step 16.6: A07.1/A07.2 demand & evidence dashboard + eligible complementary
// product ranking (PLAN L543-555, L804; spec marketing-recommendations
// S12.04b, S12.04e, S12.04f; spec admin-workflows S11.05a).
//
// Rules enforced:
// - Single product view NEVER becomes a confirmed need.
// - Pending payment or external click NEVER counts as a completed purchase.
// - Recommendations NEVER appear in checkout placement (`NO_SHOW`).
// - Unavailable, out-of-stock, unproven, stale and unpublished offers are excluded.
// - Unknown eligibility or privacy opt-out returns `NO_SHOW`.
// - No secondary personalization control or speculative numeric weights.
// - Demand evidence separates external clicks from verified sales, reported
//   voluntary reasons from verified operational causes, and unknown/error
//   search states from stockout.

import { hasFreshOfferObservation } from "../catalog/offers";

export type InterestSignalTier =
  | "weak_single_view"
  | "intermediate_repeated_interest"
  | "strong_intent"
  | "observed_demand";

export interface InterestSignalInput {
  readonly viewCount: number;
  readonly savedOrReturned?: boolean;
  readonly hasDirectRequest?: boolean;
  readonly hasCheckoutStarted?: boolean;
  readonly hasPendingPayment?: boolean;
  readonly hasExternalClick?: boolean;
  readonly hasVerifiedSale?: boolean;
}

export interface InterestSignalClassification {
  readonly tier: InterestSignalTier;
  readonly isConfirmedNeed: boolean;
  readonly isCompletedPurchase: boolean;
  readonly rationale: string;
}

export function classifyInterestSignal(input: InterestSignalInput): InterestSignalClassification {
  if (input.hasVerifiedSale === true) {
    return {
      tier: "observed_demand",
      isConfirmedNeed: true,
      isCompletedPurchase: true,
      rationale: "verified_completed_sale",
    };
  }
  if (input.hasDirectRequest === true || input.hasCheckoutStarted === true) {
    return {
      tier: "strong_intent",
      isConfirmedNeed: false,
      isCompletedPurchase: false,
      rationale:
        input.hasPendingPayment === true
          ? "strong_intent_payment_pending_not_completed"
          : "direct_request_or_checkout_started",
    };
  }
  if (input.viewCount >= 2 || input.savedOrReturned === true) {
    return {
      tier: "intermediate_repeated_interest",
      isConfirmedNeed: false,
      isCompletedPurchase: false,
      rationale: "repeated_views_or_saved",
    };
  }
  return {
    tier: "weak_single_view",
    isConfirmedNeed: false,
    isCompletedPurchase: false,
    rationale:
      input.hasExternalClick === true
        ? "external_click_not_completed_purchase"
        : "single_view_not_confirmed_need",
  };
}

export type RelationKind =
  | "workbook_pair"
  | "writing_practice"
  | "flashcards_pair"
  | "audio_companion"
  | "study_bundle_addon";

export const RELATION_PRIORITY: readonly RelationKind[] = [
  "workbook_pair",
  "writing_practice",
  "flashcards_pair",
  "audio_companion",
  "study_bundle_addon",
];

export type ExclusionKind =
  | "dismissed"
  | "privacy_opt_out"
  | "already_purchased"
  | "replenishment_cooldown";

export type RecommendationPlacement = "product_detail" | "post_purchase" | "catalog_browse" | "checkout";
export type EligibilityState = "eligible" | "unknown";
export type OfferChannel = "laklak" | "china";

export interface LinkComplementaryInput {
  readonly sourceProductId: string;
  readonly complementaryProductId: string;
  readonly relationKind: RelationKind;
  readonly actor: string;
  readonly operationKey: string;
  readonly now?: string;
}

export interface ComplementaryLinkRecord {
  readonly id: string;
  readonly sourceProductId: string;
  readonly complementaryProductId: string;
  readonly relationKind: RelationKind;
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export async function linkComplementaryProduct(
  db: D1Database,
  input: LinkComplementaryInput,
): Promise<ComplementaryLinkRecord> {
  if (input.sourceProductId === input.complementaryProductId) {
    throw new Error("source_and_complementary_must_differ");
  }
  const now = input.now ?? new Date().toISOString();
  const id = `cpl_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

  const existing = await db
    .prepare(
      `SELECT id, created_at FROM complementary_product_links
       WHERE source_product_id = ?1 AND complementary_product_id = ?2`,
    )
    .bind(input.sourceProductId, input.complementaryProductId)
    .first<{ id: string; created_at: string }>();

  const targetId = existing?.id ?? id;
  const createdAt = existing?.created_at ?? now;

  if (existing) {
    await db
      .prepare(
        `UPDATE complementary_product_links
         SET relation_kind = ?1, active = 1, updated_at = ?2
         WHERE id = ?3`,
      )
      .bind(input.relationKind, now, targetId)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO complementary_product_links
         (id, source_product_id, complementary_product_id, relation_kind, active, created_by, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?7)`,
      )
      .bind(
        targetId,
        input.sourceProductId,
        input.complementaryProductId,
        input.relationKind,
        input.actor,
        createdAt,
        now,
      )
      .run();
  }

  return {
    id: targetId,
    sourceProductId: input.sourceProductId,
    complementaryProductId: input.complementaryProductId,
    relationKind: input.relationKind,
    active: true,
    createdAt,
    updatedAt: now,
  };
}

export interface RecordExclusionInput {
  readonly actorHash: string;
  readonly productId: string | null;
  readonly exclusionKind: ExclusionKind;
  readonly expiresAt?: string | null;
  readonly now?: string;
}

export interface RecommendationExclusionRecord {
  readonly id: string;
  readonly actorHash: string;
  readonly productId: string | null;
  readonly exclusionKind: ExclusionKind;
  readonly expiresAt: string | null;
  readonly createdAt: string;
}

export async function recordRecommendationExclusion(
  db: D1Database,
  input: RecordExclusionInput,
): Promise<RecommendationExclusionRecord> {
  const now = input.now ?? new Date().toISOString();
  const id = `rex_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const expiresAt = input.expiresAt ?? null;

  const existing =
    input.productId === null
      ? await db
          .prepare(
            `SELECT id, created_at FROM recommendation_exclusions
             WHERE actor_hash = ?1 AND product_id IS NULL AND exclusion_kind = ?2`,
          )
          .bind(input.actorHash, input.exclusionKind)
          .first<{ id: string; created_at: string }>()
      : await db
          .prepare(
            `SELECT id, created_at FROM recommendation_exclusions
             WHERE actor_hash = ?1 AND product_id = ?2 AND exclusion_kind = ?3`,
          )
          .bind(input.actorHash, input.productId, input.exclusionKind)
          .first<{ id: string; created_at: string }>();

  if (existing) {
    await db
      .prepare(`UPDATE recommendation_exclusions SET expires_at = ?1 WHERE id = ?2`)
      .bind(expiresAt, existing.id)
      .run();
    return {
      id: existing.id,
      actorHash: input.actorHash,
      productId: input.productId,
      exclusionKind: input.exclusionKind,
      expiresAt,
      createdAt: existing.created_at,
    };
  }

  await db
    .prepare(
      `INSERT INTO recommendation_exclusions
       (id, actor_hash, product_id, exclusion_kind, expires_at, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
    .bind(id, input.actorHash, input.productId, input.exclusionKind, expiresAt, now)
    .run();

  return {
    id,
    actorHash: input.actorHash,
    productId: input.productId,
    exclusionKind: input.exclusionKind,
    expiresAt,
    createdAt: now,
  };
}

export interface RankRecommendationsInput {
  readonly sourceProductId: string;
  readonly placement: RecommendationPlacement;
  readonly actorHash?: string;
  readonly eligibilityState?: EligibilityState;
  readonly privacyOptOut?: boolean;
  readonly allowedChannels?: readonly OfferChannel[];
  readonly signal: InterestSignalInput;
  readonly limit?: number;
  readonly now?: string;
}

export interface RankedComplementaryItem {
  readonly productId: string;
  readonly slug: string;
  readonly titleTg: string;
  readonly titleRu: string;
  readonly relationKind: RelationKind;
  readonly offerId: string;
  readonly skuId: string;
  readonly channel: OfferChannel;
  readonly priceTjsMinor: number;
  readonly availabilityState: "in_stock";
  readonly signalTier: InterestSignalTier;
}

export interface RankRecommendationsResult {
  readonly decision: "SHOW" | "NO_SHOW";
  readonly reason:
    | "checkout_placement_forbidden"
    | "privacy_opt_out"
    | "eligibility_unknown"
    | "channel_disabled"
    | "no_eligible_complementary_offer"
    | "eligible_complementary_available";
  readonly signal: InterestSignalClassification;
  readonly items: readonly RankedComplementaryItem[];
  // Explicit invariant: no secondary personalization control exists in Shop.
  readonly secondaryPersonalizationControl: "not_applicable";
}

interface CandidateRow {
  product_id: string;
  slug: string;
  title_tg: string;
  title_ru: string;
  relation_kind: RelationKind;
  offer_id: string;
  sku_id: string;
  channel: OfferChannel;
  price_tjs_minor: number;
  observed_at: string | null;
  expires_at: string | null;
}

export async function rankComplementaryRecommendations(
  db: D1Database,
  input: RankRecommendationsInput,
): Promise<RankRecommendationsResult> {
  const signal = classifyInterestSignal(input.signal);
  const now = input.now ?? new Date().toISOString();

  if (input.placement === "checkout") {
    return {
      decision: "NO_SHOW",
      reason: "checkout_placement_forbidden",
      signal,
      items: [],
      secondaryPersonalizationControl: "not_applicable",
    };
  }

  if (input.privacyOptOut === true) {
    return {
      decision: "NO_SHOW",
      reason: "privacy_opt_out",
      signal,
      items: [],
      secondaryPersonalizationControl: "not_applicable",
    };
  }

  if (input.eligibilityState === "unknown") {
    return {
      decision: "NO_SHOW",
      reason: "eligibility_unknown",
      signal,
      items: [],
      secondaryPersonalizationControl: "not_applicable",
    };
  }

  const allowedChannels = input.allowedChannels ?? ["laklak", "china"];
  if (allowedChannels.length === 0) {
    return {
      decision: "NO_SHOW",
      reason: "channel_disabled",
      signal,
      items: [],
      secondaryPersonalizationControl: "not_applicable",
    };
  }

  const excludedProducts = new Set<string>();
  if (input.actorHash) {
    const exclRows = await db
      .prepare(
        `SELECT product_id, exclusion_kind, expires_at
         FROM recommendation_exclusions
         WHERE actor_hash = ?1`,
      )
      .bind(input.actorHash)
      .all<{ product_id: string | null; exclusion_kind: ExclusionKind; expires_at: string | null }>();

    for (const row of exclRows.results) {
      if (row.expires_at !== null && row.expires_at <= now) continue;
      if (row.exclusion_kind === "privacy_opt_out") {
        return {
          decision: "NO_SHOW",
          reason: "privacy_opt_out",
          signal,
          items: [],
          secondaryPersonalizationControl: "not_applicable",
        };
      }
      if (row.product_id !== null) {
        excludedProducts.add(row.product_id);
      }
    }
  }

  const rows = await db
    .prepare(
      `SELECT
         c.complementary_product_id AS product_id,
         p.slug AS slug,
         p.title_tj AS title_tg,
         p.title_ru AS title_ru,
         c.relation_kind AS relation_kind,
         o.id AS offer_id,
         o.sku_id AS sku_id,
         o.channel AS channel,
         o.price_tjs_minor AS price_tjs_minor,
         o.observed_at AS observed_at,
         o.expires_at AS expires_at
       FROM complementary_product_links c
       JOIN products p ON p.id = c.complementary_product_id
       JOIN skus s ON s.product_id = p.id AND s.status = 'ACTIVE'
       JOIN offers o ON o.sku_id = s.id
       WHERE c.source_product_id = ?1
         AND c.active = 1
         AND (NOT EXISTS (SELECT 1 FROM owner_reviewed_complementary_links h WHERE h.link_id=c.id)
           OR EXISTS (SELECT 1 FROM currently_reviewed_complementary_links e WHERE e.id=c.id))
         AND p.status = 'PUBLISHED'
         AND o.status = 'PUBLISHED'
         AND o.availability_state = 'in_stock'
         AND (o.available_qty IS NULL OR o.available_qty > 0)
         AND o.expires_at > ?2
       ORDER BY o.price_tjs_minor ASC, o.id ASC`,
    )
    .bind(input.sourceProductId, now)
    .all<CandidateRow>();

  const channelSet = new Set<OfferChannel>(allowedChannels);
  const byProduct = new Map<string, CandidateRow>();
  for (const row of rows.results) {
    // Recheck the same observation window as public offers. An unproven
    // cheaper row must not displace a fresh offer for the same product.
    if (!hasFreshOfferObservation(row.observed_at, row.expires_at, now)) continue;
    if (!channelSet.has(row.channel)) continue;
    if (excludedProducts.has(row.product_id)) continue;
    if (!byProduct.has(row.product_id)) {
      byProduct.set(row.product_id, row);
    }
  }

  const ordered = [...byProduct.values()].sort((a, b) => {
    const relDiff = RELATION_PRIORITY.indexOf(a.relation_kind) - RELATION_PRIORITY.indexOf(b.relation_kind);
    if (relDiff !== 0) return relDiff;
    if (a.price_tjs_minor !== b.price_tjs_minor) return a.price_tjs_minor - b.price_tjs_minor;
    return a.product_id.localeCompare(b.product_id);
  });

  const limit = Math.max(1, Math.min(input.limit ?? 3, 5));
  const items: RankedComplementaryItem[] = ordered.slice(0, limit).map((row) => ({
    productId: row.product_id,
    slug: row.slug,
    titleTg: row.title_tg,
    titleRu: row.title_ru,
    relationKind: row.relation_kind,
    offerId: row.offer_id,
    skuId: row.sku_id,
    channel: row.channel,
    priceTjsMinor: row.price_tjs_minor,
    availabilityState: "in_stock",
    signalTier: signal.tier,
  }));

  if (items.length === 0) {
    return {
      decision: "NO_SHOW",
      reason: "no_eligible_complementary_offer",
      signal,
      items: [],
      secondaryPersonalizationControl: "not_applicable",
    };
  }

  return {
    decision: "SHOW",
    reason: "eligible_complementary_available",
    signal,
    items,
    secondaryPersonalizationControl: "not_applicable",
  };
}

export interface DemandDashboardQuery {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly sourceRef?: string;
  readonly searchSourceStatus?: "ok" | "unavailable";
}

export interface ProductDemandEvidenceRow {
  readonly productId: string;
  readonly views: number;
  readonly externalClicks: number;
  readonly requestsCreated: number;
  readonly verifiedSales: number;
  readonly signalTier: InterestSignalTier;
  readonly isConfirmedNeed: boolean;
}

export interface DemandDashboardEvidence {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly sourceRef: string | null;
  readonly funnel: {
    readonly visits: number;
    readonly productViews: number;
    readonly qrScans: number;
    readonly externalClicks: number;
    readonly requestsCreated: number;
    readonly quotesIssued: number;
    readonly checkoutStarted: number;
    readonly fundsReceived: number;
    readonly verifiedSales: number;
    readonly fulfilled: number;
    readonly refunded: number;
  };
  readonly unmetDemand: {
    readonly status: "observed" | "unknown";
    readonly stockoutRequestsCount: number | null;
    readonly note: string;
  };
  readonly abandonmentReasons: {
    readonly reportedVoluntary: Readonly<Record<string, number>>;
    readonly verifiedOperational: Readonly<Record<string, number>>;
  };
  readonly customerInsights: {
    readonly observedBehaviorCount: number;
    readonly voluntaryMotivationCount: number;
    readonly hypothesisCount: number;
    readonly smallSampleCount: number;
  };
  readonly products: readonly ProductDemandEvidenceRow[];
  readonly secondaryPersonalizationControl: "not_applicable";
}

export async function getDemandDashboardEvidence(
  db: D1Database,
  query: DemandDashboardQuery,
): Promise<DemandDashboardEvidence> {
  const sourceFilterSql = query.sourceRef ? " AND source_ref = ?3" : "";
  const bindings: unknown[] = query.sourceRef
    ? [query.periodStart, query.periodEnd, query.sourceRef]
    : [query.periodStart, query.periodEnd];

  const eventCounts = await db
    .prepare(
      `SELECT event_kind, COUNT(*) AS cnt
       FROM analytics_canonical_events
       WHERE cohort_domain = 'shop_commerce'
         AND observed_at >= ?1 AND observed_at < ?2${sourceFilterSql}
       GROUP BY event_kind`,
    )
    .bind(...bindings)
    .all<{ event_kind: string; cnt: number }>();

  const counts = new Map<string, number>();
  for (const row of eventCounts.results) {
    counts.set(row.event_kind, Number(row.cnt));
  }

  const productRows = await db
    .prepare(
      `SELECT
         product_id,
         SUM(CASE WHEN event_kind = 'product_view' THEN 1 ELSE 0 END) AS views,
         SUM(CASE WHEN event_kind = 'external_click' THEN 1 ELSE 0 END) AS external_clicks,
         SUM(CASE WHEN event_kind = 'request_created' THEN 1 ELSE 0 END) AS requests_created,
         SUM(CASE WHEN event_kind = 'checkout_started' THEN 1 ELSE 0 END) AS checkout_started,
         SUM(CASE WHEN event_kind = 'valid_contract_sale' THEN 1 ELSE 0 END) AS verified_sales
       FROM analytics_canonical_events
       WHERE cohort_domain = 'shop_commerce'
         AND product_id IS NOT NULL
         AND observed_at >= ?1 AND observed_at < ?2${sourceFilterSql}
       GROUP BY product_id
       ORDER BY verified_sales DESC, requests_created DESC, views DESC, product_id ASC
       LIMIT 20`,
    )
    .bind(...bindings)
    .all<{
      product_id: string;
      views: number;
      external_clicks: number;
      requests_created: number;
      checkout_started: number;
      verified_sales: number;
    }>();

  const products: ProductDemandEvidenceRow[] = productRows.results.map((r) => {
    const views = Number(r.views);
    const externalClicks = Number(r.external_clicks);
    const requestsCreated = Number(r.requests_created);
    const verifiedSales = Number(r.verified_sales);
    const classified = classifyInterestSignal({
      viewCount: views,
      hasDirectRequest: requestsCreated > 0,
      hasCheckoutStarted: Number(r.checkout_started) > 0,
      hasExternalClick: externalClicks > 0,
      hasVerifiedSale: verifiedSales > 0,
    });
    return {
      productId: r.product_id,
      views,
      externalClicks,
      requestsCreated,
      verifiedSales,
      signalTier: classified.tier,
      isConfirmedNeed: classified.isConfirmedNeed,
    };
  });

  const reportedRows = await db
    .prepare(
      `SELECT reply_category, COUNT(*) AS cnt
       FROM abandonment_feedback_episodes
       WHERE abandoned_at >= ?1 AND abandoned_at < ?2
         AND reply_category IS NOT NULL
       GROUP BY reply_category`,
    )
    .bind(query.periodStart, query.periodEnd)
    .all<{ reply_category: string; cnt: number }>();

  const reportedVoluntary: Record<string, number> = {};
  for (const row of reportedRows.results) {
    reportedVoluntary[row.reply_category] = Number(row.cnt);
  }

  // Pending/uncertain payment is an observed checkout stop, not proof of why
  // a buyer left. Other stop reasons end follow-up, not the checkout itself.
  const verifiedOpRows = await db
    .prepare(
      `SELECT stop_reason, COUNT(*) AS cnt
       FROM abandonment_feedback_episodes
       WHERE abandoned_at >= ?1 AND abandoned_at < ?2
         AND stop_reason IN ('payment_pending_or_uncertain')
       GROUP BY stop_reason`,
    )
    .bind(query.periodStart, query.periodEnd)
    .all<{ stop_reason: string; cnt: number }>();

  const verifiedOperational: Record<string, number> = {};
  for (const row of verifiedOpRows.results) {
    verifiedOperational[row.stop_reason] = Number(row.cnt);
  }

  const insightRows = await db
    .prepare(
      `SELECT evidence_kind, COUNT(*) AS cnt, SUM(is_small_sample) AS small_cnt
       FROM customer_need_insights
       WHERE created_at >= ?1 AND created_at < ?2
       GROUP BY evidence_kind`,
    )
    .bind(query.periodStart, query.periodEnd)
    .all<{ evidence_kind: string; cnt: number; small_cnt: number }>();

  let observedBehaviorCount = 0;
  let voluntaryMotivationCount = 0;
  let hypothesisCount = 0;
  let smallSampleCount = 0;
  for (const row of insightRows.results) {
    const cnt = Number(row.cnt);
    smallSampleCount += Number(row.small_cnt ?? 0);
    if (row.evidence_kind === "observed_behavior") observedBehaviorCount = cnt;
    else if (row.evidence_kind === "voluntary_motivation") voluntaryMotivationCount = cnt;
    else if (row.evidence_kind === "hypothesis") hypothesisCount = cnt;
  }

  const searchStatus = query.searchSourceStatus ?? "ok";
  const unmetDemand =
    searchStatus === "unavailable"
      ? {
          status: "unknown" as const,
          stockoutRequestsCount: null,
          note: "search_source_unavailable_not_stockout",
        }
      : {
          status: "observed" as const,
          stockoutRequestsCount: reportedVoluntary.stock_or_variant ?? 0,
          note: "derived_from_observed_and_reported_signals_only",
        };

  return {
    periodStart: query.periodStart,
    periodEnd: query.periodEnd,
    sourceRef: query.sourceRef ?? null,
    funnel: {
      visits: counts.get("visit") ?? 0,
      productViews: counts.get("product_view") ?? 0,
      qrScans: counts.get("qr_scan") ?? 0,
      externalClicks: counts.get("external_click") ?? 0,
      requestsCreated: counts.get("request_created") ?? 0,
      quotesIssued: counts.get("quote_issued") ?? 0,
      checkoutStarted: counts.get("checkout_started") ?? 0,
      fundsReceived: counts.get("funds_received") ?? 0,
      verifiedSales: counts.get("valid_contract_sale") ?? 0,
      fulfilled: counts.get("fulfilled") ?? 0,
      refunded: counts.get("refunded") ?? 0,
    },
    unmetDemand,
    abandonmentReasons: {
      reportedVoluntary,
      verifiedOperational,
    },
    customerInsights: {
      observedBehaviorCount,
      voluntaryMotivationCount,
      hypothesisCount,
      smallSampleCount,
    },
    products,
    secondaryPersonalizationControl: "not_applicable",
  };
}

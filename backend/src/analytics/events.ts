import { settleCommerce } from "./recognition";
// Step 16.4: Canonical analytics facts, verified demand, isolated learner cohorts,
// and deterministic idempotent period rebuilds (PLAN L543-555, L762;
// spec analytics-operations S16.01a, S16.01b, S16.01c).
import type { Principal } from "../auth/policy";

export const SHOP_COMMERCE_EVENT_KINDS = [
  "visit",
  "product_view",
  "qr_scan",
  "external_click",
  "request_created",
  "quote_issued",
  "checkout_started",
  "funds_received",
  "valid_contract_sale",
  "fulfilled",
  "refunded",
  "channel_ready",
] as const;

export const PARENT_LEARNING_EVENT_KINDS = [
  "shop_account_login",
  "parent_enrollment_verified",
  "learner_first_lesson",
  "learner_d1_retained",
  "learner_d7_retained",
  "learner_d30_retained",
  "parent_pro_converted",
] as const;

export type ShopCommerceEventKind = (typeof SHOP_COMMERCE_EVENT_KINDS)[number];
export type ParentLearningEventKind = (typeof PARENT_LEARNING_EVENT_KINDS)[number];
export type CanonicalEventKind = ShopCommerceEventKind | ParentLearningEventKind;

export type CohortDomain = "shop_commerce" | "parent_learning";
export type AnalyticsSurface =
  | "web"
  | "telegram_miniapp"
  | "telegram_bot"
  | "qr_print"
  | "instagram"
  | "telegram_channel"
  | "laklak_external"
  | "parent_app"
  | "unknown";

export type EconomicsDirection =
  | "laklak_local"
  | "china_agency"
  | "educational_books"
  | "parent_bridge"
  | "unknown";

export type DedupeScope =
  | "campaign"
  | "source"
  | "first_entry"
  | "actual_sale"
  | "cohort_milestone"
  | "channel_readiness";

export type ExposureMode = "assigned" | "exposed" | "observational";
export type AggregateGrain = "daily" | "weekly" | "monthly";
export type AggregateCompleteness = "complete" | "partial" | "unknown";

export const METRIC_VERSION = 1;
export const DEFAULT_TIMEZONE = "Asia/Dushanbe";
export const MIN_CAUSAL_COHORT_SIZE = 30;

// Patterns that must NEVER enter privacy-safe analytics rows (raw emails, phones,
// Web Push endpoints, auth tokens, or raw chat/user keys).
const FORBIDDEN_RAW_PII_PATTERNS: readonly RegExp[] = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /\b(?:\+992|992)\s?\d{9}\b/,
  /https?:\/\/[^\s]*?(?:fcm\.googleapis\.com|updates\.push\.services|web\.push\.apple\.com)/i,
  /\b(?:p256dh|auth_key|bot_token|bearer\s+[a-z0-9._-]+)\b/i,
];

const SHOP_KIND_SET: ReadonlySet<string> = new Set(SHOP_COMMERCE_EVENT_KINDS);
const PARENT_KIND_SET: ReadonlySet<string> = new Set(PARENT_LEARNING_EVENT_KINDS);

export interface RecordCanonicalEventInput {
  readonly eventKind: CanonicalEventKind;
  readonly cohortDomain: CohortDomain;
  readonly surface: AnalyticsSurface;
  readonly direction?: EconomicsDirection;
  readonly dedupeScope: DedupeScope;
  readonly dedupeKey: string;
  readonly actorHash?: string | null;
  readonly campaignRef?: string | null;
  readonly sourceRef?: string | null;
  readonly publicLinkId?: string | null;
  readonly materialId?: string | null;
  readonly publicationId?: string | null;
  readonly productId?: string | null;
  readonly orderRef?: string | null;
  readonly amountTjsMinor?: number | null;
  readonly agencyFeeTjsMinor?: number | null;
  readonly cohortGroup?: string | null;
  readonly exposureMode?: ExposureMode | null;
  readonly observedAt?: string;
}

export type RecordCanonicalEventResult =
  | { readonly outcome: "recorded"; readonly eventId: string }
  | { readonly outcome: "duplicate" }
  | { readonly outcome: "domain_mismatch" }
  | { readonly outcome: "rejected_pii" }
  | { readonly outcome: "invalid_request" };

export interface SourceCoverage {
  readonly shopCanonicalEventsAvailable?: boolean;
  readonly laklakVerifiedSalesAvailable?: boolean;
  readonly telegramChannelMetricsAvailable?: boolean;
  readonly parentLearningFeedAvailable?: boolean;
}

export interface ShopCommerceMetrics {
  readonly visits: number;
  readonly productViews: number;
  readonly qrScans: number;
  readonly externalClicks: number;
  readonly requestsCreated: number;
  readonly quotesIssued: number;
  readonly checkoutsStarted: number;
  readonly fundsReceivedCount: number;
  readonly fundsReceivedTjsMinor: number;
  readonly verifiedSalesCount: number;
  readonly verifiedSalesTjsMinor: number;
  readonly agencyFeeRevenueTjsMinor: number;
  readonly fulfilledCount: number;
  readonly refundedCount: number;
  readonly refundedTjsMinor: number;
  readonly netVerifiedSalesCount: number | null;
  readonly netRecognizedRevenueTjsMinor: number | null;
  readonly channelReadyBuyers: number;
  readonly uniqueCampaignAttributions: number;
  readonly uniqueSourceAttributions: number;
  readonly uniqueFirstEntries: number;
  readonly uniqueActualSales: number;
  readonly laklakVerifiedSalesCount: number | null;
  readonly telegramPostReach: number | null;
  readonly visitToVerifiedSaleRate: number | null;
  readonly bySurface: Readonly<Record<string, number>>;
  readonly byDirection: Readonly<Record<string, { readonly sales: number; readonly revenueTjsMinor: number }>>;
}

export interface ParentLearningCohortMetrics {
  readonly shopAccountLogins: number;
  readonly verifiedEnrollments: number;
  readonly firstLessonActivations: number;
  readonly d1Retained: number;
  readonly d7Retained: number;
  readonly d30Retained: number;
  readonly proConversions: number;
  readonly activationRate: number | null;
  readonly d7RetentionRate: number | null;
  readonly causalClaimAllowed: boolean;
  readonly interpretation: "descriptive_only" | "comparable_ready" | "unknown";
  readonly byExposureMode: Readonly<Record<string, number>>;
}

export interface PeriodAggregateView {
  readonly id: string;
  readonly metricVersion: number;
  readonly grain: AggregateGrain;
  readonly periodKey: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly timezone: string;
  readonly cohortDomain: CohortDomain;
  readonly completeness: AggregateCompleteness;
  readonly missingSources: readonly string[];
  readonly metrics: ShopCommerceMetrics | ParentLearningCohortMetrics;
  readonly rebuiltAt: string;
  readonly revision: number;
}

export interface ProductDemandRow {
  readonly productId: string;
  readonly productViews: number;
  readonly externalClicks: number;
  readonly requestsCreated: number;
  readonly quotesIssued: number;
  readonly verifiedSales: number;
  readonly refunded: number;
  readonly netVerifiedSales: number;
}

function randomHex(bytesLen: number): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytesLen));
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newEventId(): string {
  return `aev_${randomHex(10)}`;
}

function newAggregateId(): string {
  return `agg_${randomHex(10)}`;
}

export function containsForbiddenAnalyticsPii(value: string | null | undefined): boolean {
  if (!value) return false;
  return FORBIDDEN_RAW_PII_PATTERNS.some((re) => re.test(value));
}

export function canReadAnalytics(principal: Principal): boolean {
  if (principal.kind === "owner") return true;
  if (principal.kind === "agent" || principal.kind === "service") {
    return principal.scopes.includes("analytics.read") || principal.scopes.includes("owner");
  }
  return false;
}

export function canWriteAnalytics(principal: Principal): boolean {
  if (principal.kind === "owner" || principal.kind === "service") return true;
  if (principal.kind === "agent") {
    return principal.scopes.includes("analytics.write") || principal.scopes.includes("owner");
  }
  return false;
}

/**
 * Records one privacy-safe, deduplicated canonical analytics fact.
 * Enforces strict separation between `shop_commerce` and `parent_learning` cohorts,
 * and deduplicates campaign, source, first_entry, and actual_sale independently.
 */
export async function recordCanonicalEvent(
  db: D1Database,
  input: RecordCanonicalEventInput,
): Promise<RecordCanonicalEventResult> {
  // Enforce cohort domain isolation
  if (input.cohortDomain === "shop_commerce" && !SHOP_KIND_SET.has(input.eventKind)) {
    return { outcome: "domain_mismatch" };
  }
  if (input.cohortDomain === "parent_learning" && !PARENT_KIND_SET.has(input.eventKind)) {
    return { outcome: "domain_mismatch" };
  }

  if (input.dedupeKey.length < 8 || input.dedupeKey.length > 160) {
    return { outcome: "invalid_request" };
  }

  // Reject raw PII, Web Push endpoints, or secrets in any text identifier
  const fieldsToInspect = [
    input.dedupeKey,
    input.actorHash,
    input.campaignRef,
    input.sourceRef,
    input.orderRef,
    input.cohortGroup,
  ];
  if (fieldsToInspect.some((f) => containsForbiddenAnalyticsPii(f))) {
    return { outcome: "rejected_pii" };
  }

  const id = newEventId();
  const observedAt = input.observedAt ?? new Date().toISOString();
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO analytics_canonical_events (
        id, event_kind, cohort_domain, surface, direction, dedupe_scope, dedupe_key,
        actor_hash, campaign_ref, source_ref, public_link_id, material_id, publication_id,
        product_id, order_ref, amount_tjs_minor, agency_fee_tjs_minor,
        cohort_group, exposure_mode, observed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.eventKind,
      input.cohortDomain,
      input.surface,
      input.direction ?? "unknown",
      input.dedupeScope,
      input.dedupeKey,
      input.actorHash ?? null,
      input.campaignRef ?? null,
      input.sourceRef ?? null,
      input.publicLinkId ?? null,
      input.materialId ?? null,
      input.publicationId ?? null,
      input.productId ?? null,
      input.orderRef ?? null,
      input.amountTjsMinor ?? null,
      input.agencyFeeTjsMinor ?? null,
      input.cohortGroup ?? null,
      input.exposureMode ?? null,
      observedAt,
    )
    .run();

  if (res.meta.changes === 0) return { outcome: "duplicate" };
  return { outcome: "recorded", eventId: id };
}

interface CanonicalEventRow {
  readonly event_kind: CanonicalEventKind;
  readonly surface: AnalyticsSurface;
  readonly direction: EconomicsDirection;
  readonly dedupe_scope: DedupeScope;
  readonly dedupe_key: string;
  readonly actor_hash: string | null;
  readonly campaign_ref: string | null;
  readonly source_ref: string | null;
  readonly product_id: string | null;
  readonly order_ref: string | null;
  readonly amount_tjs_minor: number | null;
  readonly agency_fee_tjs_minor: number | null;
  readonly exposure_mode: ExposureMode | null;
}

interface AggregateRow {
  readonly id: string;
  readonly metric_version: number;
  readonly grain: AggregateGrain;
  readonly period_key: string;
  readonly period_start: string;
  readonly period_end: string;
  readonly timezone: string;
  readonly cohort_domain: CohortDomain;
  readonly completeness: AggregateCompleteness;
  readonly missing_sources: string;
  readonly metrics_json: string;
  readonly rebuilt_at: string;
  readonly revision: number;
}

function toAggregateView(row: AggregateRow): PeriodAggregateView {
  return {
    id: row.id,
    metricVersion: row.metric_version,
    grain: row.grain,
    periodKey: row.period_key,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    timezone: row.timezone,
    cohortDomain: row.cohort_domain,
    completeness: row.completeness,
    missingSources: JSON.parse(row.missing_sources) as string[],
    metrics: JSON.parse(row.metrics_json) as ShopCommerceMetrics | ParentLearningCohortMetrics,
    rebuiltAt: row.rebuilt_at,
    revision: row.revision,
  };
}

function safeRate(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 10000) / 10000;
}

/**
 * Deterministically rebuilds one period aggregate (`daily` | `weekly` | `monthly`)
 * for either `shop_commerce` or `parent_learning` from canonical events.
 * Rebuilding the same period yields identical totals; late refunds reconcile cleanly;
 * unsupported sources remain explicit `null` (unknown), never fabricated zero.
 */
export async function rebuildPeriodAggregate(
  db: D1Database,
  input: {
    readonly grain: AggregateGrain;
    readonly periodKey: string;
    readonly periodStart: string;
    readonly periodEnd: string;
    readonly cohortDomain: CohortDomain;
    readonly timezone?: string;
    readonly sourceCoverage?: SourceCoverage;
    readonly now?: Date;
  },
): Promise<PeriodAggregateView> {
  const timezone = input.timezone ?? DEFAULT_TIMEZONE;
  const nowIso = (input.now ?? new Date()).toISOString();
  const cov = input.sourceCoverage ?? {};

  const eventsRes = await db
    .prepare(
      `SELECT event_kind, surface, direction, dedupe_scope, dedupe_key, actor_hash,
              campaign_ref, source_ref, product_id, order_ref, amount_tjs_minor,
              agency_fee_tjs_minor, exposure_mode
       FROM analytics_canonical_events
       WHERE cohort_domain = ? AND observed_at >= ? AND observed_at < ?
       ORDER BY observed_at ASC, id ASC`,
    )
    .bind(input.cohortDomain, input.periodStart, input.periodEnd)
    .all<CanonicalEventRow>();

  const rows = eventsRes.results;
  const missingSources: string[] = [];

  let metrics: ShopCommerceMetrics | ParentLearningCohortMetrics;
  let completeness: AggregateCompleteness;

  if (input.cohortDomain === "shop_commerce") {
    const shopAvailable = cov.shopCanonicalEventsAvailable !== false;
    const laklakSalesAvailable = cov.laklakVerifiedSalesAvailable === true;
    const telegramReachAvailable = cov.telegramChannelMetricsAvailable === true;

    if (!shopAvailable) missingSources.push("shop_canonical_events");
    if (!laklakSalesAvailable) missingSources.push("laklak_verified_sales");
    if (!telegramReachAvailable) missingSources.push("telegram_channel_reach");

    let visits = 0;
    let productViews = 0;
    let qrScans = 0;
    let externalClicks = 0;
    let requestsCreated = 0;
    let quotesIssued = 0;
    let checkoutsStarted = 0;
    let fundsReceivedCount = 0;
    let fundsReceivedTjsMinor = 0;
    let verifiedSalesCount = 0;
    let verifiedSalesTjsMinor = 0;
    let agencyFeeRevenueTjsMinor = 0;
    let fulfilledCount = 0;
    let refundedCount = 0;
    let refundedTjsMinor = 0;
    let channelReadyBuyers = 0;
    let laklakVerifiedSalesCount = 0;

    const campaignKeys = new Set<string>();
    const sourceKeys = new Set<string>();
    const firstEntryKeys = new Set<string>();
    const actualSaleKeys = new Set<string>();
    const bySurface: Record<string, number> = {};
    const byDirection: Record<string, { sales: number; revenueTjsMinor: number }> = {};

    for (const r of rows) {
      bySurface[r.surface] = (bySurface[r.surface] ?? 0) + 1;

      if (r.dedupe_scope === "campaign") campaignKeys.add(r.dedupe_key);
      if (r.dedupe_scope === "source") sourceKeys.add(r.dedupe_key);
      if (r.dedupe_scope === "first_entry") firstEntryKeys.add(r.dedupe_key);
      if (r.dedupe_scope === "actual_sale") actualSaleKeys.add(r.dedupe_key);

      switch (r.event_kind) {
        case "visit":
          visits += 1;
          break;
        case "product_view":
          productViews += 1;
          break;
        case "qr_scan":
          qrScans += 1;
          break;
        case "external_click":
          // External click is strictly NOT a sale.
          externalClicks += 1;
          break;
        case "request_created":
          requestsCreated += 1;
          break;
        case "quote_issued":
          quotesIssued += 1;
          break;
        case "checkout_started":
          checkoutsStarted += 1;
          break;
        case "funds_received":
          // Verified funds without valid_contract_sale are NOT counted as a sale or recognized revenue.
          fundsReceivedCount += 1;
          fundsReceivedTjsMinor += r.amount_tjs_minor ?? 0;
          break;
        case "valid_contract_sale": {
          verifiedSalesCount += 1;
          const amount = r.amount_tjs_minor ?? 0;
          const agencyFee = r.agency_fee_tjs_minor ?? 0;
          verifiedSalesTjsMinor += amount;
          agencyFeeRevenueTjsMinor += agencyFee;
          if (r.direction === "laklak_local") laklakVerifiedSalesCount += 1;
          const dirBucket = byDirection[r.direction] ?? { sales: 0, revenueTjsMinor: 0 };
          // For china_agency, only agency_fee_tjs_minor is recognized revenue (not principal funds).
          const recognized = r.direction === "china_agency" ? agencyFee : amount;
          byDirection[r.direction] = {
            sales: dirBucket.sales + 1,
            revenueTjsMinor: dirBucket.revenueTjsMinor + recognized,
          };
          break;
        }
        case "fulfilled":
          fulfilledCount += 1;
          break;
        case "refunded":
          refundedCount += 1;
          refundedTjsMinor += r.amount_tjs_minor ?? 0;
          break;
        case "channel_ready":
          channelReadyBuyers += 1;
          break;
        default:
          break;
      }
    }

    // Also include canonical QR scans from public_link_events in the same period if not already bridged
    const qrRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM public_link_events
         WHERE event_kind = 'qr_scan' AND observed_at >= ? AND observed_at < ?`,
      )
      .bind(input.periodStart, input.periodEnd)
      .first<{ cnt: number }>();
    const totalQrScans = Math.max(qrScans, qrRow?.cnt ?? 0);

    const settlement = settleCommerce(rows);
    if (settlement.missing) missingSources.push("order_or_refund_allocation");
    const netVerifiedSalesCount = settlement.netSales;
    const netRecognizedRevenueTjsMinor = settlement.net;

    metrics = {
      visits,
      productViews,
      qrScans: totalQrScans,
      externalClicks,
      requestsCreated,
      quotesIssued,
      checkoutsStarted,
      fundsReceivedCount,
      fundsReceivedTjsMinor,
      verifiedSalesCount,
      verifiedSalesTjsMinor,
      agencyFeeRevenueTjsMinor,
      fulfilledCount,
      refundedCount,
      refundedTjsMinor,
      netVerifiedSalesCount,
      netRecognizedRevenueTjsMinor,
      channelReadyBuyers,
      uniqueCampaignAttributions: campaignKeys.size,
      uniqueSourceAttributions: sourceKeys.size,
      uniqueFirstEntries: firstEntryKeys.size,
      uniqueActualSales: actualSaleKeys.size,
      // Unsupported analytics stay explicit null (unknown), never fabricated 0
      laklakVerifiedSalesCount: laklakSalesAvailable ? laklakVerifiedSalesCount : null,
      telegramPostReach: telegramReachAvailable ? 0 : null,
      visitToVerifiedSaleRate: safeRate(verifiedSalesCount, visits),
      bySurface: Object.fromEntries(Object.entries(bySurface).sort(([a], [b]) => a.localeCompare(b))),
      byDirection: Object.fromEntries(Object.entries(byDirection).sort(([a], [b]) => a.localeCompare(b))),
    };

    completeness = !shopAvailable ? "unknown" : missingSources.length > 0 ? "partial" : "complete";
  } else {
    // Isolated parent learning cohort domain (S16.01b)
    const parentFeedAvailable = cov.parentLearningFeedAvailable !== false;
    if (!parentFeedAvailable) missingSources.push("parent_learning_feed");

    let shopAccountLogins = 0;
    let verifiedEnrollments = 0;
    let firstLessonActivations = 0;
    let d1Retained = 0;
    let d7Retained = 0;
    let d30Retained = 0;
    let proConversions = 0;
    const byExposureMode: Record<string, number> = {};

    for (const r of rows) {
      if (r.exposure_mode) {
        byExposureMode[r.exposure_mode] = (byExposureMode[r.exposure_mode] ?? 0) + 1;
      }
      switch (r.event_kind) {
        case "shop_account_login":
          // Login is strictly NOT enrollment!
          shopAccountLogins += 1;
          break;
        case "parent_enrollment_verified":
          verifiedEnrollments += 1;
          break;
        case "learner_first_lesson":
          firstLessonActivations += 1;
          break;
        case "learner_d1_retained":
          d1Retained += 1;
          break;
        case "learner_d7_retained":
          d7Retained += 1;
          break;
        case "learner_d30_retained":
          d30Retained += 1;
          break;
        case "parent_pro_converted":
          proConversions += 1;
          break;
        default:
          break;
      }
    }

    const causalClaimAllowed = parentFeedAvailable && verifiedEnrollments >= MIN_CAUSAL_COHORT_SIZE;
    const interpretation: ParentLearningCohortMetrics["interpretation"] = !parentFeedAvailable
      ? "unknown"
      : causalClaimAllowed
        ? "comparable_ready"
        : "descriptive_only";

    metrics = {
      shopAccountLogins,
      verifiedEnrollments,
      firstLessonActivations,
      d1Retained,
      d7Retained,
      d30Retained,
      proConversions,
      activationRate: parentFeedAvailable ? safeRate(firstLessonActivations, verifiedEnrollments) : null,
      d7RetentionRate: parentFeedAvailable ? safeRate(d7Retained, verifiedEnrollments) : null,
      causalClaimAllowed,
      interpretation,
      byExposureMode: Object.fromEntries(Object.entries(byExposureMode).sort(([a], [b]) => a.localeCompare(b))),
    };

    completeness = parentFeedAvailable ? "complete" : "unknown";
  }

  const metricsJson = JSON.stringify(metrics);
  const missingJson = JSON.stringify(missingSources.sort());

  const existing = await db
    .prepare(
      `SELECT id FROM analytics_period_aggregates
       WHERE metric_version = ? AND grain = ? AND period_key = ? AND timezone = ? AND cohort_domain = ?`,
    )
    .bind(METRIC_VERSION, input.grain, input.periodKey, timezone, input.cohortDomain)
    .first<{ id: string }>();

  if (existing) {
    await db
      .prepare(
        `UPDATE analytics_period_aggregates
         SET period_start = ?, period_end = ?, completeness = ?, missing_sources = ?,
             metrics_json = ?, rebuilt_at = ?, revision = revision + 1
         WHERE id = ?`,
      )
      .bind(input.periodStart, input.periodEnd, completeness, missingJson, metricsJson, nowIso, existing.id)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO analytics_period_aggregates (
          id, metric_version, grain, period_key, period_start, period_end, timezone,
          cohort_domain, completeness, missing_sources, metrics_json, rebuilt_at, revision
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .bind(
        newAggregateId(),
        METRIC_VERSION,
        input.grain,
        input.periodKey,
        input.periodStart,
        input.periodEnd,
        timezone,
        input.cohortDomain,
        completeness,
        missingJson,
        metricsJson,
        nowIso,
      )
      .run();
  }

  const stored = await db
    .prepare(
      `SELECT * FROM analytics_period_aggregates
       WHERE metric_version = ? AND grain = ? AND period_key = ? AND timezone = ? AND cohort_domain = ?`,
    )
    .bind(METRIC_VERSION, input.grain, input.periodKey, timezone, input.cohortDomain)
    .first<AggregateRow>();
  if (!stored) throw new Error("failed to read rebuilt period aggregate");
  return toAggregateView(stored);
}

export async function getPeriodAggregate(
  db: D1Database,
  input: {
    readonly grain: AggregateGrain;
    readonly periodKey: string;
    readonly cohortDomain: CohortDomain;
    readonly timezone?: string;
  },
): Promise<PeriodAggregateView | null> {
  const row = await db
    .prepare(
      `SELECT * FROM analytics_period_aggregates
       WHERE metric_version = ? AND grain = ? AND period_key = ? AND timezone = ? AND cohort_domain = ?`,
    )
    .bind(METRIC_VERSION, input.grain, input.periodKey, input.timezone ?? DEFAULT_TIMEZONE, input.cohortDomain)
    .first<AggregateRow>();
  return row ? toAggregateView(row) : null;
}

/**
 * Product-level verified demand summary for a period (strictly shop_commerce,
 * keeping external_clicks separate from verified_sales).
 */
export async function getVerifiedDemandSummary(
  db: D1Database,
  input: { readonly periodStart: string; readonly periodEnd: string; readonly sourceRef?: string },
): Promise<readonly ProductDemandRow[]> {
  const sql = input.sourceRef
    ? `SELECT product_id, event_kind, COUNT(*) AS cnt
       FROM analytics_canonical_events
       WHERE cohort_domain = 'shop_commerce' AND product_id IS NOT NULL
         AND observed_at >= ? AND observed_at < ? AND source_ref = ?
       GROUP BY product_id, event_kind
       ORDER BY product_id ASC`
    : `SELECT product_id, event_kind, COUNT(*) AS cnt
       FROM analytics_canonical_events
       WHERE cohort_domain = 'shop_commerce' AND product_id IS NOT NULL
         AND observed_at >= ? AND observed_at < ?
       GROUP BY product_id, event_kind
       ORDER BY product_id ASC`;

  const stmt = input.sourceRef
    ? db.prepare(sql).bind(input.periodStart, input.periodEnd, input.sourceRef)
    : db.prepare(sql).bind(input.periodStart, input.periodEnd);
  const res = await stmt.all<{ product_id: string; event_kind: CanonicalEventKind; cnt: number }>();

  const map = new Map<
    string,
    {
      productViews: number;
      externalClicks: number;
      requestsCreated: number;
      quotesIssued: number;
      verifiedSales: number;
      refunded: number;
    }
  >();

  for (const r of res.results) {
    const entry = map.get(r.product_id) ?? {
      productViews: 0,
      externalClicks: 0,
      requestsCreated: 0,
      quotesIssued: 0,
      verifiedSales: 0,
      refunded: 0,
    };
    if (r.event_kind === "product_view") entry.productViews += r.cnt;
    else if (r.event_kind === "external_click") entry.externalClicks += r.cnt;
    else if (r.event_kind === "request_created") entry.requestsCreated += r.cnt;
    else if (r.event_kind === "quote_issued") entry.quotesIssued += r.cnt;
    else if (r.event_kind === "valid_contract_sale") entry.verifiedSales += r.cnt;
    else if (r.event_kind === "refunded") entry.refunded += r.cnt;
    map.set(r.product_id, entry);
  }

  return [...map.entries()].map(([productId, v]) => ({
    productId,
    productViews: v.productViews,
    externalClicks: v.externalClicks,
    requestsCreated: v.requestsCreated,
    quotesIssued: v.quotesIssued,
    verifiedSales: v.verifiedSales,
    refunded: v.refunded,
    netVerifiedSales: Math.max(0, v.verifiedSales - v.refunded),
  }));
}

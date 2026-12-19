// Step 16.7: A07.4 deterministic daily/weekly/monthly factual reports and
// business-value-first resource/quota monitoring (S16.02a, S16.04a).
//
// Invariants:
// - Factual reports are generated strictly from canonical D1 facts independently of AI.
// - If AI is unavailable or throws, the factual report still succeeds with explicit
//   `aiSummaryStatus: "unavailable"` and no fabricated analysis or spend.
// - Missing/incomplete financial or source inputs are explicitly marked `partial` or
//   `unknown` (NULL for unsupported net/margin figures — never fabricated as zero).
// - Quota checks never activate paid spend automatically (`ownerApprovalRequired: true`).

export type ReportGrain = "daily" | "weekly" | "monthly";
export type ReportCompleteness = "complete" | "partial" | "unknown";
export type AiSummaryStatus = "unavailable" | "omitted" | "attached";

export type ResourceKind =
  | "worker_requests"
  | "d1_storage"
  | "d1_reads"
  | "r2_storage"
  | "job_queue"
  | "agent_health"
  | "backup_freshness";

export type ResourceStatus = "ok" | "warning" | "critical" | "unknown";

export interface DirectionBreakdown {
  readonly direction: "laklak_local" | "china_agency" | "educational_books";
  readonly views: number;
  readonly externalClicks: number;
  readonly verifiedSales: number;
  readonly grossTjsMinor: number;
  readonly agencyFeeTjsMinor: number;
}

export interface DeterministicReportFacts {
  readonly grain: ReportGrain;
  readonly periodKey: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly timezone: string;
  readonly freshnessAt: string;
  readonly sales: {
    readonly visits: number;
    readonly productViews: number;
    readonly externalClicks: number;
    readonly requestsCreated: number;
    readonly fundsReceivedCount: number;
    readonly verifiedSalesCount: number;
    readonly fulfilledCount: number;
    readonly refundedCount: number;
    readonly verifiedRevenueTjsMinor: number;
    readonly agencyFeeTjsMinor: number;
    // Explicit null when cost inputs are incomplete — never fabricated.
    readonly netContributionTjsMinor: number | null;
  };
  readonly directions: readonly DirectionBreakdown[];
  readonly operations: {
    readonly openCriticalAlerts: number;
    readonly openMaterialAlerts: number;
    readonly acknowledgedNotResolvedAlerts: number;
    readonly failedOrUnknownDeliveries: number;
    readonly quotaWarnings: number;
    readonly abandonmentRepliesCount: number;
  };
}

export interface DeterministicReportRecord {
  readonly id: string;
  readonly grain: ReportGrain;
  readonly periodKey: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly timezone: string;
  readonly completeness: ReportCompleteness;
  readonly missingSources: readonly string[];
  readonly aiSummaryStatus: AiSummaryStatus;
  readonly aiSummaryText: string | null;
  readonly facts: DeterministicReportFacts;
  readonly generatedAt: string;
  readonly revision: number;
}

export interface GenerateReportInput {
  readonly grain: ReportGrain;
  readonly periodKey: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly timezone?: string;
  readonly missingSources?: readonly string[];
  readonly financialInputsComplete?: boolean;
  readonly knownCostsTjsMinor?: number;
  readonly aiSummarizer?: (facts: DeterministicReportFacts) => Promise<string | null>;
  readonly now?: Date;
}

export async function generateDeterministicReport(
  db: D1Database,
  input: GenerateReportInput,
): Promise<DeterministicReportRecord> {
  const nowDate = input.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const timezone = input.timezone ?? "Asia/Dushanbe";
  const missingSources = [...(input.missingSources ?? [])];
  const financialComplete = input.financialInputsComplete === true && input.knownCostsTjsMinor !== undefined;

  if (!financialComplete && !missingSources.includes("financial_cost_ledger")) {
    missingSources.push("financial_cost_ledger");
  }

  const eventRows = await db
    .prepare(
      `SELECT
         event_kind,
         COUNT(*) AS cnt,
         COALESCE(SUM(CASE WHEN event_kind = 'valid_contract_sale' THEN amount_tjs_minor ELSE 0 END), 0) AS verified_rev,
         COALESCE(SUM(CASE WHEN event_kind = 'valid_contract_sale' THEN agency_fee_tjs_minor ELSE 0 END), 0) AS agency_fee
       FROM analytics_canonical_events
       WHERE cohort_domain = 'shop_commerce'
         AND observed_at >= ?1 AND observed_at < ?2
       GROUP BY event_kind`,
    )
    .bind(input.periodStart, input.periodEnd)
    .all<{ event_kind: string; cnt: number; verified_rev: number; agency_fee: number }>();

  const counts = new Map<string, number>();
  let verifiedRevenueTjsMinor = 0;
  let agencyFeeTjsMinor = 0;
  for (const r of eventRows.results) {
    counts.set(r.event_kind, Number(r.cnt));
    if (r.event_kind === "valid_contract_sale") {
      verifiedRevenueTjsMinor = Number(r.verified_rev);
      agencyFeeTjsMinor = Number(r.agency_fee);
    }
  }

  const dirRows = await db
    .prepare(
      `SELECT
         direction,
         SUM(CASE WHEN event_kind = 'product_view' THEN 1 ELSE 0 END) AS views,
         SUM(CASE WHEN event_kind = 'external_click' THEN 1 ELSE 0 END) AS external_clicks,
         SUM(CASE WHEN event_kind = 'valid_contract_sale' THEN 1 ELSE 0 END) AS verified_sales,
         COALESCE(SUM(CASE WHEN event_kind = 'valid_contract_sale' THEN amount_tjs_minor ELSE 0 END), 0) AS gross_tjs,
         COALESCE(SUM(CASE WHEN event_kind = 'valid_contract_sale' THEN agency_fee_tjs_minor ELSE 0 END), 0) AS agency_fee
       FROM analytics_canonical_events
       WHERE cohort_domain = 'shop_commerce'
         AND direction IN ('laklak_local', 'china_agency', 'educational_books')
         AND observed_at >= ?1 AND observed_at < ?2
       GROUP BY direction`,
    )
    .bind(input.periodStart, input.periodEnd)
    .all<{
      direction: "laklak_local" | "china_agency" | "educational_books";
      views: number;
      external_clicks: number;
      verified_sales: number;
      gross_tjs: number;
      agency_fee: number;
    }>();

  const dirMap = new Map(dirRows.results.map((r) => [r.direction, r]));
  const directions: DirectionBreakdown[] = (
    ["laklak_local", "china_agency", "educational_books"] as const
  ).map((direction) => {
    const r = dirMap.get(direction);
    return {
      direction,
      views: Number(r?.views ?? 0),
      externalClicks: Number(r?.external_clicks ?? 0),
      verifiedSales: Number(r?.verified_sales ?? 0),
      grossTjsMinor: Number(r?.gross_tjs ?? 0),
      agencyFeeTjsMinor: Number(r?.agency_fee ?? 0),
    };
  });

  const alertStats = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN state <> 'RESOLVED' AND severity = 'critical' THEN 1 ELSE 0 END) AS open_critical,
         SUM(CASE WHEN state <> 'RESOLVED' AND severity = 'material' THEN 1 ELSE 0 END) AS open_material,
         SUM(CASE WHEN state = 'ACKNOWLEDGED' THEN 1 ELSE 0 END) AS ack_not_resolved,
         SUM(CASE WHEN delivery_status IN ('FAILED', 'UNKNOWN') THEN 1 ELSE 0 END) AS bad_deliveries
       FROM owner_alerts`,
    )
    .first<{
      open_critical: number | null;
      open_material: number | null;
      ack_not_resolved: number | null;
      bad_deliveries: number | null;
    }>();

  const quotaWarnRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM resource_quota_snapshots
       WHERE status IN ('warning', 'critical')
         AND measured_at >= ?1 AND measured_at < ?2`,
    )
    .bind(input.periodStart, input.periodEnd)
    .first<{ cnt: number }>();

  const feedbackReplyRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM abandonment_feedback_episodes
       WHERE replied_at >= ?1 AND replied_at < ?2`,
    )
    .bind(input.periodStart, input.periodEnd)
    .first<{ cnt: number }>();

  const netContributionTjsMinor = financialComplete
    ? verifiedRevenueTjsMinor - (input.knownCostsTjsMinor ?? 0)
    : null;

  const facts: DeterministicReportFacts = {
    grain: input.grain,
    periodKey: input.periodKey,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    timezone,
    freshnessAt: nowIso,
    sales: {
      visits: counts.get("visit") ?? 0,
      productViews: counts.get("product_view") ?? 0,
      externalClicks: counts.get("external_click") ?? 0,
      requestsCreated: counts.get("request_created") ?? 0,
      fundsReceivedCount: counts.get("funds_received") ?? 0,
      verifiedSalesCount: counts.get("valid_contract_sale") ?? 0,
      fulfilledCount: counts.get("fulfilled") ?? 0,
      refundedCount: counts.get("refunded") ?? 0,
      verifiedRevenueTjsMinor,
      agencyFeeTjsMinor,
      netContributionTjsMinor,
    },
    directions,
    operations: {
      openCriticalAlerts: Number(alertStats?.open_critical ?? 0),
      openMaterialAlerts: Number(alertStats?.open_material ?? 0),
      acknowledgedNotResolvedAlerts: Number(alertStats?.ack_not_resolved ?? 0),
      failedOrUnknownDeliveries: Number(alertStats?.bad_deliveries ?? 0),
      quotaWarnings: Number(quotaWarnRow?.cnt ?? 0),
      abandonmentRepliesCount: Number(feedbackReplyRow?.cnt ?? 0),
    },
  };

  let aiSummaryStatus: AiSummaryStatus = "unavailable";
  let aiSummaryText: string | null = null;
  if (input.aiSummarizer) {
    try {
      const summary = await input.aiSummarizer(facts);
      if (summary && summary.trim().length > 0) {
        aiSummaryStatus = "attached";
        aiSummaryText = summary.trim().slice(0, 2000);
      } else {
        aiSummaryStatus = "unavailable";
      }
    } catch {
      // AI failure NEVER blocks or breaks deterministic factual reporting.
      aiSummaryStatus = "unavailable";
      aiSummaryText = null;
    }
  }

  const completeness: ReportCompleteness =
    missingSources.length === 0 ? "complete" : "partial";

  const existing = await db
    .prepare(
      `SELECT id, revision FROM deterministic_report_snapshots
       WHERE grain = ?1 AND period_key = ?2 AND timezone = ?3`,
    )
    .bind(input.grain, input.periodKey, timezone)
    .first<{ id: string; revision: number }>();

  const id = existing?.id ?? `rpt_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const revision = existing ? existing.revision + 1 : 1;

  if (existing) {
    await db
      .prepare(
        `UPDATE deterministic_report_snapshots
         SET period_start = ?1, period_end = ?2, completeness = ?3, missing_sources = ?4,
             ai_summary_status = ?5, ai_summary_text = ?6, facts_json = ?7,
             generated_at = ?8, revision = ?9
         WHERE id = ?10`,
      )
      .bind(
        input.periodStart,
        input.periodEnd,
        completeness,
        JSON.stringify(missingSources),
        aiSummaryStatus,
        aiSummaryText,
        JSON.stringify(facts),
        nowIso,
        revision,
        id,
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO deterministic_report_snapshots
         (id, grain, period_key, period_start, period_end, timezone, completeness,
          missing_sources, ai_summary_status, ai_summary_text, facts_json,
          telegram_delivery_status, generated_at, revision)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'NOT_SCHEDULED', ?12, 1)`,
      )
      .bind(
        id,
        input.grain,
        input.periodKey,
        input.periodStart,
        input.periodEnd,
        timezone,
        completeness,
        JSON.stringify(missingSources),
        aiSummaryStatus,
        aiSummaryText,
        JSON.stringify(facts),
        nowIso,
      )
      .run();
  }

  return {
    id,
    grain: input.grain,
    periodKey: input.periodKey,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    timezone,
    completeness,
    missingSources,
    aiSummaryStatus,
    aiSummaryText,
    facts,
    generatedAt: nowIso,
    revision,
  };
}

export interface RecordQuotaCheckInput {
  readonly resourceKind: ResourceKind;
  readonly measuredValue: number | null;
  readonly limitValue: number | null;
  readonly unit: string;
  readonly proposedRemedy?: string | null;
  readonly estimatedUpgradeCostUsd?: number | null;
  readonly now?: Date;
}

export interface ResourceQuotaRecord {
  readonly id: string;
  readonly resourceKind: ResourceKind;
  readonly measuredValue: number | null;
  readonly limitValue: number | null;
  readonly unit: string;
  readonly utilizationPct: number | null;
  readonly status: ResourceStatus;
  readonly proposedRemedy: string | null;
  readonly estimatedUpgradeCostUsd: number | null;
  readonly ownerApprovalRequired: true;
  readonly autoSpendApplied: false;
  readonly measuredAt: string;
}

export async function recordResourceQuotaCheck(
  db: D1Database,
  input: RecordQuotaCheckInput,
): Promise<ResourceQuotaRecord> {
  const nowIso = (input.now ?? new Date()).toISOString();
  const id = `rqs_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

  let utilizationPct: number | null = null;
  let status: ResourceStatus = "unknown";
  if (
    input.measuredValue !== null &&
    input.limitValue !== null &&
    input.limitValue > 0
  ) {
    utilizationPct = Math.round((input.measuredValue / input.limitValue) * 1000) / 10;
    if (utilizationPct >= 95) status = "critical";
    else if (utilizationPct >= 80) status = "warning";
    else status = "ok";
  }

  const proposedRemedy = input.proposedRemedy ?? null;
  const estimatedUpgradeCostUsd = input.estimatedUpgradeCostUsd ?? null;

  await db
    .prepare(
      `INSERT INTO resource_quota_snapshots
       (id, resource_kind, measured_value, limit_value, unit, utilization_pct, status,
        proposed_remedy, estimated_upgrade_cost_usd, owner_approval_required, measured_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10)`,
    )
    .bind(
      id,
      input.resourceKind,
      input.measuredValue,
      input.limitValue,
      input.unit,
      utilizationPct,
      status,
      proposedRemedy,
      estimatedUpgradeCostUsd,
      nowIso,
    )
    .run();

  return {
    id,
    resourceKind: input.resourceKind,
    measuredValue: input.measuredValue,
    limitValue: input.limitValue,
    unit: input.unit,
    utilizationPct,
    status,
    proposedRemedy,
    estimatedUpgradeCostUsd,
    ownerApprovalRequired: true,
    autoSpendApplied: false,
    measuredAt: nowIso,
  };
}

export async function listLatestQuotaSnapshots(
  db: D1Database,
  limit = 10,
): Promise<readonly ResourceQuotaRecord[]> {
  const rows = await db
    .prepare(
      `SELECT id, resource_kind, measured_value, limit_value, unit, utilization_pct,
              status, proposed_remedy, estimated_upgrade_cost_usd, measured_at
       FROM resource_quota_snapshots
       ORDER BY measured_at DESC
       LIMIT ?1`,
    )
    .bind(Math.max(1, Math.min(limit, 50)))
    .all<{
      id: string;
      resource_kind: ResourceKind;
      measured_value: number | null;
      limit_value: number | null;
      unit: string;
      utilization_pct: number | null;
      status: ResourceStatus;
      proposed_remedy: string | null;
      estimated_upgrade_cost_usd: number | null;
      measured_at: string;
    }>();

  return rows.results.map((r) => ({
    id: r.id,
    resourceKind: r.resource_kind,
    measuredValue: r.measured_value,
    limitValue: r.limit_value,
    unit: r.unit,
    utilizationPct: r.utilization_pct,
    status: r.status,
    proposedRemedy: r.proposed_remedy,
    estimatedUpgradeCostUsd: r.estimated_upgrade_cost_usd,
    ownerApprovalRequired: true,
    autoSpendApplied: false,
    measuredAt: r.measured_at,
  }));
}

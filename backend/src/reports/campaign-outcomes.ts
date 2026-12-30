import { queryWindowMetrics } from "./experiments";

interface Evidence {
  material_id: string;
  public_link_id: string;
  version: number;
  campaign_ref: string;
  variant_start: string;
  variant_end: string;
  evaluated_at: string;
  actual_outcome_json: string;
  bounded_cost_tjs_minor: number;
  approved_cost: number;
  covered: number;
}

// Product-local reader for a completed experiment. There is deliberately no
// route accepting a campaign, cash amount, conversion count or attribution claim.
export async function shopCampaignOutcomes(db: D1Database, experimentId: string) {
  const row = await db.prepare(
    `SELECT e.material_id, l.id AS public_link_id, m.version, l.campaign_ref, e.variant_start, e.variant_end, e.evaluated_at,
       e.actual_outcome_json, e.bounded_cost_tjs_minor,
       CASE WHEN length(trim(e.owner_approval_ref)) > 0 THEN 1 ELSE 0 END approved_cost,
       EXISTS (SELECT 1 FROM analytics_period_aggregates a WHERE a.cohort_domain = 'shop_commerce'
         AND a.metric_version = 1 AND a.period_start = e.variant_start AND a.period_end = e.variant_end
         AND a.rebuilt_at BETWEEN e.variant_end AND e.evaluated_at AND a.completeness <> 'unknown'
         AND NOT EXISTS (SELECT 1 FROM json_each(a.missing_sources) WHERE value <> 'telegram_channel_reach')
       ) AS covered
     FROM marketing_experiments e
     JOIN marketing_materials m ON m.id = e.material_id AND m.version = e.variant_revision AND m.state = 'PUBLISHED'
     JOIN public_links l ON l.id = m.public_link_id AND l.created_at <= e.variant_start AND l.revision = 1
     WHERE e.id = ? AND e.variant_start < e.variant_end AND e.variant_end <= e.evaluated_at
       AND EXISTS (SELECT 1 FROM marketing_publications p WHERE p.material_id = m.id
         AND p.state = 'PUBLISHED' AND p.published_at <= e.variant_start AND length(trim(p.zernio_receipt_ref)) > 0)
       AND NOT EXISTS (SELECT 1 FROM marketing_materials other WHERE other.public_link_id = l.id AND other.id <> m.id)
       AND NOT EXISTS (SELECT 1 FROM analytics_canonical_events f WHERE f.cohort_domain = 'shop_commerce'
         AND f.observed_at >= e.variant_start AND f.observed_at < e.variant_end
         AND (f.material_id = m.id OR f.public_link_id = l.id OR f.publication_id IN (
           SELECT p.id FROM marketing_publications p WHERE p.material_id = m.id
         )) AND f.campaign_ref IS NOT NULL AND f.campaign_ref <> l.campaign_ref)`,
  ).bind(experimentId).first<Evidence>();
  if (!row || !row.campaign_ref || !/^[a-z][a-z0-9-]{1,39}$/.test(row.campaign_ref) ||
      /[0-9]{6}/.test(row.campaign_ref)) return null;

  const saved = JSON.parse(row.actual_outcome_json)?.variant;
  if (!saved || !Object.hasOwn(saved, "returnedTjsMinor")) return null;
  // Legacy storage defaults the cost column to zero. Only the typed measure
  // distinguishes an observed zero from absent evidence.
  const cost = saved.boundedCostTjsMinor;
  if (cost !== null && (!Number.isSafeInteger(cost) || cost < 0 || cost !== row.bounded_cost_tjs_minor ||
      (cost > 0 && !row.approved_cost))) return null;
  const current = await queryWindowMetrics(db, row.material_id, row.variant_start, row.variant_end, cost, row.evaluated_at);
  const complete = row.covered === 1 && current.verifiedRevenueTjsMinor !== null &&
    current.returnedTjsMinor !== null && Object.entries(current).every(([key, value]) => saved[key] === value);

  const bound = await db
    .prepare(
      `SELECT
         COUNT(*) AS bound_requests,
         COUNT(DISTINCT CASE WHEN EXISTS (
           SELECT 1 FROM analytics_canonical_events s
           WHERE s.cohort_domain = 'shop_commerce'
             AND s.event_kind = 'valid_contract_sale'
             AND s.order_ref = b.order_ref
             AND s.observed_at >= ?2 AND s.observed_at < ?3
             AND s.observed_at < ?4
         ) OR EXISTS (
           SELECT 1 FROM ledger_entries l
           WHERE l.order_id = b.order_id
             AND l.source_kind IN ('salam_sale', 'laklak_sale', 'agency_fee')
             AND l.category IN ('recognized_revenue', 'agency_fee_revenue')
             AND l.accounting_effect = 'increase'
             AND l.signed_amount_minor > 0
             AND l.entry_kind = 'original'
             AND l.currency = 'TJS'
             AND l.effective_at >= ?2 AND l.effective_at < ?4
         ) THEN b.order_id END) AS converted_requests
       FROM order_acquisition_bindings b
       WHERE b.public_link_id = ?1
         AND b.bound_at >= ?2 AND b.bound_at < ?3`,
    )
    .bind(row.public_link_id, row.variant_start, row.variant_end, row.evaluated_at)
    .first<{ bound_requests: number; converted_requests: number }>();

  const convertedRequests =
    complete && (bound?.bound_requests ?? 0) > 0 ? Number(bound?.converted_requests ?? 0) : null;

  return {
    version: 1, product: "shop", revision: row.version, level: "campaign",
    campaign: row.campaign_ref, source: null, from: row.variant_start, until: row.variant_end,
    asOf: row.evaluated_at, complete,
    counts: {
      requests: complete ? current.requests : null,
      // Verified only when authenticated orders are bound via order_acquisition_bindings;
      // stays null when no verified binding exists in the window.
      convertedRequests,
      sales: complete ? current.verifiedSales : null,
      refunds: complete ? current.refunds : null,
      revenueMinor: complete ? current.verifiedRevenueTjsMinor : null,
      returnedMinor: complete ? current.returnedTjsMinor : null,
      costMinor: complete ? current.boundedCostTjsMinor : null,
    },
  };
}

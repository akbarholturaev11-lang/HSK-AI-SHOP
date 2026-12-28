import { settleCommerce, type CommerceFact } from "../analytics/recognition";
// Step 16.8: Evidence-led marketing iteration & phased growth experiments
// (S17.03d, S17.03i).
//
// Rules enforced:
// - Compare one approved artifact revision against baseline using verified
//   canonical attribution (`analytics_canonical_events`) and bounded costs.
// - Unsupported reach or external clicks NEVER justify a sale.
// - Rising views with falling contribution or small sample -> report limitations
//   and return `revise` / `revert` / `unknown_insufficient_evidence`, NEVER
//   automatic causal success or automatic spend/price change.
// - Rejects deferred/prohibited scopes: standalone free lead magnets, B2B
//   education outreach, and automatic spend.

export type AllowedExperimentKind =
  | "approved_copy_revision"
  | "relevant_kit_offer"
  | "approved_pro_bonus"
  | "learning_first_recommendation"
  | "repeat_referral_check";

export type ExperimentOutcomeStatus =
  | "retain"
  | "revise"
  | "revert"
  | "unknown_insufficient_evidence";

export interface WindowAttributionMetrics {
  readonly visits: number;
  readonly views: number;
  readonly refunds: number;
  readonly requests: number;
  readonly returnedTjsMinor: number | null;
  readonly qrScans: number;
  readonly externalClicks: number;
  readonly verifiedSales: number;
  readonly verifiedRevenueTjsMinor: number | null;
  readonly boundedCostTjsMinor: number | null;
  readonly netContributionTjsMinor: number | null;
}

export interface EvaluateExperimentInput {
  readonly experimentKind: string;
  readonly materialId: string;
  readonly baselineRevision: number;
  readonly variantRevision: number;
  readonly hypothesis: string;
  readonly baselineStart: string;
  readonly baselineEnd: string;
  readonly variantStart: string;
  readonly variantEnd: string;
  readonly baselineCostTjsMinor?: number;
  readonly variantCostTjsMinor?: number;
  readonly ownerApprovalRef?: string | null;
  readonly autoSpendRequested?: boolean;
  readonly minSampleViews?: number;
  readonly actor: string;
  readonly now?: Date;
}

export interface ExperimentEvaluationRecord {
  readonly id: string;
  readonly experimentKind: AllowedExperimentKind;
  readonly materialId: string;
  readonly baselineRevision: number;
  readonly variantRevision: number;
  readonly hypothesis: string;
  readonly baseline: WindowAttributionMetrics;
  readonly variant: WindowAttributionMetrics;
  readonly outcomeStatus: ExperimentOutcomeStatus;
  readonly limitationsNote: string;
  readonly nextAdjustment: string;
  readonly autoSpendApplied: false;
  readonly ownerApprovalRequiredForSpend: true;
  readonly evaluatedAt: string;
}

export type EvaluateExperimentResult =
  | {
      readonly ok: false;
      readonly reason:
        | "prohibited_standalone_lead_magnet"
        | "deferred_b2b_outreach"
        | "automatic_spend_forbidden"
        | "owner_approval_required_for_cost"
        | "invalid_experiment_kind"
        | "invalid_measurement"
        | "invalid_revision_order"
        | "material_not_approved";
    }
  | { readonly ok: true; readonly experiment: ExperimentEvaluationRecord };

const ALLOWED_KINDS = new Set<AllowedExperimentKind>([
  "approved_copy_revision",
  "relevant_kit_offer",
  "approved_pro_bonus",
  "learning_first_recommendation",
  "repeat_referral_check",
]);

export async function queryWindowMetrics(
  db: D1Database,
  materialId: string,
  windowStart: string,
  windowEnd: string,
  boundedCostTjsMinor: number | null,
  asOf: string,
): Promise<WindowAttributionMetrics> {
  // A publication can prove one immutable material. A link shared by two
  // versions cannot. Explicit contradictory references suspend attribution.
  const rows = await db.prepare(
    `WITH eligible AS (
       SELECT e.* FROM analytics_canonical_events e
       JOIN marketing_materials m ON m.id = ?1 AND m.state IN ('READY','PUBLISHED')
       LEFT JOIN marketing_publications p ON p.id = e.publication_id
       WHERE e.cohort_domain = 'shop_commerce' AND e.observed_at < ?4
       AND (e.material_id IS NULL OR e.material_id = m.id)
       AND (e.publication_id IS NULL OR (p.material_id = m.id AND p.state = 'PUBLISHED' AND p.published_at <= e.observed_at))
       AND (e.public_link_id IS NULL OR e.public_link_id = m.public_link_id)
       AND (e.material_id = m.id OR p.material_id = m.id OR
          (e.public_link_id = m.public_link_id AND m.state = 'PUBLISHED'
          AND NOT EXISTS (SELECT 1 FROM marketing_materials other
            WHERE other.public_link_id = m.public_link_id AND other.id <> m.id)))
     ), cohort AS (
       SELECT * FROM eligible WHERE observed_at >= ?2 AND observed_at < ?3 AND event_kind <> 'refunded'
     )
     SELECT event_kind, direction,
       CASE WHEN event_kind = 'valid_contract_sale' AND EXISTS (
         SELECT 1 FROM analytics_canonical_events other WHERE other.event_kind = 'valid_contract_sale'
         AND other.cohort_domain = 'shop_commerce' AND other.order_ref = cohort.order_ref
         AND other.id <> cohort.id AND other.observed_at < ?4
       ) THEN NULL ELSE order_ref END AS order_ref, amount_tjs_minor, agency_fee_tjs_minor FROM cohort
     UNION ALL
     SELECT r.event_kind, r.direction, r.order_ref, r.amount_tjs_minor, r.agency_fee_tjs_minor
     FROM analytics_canonical_events r WHERE r.cohort_domain = 'shop_commerce' AND r.event_kind = 'refunded'
       AND r.observed_at < ?4 AND (EXISTS (SELECT 1 FROM cohort s WHERE s.event_kind = 'valid_contract_sale'
         AND s.order_ref = r.order_ref AND s.observed_at <= r.observed_at)
         OR (r.order_ref IS NULL AND r.material_id = ?1 AND r.observed_at >= ?2 AND r.observed_at < ?3))
    `,
  ).bind(materialId, windowStart, windowEnd, asOf).all<CommerceFact>();
  const count = (name: string) => rows.results.filter(r => r.event_kind === name).length;
  const ledger = settleCommerce(rows.results);
  const net = ledger.net === null || boundedCostTjsMinor === null ? null : ledger.net - boundedCostTjsMinor;
  return {
    visits: count("visit"), views: count("product_view"), qrScans: count("qr_scan"),
    externalClicks: count("external_click"), requests: count("request_created"),
    verifiedSales: count("valid_contract_sale"), refunds: count("refunded"),
    verifiedRevenueTjsMinor: ledger.gross, returnedTjsMinor: ledger.returned,
    boundedCostTjsMinor, netContributionTjsMinor: net,
  };
}

export async function evaluateApprovedRevisionExperiment(
  db: D1Database,
  input: EvaluateExperimentInput,
): Promise<EvaluateExperimentResult> {
  if (input.experimentKind === "standalone_lead_magnet") {
    return { ok: false, reason: "prohibited_standalone_lead_magnet" };
  }
  if (input.experimentKind === "b2b_education_outreach") {
    return { ok: false, reason: "deferred_b2b_outreach" };
  }
  if (input.autoSpendRequested === true) {
    return { ok: false, reason: "automatic_spend_forbidden" };
  }
  if (!ALLOWED_KINDS.has(input.experimentKind as AllowedExperimentKind)) {
    return { ok: false, reason: "invalid_experiment_kind" };
  }
  if (input.variantRevision <= input.baselineRevision) {
    return { ok: false, reason: "invalid_revision_order" };
  }

  const variantCost = input.variantCostTjsMinor ?? null;
  const baselineCost = input.baselineCostTjsMinor ?? null;
  const nowIso = (input.now ?? new Date()).toISOString();
  const times = [input.baselineStart, input.baselineEnd, input.variantStart, input.variantEnd];
  if ([variantCost,baselineCost].some(n => n !== null && (!Number.isSafeInteger(n) || n < 0)) ||
      times.some(s => !Number.isFinite(Date.parse(s)) || new Date(s).toISOString() !== s) ||
      input.baselineStart >= input.baselineEnd || input.variantStart >= input.variantEnd ||
      input.baselineEnd > nowIso || input.variantEnd > nowIso) {
    return { ok: false, reason: "invalid_measurement" };
  }
  if (((variantCost ?? 0) > 0 || (baselineCost ?? 0) > 0) && (!input.ownerApprovalRef || input.ownerApprovalRef.trim().length === 0)) {
    return { ok: false, reason: "owner_approval_required_for_cost" };
  }

  // Verify the material exists and is approved/published (never an unapproved draft).
  const pair = await db.prepare(
    `SELECT a.id AS baseline, b.id AS variant
       FROM marketing_materials b JOIN marketing_materials a
       ON a.creative_key = b.creative_key AND a.locale = b.locale
       WHERE b.id = ? AND b.version = ? AND a.version = ?
         AND a.state IN ('READY','PUBLISHED') AND b.state IN ('READY','PUBLISHED')`,
  ).bind(input.materialId, input.variantRevision, input.baselineRevision)
    .first<{ baseline: string; variant: string }>();
  if (!pair) return { ok: false, reason: "material_not_approved" };
  const baseline = await queryWindowMetrics(db, pair.baseline, input.baselineStart, input.baselineEnd, baselineCost, nowIso);
  const variant = await queryWindowMetrics(db, pair.variant, input.variantStart, input.variantEnd, variantCost, nowIso);

  const minSampleViews = Math.max(1, input.minSampleViews ?? 10);
  let outcomeStatus: ExperimentOutcomeStatus;
  let limitationsNote: string;
  let nextAdjustment: string;

  // Core S17.03i rules:
  // 1. Unsupported reach or external clicks NEVER justify a sale.
  // 2. Views rising while verified contribution falls -> revert/revise, never retain.
  // 3. Insufficient sample or zero verified sales in both windows -> unknown_insufficient_evidence.
  if (variant.netContributionTjsMinor === null || baseline.netContributionTjsMinor === null) {
    outcomeStatus = "unknown_insufficient_evidence";
    limitationsNote = "Cost, order link or recognized refund evidence is incomplete.";
    nextAdjustment = "Reconcile canonical facts before comparing the two versions.";
  } else if (variant.verifiedSales === 0 && baseline.verifiedSales === 0) {
    outcomeStatus = "unknown_insufficient_evidence";
    limitationsNote =
      variant.externalClicks > 0 || variant.views > 0
        ? "Only views or external clicks observed with zero verified contract sales; clicks/reach do not justify a sale."
        : "No verified sales or sufficient comparable attribution observed in either window.";
    nextAdjustment =
      "Keep current copy unchanged without extra spend; collect verified checkout/request attribution before another revision.";
  } else if (variant.netContributionTjsMinor < baseline.netContributionTjsMinor) {
    outcomeStatus = variant.views > baseline.views ? "revert" : "revise";
    limitationsNote =
      variant.views > baseline.views
        ? "Views increased while verified net contribution fell; do not optimize views at the expense of contribution or trust."
        : "Verified net contribution declined compared to baseline under bounded cost.";
    nextAdjustment =
      "Revert to baseline revision or tighten offer clarity and CTA alignment before testing a single revised hypothesis.";
  } else if (
    baseline.views + variant.views < minSampleViews &&
    variant.verifiedSales <= baseline.verifiedSales
  ) {
    outcomeStatus = "unknown_insufficient_evidence";
    limitationsNote = `Sample below minimum comparable threshold (${baseline.views + variant.views}/${minSampleViews} views); no causal winner claim.`;
    nextAdjustment =
      "Continue observational window with existing bounded budget; do not change pricing or spend automatically.";
  } else if (
    variant.verifiedSales > baseline.verifiedSales &&
    variant.netContributionTjsMinor > baseline.netContributionTjsMinor
  ) {
    outcomeStatus = "retain";
    limitationsNote =
      "Verified contract sales and net contribution improved within bounded cost; observational comparison remains subject to seasonal variance.";
    nextAdjustment =
      "Retain approved revision as new baseline and review one next bottleneck from verified demand evidence.";
  } else {
    outcomeStatus = "revise";
    limitationsNote =
      "Verified sales and contribution are flat relative to baseline; insufficient lift to declare clear improvement.";
    nextAdjustment =
      "Revise a single concrete element (e.g., offer clarity or HSK level pairing) and re-measure on a comparable window.";
  }

  const id = `exp_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const experimentKind = input.experimentKind as AllowedExperimentKind;

  await db
    .prepare(
      `INSERT INTO marketing_experiments
       (id, experiment_kind, material_id, baseline_revision, variant_revision, hypothesis,
        baseline_start, baseline_end, variant_start, variant_end, bounded_cost_tjs_minor,
        owner_approval_ref, auto_spend_applied, outcome_status, actual_outcome_json,
        limitations_note, next_adjustment, created_by, created_at, evaluated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, ?13, ?14, ?15, ?16, ?17, ?18, ?18)`,
    )
    .bind(
      id,
      experimentKind,
      input.materialId,
      input.baselineRevision,
      input.variantRevision,
      input.hypothesis,
      input.baselineStart,
      input.baselineEnd,
      input.variantStart,
      input.variantEnd,
      variantCost ?? 0, // No authorized new spend. Unknown measurement stays null in actual_outcome_json.
      input.ownerApprovalRef ?? null,
      outcomeStatus,
      JSON.stringify({ baseline, variant }),
      limitationsNote,
      nextAdjustment,
      input.actor,
      nowIso,
    )
    .run();

  return {
    ok: true,
    experiment: {
      id,
      experimentKind,
      materialId: input.materialId,
      baselineRevision: input.baselineRevision,
      variantRevision: input.variantRevision,
      hypothesis: input.hypothesis,
      baseline,
      variant,
      outcomeStatus,
      limitationsNote,
      nextAdjustment,
      autoSpendApplied: false,
      ownerApprovalRequiredForSpend: true,
      evaluatedAt: nowIso,
    },
  };
}

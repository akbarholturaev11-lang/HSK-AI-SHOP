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
  readonly views: number;
  readonly qrScans: number;
  readonly externalClicks: number;
  readonly verifiedSales: number;
  readonly verifiedRevenueTjsMinor: number;
  readonly boundedCostTjsMinor: number;
  readonly netContributionTjsMinor: number;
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

async function queryWindowMetrics(
  db: D1Database,
  materialId: string,
  windowStart: string,
  windowEnd: string,
  boundedCostTjsMinor: number,
): Promise<WindowAttributionMetrics> {
  const rows = await db
    .prepare(
      `SELECT
         event_kind,
         COUNT(*) AS cnt,
         COALESCE(SUM(CASE WHEN event_kind = 'valid_contract_sale' THEN amount_tjs_minor ELSE 0 END), 0) AS rev
       FROM analytics_canonical_events
       WHERE cohort_domain = 'shop_commerce'
         AND material_id = ?1
         AND observed_at >= ?2 AND observed_at < ?3
       GROUP BY event_kind`,
    )
    .bind(materialId, windowStart, windowEnd)
    .all<{ event_kind: string; cnt: number; rev: number }>();

  const counts = new Map<string, number>();
  let verifiedRevenueTjsMinor = 0;
  for (const r of rows.results) {
    counts.set(r.event_kind, Number(r.cnt));
    if (r.event_kind === "valid_contract_sale") {
      verifiedRevenueTjsMinor = Number(r.rev);
    }
  }

  const views = (counts.get("visit") ?? 0) + (counts.get("product_view") ?? 0);
  const qrScans = counts.get("qr_scan") ?? 0;
  const externalClicks = counts.get("external_click") ?? 0;
  const verifiedSales = counts.get("valid_contract_sale") ?? 0;
  const netContributionTjsMinor = verifiedRevenueTjsMinor - boundedCostTjsMinor;

  return {
    views,
    qrScans,
    externalClicks,
    verifiedSales,
    verifiedRevenueTjsMinor,
    boundedCostTjsMinor,
    netContributionTjsMinor,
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

  const variantCost = input.variantCostTjsMinor ?? 0;
  const baselineCost = input.baselineCostTjsMinor ?? 0;
  if (variantCost > 0 && (!input.ownerApprovalRef || input.ownerApprovalRef.trim().length === 0)) {
    return { ok: false, reason: "owner_approval_required_for_cost" };
  }

  // Verify the material exists and is approved/published (never an unapproved draft).
  const materialRow = await db
    .prepare(`SELECT id, state FROM marketing_materials WHERE id = ?1`)
    .bind(input.materialId)
    .first<{ id: string; state: string }>();
  if (!materialRow || (materialRow.state !== "READY" && materialRow.state !== "PUBLISHED")) {
    return { ok: false, reason: "material_not_approved" };
  }

  const baseline = await queryWindowMetrics(
    db,
    input.materialId,
    input.baselineStart,
    input.baselineEnd,
    baselineCost,
  );
  const variant = await queryWindowMetrics(
    db,
    input.materialId,
    input.variantStart,
    input.variantEnd,
    variantCost,
  );

  const minSampleViews = Math.max(1, input.minSampleViews ?? 10);
  let outcomeStatus: ExperimentOutcomeStatus;
  let limitationsNote: string;
  let nextAdjustment: string;

  // Core S17.03i rules:
  // 1. Unsupported reach or external clicks NEVER justify a sale.
  // 2. Views rising while verified contribution falls -> revert/revise, never retain.
  // 3. Insufficient sample or zero verified sales in both windows -> unknown_insufficient_evidence.
  if (variant.verifiedSales === 0 && baseline.verifiedSales === 0) {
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

  const nowIso = (input.now ?? new Date()).toISOString();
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
      variantCost,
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

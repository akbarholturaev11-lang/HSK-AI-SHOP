// Step 12.3. Custom agency settlement reconciliation, custody/title boundaries,
// and per-unit ordinary supplier-return (Route A) cutoff at actual carrier acceptance
// (PLAN L144, L669-685; S08.03a, S09.04a).
import type { ReturnCaseRow } from "./index";

export type AgencyUnitCustody =
  | "pre_purchase"
  | "purchased_unbooked"
  | "booked"
  | "carrier_accepted"
  | "in_transit"
  | "arrived_unreleased"
  | "released_to_warehouse"
  | "held_disputed";

export interface SupplierRecoveryItem {
  evidenceRef: string;
  amountMinor: number;
}

export interface ReconcileAgencySettlementInput {
  entrustedPrincipalMinor: number;
  authorizedExpensesMinor: number;
  agreedFeeMinor: number;
  successfulPurchaseVerified: boolean;
  priorRefundsMinor: number;
  currency?: string;
  /** Verified supplier refunds/recoveries for principal; duplicate evidenceRef is counted once. */
  supplierRecoveries?: SupplierRecoveryItem[];
  /** Amount tied to an uncertain purchase; isolated so undisputed funds still pay out. */
  uncertainPurchaseMinor?: number;
  /** Separately established agent breach liability, if any. */
  breachLiabilityMinor?: number;
  /** Whether unsold principal-owned goods currently exist in custody. */
  hasUnsoldPrincipalGoods?: boolean;
}

export interface AgencySettlementEntitlement {
  contractKind: "custom_agency";
  entrustedPrincipalMinor: number;
  authorizedExpensesMinor: number;
  earnedFeeMinor: number;
  unusedPrincipalMinor: number;
  supplierRecoveryMinor: number;
  duplicateRecoveriesIgnored: number;
  breachLiabilityMinor: number;
  priorRefundsMinor: number;
  undisputedRefundDueMinor: number;
  pendingReconciliationMinor: number;
  currency: string;
  principalRetainsTitle: true;
  eligibleForShopStock: false;
  noInventedRevenue: true;
  noArbitraryFullFeeRetention: true;
  hasUnsoldPrincipalGoods: boolean;
}

export type ReconcileAgencySettlementResult =
  | { outcome: "ok"; entitlement: AgencySettlementEntitlement }
  | { outcome: "invalid"; reason: string };

function isNonNegInt(n: number | undefined): boolean {
  return n === undefined || (Number.isSafeInteger(n) && n >= 0);
}

/**
 * Reconciles Custom agency cancellation / settlement:
 * - Deducts only actual authorized expenses and earned fee (earned ONLY when
 *   successfulPurchaseVerified is true; no arbitrary full-fee retention).
 * - Deduplicates supplier recovery evidence so recovery posts once for the principal.
 * - Isolates uncertainPurchaseMinor so undisputed due refunds are never delayed.
 * - Unsold principal-owned goods NEVER become Shop stock (eligibleForShopStock: false).
 */
export function reconcileAgencySettlement(
  input: ReconcileAgencySettlementInput,
): ReconcileAgencySettlementResult {
  if (
    !Number.isSafeInteger(input.entrustedPrincipalMinor) ||
    input.entrustedPrincipalMinor <= 0 ||
    !isNonNegInt(input.authorizedExpensesMinor) ||
    !isNonNegInt(input.agreedFeeMinor) ||
    !isNonNegInt(input.priorRefundsMinor) ||
    !isNonNegInt(input.uncertainPurchaseMinor) ||
    !isNonNegInt(input.breachLiabilityMinor)
  ) {
    return { outcome: "invalid", reason: "invalid_agency_settlement_amounts" };
  }

  const uncertainMinor = input.uncertainPurchaseMinor ?? 0;
  const breachMinor = input.breachLiabilityMinor ?? 0;
  const earnedFeeMinor = input.successfulPurchaseVerified ? input.agreedFeeMinor : 0;

  if (input.authorizedExpensesMinor + earnedFeeMinor + uncertainMinor > input.entrustedPrincipalMinor) {
    return { outcome: "invalid", reason: "expenses_and_fee_exceed_entrusted_principal" };
  }

  // Deduplicate supplier recoveries by trimmed evidenceRef so each actual recovery counts once
  let supplierRecoveryMinor = 0;
  let duplicateRecoveriesIgnored = 0;
  const seenEvidence = new Set<string>();
  for (const item of input.supplierRecoveries ?? []) {
    const ref = item.evidenceRef.trim();
    if (ref.length < 2 || !Number.isSafeInteger(item.amountMinor) || item.amountMinor <= 0) {
      return { outcome: "invalid", reason: "invalid_supplier_recovery_evidence" };
    }
    if (seenEvidence.has(ref)) {
      duplicateRecoveriesIgnored += 1;
      continue;
    }
    seenEvidence.add(ref);
    supplierRecoveryMinor += item.amountMinor;
  }

  const unusedPrincipalMinor =
    input.entrustedPrincipalMinor - input.authorizedExpensesMinor - earnedFeeMinor - uncertainMinor;
  const grossUndisputedEntitlement = unusedPrincipalMinor + supplierRecoveryMinor + breachMinor;

  if (input.priorRefundsMinor > grossUndisputedEntitlement) {
    return { outcome: "invalid", reason: "prior_refunds_exceed_agency_entitlement" };
  }

  const undisputedRefundDueMinor = grossUndisputedEntitlement - input.priorRefundsMinor;

  return {
    outcome: "ok",
    entitlement: {
      contractKind: "custom_agency",
      entrustedPrincipalMinor: input.entrustedPrincipalMinor,
      authorizedExpensesMinor: input.authorizedExpensesMinor,
      earnedFeeMinor,
      unusedPrincipalMinor,
      supplierRecoveryMinor,
      duplicateRecoveriesIgnored,
      breachLiabilityMinor: breachMinor,
      priorRefundsMinor: input.priorRefundsMinor,
      undisputedRefundDueMinor,
      pendingReconciliationMinor: uncertainMinor,
      currency: input.currency?.trim() || "TJS",
      principalRetainsTitle: true,
      eligibleForShopStock: false,
      noInventedRevenue: true,
      noArbitraryFullFeeRetention: true,
      hasUnsoldPrincipalGoods: input.hasUnsoldPrincipalGoods === true,
    },
  };
}

export interface AgencyUnitInput {
  unitId: string;
  custodyState: AgencyUnitCustody;
  /** True when an earlier return attempt on this unit has an unknown outcome. */
  pendingReturnOutcomeUnknown?: boolean;
}

export type UnitRouteADecision =
  | "eligible_route_a"
  | "denied_after_carrier_acceptance"
  | "reconcile_pending_first"
  | "blocked_missing_authority_or_feasibility";

export interface UnitRouteAResult {
  unitId: string;
  custodyState: AgencyUnitCustody;
  decision: UnitRouteADecision;
  hideRouteA: boolean;
  overrideAllowed: false;
  statutoryRemediesPreserved: true;
  principalRetainsTitle: true;
  eligibleForShopStock: false;
}

export interface EvaluateAgencyRouteACutoffInput {
  units: AgencyUnitInput[];
  principalAuthorized: boolean;
  supplierReturnFeasible: boolean;
}

export interface EvaluateAgencyRouteACutoffResult {
  outcome: "ok";
  units: UnitRouteAResult[];
  eligibleUnitIds: string[];
  deniedAcceptedUnitIds: string[];
  pendingReconcileUnitIds: string[];
  statutoryRemediesPreserved: true;
  unsoldGoodsBecomeShopStock: false;
}

const ACCEPTED_OR_BEYOND = new Set<AgencyUnitCustody>([
  "carrier_accepted",
  "in_transit",
  "arrived_unreleased",
  "released_to_warehouse",
  "held_disputed",
]);

/**
 * Evaluates ordinary supplier-return Route A per unit:
 * - A booking alone ("booked") does NOT close Route A.
 * - Actual verified carrier acceptance ("carrier_accepted" or later) hides and denies
 *   ordinary Route A for those units for ALL actors with NO override.
 * - Pending unknown earlier return outcome must be reconciled before conflicting action.
 * - Statutory remedies (defect, wrong goods, legal rights) remain preserved separately.
 * - Unsold client goods never become Shop stock.
 */
export function evaluateAgencyRouteACutoff(
  input: EvaluateAgencyRouteACutoffInput,
): EvaluateAgencyRouteACutoffResult {
  const results: UnitRouteAResult[] = [];
  const eligibleUnitIds: string[] = [];
  const deniedAcceptedUnitIds: string[] = [];
  const pendingReconcileUnitIds: string[] = [];

  for (const unit of input.units) {
    let decision: UnitRouteADecision;
    let hideRouteA = false;

    if (ACCEPTED_OR_BEYOND.has(unit.custodyState)) {
      decision = "denied_after_carrier_acceptance";
      hideRouteA = true;
      deniedAcceptedUnitIds.push(unit.unitId);
    } else if (unit.pendingReturnOutcomeUnknown === true) {
      decision = "reconcile_pending_first";
      pendingReconcileUnitIds.push(unit.unitId);
    } else if (!input.principalAuthorized || !input.supplierReturnFeasible) {
      decision = "blocked_missing_authority_or_feasibility";
    } else {
      decision = "eligible_route_a";
      eligibleUnitIds.push(unit.unitId);
    }

    results.push({
      unitId: unit.unitId,
      custodyState: unit.custodyState,
      decision,
      hideRouteA,
      overrideAllowed: false,
      statutoryRemediesPreserved: true,
      principalRetainsTitle: true,
      eligibleForShopStock: false,
    });
  }

  return {
    outcome: "ok",
    units: results,
    eligibleUnitIds,
    deniedAcceptedUnitIds,
    pendingReconcileUnitIds,
    statutoryRemediesPreserved: true,
    unsoldGoodsBecomeShopStock: false,
  };
}

export interface ReconcileAgencySettlementForCaseOptions {
  authorizedExpensesMinor: number;
  agreedFeeMinor: number;
  successfulPurchaseVerified: boolean;
  supplierRecoveries?: SupplierRecoveryItem[];
  uncertainPurchaseMinor?: number;
  breachLiabilityMinor?: number;
  hasUnsoldPrincipalGoods?: boolean;
}

export type ReconcileAgencySettlementForCaseResult =
  | { outcome: "ok"; caseId: string; entitlement: AgencySettlementEntitlement }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string };

/**
 * Loads an existing D1 return case and reconciles Custom agency entitlement
 * for downstream refund execution (Step 12.4).
 */
export async function reconcileAgencySettlementForCase(
  db: D1Database,
  caseId: string,
  options: ReconcileAgencySettlementForCaseOptions,
): Promise<ReconcileAgencySettlementForCaseResult> {
  const row = await db
    .prepare("SELECT * FROM return_cases WHERE id = ?")
    .bind(caseId)
    .first<ReturnCaseRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.contract_kind !== "custom_agency") {
    return { outcome: "blocked", reason: "case_is_not_custom_agency" };
  }

  const input: ReconcileAgencySettlementInput = {
    entrustedPrincipalMinor: row.eligible_amount_minor,
    authorizedExpensesMinor: options.authorizedExpensesMinor,
    agreedFeeMinor: options.agreedFeeMinor,
    successfulPurchaseVerified: options.successfulPurchaseVerified,
    priorRefundsMinor: row.refunded_minor,
    currency: row.currency,
    ...(options.supplierRecoveries !== undefined
      ? { supplierRecoveries: options.supplierRecoveries }
      : {}),
    ...(options.uncertainPurchaseMinor !== undefined
      ? { uncertainPurchaseMinor: options.uncertainPurchaseMinor }
      : {}),
    ...(options.breachLiabilityMinor !== undefined
      ? { breachLiabilityMinor: options.breachLiabilityMinor }
      : {}),
    ...(options.hasUnsoldPrincipalGoods !== undefined
      ? { hasUnsoldPrincipalGoods: options.hasUnsoldPrincipalGoods }
      : {}),
  };

  const reconciled = reconcileAgencySettlement(input);
  if (reconciled.outcome !== "ok") return reconciled;
  return { outcome: "ok", caseId: row.id, entitlement: reconciled.entitlement };
}

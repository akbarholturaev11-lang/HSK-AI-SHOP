// Step 12.2. Approved Salam rescission calculation, agreed-price retention after formation,
// and buyer remedy protection (PLAN L669-685, L736; S08.03a, S01.05).
import type { ReturnCaseRow } from "./index";

export type SalamRescissionScope = "full" | "partial";
export type SalamRescissionStatus =
  | "approved"
  | "not_established"
  | "declined"
  | "withdrawn";

/**
 * Seller-side costs that MUST NEVER be deducted from a buyer's lawful Salam rescission.
 */
export interface DisallowedSellerDeductions {
  sellerFreightMinor?: number;
  supplierCostMinor?: number;
  resaleLossMinor?: number;
  lostMarginMinor?: number;
  capitalLockMinor?: number;
}

export interface ComputeSalamRescissionInput {
  scope: SalamRescissionScope;
  rescissionStatus: SalamRescissionStatus;
  originalCapitalMinor: number;
  priorRefundsMinor: number;
  currency?: string;
  /** Required for partial rescission: verified agreed allocation from original contract. */
  verifiedAllocatedCapitalMinor?: number;
  allocationEvidenceRef?: string | null;
  /** Optional seller-side costs passed for audit visibility; always ignored in calculation. */
  disallowedSellerCosts?: DisallowedSellerDeductions;
  /** Unrelated cargo/purchase disputes or pending seller resale never delay Salam repayment. */
  hasPendingSellerResale?: boolean;
  hasUnrelatedDispute?: boolean;
}

export interface SalamRescissionEntitlement {
  contractKind: "salam";
  scope: SalamRescissionScope;
  rescissionStatus: SalamRescissionStatus;
  originalCapitalMinor: number;
  allocatedCapitalMinor: number;
  priorRefundsMinor: number;
  refundableRemainingMinor: number;
  preservedCapitalMinor: number;
  currency: string;
  agreedPriceRetained: true;
  repricingAllowed: false;
  deliveryObligationContinues: boolean;
  disallowedDeductionsIgnoredMinor: number;
  waitsForResale: false;
  blockedByUnrelatedDispute: false;
  noAutomaticForfeiture: true;
}

export type ComputeSalamRescissionResult =
  | { outcome: "ok"; entitlement: SalamRescissionEntitlement }
  | { outcome: "invalid"; reason: string };

function sumNonNegative(costs?: DisallowedSellerDeductions): number {
  if (!costs) return 0;
  const values = [
    costs.sellerFreightMinor,
    costs.supplierCostMinor,
    costs.resaleLossMinor,
    costs.lostMarginMinor,
    costs.capitalLockMinor,
  ];
  let total = 0;
  for (const v of values) {
    if (typeof v === "number" && Number.isSafeInteger(v) && v > 0) {
      total += v;
    }
  }
  return total;
}

/**
 * Computes approved Salam rescission entitlement from original capital, verified
 * agreed allocation (for partial rescission), and prior refunds.
 * - Full valid rescission of 100 with 30 already returned => 70 remaining.
 * - Never deducts seller freight, supplier cost, resale loss, lost margin, or capital lock.
 * - Never reprices a formed Salam contract.
 * - If rescission is not established / declined / withdrawn, delivery obligation continues unchanged.
 */
export function computeSalamRescission(
  input: ComputeSalamRescissionInput,
): ComputeSalamRescissionResult {
  if (
    !Number.isSafeInteger(input.originalCapitalMinor) ||
    input.originalCapitalMinor <= 0 ||
    !Number.isSafeInteger(input.priorRefundsMinor) ||
    input.priorRefundsMinor < 0
  ) {
    return { outcome: "invalid", reason: "invalid_salam_capital_or_prior_refunds" };
  }

  const currency = input.currency?.trim() || "TJS";
  const ignoredSellerCosts = sumNonNegative(input.disallowedSellerCosts);

  if (input.rescissionStatus !== "approved") {
    return {
      outcome: "ok",
      entitlement: {
        contractKind: "salam",
        scope: input.scope,
        rescissionStatus: input.rescissionStatus,
        originalCapitalMinor: input.originalCapitalMinor,
        allocatedCapitalMinor: 0,
        priorRefundsMinor: input.priorRefundsMinor,
        refundableRemainingMinor: 0,
        preservedCapitalMinor: input.originalCapitalMinor,
        currency,
        agreedPriceRetained: true,
        repricingAllowed: false,
        deliveryObligationContinues: true,
        disallowedDeductionsIgnoredMinor: ignoredSellerCosts,
        waitsForResale: false,
        blockedByUnrelatedDispute: false,
        noAutomaticForfeiture: true,
      },
    };
  }

  let allocatedCapitalMinor: number;
  if (input.scope === "full") {
    allocatedCapitalMinor = input.originalCapitalMinor;
  } else {
    const alloc = input.verifiedAllocatedCapitalMinor;
    const evidence = input.allocationEvidenceRef?.trim() ?? "";
    if (
      typeof alloc !== "number" ||
      !Number.isSafeInteger(alloc) ||
      alloc <= 0 ||
      alloc > input.originalCapitalMinor ||
      evidence.length < 2
    ) {
      return { outcome: "invalid", reason: "verified_partial_allocation_required" };
    }
    allocatedCapitalMinor = alloc;
  }

  if (input.priorRefundsMinor > allocatedCapitalMinor) {
    return { outcome: "invalid", reason: "prior_refunds_exceed_allocated_capital" };
  }

  const refundableRemainingMinor = allocatedCapitalMinor - input.priorRefundsMinor;
  const preservedCapitalMinor = input.originalCapitalMinor - allocatedCapitalMinor;

  return {
    outcome: "ok",
    entitlement: {
      contractKind: "salam",
      scope: input.scope,
      rescissionStatus: "approved",
      originalCapitalMinor: input.originalCapitalMinor,
      allocatedCapitalMinor,
      priorRefundsMinor: input.priorRefundsMinor,
      refundableRemainingMinor,
      preservedCapitalMinor,
      currency,
      agreedPriceRetained: true,
      repricingAllowed: false,
      deliveryObligationContinues: input.scope === "partial" && preservedCapitalMinor > 0,
      disallowedDeductionsIgnoredMinor: ignoredSellerCosts,
      waitsForResale: false,
      blockedByUnrelatedDispute: false,
      noAutomaticForfeiture: true,
    },
  };
}

export type SalamRemedyTrigger =
  | "missed_agreed_deadline"
  | "defective_or_damaged"
  | "goods_lost"
  | "supplier_price_increase";

export type SalamBuyerChoice =
  | "wait_for_delivery"
  | "rescind_and_repay"
  | "mutually_agreed_revised_deadline"
  | "silence_no_response";

export interface EvaluateSalamBuyerRemedyInput {
  trigger: SalamRemedyTrigger;
  agreedPriceMinor: number;
  originalDeadlineIso: string;
  buyerChoice: SalamBuyerChoice;
  buyerExplicitConsent?: boolean;
  revisedDeadlineIso?: string | null;
  carrierTrackingEstimateIso?: string | null;
}

export interface SalamBuyerRemedyOutcome {
  outcome: "ok";
  trigger: SalamRemedyTrigger;
  agreedPriceMinor: number;
  agreedPriceRetained: true;
  repricingAllowed: false;
  originalDeadlineIso: string;
  revisedDeadlineIso: string | null;
  effectiveChoice: SalamBuyerChoice;
  acceptanceInferred: false;
  trackingEstimateOverridesDeadline: false;
  buyerRemedyPreserved: true;
  rightsPreservedOnFurtherFailure: true;
  noForcedWaiver: true;
  noAutomaticForfeiture: true;
  rescissionEligible: boolean;
}

export type EvaluateSalamBuyerRemedyResult =
  | SalamBuyerRemedyOutcome
  | { outcome: "invalid"; reason: string };

function isValidIso(s: string): boolean {
  return !Number.isNaN(Date.parse(s));
}

/**
 * Protects buyer remedies on formed Salam contracts:
 * - Retains agreed price (supplier cost increase never forces repricing or waiver).
 * - Missed deadline / defect / loss preserves buyer choice of waiting, rescission, or
 *   mutually agreed revised deadline (recorded separately from originalDeadlineIso).
 * - Silence or a revised carrier tracking estimate NEVER counts as buyer acceptance.
 */
export function evaluateSalamBuyerRemedy(
  input: EvaluateSalamBuyerRemedyInput,
): EvaluateSalamBuyerRemedyResult {
  if (
    !Number.isSafeInteger(input.agreedPriceMinor) ||
    input.agreedPriceMinor <= 0 ||
    !isValidIso(input.originalDeadlineIso)
  ) {
    return { outcome: "invalid", reason: "invalid_salam_remedy_inputs" };
  }

  let revisedDeadlineIso: string | null = null;
  let effectiveChoice: SalamBuyerChoice = input.buyerChoice;

  if (input.buyerChoice === "mutually_agreed_revised_deadline") {
    if (
      input.buyerExplicitConsent !== true ||
      !input.revisedDeadlineIso ||
      !isValidIso(input.revisedDeadlineIso)
    ) {
      return { outcome: "invalid", reason: "revised_deadline_requires_explicit_consent" };
    }
    revisedDeadlineIso = input.revisedDeadlineIso;
  } else if (input.buyerChoice === "silence_no_response") {
    // Silence never infers acceptance or waives remedies.
    effectiveChoice = "silence_no_response";
  }

  const rescissionEligible =
    input.trigger !== "supplier_price_increase" &&
    (effectiveChoice === "rescind_and_repay" || effectiveChoice === "silence_no_response");

  return {
    outcome: "ok",
    trigger: input.trigger,
    agreedPriceMinor: input.agreedPriceMinor,
    agreedPriceRetained: true,
    repricingAllowed: false,
    originalDeadlineIso: input.originalDeadlineIso,
    revisedDeadlineIso,
    effectiveChoice,
    acceptanceInferred: false,
    trackingEstimateOverridesDeadline: false,
    buyerRemedyPreserved: true,
    rightsPreservedOnFurtherFailure: true,
    noForcedWaiver: true,
    noAutomaticForfeiture: true,
    rescissionEligible,
  };
}

export interface ComputeSalamRescissionForCaseOptions {
  scope?: SalamRescissionScope;
  rescissionStatus?: SalamRescissionStatus;
  verifiedAllocatedCapitalMinor?: number;
  allocationEvidenceRef?: string | null;
  disallowedSellerCosts?: DisallowedSellerDeductions;
  hasPendingSellerResale?: boolean;
  hasUnrelatedDispute?: boolean;
}

export type ComputeSalamRescissionForCaseResult =
  | { outcome: "ok"; caseId: string; entitlement: SalamRescissionEntitlement }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string };

/**
 * Loads an existing D1 return case and computes its Salam rescission entitlement
 * for downstream refund execution (Step 12.4).
 */
export async function computeSalamRescissionForCase(
  db: D1Database,
  caseId: string,
  options: ComputeSalamRescissionForCaseOptions = {},
): Promise<ComputeSalamRescissionForCaseResult> {
  const row = await db
    .prepare("SELECT * FROM return_cases WHERE id = ?")
    .bind(caseId)
    .first<ReturnCaseRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.contract_kind !== "salam") {
    return { outcome: "blocked", reason: "case_is_not_salam" };
  }

  const input: ComputeSalamRescissionInput = {
    scope: options.scope ?? "full",
    rescissionStatus: options.rescissionStatus ?? "approved",
    originalCapitalMinor: row.eligible_amount_minor,
    priorRefundsMinor: row.refunded_minor,
    currency: row.currency,
    ...(options.verifiedAllocatedCapitalMinor !== undefined
      ? { verifiedAllocatedCapitalMinor: options.verifiedAllocatedCapitalMinor }
      : {}),
    ...(options.allocationEvidenceRef !== undefined
      ? { allocationEvidenceRef: options.allocationEvidenceRef }
      : {}),
    ...(options.disallowedSellerCosts !== undefined
      ? { disallowedSellerCosts: options.disallowedSellerCosts }
      : {}),
    ...(options.hasPendingSellerResale !== undefined
      ? { hasPendingSellerResale: options.hasPendingSellerResale }
      : {}),
    ...(options.hasUnrelatedDispute !== undefined
      ? { hasUnrelatedDispute: options.hasUnrelatedDispute }
      : {}),
  };
  const computed = computeSalamRescission(input);

  if (computed.outcome !== "ok") return computed;
  return { outcome: "ok", caseId: row.id, entitlement: computed.entitlement };
}

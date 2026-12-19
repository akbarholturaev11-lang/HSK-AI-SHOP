// Step 12.5. Separate voluntary buyout (Route B) eligibility, margin ceiling,
// exact owner offer with self-dealing disclosure, independent principal consent,
// and separate manual settlement recording (PLAN L669-685, L759; S01.04, S09.04a).

export interface ComputeBuyoutCeilingInput {
  /** Supported expected resale revenue R > 0 (minor units). */
  supportedRevenueMinor: number;
  /** Supported resale & handling costs C >= 0 excluding buyout price P (minor units). */
  supportedCostsMinor: number;
  /** Shared target contribution margin in basis points (e.g., 3000 = 30%). */
  targetMarginBps: number;
  /** Shared minimum contribution margin in basis points (e.g., 2000 = 20%). */
  minimumMarginBps: number;
}

export interface BuyoutCeiling {
  supportedRevenueMinor: number;
  supportedCostsMinor: number;
  targetMarginBps: number;
  minimumMarginBps: number;
  /** P_target = floor(R * (1 - target) - C). */
  targetPriceMinor: number;
  /** P_max = floor(R * (1 - minimum) - C), rounded down. */
  ceilingPriceMinor: number;
}

export type ComputeBuyoutCeilingResult =
  | { outcome: "ok"; ceiling: BuyoutCeiling }
  | { outcome: "ineligible"; reason: string };

/**
 * Computes voluntary buyout target and maximum ceiling using shared margin settings:
 * - contribution margin = (R - P - C) / R
 * - P_target = floor(R * (1 - target) - C)
 * - P_max = floor(R * (1 - minimum) - C)
 * Example: R=100, C=20, target=30%, minimum=20% => target 50, ceiling 60.
 * Unknown/invalid inputs or nonpositive ceiling yield no eligible proposal.
 */
export function computeBuyoutCeiling(
  input: ComputeBuyoutCeilingInput,
): ComputeBuyoutCeilingResult {
  const { supportedRevenueMinor: R, supportedCostsMinor: C, targetMarginBps, minimumMarginBps } =
    input;
  if (
    !Number.isSafeInteger(R) ||
    R <= 0 ||
    !Number.isSafeInteger(C) ||
    C < 0 ||
    !Number.isSafeInteger(targetMarginBps) ||
    !Number.isSafeInteger(minimumMarginBps) ||
    minimumMarginBps < 0 ||
    targetMarginBps < minimumMarginBps ||
    targetMarginBps >= 10000
  ) {
    return { outcome: "ineligible", reason: "invalid_or_unknown_buyout_economics" };
  }

  const targetPriceMinor = Math.floor((R * (10000 - targetMarginBps)) / 10000) - C;
  const ceilingPriceMinor = Math.floor((R * (10000 - minimumMarginBps)) / 10000) - C;

  if (ceilingPriceMinor <= 0) {
    return { outcome: "ineligible", reason: "nonpositive_buyout_ceiling" };
  }

  return {
    outcome: "ok",
    ceiling: {
      supportedRevenueMinor: R,
      supportedCostsMinor: C,
      targetMarginBps,
      minimumMarginBps,
      targetPriceMinor: Math.max(0, targetPriceMinor),
      ceilingPriceMinor,
    },
  };
}

export interface EvaluateVoluntaryBuyoutInput {
  caseId: string;
  currency?: string;
  goodsLawfulAndEligible: boolean;
  principalTitleAndQabdVerified: boolean;
  transferable: boolean;
  conditionVerified: boolean;
  approvedResaleRoute: boolean;
  laklakEligible: boolean;
  credibleDemandVerified: boolean;
  expensesSupported: boolean;
  /** Verified available discretionary budget/reserve capacity A = max(0, B - R - C). */
  availableCapacityMinor: number;
  economics: ComputeBuyoutCeilingInput;
}

export interface VoluntaryBuyoutEvaluation {
  outcome: "eligible";
  caseId: string;
  currency: string;
  ceiling: BuyoutCeiling;
  effectiveCeilingMinor: number;
  availableCapacityMinor: number;
  guaranteedBuyout: false;
  eligibleForShopInventoryYet: false;
  customerRetainsTitleUntilCompleted: true;
  customerOwnedResaleServiceOffered: false;
}

export interface VoluntaryBuyoutIneligible {
  outcome: "ineligible";
  caseId: string;
  reasons: string[];
  buyoutAllowed: false;
  eligibleForShopInventory: false;
  customerRetainsTitle: true;
  forcedDisposalAllowed: false;
  customerOwnedResaleServiceOffered: false;
  guaranteedBuyout: false;
}

export type EvaluateVoluntaryBuyoutResult =
  | VoluntaryBuyoutEvaluation
  | VoluntaryBuyoutIneligible;

/**
 * Evaluates separate voluntary buyout (Route B) eligibility strictly after:
 * lawful goods, verified principal title/qabd & transferability, condition,
 * approved resale route & LakLak eligibility, credible demand, supported expenses,
 * shared margin ceiling, and available budget/reserve capacity.
 */
export function evaluateVoluntaryBuyout(
  input: EvaluateVoluntaryBuyoutInput,
): EvaluateVoluntaryBuyoutResult {
  const reasons: string[] = [];
  if (!input.goodsLawfulAndEligible) reasons.push("goods_not_lawful_or_eligible");
  if (!input.principalTitleAndQabdVerified) reasons.push("missing_verified_title_or_qabd");
  if (!input.transferable) reasons.push("goods_not_transferable");
  if (!input.conditionVerified) reasons.push("condition_not_verified");
  if (!input.approvedResaleRoute) reasons.push("no_approved_resale_route");
  if (!input.laklakEligible) reasons.push("not_laklak_eligible");
  if (!input.credibleDemandVerified) reasons.push("demand_not_verified");
  if (!input.expensesSupported) reasons.push("expenses_not_supported");
  if (!Number.isSafeInteger(input.availableCapacityMinor) || input.availableCapacityMinor <= 0) {
    reasons.push("insufficient_budget_capacity");
  }

  const ceilingRes = computeBuyoutCeiling(input.economics);
  if (ceilingRes.outcome !== "ok") {
    reasons.push(ceilingRes.reason);
  }

  if (reasons.length > 0 || ceilingRes.outcome !== "ok") {
    return {
      outcome: "ineligible",
      caseId: input.caseId,
      reasons,
      buyoutAllowed: false,
      eligibleForShopInventory: false,
      customerRetainsTitle: true,
      forcedDisposalAllowed: false,
      customerOwnedResaleServiceOffered: false,
      guaranteedBuyout: false,
    };
  }

  const effectiveCeilingMinor = Math.min(
    ceilingRes.ceiling.ceilingPriceMinor,
    input.availableCapacityMinor,
  );
  if (effectiveCeilingMinor <= 0) {
    return {
      outcome: "ineligible",
      caseId: input.caseId,
      reasons: ["insufficient_budget_capacity"],
      buyoutAllowed: false,
      eligibleForShopInventory: false,
      customerRetainsTitle: true,
      forcedDisposalAllowed: false,
      customerOwnedResaleServiceOffered: false,
      guaranteedBuyout: false,
    };
  }

  return {
    outcome: "eligible",
    caseId: input.caseId,
    currency: input.currency?.trim() || "TJS",
    ceiling: ceilingRes.ceiling,
    effectiveCeilingMinor,
    availableCapacityMinor: input.availableCapacityMinor,
    guaranteedBuyout: false,
    eligibleForShopInventoryYet: false,
    customerRetainsTitleUntilCompleted: true,
    customerOwnedResaleServiceOffered: false,
  };
}

export interface CreateBuyoutOfferInput {
  evaluation: VoluntaryBuyoutEvaluation;
  ownerRef: string;
  offeredPriceMinor: number;
  selfDealingDisclosureText: string;
  offeredAt: string;
}

export interface BuyoutOffer {
  caseId: string;
  currency: string;
  ownerRef: string;
  offeredPriceMinor: number;
  targetPriceMinor: number;
  effectiveCeilingMinor: number;
  selfDealingDisclosureText: string;
  offeredAt: string;
  status: "offered_awaiting_principal_consent";
  eligibleForShopInventory: false;
}

export type CreateBuyoutOfferResult =
  | { outcome: "ok"; offer: BuyoutOffer }
  | { outcome: "invalid"; reason: string };

/** Preserves the owner's exact buyout offer and mandatory self-dealing disclosure. */
export function createBuyoutOffer(input: CreateBuyoutOfferInput): CreateBuyoutOfferResult {
  if (
    !Number.isSafeInteger(input.offeredPriceMinor) ||
    input.offeredPriceMinor <= 0 ||
    input.offeredPriceMinor > input.evaluation.effectiveCeilingMinor
  ) {
    return { outcome: "invalid", reason: "offer_exceeds_buyout_ceiling_or_capacity" };
  }
  if (input.selfDealingDisclosureText.trim().length < 10) {
    return { outcome: "invalid", reason: "self_dealing_disclosure_required" };
  }
  if (Number.isNaN(Date.parse(input.offeredAt))) {
    return { outcome: "invalid", reason: "invalid_offered_at" };
  }

  return {
    outcome: "ok",
    offer: {
      caseId: input.evaluation.caseId,
      currency: input.evaluation.currency,
      ownerRef: input.ownerRef,
      offeredPriceMinor: input.offeredPriceMinor,
      targetPriceMinor: input.evaluation.ceiling.targetPriceMinor,
      effectiveCeilingMinor: input.evaluation.effectiveCeilingMinor,
      selfDealingDisclosureText: input.selfDealingDisclosureText.trim(),
      offeredAt: input.offeredAt,
      status: "offered_awaiting_principal_consent",
      eligibleForShopInventory: false,
    },
  };
}

export interface PrincipalBuyoutConsentInput {
  offer: BuyoutOffer;
  principalRef: string;
  accepted: boolean;
  acceptedPriceMinor?: number;
  selfDealingDisclosureAcknowledged: boolean;
  decidedAt: string;
}

export interface BuyoutAgreementResult {
  outcome: "accepted" | "declined";
  caseId: string;
  agreedPriceMinor: number | null;
  currency: string;
  buyoutConcluded: boolean;
  customerRetainsTitle: boolean;
  forcedDisposalAllowed: false;
  customerOwnedResaleServiceOffered: false;
  eligibleForShopInventory: false;
  payableStatus: "open_unpaid" | "none";
}

/**
 * Records separate independent principal consent to the owner's exact buyout offer.
 * - No consent / decline => no buyout, no forced disposal, customer keeps title, no inventory.
 * - Consent => creates separate open payable; still NOT paid and NOT Shop inventory yet.
 */
export function recordPrincipalBuyoutConsent(
  input: PrincipalBuyoutConsentInput,
): BuyoutAgreementResult | { outcome: "invalid"; reason: string } {
  if (Number.isNaN(Date.parse(input.decidedAt))) {
    return { outcome: "invalid", reason: "invalid_decided_at" };
  }

  if (!input.accepted) {
    return {
      outcome: "declined",
      caseId: input.offer.caseId,
      agreedPriceMinor: null,
      currency: input.offer.currency,
      buyoutConcluded: false,
      customerRetainsTitle: true,
      forcedDisposalAllowed: false,
      customerOwnedResaleServiceOffered: false,
      eligibleForShopInventory: false,
      payableStatus: "none",
    };
  }

  if (
    !input.selfDealingDisclosureAcknowledged ||
    input.acceptedPriceMinor !== input.offer.offeredPriceMinor
  ) {
    return { outcome: "invalid", reason: "exact_offer_and_disclosure_consent_required" };
  }

  return {
    outcome: "accepted",
    caseId: input.offer.caseId,
    agreedPriceMinor: input.offer.offeredPriceMinor,
    currency: input.offer.currency,
    buyoutConcluded: true,
    customerRetainsTitle: false,
    forcedDisposalAllowed: false,
    customerOwnedResaleServiceOffered: false,
    eligibleForShopInventory: false,
    payableStatus: "open_unpaid",
  };
}

export interface BuyoutTransferFact {
  transferEvidenceRef: string;
  amountMinor: number;
  occurredAt: string;
}

export interface ReconcileBuyoutSettlementInput {
  agreedPriceMinor: number;
  /** Distinct actual external bank transfers verified by owner. */
  actualTransfers: BuyoutTransferFact[];
  possessionAndInspectionVerified: boolean;
}

export interface BuyoutSettlementSummary {
  outcome: "ok";
  agreedPriceMinor: number;
  totalSettledMinor: number;
  outstandingPayableMinor: number;
  excessToReconcileInFinanceMinor: number;
  distinctTransfersRecorded: number;
  duplicateTransfersIgnored: number;
  paid: boolean;
  eligibleForShopInventory: boolean;
  automaticPayoutUsed: false;
}

/**
 * Reconciles separate owner-verified external buyout transfers through existing Finance:
 * - Each distinct transferEvidenceRef is recorded once.
 * - Unconfirmed payable remains open (`paid: false`).
 * - Two distinct actual transfers exceeding agreedPriceMinor are both recorded and
 *   excess is surfaced for reconciliation in existing Finance.
 * - Eligible for Shop inventory ONLY after full settlement AND verified possession/inspection.
 */
export function reconcileBuyoutSettlement(
  input: ReconcileBuyoutSettlementInput,
): BuyoutSettlementSummary | { outcome: "invalid"; reason: string } {
  if (!Number.isSafeInteger(input.agreedPriceMinor) || input.agreedPriceMinor <= 0) {
    return { outcome: "invalid", reason: "invalid_agreed_buyout_price" };
  }

  const seen = new Set<string>();
  let totalSettledMinor = 0;
  let distinctTransfersRecorded = 0;
  let duplicateTransfersIgnored = 0;

  for (const tx of input.actualTransfers) {
    const ref = tx.transferEvidenceRef.trim();
    if (
      ref.length < 3 ||
      !Number.isSafeInteger(tx.amountMinor) ||
      tx.amountMinor <= 0 ||
      Number.isNaN(Date.parse(tx.occurredAt))
    ) {
      return { outcome: "invalid", reason: "invalid_buyout_transfer_fact" };
    }
    if (seen.has(ref)) {
      duplicateTransfersIgnored += 1;
      continue;
    }
    seen.add(ref);
    distinctTransfersRecorded += 1;
    totalSettledMinor += tx.amountMinor;
  }

  const outstandingPayableMinor = Math.max(0, input.agreedPriceMinor - totalSettledMinor);
  const excessToReconcileInFinanceMinor = Math.max(0, totalSettledMinor - input.agreedPriceMinor);
  const paid = totalSettledMinor >= input.agreedPriceMinor;

  return {
    outcome: "ok",
    agreedPriceMinor: input.agreedPriceMinor,
    totalSettledMinor,
    outstandingPayableMinor,
    excessToReconcileInFinanceMinor,
    distinctTransfersRecorded,
    duplicateTransfersIgnored,
    paid,
    eligibleForShopInventory: paid && input.possessionAndInspectionVerified,
    automaticPayoutUsed: false,
  };
}

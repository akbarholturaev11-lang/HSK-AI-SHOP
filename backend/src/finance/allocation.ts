// Step 14.1. Evidenced cost allocation in minor units by approved billing basis,
// preserving direction and lot identity, deterministic remainder handling,
// A06.4 unallocated exceptions, and Shop-owned lot contribution (S08.04a, S08.04f).

export type FinanceDirection = "laklak" | "china_catalog" | "custom_agency";

export type ApprovedBillingBasis =
  | "actual_weight"
  | "volumetric_weight"
  | "unit_count"
  | "value_share"
  | "direct_item"
  | "general_expense";

export interface AllocationTargetInput {
  targetId: string;
  direction: FinanceDirection;
  lotId?: string | null;
  sku?: string | null;
  orderRef?: string | null;
  /** Positive basis weight (e.g., unit count, grams, value minor). Null/<=0 => unknown basis. */
  basisWeight: number | null;
  isPrincipalExpense?: boolean;
}

export interface AllocateEvidencedCostInput {
  costId: string;
  /** Missing or empty invoice evidence keeps cost unknown for A06.4 (never replaced with 0). */
  invoiceEvidenceRef: string | null | undefined;
  totalAmountMinor: number | null | undefined;
  currency?: string;
  billingBasis: ApprovedBillingBasis;
  /** Must be true when actual carrier/supplier tariff permits this billing basis. */
  basisApprovedByTariff: boolean;
  targets: AllocationTargetInput[];
}

export interface AllocatedCostLine {
  targetId: string;
  direction: FinanceDirection;
  lotId: string | null;
  sku: string | null;
  orderRef: string | null;
  basisWeight: number;
  allocatedMinor: number;
  isPrincipalExpense: boolean;
}

export interface UnallocatedCostException {
  forScreen: "A06.4";
  costId: string;
  reason: string;
  amountMinor: number | null;
  currency: string;
  billingBasis: ApprovedBillingBasis;
  forcedOverheadApplied: false;
  convertedToCustomerDebt: false;
}

export type AllocateEvidencedCostResult =
  | {
      status: "allocated";
      costId: string;
      invoiceEvidenceRef: string;
      billingBasis: ApprovedBillingBasis;
      currency: string;
      totalAmountMinor: number;
      allocatedSumMinor: number;
      lines: AllocatedCostLine[];
    }
  | {
      status: "unknown" | "unallocated_exception";
      exception: UnallocatedCostException;
    };

/**
 * Allocates an evidenced cost in integer minor units across targets using an
 * approved billing basis with deterministic largest-remainder rounding
 * (ties broken by lexicographically smallest `targetId`).
 * - Allocations always sum EXACTLY to `totalAmountMinor`.
 * - Missing invoice evidence or missing/unapproved basis stays unknown/unallocated for A06.4.
 */
export function allocateEvidencedCost(
  input: AllocateEvidencedCostInput,
): AllocateEvidencedCostResult {
  const currency = input.currency?.trim() || "TJS";
  const evidence = input.invoiceEvidenceRef?.trim() ?? "";

  if (evidence.length < 3 || input.totalAmountMinor === null || input.totalAmountMinor === undefined) {
    return {
      status: "unknown",
      exception: {
        forScreen: "A06.4",
        costId: input.costId,
        reason: "missing_invoice_evidence",
        amountMinor:
          typeof input.totalAmountMinor === "number" && Number.isSafeInteger(input.totalAmountMinor)
            ? input.totalAmountMinor
            : null,
        currency,
        billingBasis: input.billingBasis,
        forcedOverheadApplied: false,
        convertedToCustomerDebt: false,
      },
    };
  }

  if (!Number.isSafeInteger(input.totalAmountMinor) || input.totalAmountMinor < 0) {
    return {
      status: "unallocated_exception",
      exception: {
        forScreen: "A06.4",
        costId: input.costId,
        reason: "invalid_cost_amount",
        amountMinor: null,
        currency,
        billingBasis: input.billingBasis,
        forcedOverheadApplied: false,
        convertedToCustomerDebt: false,
      },
    };
  }

  if (!input.basisApprovedByTariff || input.targets.length === 0) {
    return {
      status: "unallocated_exception",
      exception: {
        forScreen: "A06.4",
        costId: input.costId,
        reason: !input.basisApprovedByTariff
          ? "billing_basis_not_approved_by_tariff"
          : "no_allocation_targets",
        amountMinor: input.totalAmountMinor,
        currency,
        billingBasis: input.billingBasis,
        forcedOverheadApplied: false,
        convertedToCustomerDebt: false,
      },
    };
  }

  let totalWeight = 0;
  for (const t of input.targets) {
    if (
      t.basisWeight === null ||
      !Number.isSafeInteger(t.basisWeight) ||
      t.basisWeight <= 0
    ) {
      return {
        status: "unallocated_exception",
        exception: {
          forScreen: "A06.4",
          costId: input.costId,
          reason: "missing_or_invalid_target_basis_weight",
          amountMinor: input.totalAmountMinor,
          currency,
          billingBasis: input.billingBasis,
          forcedOverheadApplied: false,
          convertedToCustomerDebt: false,
        },
      };
    }
    totalWeight += t.basisWeight;
  }

  const total = input.totalAmountMinor;
  const rows = input.targets.map((t, index) => {
    const w = t.basisWeight as number;
    const product = total * w;
    const floorShare = Math.floor(product / totalWeight);
    const remainderNum = product % totalWeight;
    return { t, index, w, floorShare, remainderNum };
  });

  const floorSum = rows.reduce((acc, r) => acc + r.floorShare, 0);
  const remainderToDistribute = total - floorSum;

  // Deterministic largest-remainder sort: higher fractional remainder first, then smallest targetId
  const ranked = [...rows].sort((a, b) => {
    if (b.remainderNum !== a.remainderNum) return b.remainderNum - a.remainderNum;
    return a.t.targetId.localeCompare(b.t.targetId);
  });

  const bonusByIndex = new Map<number, number>();
  for (let i = 0; i < remainderToDistribute; i++) {
    const pick = ranked[i];
    if (pick) bonusByIndex.set(pick.index, 1);
  }

  const lines: AllocatedCostLine[] = rows.map((r) => ({
    targetId: r.t.targetId,
    direction: r.t.direction,
    lotId: r.t.lotId ?? null,
    sku: r.t.sku ?? null,
    orderRef: r.t.orderRef ?? null,
    basisWeight: r.w,
    allocatedMinor: r.floorShare + (bonusByIndex.get(r.index) ?? 0),
    isPrincipalExpense: r.t.isPrincipalExpense === true,
  }));

  const allocatedSumMinor = lines.reduce((acc, l) => acc + l.allocatedMinor, 0);

  return {
    status: "allocated",
    costId: input.costId,
    invoiceEvidenceRef: evidence,
    billingBasis: input.billingBasis,
    currency,
    totalAmountMinor: total,
    allocatedSumMinor,
    lines,
  };
}

export interface LotRecoveryEvidence {
  evidenceRef: string;
  amountMinor: number;
}

export interface ComputeLotContributionInput {
  lotId: string;
  direction: FinanceDirection;
  /** Actual proceeds S (minor units). */
  proceedsMinor: number;
  /** Actual selling costs F (minor units). */
  sellingCostsMinor: number;
  /** Verified Shop acquisition cost G (minor units; excludes original Custom principal expense). */
  acquisitionCostMinor: number;
  /** Rightful verified recoveries R belonging to Shop (deduplicated by evidenceRef). */
  recoveries?: LotRecoveryEvidence[];
}

export interface LotContributionResult {
  lotId: string;
  direction: FinanceDirection;
  proceedsMinor: number;
  sellingCostsMinor: number;
  acquisitionCostMinor: number;
  verifiedRecoveryMinor: number;
  duplicateRecoveriesIgnored: number;
  /** contribution = S - F - G + R (truthfully negative if margin is negative). */
  contributionMinor: number;
  isNegativeMargin: boolean;
  originalCustomExpenseExcluded: true;
}

/**
 * Computes Shop-owned lot contribution: S - F - G + R.
 * Example (S08.04a): G=90, S=120, F=12, R=0 => 18; with verified Shop recovery R=20 => 38.
 */
export function computeLotContribution(
  input: ComputeLotContributionInput,
): LotContributionResult {
  const seen = new Set<string>();
  let verifiedRecoveryMinor = 0;
  let duplicateRecoveriesIgnored = 0;

  for (const r of input.recoveries ?? []) {
    const ref = r.evidenceRef.trim();
    if (ref.length < 2 || !Number.isSafeInteger(r.amountMinor) || r.amountMinor <= 0) continue;
    if (seen.has(ref)) {
      duplicateRecoveriesIgnored += 1;
      continue;
    }
    seen.add(ref);
    verifiedRecoveryMinor += r.amountMinor;
  }

  const contributionMinor =
    input.proceedsMinor -
    input.sellingCostsMinor -
    input.acquisitionCostMinor +
    verifiedRecoveryMinor;

  return {
    lotId: input.lotId,
    direction: input.direction,
    proceedsMinor: input.proceedsMinor,
    sellingCostsMinor: input.sellingCostsMinor,
    acquisitionCostMinor: input.acquisitionCostMinor,
    verifiedRecoveryMinor,
    duplicateRecoveriesIgnored,
    contributionMinor,
    isNegativeMargin: contributionMinor < 0,
    originalCustomExpenseExcluded: true,
  };
}

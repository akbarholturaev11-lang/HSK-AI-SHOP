// Step 13.4. Replenishment suggestion engine from verified net sales, in-stock days,
// ETA/lead time, MOQ, existing reservations, and owner capacity (PLAN L501-512, L755;
// S09.05a, S09.05b). Pure advisory — never triggers automatic buying.

export const DEFAULT_LEAD_DAYS = 30;
export const DEFAULT_SAFETY_DAYS = 7;
export const DEFAULT_REVIEW_DAYS = 7;

export interface SuggestReplenishmentInput {
  sku: string;
  /** Verified net units sold during the observed in-stock window (returns subtracted). */
  verifiedNetUnits: number | null;
  /** Observed days the SKU was actually in stock (0 or null => unknown demand). */
  inStockDays: number | null;
  /** Verified Shop-owned sellable units (principal-owned goods excluded). */
  sellableQty: number | null;
  /** Confirmed inbound Shop-owned units. */
  confirmedInboundQty: number | null;
  /** Existing reservations NOT already deducted from sellableQty (default 0). */
  undeductedReservationsQty?: number;
  /** Verified ETA / lead time in days (default L=30). */
  leadDays?: number;
  /** Safety stock cover in days (default S=7). */
  safetyDays?: number;
  /** Review / reorder cycle in days (default R=7). */
  reviewDays?: number;
  /** Optional supplier MOQ in units. */
  moqUnits?: number;
  /** Optional unit landed cost (minor units) for capacity bounding. */
  unitLandedCostMinor?: number;
  /** Optional verified owner discretionary capacity A = max(0, B - R - C) (minor units). */
  availableCapacityMinor?: number;
  /** Optional margin policy check (default true when already verified). */
  meetsMarginPolicy?: boolean;
  /** Optional first-shipment / initial kit flag (always optional, never mandatory). */
  isInitialKit?: boolean;
}

export interface ReplenishmentSuggestion {
  status: "ok";
  sku: string;
  dailyDemand: number;
  leadDays: number;
  safetyDays: number;
  reviewDays: number;
  ropUnits: number;
  targetUnits: number;
  positionUnits: number;
  /** Raw suggestion Q = max(0, target - position) before MOQ / capacity / margin constraints. */
  rawSuggestionQty: number;
  /** Final bounded suggestion after MOQ, owner capacity, and margin constraints. */
  boundedSuggestionQty: number;
  belowRop: boolean;
  constraintNotes: string[];
  principalGoodsExcluded: true;
  initialKitOptional: true;
  autoBuyTriggered: false;
}

export interface ReplenishmentUnknown {
  status: "unknown";
  sku: string;
  reason: string;
  rawSuggestionQty: null;
  boundedSuggestionQty: null;
  principalGoodsExcluded: true;
  initialKitOptional: true;
  autoBuyTriggered: false;
}

export type SuggestReplenishmentResult = ReplenishmentSuggestion | ReplenishmentUnknown;

function isNonNegInt(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

/**
 * Computes replenishment ROP, target stock, and bounded order suggestion:
 * - d = verifiedNetUnits / inStockDays
 * - ROP = ceil(d * (L + S)), target = ceil(d * (L + S + R))
 * - position = sellable + confirmedInbound - undeductedReservations
 * - rawSuggestionQty = max(0, target - position)
 * Example: 10 net units / 10 in-stock days, 15 sellable, 5 inbound => ROP 37, target 44, raw 24.
 * Zero observed in-stock days or missing inputs yield `status: "unknown"`. Never auto-buys.
 */
export function suggestReplenishment(
  input: SuggestReplenishmentInput,
): SuggestReplenishmentResult {
  const sku = input.sku.trim();
  const baseGuards = {
    sku,
    principalGoodsExcluded: true as const,
    initialKitOptional: true as const,
    autoBuyTriggered: false as const,
  };

  if (
    !isNonNegInt(input.inStockDays) ||
    input.inStockDays === 0 ||
    !isNonNegInt(input.verifiedNetUnits) ||
    !isNonNegInt(input.sellableQty) ||
    !isNonNegInt(input.confirmedInboundQty)
  ) {
    return {
      status: "unknown",
      reason:
        input.inStockDays === 0 || input.inStockDays === null
          ? "zero_or_unknown_in_stock_days"
          : "unknown_sales_or_inventory_inputs",
      rawSuggestionQty: null,
      boundedSuggestionQty: null,
      ...baseGuards,
    };
  }

  const undeductedRes = input.undeductedReservationsQty ?? 0;
  const leadDays = input.leadDays ?? DEFAULT_LEAD_DAYS;
  const safetyDays = input.safetyDays ?? DEFAULT_SAFETY_DAYS;
  const reviewDays = input.reviewDays ?? DEFAULT_REVIEW_DAYS;

  if (
    !isNonNegInt(undeductedRes) ||
    !isNonNegInt(leadDays) ||
    !isNonNegInt(safetyDays) ||
    !isNonNegInt(reviewDays)
  ) {
    return {
      status: "unknown",
      reason: "invalid_horizon_or_reservation_inputs",
      rawSuggestionQty: null,
      boundedSuggestionQty: null,
      ...baseGuards,
    };
  }

  const dailyDemand = input.verifiedNetUnits / input.inStockDays;
  const ropUnits = Math.ceil(dailyDemand * (leadDays + safetyDays));
  const targetUnits = Math.ceil(dailyDemand * (leadDays + safetyDays + reviewDays));
  const positionUnits = input.sellableQty + input.confirmedInboundQty - undeductedRes;
  const rawSuggestionQty = Math.max(0, targetUnits - positionUnits);

  const constraintNotes: string[] = [];
  let bounded = rawSuggestionQty;

  if (input.isInitialKit === true) {
    constraintNotes.push("initial_kit_optional");
  }

  if (input.meetsMarginPolicy === false && bounded > 0) {
    bounded = 0;
    constraintNotes.push("blocked_margin_below_floor");
  }

  if (bounded > 0 && isNonNegInt(input.moqUnits) && input.moqUnits > 0 && bounded < input.moqUnits) {
    bounded = input.moqUnits;
    constraintNotes.push("raised_to_moq");
  }

  if (
    bounded > 0 &&
    isNonNegInt(input.unitLandedCostMinor) &&
    input.unitLandedCostMinor > 0 &&
    isNonNegInt(input.availableCapacityMinor)
  ) {
    const maxAffordable = Math.floor(input.availableCapacityMinor / input.unitLandedCostMinor);
    if (maxAffordable < bounded) {
      bounded = maxAffordable;
      constraintNotes.push("capped_by_owner_capacity");
      if (isNonNegInt(input.moqUnits) && input.moqUnits > 0 && bounded < input.moqUnits) {
        bounded = 0;
        constraintNotes.push("below_moq_after_capacity_cap");
      }
    }
  }

  return {
    status: "ok",
    dailyDemand,
    leadDays,
    safetyDays,
    reviewDays,
    ropUnits,
    targetUnits,
    positionUnits,
    rawSuggestionQty,
    boundedSuggestionQty: bounded,
    belowRop: positionUnits <= ropUnits,
    constraintNotes,
    ...baseGuards,
  };
}

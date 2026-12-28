// Step 10.4. Shared pre-contract margin guard, verified FX, route/tariff
// costing, Salam fixed delivered total, separated Custom agency components,
// and post-formation exposure reconciliation (PLAN S01.04, S09.02b;
// migration 0043_fx_and_quotes.sql).
//
// Invariants:
// - Prospective pricing uses ONLY verified, unexpired, normally payable
//   non-discounted exact-SKU/quantity cost (never temporary coupon prices,
//   listing minimums, or unverified references), timestamped verified FX,
//   verified route tariff, packaging, fees, and explicit rounding.
// - Missing/inactive locality, missing route tariff, missing/expired FX,
//   missing parcel dimensions, below-floor margin (margin = contribution /
//   revenue < min_margin_bps), or insufficient owner capacity blocks a fixed
//   Salam offer (fail closed).
// - Salam returns ONE fixed delivered total in TJS including all mandatory
//   freight to the agreed pickup warehouse; optional last-mile delivery
//   remains carrier-direct and is excluded from the fixed delivered total.
// - Custom returns separated authorized components (purchase principal,
//   optional entrusted freight deposit or carrier-direct note, explicit
//   agency fee earned at verified purchase milestone) with zero hidden spread
//   and no Shop advance; unused customer principal is returned.
// - Once a Salam order is concluded, its fixed delivered total is immutable.
//   Post-formation FX, supplier, or mandatory freight rises change seller
//   exposure only — NEVER reprice, NEVER auto-cancel, NEVER issue revised debt.

import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import {
  projectEligibleRoutes,
  type EligibleRoute,
  type ServiceMode,
  type TariffCurrency,
} from "../carriers";
import {
  computeAvailableCapacity,
  evaluateExposureCapacity,
  getCurrentFinanceSettings,
  type CapacitySnapshot,
} from "../finance/capacity";
import { runCreate, storedResult } from "../operations";
import { selectVerifiedSourceCost } from "./source";

export type QuoteCurrency = TariffCurrency; // "TJS" | "CNY" | "USD"
export type FxBaseCurrency = "CNY" | "USD";

const FX_SCALE = 1_000_000n;
const DEFAULT_ROUNDING_STEP_MINOR = 100; // 1.00 TJS
const CURRENCIES = new Set<string>(["TJS", "CNY", "USD"]);
const FX_BASES = new Set<string>(["CNY", "USD"]);

export interface VerifiedFxRate {
  id: string;
  base_currency: QuoteCurrency;
  quote_currency: "TJS";
  /** Fixed-point integer: 1_000_000 = 1.000000 TJS per 1 base currency unit. */
  rate_micros: number;
  source_name: string;
  evidence_ref: string;
  observed_at: string;
  expires_at: string;
}

export interface RecordFxRateInput {
  requestId: string;
  baseCurrency: FxBaseCurrency;
  rateMicros: number;
  sourceName: string;
  evidenceRef: string;
  observedAt: string;
  expiresAt: string;
}

export type FxOpResult =
  | { outcome: "ok"; id: string; replayed: boolean }
  | { outcome: "denied"; reason: "owner_only" }
  | { outcome: "invalid_request"; message: string }
  | { outcome: "conflict"; message: string };

export interface ParcelDimensions {
  weightKg?: number;
  volumeM3?: number;
}

export interface ExplicitVerifiedSourceCost {
  sourceRef: string;
  unitCostMinor: number;
  quantity: number;
  currency: QuoteCurrency;
  priceBasis: "normal_payable" | "listing_minimum" | "discounted_only" | "reference_unverified";
  evidenceRef: string;
  observedAt: string;
  expiresAt: string;
  /** Informational only; never lowers prospective costing basis. */
  observedCouponUnitMinor?: number;
}

export interface EvaluateSalamQuoteInput {
  /** Catalog SKU id (resolved via Step 5.3 selectVerifiedSourceCost) OR explicit verified cost. */
  skuId?: string;
  quantity: number;
  explicitSourceCost?: ExplicitVerifiedSourceCost;
  localityId: string;
  serviceMode: ServiceMode;
  carrierServiceId?: string;
  parcel?: ParcelDimensions;
  packagingTjsMinor?: number;
  paymentAndPlatformFeesTjsMinor?: number;
  /** Optional proposed fixed delivered total in TJS minor; if omitted, calculated at target margin. */
  proposedDeliveredTotalTjsMinor?: number;
  /** Rounding increment in TJS minor units (default 100 = 1 TJS). */
  roundingStepMinor?: number;
  now?: Date;
}

export type QuoteBlockReason =
  | "missing_source_cost"
  | "unverified_or_discounted_source_cost"
  | "missing_route_or_tariff"
  | "missing_parcel_dimensions"
  | "missing_or_expired_fx"
  | "below_min_margin"
  | "capacity_blocked"
  | "insufficient_customer_entrusted_funds"
  | "no_shop_advance_for_custom";

export interface SalamQuoteSuccess {
  outcome: "quoted";
  mode: "salam";
  currency: "TJS";
  /** Single fixed delivered total to agreed pickup warehouse (TJS minor). */
  fixed_delivered_total_tjs_minor: number;
  breakdown: {
    source_cost_original_minor: number;
    source_cost_currency: QuoteCurrency;
    source_cost_tjs_minor: number;
    observed_coupon_price_minor: number | null;
    mandatory_freight_original_minor: number;
    mandatory_freight_currency: QuoteCurrency;
    mandatory_freight_tjs_minor: number;
    packaging_tjs_minor: number;
    fees_tjs_minor: number;
    total_cost_tjs_minor: number;
    contribution_tjs_minor: number;
    /** Exact margin = floor((contribution * 10000) / revenue). */
    margin_bps: number;
    min_margin_bps: number;
    target_margin_bps: number;
    rounding_step_minor: number;
  };
  route: EligibleRoute;
  requires_carrier_selector: boolean;
  optional_last_mile_policy: "carrier_direct_excluded_from_fixed_total";
  fx_snapshots: Partial<Record<FxBaseCurrency, VerifiedFxRate>>;
  capacity: CapacitySnapshot;
}

export interface QuoteBlocked {
  outcome: "blocked";
  reasons: QuoteBlockReason[];
  detail: string;
  computed_margin_bps?: number;
  min_margin_bps?: number;
}

export type EvaluateSalamQuoteResult =
  | SalamQuoteSuccess
  | QuoteBlocked
  | { outcome: "invalid_request"; message: string };

export type CustomFreightPaymentMode = "carrier_direct" | "entrusted_agency_funds";

export interface EvaluateCustomQuoteInput {
  skuId?: string;
  quantity: number;
  explicitSourceCost?: ExplicitVerifiedSourceCost;
  freightPaymentMode: CustomFreightPaymentMode;
  localityId?: string;
  serviceMode?: ServiceMode;
  carrierServiceId?: string;
  parcel?: ParcelDimensions;
  packagingTjsMinor?: number;
  paymentAndPlatformFeesTjsMinor?: number;
  /** Explicit agency fee in TJS minor (earned only at verified_purchase milestone). */
  agreedAgencyFeeTjsMinor: number;
  /** Customer entrusted funds already verified/pre-funded (TJS minor). */
  customerPreFundedTjsMinor: number;
  now?: Date;
}

export interface CustomQuoteSuccess {
  outcome: "quoted";
  mode: "custom";
  currency: "TJS";
  /** Separate authorized components — never bundled with hidden spread. */
  components: {
    authorized_purchase_principal_tjs_minor: number;
    source_cost_original_minor: number;
    source_cost_currency: QuoteCurrency;
    observed_coupon_price_minor: number | null;
    freight_payment_mode: CustomFreightPaymentMode;
    authorized_freight_deposit_tjs_minor: number;
    packaging_and_fees_tjs_minor: number;
    agreed_agency_fee_tjs_minor: number;
    agency_fee_milestone: "verified_purchase";
    total_entrusted_funds_required_tjs_minor: number;
  };
  funding: {
    source: "customer_agency_principal";
    shop_advance_allowed: false;
    customer_pre_funded_tjs_minor: number;
    unused_principal_policy: "return_to_customer_zero_hidden_spread";
  };
  route: EligibleRoute | null;
  fx_snapshots: Partial<Record<FxBaseCurrency, VerifiedFxRate>>;
}

export type EvaluateCustomQuoteResult =
  | CustomQuoteSuccess
  | QuoteBlocked
  | { outcome: "invalid_request"; message: string };

export interface ConcludeSalamQuoteInput {
  requestId: string;
  orderRef: string;
  skuId: string;
  quantity: number;
  quote: SalamQuoteSuccess;
  concludedAt?: string;
}

export interface ConcludedSalamQuoteRow {
  id: string;
  order_ref: string;
  sku_id: string;
  quantity: number;
  locality_id: string;
  carrier_service_id: string;
  carrier_version: number;
  fixed_delivered_total_tjs_minor: number;
  quoted_source_cost_tjs_minor: number;
  quoted_freight_tjs_minor: number;
  quoted_packaging_tjs_minor: number;
  quoted_fees_tjs_minor: number;
  quoted_total_cost_tjs_minor: number;
  quoted_margin_bps: number;
  fx_rate_id: string | null;
  fx_rate_micros: number | null;
  source_cost_currency: QuoteCurrency;
  source_cost_original_minor: number;
  concluded_at: string;
  actor_ref: string;
}

export type ConcludeSalamResult =
  | { outcome: "ok"; id: string; replayed: boolean }
  | { outcome: "denied"; reason: "owner_or_system_only" }
  | { outcome: "invalid_request"; message: string }
  | { outcome: "conflict"; message: string };

export interface ReconcileSalamExposureInput {
  orderRef: string;
  actualSourceCostOriginalMinor: number;
  actualSourceCurrency: QuoteCurrency;
  /** Actual post-formation FX rate in micros (required when actualSourceCurrency !== 'TJS'). */
  actualFxRateMicros?: number;
  actualMandatoryFreightTjsMinor: number;
  actualPackagingTjsMinor: number;
  actualFeesTjsMinor: number;
}

export interface ReconcileSalamExposureResult {
  outcome: "ok";
  order_ref: string;
  /** Always identical to the concluded fixed delivered total — NEVER repriced. */
  customer_fixed_total_tjs_minor: number;
  /** Always 0 — NEVER issue revised debt on a concluded Salam order. */
  revised_debt_tjs_minor: 0;
  repriced: false;
  auto_cancelled: false;
  quoted_total_cost_tjs_minor: number;
  actual_source_cost_tjs_minor: number;
  actual_total_cost_tjs_minor: number;
  /** Positive means cost rose (seller absorbs loss); negative means seller saved. */
  seller_exposure_delta_tjs_minor: number;
  actual_contribution_tjs_minor: number;
  actual_margin_bps: number;
  negative_margin: boolean;
}

export interface ReconcileCustomExpenseInput {
  authorizedPrincipalTjsMinor: number;
  actualAuthorizedExpenseTjsMinor: number;
  agreedAgencyFeeTjsMinor: number;
  purchaseVerified: boolean;
}

export type ReconcileCustomExpenseResult =
  | {
      outcome: "settled_within_authorization";
      authorized_principal_tjs_minor: number;
      actual_authorized_expense_tjs_minor: number;
      unused_principal_to_return_tjs_minor: number;
      hidden_spread_tjs_minor: 0;
      agency_fee_earned_tjs_minor: number;
      agency_fee_milestone: "verified_purchase";
      requires_renewed_consent_and_funding: false;
    }
  | {
      outcome: "blocked_exceeds_authorization";
      authorized_principal_tjs_minor: number;
      actual_authorized_expense_tjs_minor: number;
      shortfall_tjs_minor: number;
      shop_advance_allowed: false;
      requires_renewed_consent_and_funding: true;
    };

function isNonEmpty(s: string | undefined): s is string {
  return typeof s === "string" && s.trim().length > 0;
}

function isNonNegInt(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

function isPosInt(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

function isIsoDate(s: string | undefined): s is string {
  return typeof s === "string" && !Number.isNaN(Date.parse(s));
}

function actorRef(principal: Principal): string {
  return `${principal.kind}:${principal.ref}`;
}

/**
 * Exact ceiling conversion from foreign currency minor units to TJS minor units
 * using fixed-point rate_micros (1_000_000 = 1.000000 TJS per 1 base unit).
 */
export function convertToTjsMinor(amountMinor: number, rateMicros: number): number {
  if (!isNonNegInt(amountMinor) || !isPosInt(rateMicros)) {
    throw new Error("Invalid amountMinor or rateMicros");
  }
  if (amountMinor === 0) return 0;
  const num = BigInt(amountMinor) * BigInt(rateMicros);
  const ceilVal = (num + FX_SCALE - 1n) / FX_SCALE;
  return Number(ceilVal);
}

/**
 * Computes exact margin in basis points: floor((contribution * 10000) / revenue).
 * Matches S01.04: margin = contribution / revenue.
 */
export function computeMarginBps(revenueMinor: number, totalCostMinor: number): number {
  if (!isPosInt(revenueMinor)) throw new Error("revenueMinor must be positive");
  const contribution = revenueMinor - totalCostMinor;
  return Math.floor((contribution * 10000) / revenueMinor);
}

/**
 * Rounds an integer amount up to the nearest roundingStepMinor increment.
 */
export function roundUpMinor(amountMinor: number, stepMinor: number): number {
  if (!isNonNegInt(amountMinor) || !isPosInt(stepMinor)) {
    throw new Error("Invalid rounding arguments");
  }
  if (amountMinor === 0) return 0;
  return Math.ceil(amountMinor / stepMinor) * stepMinor;
}

/**
 * Computes mandatory freight in the carrier's tariff_currency.
 * Fails closed when the billing basis requires weight or volume that is missing.
 */
export function computeRouteFreightMinor(
  route: Pick<EligibleRoute, "billing_basis" | "tariff_rate_minor" | "min_charge_minor">,
  parcel: ParcelDimensions | undefined,
): { ok: true; amountMinor: number } | { ok: false; reason: "missing_parcel_dimensions" } {
  let rawMinor = 0;

  if (route.billing_basis === "flat_parcel") {
    rawMinor = route.tariff_rate_minor;
  } else if (route.billing_basis === "weight_kg") {
    if (parcel?.weightKg === undefined || !Number.isFinite(parcel.weightKg) || parcel.weightKg <= 0) {
      return { ok: false, reason: "missing_parcel_dimensions" };
    }
    rawMinor = Math.ceil(parcel.weightKg * route.tariff_rate_minor);
  } else if (route.billing_basis === "volume_m3") {
    if (parcel?.volumeM3 === undefined || !Number.isFinite(parcel.volumeM3) || parcel.volumeM3 <= 0) {
      return { ok: false, reason: "missing_parcel_dimensions" };
    }
    rawMinor = Math.ceil(parcel.volumeM3 * route.tariff_rate_minor);
  } else if (route.billing_basis === "max_weight_or_volume") {
    const hasW = parcel?.weightKg !== undefined && Number.isFinite(parcel.weightKg) && parcel.weightKg > 0;
    const hasV = parcel?.volumeM3 !== undefined && Number.isFinite(parcel.volumeM3) && parcel.volumeM3 > 0;
    if (!hasW && !hasV) {
      return { ok: false, reason: "missing_parcel_dimensions" };
    }
    const wCost = hasW && parcel?.weightKg !== undefined ? Math.ceil(parcel.weightKg * route.tariff_rate_minor) : 0;
    const vCost = hasV && parcel?.volumeM3 !== undefined ? Math.ceil(parcel.volumeM3 * route.tariff_rate_minor) : 0;
    rawMinor = Math.max(wCost, vCost);
  }

  return { ok: true, amountMinor: Math.max(rawMinor, route.min_charge_minor) };
}

/**
 * Records a verified, timestamped FX rate (owner-only, append-only).
 */
export async function recordVerifiedFxRate(
  db: D1Database,
  principal: Principal,
  input: RecordFxRateInput,
): Promise<FxOpResult> {
  if (principal.kind !== "owner") return { outcome: "denied", reason: "owner_only" };

  if (
    !isNonEmpty(input.requestId) ||
    !FX_BASES.has(input.baseCurrency) ||
    !isPosInt(input.rateMicros) ||
    !isNonEmpty(input.sourceName) ||
    !isNonEmpty(input.evidenceRef) ||
    !isIsoDate(input.observedAt) ||
    !isIsoDate(input.expiresAt) ||
    Date.parse(input.expiresAt) <= Date.parse(input.observedAt)
  ) {
    return { outcome: "invalid_request", message: "Invalid FX rate payload" };
  }

  const id = `fx_${crypto.randomUUID().replace(/-/g, "").slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify(input));

  const res = await runCreate(db, {
    table: "fx_rates",
    id,
    resourceType: "offer",
    credentialId: principal.credentialId,
    operation: {
      key: input.requestId,
      actor: principal.ref,
      action: "fx.record",
      payloadHash,
    },
    values: {
      base_currency: input.baseCurrency,
      quote_currency: "TJS",
      rate_micros: input.rateMicros,
      source_name: input.sourceName.trim(),
      evidence_ref: input.evidenceRef.trim(),
      observed_at: input.observedAt,
      expires_at: input.expiresAt,
      // The quote gate matches this with the owner of the picture (checkout-fx-gate.ts).
      recorded_by: principal.ref,
    },
    audit: {
      base_currency: input.baseCurrency.toLowerCase(),
      rate_micros: input.rateMicros,
    },
    result: { id },
  });

  if (res.outcome === "applied") return { outcome: "ok", id, replayed: false };
  if (res.outcome === "replayed") {
    return { outcome: "ok", id: storedResult(res, (v) => (v as { id: string }).id) ?? res.id, replayed: true };
  }
  return { outcome: "conflict", message: res.outcome };
}

/**
 * Returns the latest verified, unexpired FX rate for currency -> TJS.
 * For TJS, returns an exact 1:1 synthetic rate.
 */
export async function getLatestVerifiedFxRate(
  db: D1Database,
  currency: QuoteCurrency,
  now: Date = new Date(),
): Promise<VerifiedFxRate | null> {
  if (currency === "TJS") {
    const iso = now.toISOString();
    return {
      id: "fx_tjs_identity",
      base_currency: "TJS",
      quote_currency: "TJS",
      rate_micros: 1_000_000,
      source_name: "identity",
      evidence_ref: "identity",
      observed_at: iso,
      expires_at: "9999-12-31T23:59:59.000Z",
    };
  }
  const nowIso = now.toISOString();
  const row = await db
    .prepare(
      `SELECT id, base_currency, quote_currency, rate_micros, source_name, evidence_ref, observed_at, expires_at
       FROM fx_rates
       WHERE base_currency = ? AND quote_currency = 'TJS' AND observed_at <= ? AND expires_at > ?
       ORDER BY observed_at DESC, id DESC
       LIMIT 1`,
    )
    .bind(currency, nowIso, nowIso)
    .first<VerifiedFxRate>();

  return row ?? null;
}

interface ResolvedSourceCost {
  totalOriginalMinor: number;
  currency: QuoteCurrency;
  observedCouponPriceMinor: number | null;
}

async function resolveProspectiveSourceCost(
  db: D1Database,
  skuId: string | undefined,
  quantity: number,
  explicit: ExplicitVerifiedSourceCost | undefined,
  now: Date,
): Promise<
  | { ok: true; cost: ResolvedSourceCost }
  | { ok: false; reason: "missing_source_cost" | "unverified_or_discounted_source_cost"; detail: string }
> {
  if (explicit !== undefined) {
    if (explicit.priceBasis !== "normal_payable") {
      return {
        ok: false,
        reason: "unverified_or_discounted_source_cost",
        detail: `Prospective pricing rejects price_basis=${explicit.priceBasis}; must be normal_payable.`,
      };
    }
    if (
      !CURRENCIES.has(explicit.currency) ||
      !isPosInt(explicit.unitCostMinor) ||
      !isPosInt(explicit.quantity) ||
      explicit.quantity !== quantity ||
      !isNonEmpty(explicit.evidenceRef) ||
      !isIsoDate(explicit.observedAt) ||
      !isIsoDate(explicit.expiresAt) ||
      Date.parse(explicit.expiresAt) <= now.getTime()
    ) {
      return {
        ok: false,
        reason: "missing_source_cost",
        detail: "Explicit source cost is missing, invalid, or expired.",
      };
    }
    return {
      ok: true,
      cost: {
        totalOriginalMinor: explicit.unitCostMinor * explicit.quantity,
        currency: explicit.currency,
        observedCouponPriceMinor: explicit.observedCouponUnitMinor ?? null,
      },
    };
  }

  if (!isNonEmpty(skuId)) {
    return { ok: false, reason: "missing_source_cost", detail: "Neither skuId nor explicitSourceCost provided." };
  }

  const sel = await selectVerifiedSourceCost(db, { skuId, quantity, now });
  if (sel.outcome !== "ok") {
    return { ok: false, reason: "missing_source_cost", detail: `SKU lookup failed: ${sel.outcome}` };
  }
  if (sel.selection.status !== "verified" || sel.selection.selected === null) {
    const reasons = sel.selection.reasons;
    const isDiscountedOrUnverified = reasons.some(
      (r) => r === "discounted_only" || r === "listing_minimum_only" || r === "unverified_price" || r === "unverified",
    );
    return {
      ok: false,
      reason: isDiscountedOrUnverified ? "unverified_or_discounted_source_cost" : "missing_source_cost",
      detail: `No verified normally payable source cost (${reasons.join(", ") || "none"}).`,
    };
  }
  if (!CURRENCIES.has(sel.selection.selected.currency)) {
    return {
      ok: false,
      reason: "missing_source_cost",
      detail: `Unsupported source currency: ${sel.selection.selected.currency}`,
    };
  }
  return {
    ok: true,
    cost: {
      totalOriginalMinor: sel.selection.selected.total_cost_minor,
      currency: sel.selection.selected.currency as QuoteCurrency,
      observedCouponPriceMinor: sel.selection.selected.observed_coupon_price_minor,
    },
  };
}

/**
 * Evaluates a pre-contract Salam quote against verified source cost, route &
 * tariff, verified FX, fees, rounding, margin floor, and owner discretionary
 * capacity. Returns a single fixed delivered total in TJS or blocks fail-closed.
 */
export async function evaluateSalamQuote(
  db: D1Database,
  input: EvaluateSalamQuoteInput,
): Promise<EvaluateSalamQuoteResult> {
  if (!isPosInt(input.quantity) || !isNonEmpty(input.localityId)) {
    return { outcome: "invalid_request", message: "quantity and localityId are required" };
  }
  const packaging = input.packagingTjsMinor ?? 0;
  const fees = input.paymentAndPlatformFeesTjsMinor ?? 0;
  const roundingStep = input.roundingStepMinor ?? DEFAULT_ROUNDING_STEP_MINOR;
  if (!isNonNegInt(packaging) || !isNonNegInt(fees) || !isPosInt(roundingStep)) {
    return { outcome: "invalid_request", message: "packaging, fees, and roundingStepMinor must be valid integers" };
  }
  if (input.proposedDeliveredTotalTjsMinor !== undefined && !isPosInt(input.proposedDeliveredTotalTjsMinor)) {
    return { outcome: "invalid_request", message: "proposedDeliveredTotalTjsMinor must be positive" };
  }

  const now = input.now ?? new Date();
  const blockReasons: QuoteBlockReason[] = [];

  // 1. Verified non-discounted exact-SKU/quantity source cost
  const sourceRes = await resolveProspectiveSourceCost(db, input.skuId, input.quantity, input.explicitSourceCost, now);
  if (!sourceRes.ok) {
    return { outcome: "blocked", reasons: [sourceRes.reason], detail: sourceRes.detail };
  }

  // 2. Verified eligible route & tariff (fail-closed if missing)
  const routeProjection = await projectEligibleRoutes(db, {
    localityId: input.localityId,
    serviceMode: input.serviceMode,
  });
  if (routeProjection.status !== "available" || routeProjection.routes.length === 0) {
    return {
      outcome: "blocked",
      reasons: ["missing_route_or_tariff"],
      detail: `Route projection unavailable (${routeProjection.status === "unavailable" ? routeProjection.reason : "no_routes"}).`,
    };
  }

  const selectedRoute: EligibleRoute | undefined =
    input.carrierServiceId !== undefined
      ? routeProjection.routes.find((r) => r.carrier_service_id === input.carrierServiceId)
      : routeProjection.routes[0];
  if (!selectedRoute) {
    return {
      outcome: "blocked",
      reasons: ["missing_route_or_tariff"],
      detail: "Requested carrierServiceId is not eligible for this locality and mode.",
    };
  }

  // 3. Mandatory freight calculation
  const freightCalc = computeRouteFreightMinor(selectedRoute, input.parcel);
  if (!freightCalc.ok) {
    return {
      outcome: "blocked",
      reasons: ["missing_parcel_dimensions"],
      detail: `Carrier billing_basis=${selectedRoute.billing_basis} requires valid parcel weight/volume.`,
    };
  }

  // 4. Verified timestamped FX rates
  const fxSnapshots: Partial<Record<FxBaseCurrency, VerifiedFxRate>> = {};
  const sourceFx = await getLatestVerifiedFxRate(db, sourceRes.cost.currency, now);
  if (!sourceFx) {
    blockReasons.push("missing_or_expired_fx");
  } else if (sourceRes.cost.currency !== "TJS") {
    fxSnapshots[sourceRes.cost.currency] = sourceFx;
  }

  const freightFx = await getLatestVerifiedFxRate(db, selectedRoute.tariff_currency, now);
  if (!freightFx) {
    if (!blockReasons.includes("missing_or_expired_fx")) blockReasons.push("missing_or_expired_fx");
  } else if (selectedRoute.tariff_currency !== "TJS") {
    fxSnapshots[selectedRoute.tariff_currency] = freightFx;
  }

  if (blockReasons.length > 0 || !sourceFx || !freightFx) {
    return {
      outcome: "blocked",
      reasons: blockReasons,
      detail: "Verified unexpired FX rate is required for all non-TJS costs.",
    };
  }

  // 5. Compute total TJS cost and margin
  const sourceCostTjs = convertToTjsMinor(sourceRes.cost.totalOriginalMinor, sourceFx.rate_micros);
  const freightTjs = convertToTjsMinor(freightCalc.amountMinor, freightFx.rate_micros);
  const totalCostTjs = sourceCostTjs + freightTjs + packaging + fees;

  const settings = await getCurrentFinanceSettings(db);

  let fixedTotalTjs: number;
  if (input.proposedDeliveredTotalTjsMinor !== undefined) {
    fixedTotalTjs = input.proposedDeliveredTotalTjsMinor;
  } else {
    // margin = (revenue - totalCost) / revenue >= target_margin_bps / 10000
    // => revenue >= totalCost * 10000 / (10000 - target_margin_bps)
    const denom = 10000 - settings.target_margin_bps;
    const rawTargetRevenue = Math.ceil((totalCostTjs * 10000) / denom);
    fixedTotalTjs = roundUpMinor(rawTargetRevenue, roundingStep);
  }

  const contributionTjs = fixedTotalTjs - totalCostTjs;
  const marginBps = computeMarginBps(fixedTotalTjs, totalCostTjs);

  if (marginBps < settings.min_margin_bps) {
    return {
      outcome: "blocked",
      reasons: ["below_min_margin"],
      detail: `Computed margin ${marginBps} bps is below min_margin_bps ${settings.min_margin_bps}.`,
      computed_margin_bps: marginBps,
      min_margin_bps: settings.min_margin_bps,
    };
  }

  // 6. Shared pre-contract owner capacity guard
  const capacity = await computeAvailableCapacity(db);
  const exposure = evaluateExposureCapacity(capacity, {
    fundingSource: "owner_discretionary",
    amountTjsMinor: totalCostTjs,
  });

  if (!exposure.allowed) {
    return {
      outcome: "blocked",
      reasons: ["capacity_blocked"],
      detail: `Owner discretionary capacity check blocked (${exposure.reason}).`,
      computed_margin_bps: marginBps,
      min_margin_bps: settings.min_margin_bps,
    };
  }

  return {
    outcome: "quoted",
    mode: "salam",
    currency: "TJS",
    fixed_delivered_total_tjs_minor: fixedTotalTjs,
    breakdown: {
      source_cost_original_minor: sourceRes.cost.totalOriginalMinor,
      source_cost_currency: sourceRes.cost.currency,
      source_cost_tjs_minor: sourceCostTjs,
      observed_coupon_price_minor: sourceRes.cost.observedCouponPriceMinor,
      mandatory_freight_original_minor: freightCalc.amountMinor,
      mandatory_freight_currency: selectedRoute.tariff_currency,
      mandatory_freight_tjs_minor: freightTjs,
      packaging_tjs_minor: packaging,
      fees_tjs_minor: fees,
      total_cost_tjs_minor: totalCostTjs,
      contribution_tjs_minor: contributionTjs,
      margin_bps: marginBps,
      min_margin_bps: settings.min_margin_bps,
      target_margin_bps: settings.target_margin_bps,
      rounding_step_minor: roundingStep,
    },
    route: selectedRoute,
    requires_carrier_selector: routeProjection.requiresSelector,
    optional_last_mile_policy: "carrier_direct_excluded_from_fixed_total",
    fx_snapshots: fxSnapshots,
    capacity,
  };
}

/**
 * Evaluates a pre-contract Custom (agency) quote.
 * Returns separated authorized components (purchase principal, optional
 * entrusted freight deposit or carrier-direct, and explicit agency fee earned
 * at verified_purchase milestone) with NO Shop advance and zero hidden spread.
 */
export async function evaluateCustomQuote(
  db: D1Database,
  input: EvaluateCustomQuoteInput,
): Promise<EvaluateCustomQuoteResult> {
  if (
    !isPosInt(input.quantity) ||
    !isNonNegInt(input.agreedAgencyFeeTjsMinor) ||
    !isNonNegInt(input.customerPreFundedTjsMinor)
  ) {
    return { outcome: "invalid_request", message: "Invalid Custom quote parameters" };
  }
  const packaging = input.packagingTjsMinor ?? 0;
  const fees = input.paymentAndPlatformFeesTjsMinor ?? 0;
  if (!isNonNegInt(packaging) || !isNonNegInt(fees)) {
    return { outcome: "invalid_request", message: "Invalid packaging or fee amounts" };
  }

  const now = input.now ?? new Date();

  // 1. Verified non-discounted source cost
  const sourceRes = await resolveProspectiveSourceCost(db, input.skuId, input.quantity, input.explicitSourceCost, now);
  if (!sourceRes.ok) {
    return { outcome: "blocked", reasons: [sourceRes.reason], detail: sourceRes.detail };
  }

  const fxSnapshots: Partial<Record<FxBaseCurrency, VerifiedFxRate>> = {};
  const sourceFx = await getLatestVerifiedFxRate(db, sourceRes.cost.currency, now);
  if (!sourceFx) {
    return {
      outcome: "blocked",
      reasons: ["missing_or_expired_fx"],
      detail: `Verified unexpired FX rate required for ${sourceRes.cost.currency} -> TJS.`,
    };
  }
  if (sourceRes.cost.currency !== "TJS") {
    fxSnapshots[sourceRes.cost.currency] = sourceFx;
  }

  const authorizedPurchasePrincipalTjs = convertToTjsMinor(sourceRes.cost.totalOriginalMinor, sourceFx.rate_micros);

  // 2. Freight handling: carrier_direct (0 entrusted deposit) vs entrusted_agency_funds (requires verified route/tariff)
  let selectedRoute: EligibleRoute | null = null;
  let authorizedFreightDepositTjs = 0;

  if (input.freightPaymentMode === "entrusted_agency_funds") {
    if (!isNonEmpty(input.localityId) || !input.serviceMode) {
      return {
        outcome: "blocked",
        reasons: ["missing_route_or_tariff"],
        detail: "localityId and serviceMode are required for entrusted_agency_funds freight.",
      };
    }
    const routeProjection = await projectEligibleRoutes(db, {
      localityId: input.localityId,
      serviceMode: input.serviceMode,
    });
    if (routeProjection.status !== "available" || routeProjection.routes.length === 0) {
      return {
        outcome: "blocked",
        reasons: ["missing_route_or_tariff"],
        detail: "No verified carrier tariff available for entrusted Custom freight.",
      };
    }
    selectedRoute =
      input.carrierServiceId !== undefined
        ? (routeProjection.routes.find((r) => r.carrier_service_id === input.carrierServiceId) ?? null)
        : (routeProjection.routes[0] ?? null);
    if (!selectedRoute) {
      return {
        outcome: "blocked",
        reasons: ["missing_route_or_tariff"],
        detail: "Requested carrierServiceId is not eligible.",
      };
    }
    const freightCalc = computeRouteFreightMinor(selectedRoute, input.parcel);
    if (!freightCalc.ok) {
      return {
        outcome: "blocked",
        reasons: ["missing_parcel_dimensions"],
        detail: "Parcel weight/volume required for carrier freight deposit.",
      };
    }
    const freightFx = await getLatestVerifiedFxRate(db, selectedRoute.tariff_currency, now);
    if (!freightFx) {
      return {
        outcome: "blocked",
        reasons: ["missing_or_expired_fx"],
        detail: `Verified unexpired FX rate required for ${selectedRoute.tariff_currency} -> TJS.`,
      };
    }
    if (selectedRoute.tariff_currency !== "TJS") {
      fxSnapshots[selectedRoute.tariff_currency] = freightFx;
    }
    authorizedFreightDepositTjs = convertToTjsMinor(freightCalc.amountMinor, freightFx.rate_micros);
  }

  const packagingAndFeesTjs = packaging + fees;
  const totalEntrustedRequiredTjs =
    authorizedPurchasePrincipalTjs +
    authorizedFreightDepositTjs +
    packagingAndFeesTjs +
    input.agreedAgencyFeeTjsMinor;

  // 3. Capacity check for customer_agency_principal (allowed even when owner capacity = 0, NEVER Shop advance)
  const capacity = await computeAvailableCapacity(db);
  const exposure = evaluateExposureCapacity(capacity, {
    fundingSource: "customer_agency_principal",
    amountTjsMinor: totalEntrustedRequiredTjs,
    verifiedAgencyFundsMinor: input.customerPreFundedTjsMinor,
  });

  if (!exposure.allowed) {
    return {
      outcome: "blocked",
      reasons: ["insufficient_customer_entrusted_funds", "no_shop_advance_for_custom"],
      detail: `Customer entrusted funds (${input.customerPreFundedTjsMinor}) are below required (${totalEntrustedRequiredTjs}); Shop never advances Custom funds.`,
    };
  }

  return {
    outcome: "quoted",
    mode: "custom",
    currency: "TJS",
    components: {
      authorized_purchase_principal_tjs_minor: authorizedPurchasePrincipalTjs,
      source_cost_original_minor: sourceRes.cost.totalOriginalMinor,
      source_cost_currency: sourceRes.cost.currency,
      observed_coupon_price_minor: sourceRes.cost.observedCouponPriceMinor,
      freight_payment_mode: input.freightPaymentMode,
      authorized_freight_deposit_tjs_minor: authorizedFreightDepositTjs,
      packaging_and_fees_tjs_minor: packagingAndFeesTjs,
      agreed_agency_fee_tjs_minor: input.agreedAgencyFeeTjsMinor,
      agency_fee_milestone: "verified_purchase",
      total_entrusted_funds_required_tjs_minor: totalEntrustedRequiredTjs,
    },
    funding: {
      source: "customer_agency_principal",
      shop_advance_allowed: false,
      customer_pre_funded_tjs_minor: input.customerPreFundedTjsMinor,
      unused_principal_policy: "return_to_customer_zero_hidden_spread",
    },
    route: selectedRoute,
    fx_snapshots: fxSnapshots,
  };
}

/**
 * Records an immutable concluded Salam quote. Once written, its fixed delivered
 * total can NEVER be repriced or modified (enforced by D1 triggers).
 */
export async function concludeSalamQuote(
  db: D1Database,
  principal: Principal,
  input: ConcludeSalamQuoteInput,
): Promise<ConcludeSalamResult> {
  if (principal.kind !== "owner") {
    return { outcome: "denied", reason: "owner_or_system_only" };
  }
  if (!isNonEmpty(input.requestId) || !isNonEmpty(input.orderRef) || !isNonEmpty(input.skuId) || !isPosInt(input.quantity)) {
    return { outcome: "invalid_request", message: "Invalid concludeSalamQuote payload" };
  }

  const q = input.quote;
  const id = `sq_${crypto.randomUUID().replace(/-/g, "").slice(0, 22)}`;
  const concludedAt = input.concludedAt ?? new Date().toISOString();
  const sourceFx =
    q.breakdown.source_cost_currency === "TJS" ? null : (q.fx_snapshots[q.breakdown.source_cost_currency] ?? null);
  const payloadHash = await digestToken(JSON.stringify({ orderRef: input.orderRef, fixedTotal: q.fixed_delivered_total_tjs_minor }));

  const res = await runCreate(db, {
    table: "concluded_salam_quotes",
    id,
    resourceType: "offer",
    credentialId: principal.credentialId,
    operation: {
      key: input.requestId,
      actor: principal.ref,
      action: "quote.conclude_salam",
      payloadHash,
    },
    values: {
      order_ref: input.orderRef.trim(),
      sku_id: input.skuId,
      quantity: input.quantity,
      locality_id: q.route.locality_id,
      carrier_service_id: q.route.carrier_service_id,
      carrier_version: q.route.carrier_version,
      fixed_delivered_total_tjs_minor: q.fixed_delivered_total_tjs_minor,
      quoted_source_cost_tjs_minor: q.breakdown.source_cost_tjs_minor,
      quoted_freight_tjs_minor: q.breakdown.mandatory_freight_tjs_minor,
      quoted_packaging_tjs_minor: q.breakdown.packaging_tjs_minor,
      quoted_fees_tjs_minor: q.breakdown.fees_tjs_minor,
      quoted_total_cost_tjs_minor: q.breakdown.total_cost_tjs_minor,
      quoted_margin_bps: q.breakdown.margin_bps,
      fx_rate_id: sourceFx?.id ?? null,
      fx_rate_micros: sourceFx?.rate_micros ?? null,
      source_cost_currency: q.breakdown.source_cost_currency,
      source_cost_original_minor: q.breakdown.source_cost_original_minor,
      concluded_at: concludedAt,
      actor_ref: actorRef(principal),
    },
    audit: {
      fixed_total_minor: q.fixed_delivered_total_tjs_minor,
      margin_bps: q.breakdown.margin_bps,
    },
    result: { id },
  });

  if (res.outcome === "applied") return { outcome: "ok", id, replayed: false };
  if (res.outcome === "replayed") {
    return { outcome: "ok", id: storedResult(res, (v) => (v as { id: string }).id) ?? res.id, replayed: true };
  }
  return { outcome: "conflict", message: res.outcome };
}

/**
 * Reconciles actual post-formation FX, supplier, or freight cost against an
 * immutable concluded Salam order.
 *
 * CRITICAL INVARIANT (S01.04, S09.02b):
 * - Customer fixed delivered total NEVER changes.
 * - Revised debt is ALWAYS 0.
 * - Seller bears the full positive or negative exposure (including negative margin).
 */
export async function reconcileConcludedSalamExposure(
  db: D1Database,
  input: ReconcileSalamExposureInput,
): Promise<ReconcileSalamExposureResult | { outcome: "not_found" } | { outcome: "invalid_request"; message: string }> {
  if (
    !isNonEmpty(input.orderRef) ||
    !isPosInt(input.actualSourceCostOriginalMinor) ||
    !CURRENCIES.has(input.actualSourceCurrency) ||
    !isNonNegInt(input.actualMandatoryFreightTjsMinor) ||
    !isNonNegInt(input.actualPackagingTjsMinor) ||
    !isNonNegInt(input.actualFeesTjsMinor)
  ) {
    return { outcome: "invalid_request", message: "Invalid reconciliation payload" };
  }
  if (input.actualSourceCurrency !== "TJS" && !isPosInt(input.actualFxRateMicros)) {
    return { outcome: "invalid_request", message: "actualFxRateMicros is required for non-TJS actual cost" };
  }

  const row = await db
    .prepare("SELECT * FROM concluded_salam_quotes WHERE order_ref = ?")
    .bind(input.orderRef.trim())
    .first<ConcludedSalamQuoteRow>();

  if (!row) return { outcome: "not_found" };

  const actualSourceTjs =
    input.actualSourceCurrency === "TJS"
      ? input.actualSourceCostOriginalMinor
      : convertToTjsMinor(input.actualSourceCostOriginalMinor, input.actualFxRateMicros as number);

  const actualTotalCostTjs =
    actualSourceTjs +
    input.actualMandatoryFreightTjsMinor +
    input.actualPackagingTjsMinor +
    input.actualFeesTjsMinor;

  const actualContributionTjs = row.fixed_delivered_total_tjs_minor - actualTotalCostTjs;
  const actualMarginBps = computeMarginBps(row.fixed_delivered_total_tjs_minor, actualTotalCostTjs);

  return {
    outcome: "ok",
    order_ref: row.order_ref,
    customer_fixed_total_tjs_minor: row.fixed_delivered_total_tjs_minor,
    revised_debt_tjs_minor: 0,
    repriced: false,
    auto_cancelled: false,
    quoted_total_cost_tjs_minor: row.quoted_total_cost_tjs_minor,
    actual_source_cost_tjs_minor: actualSourceTjs,
    actual_total_cost_tjs_minor: actualTotalCostTjs,
    seller_exposure_delta_tjs_minor: actualTotalCostTjs - row.quoted_total_cost_tjs_minor,
    actual_contribution_tjs_minor: actualContributionTjs,
    actual_margin_bps: actualMarginBps,
    negative_margin: actualContributionTjs < 0,
  };
}

/**
 * Reconciles actual authorized Custom expense against customer entrusted funds.
 * - If actual <= authorized: returns exact unused principal to customer (0 hidden spread).
 * - If actual > authorized: blocks extra spend and requires renewed consent & funding (no Shop advance).
 */
export function reconcileCustomActualExpense(input: ReconcileCustomExpenseInput): ReconcileCustomExpenseResult {
  if (input.actualAuthorizedExpenseTjsMinor > input.authorizedPrincipalTjsMinor) {
    return {
      outcome: "blocked_exceeds_authorization",
      authorized_principal_tjs_minor: input.authorizedPrincipalTjsMinor,
      actual_authorized_expense_tjs_minor: input.actualAuthorizedExpenseTjsMinor,
      shortfall_tjs_minor: input.actualAuthorizedExpenseTjsMinor - input.authorizedPrincipalTjsMinor,
      shop_advance_allowed: false,
      requires_renewed_consent_and_funding: true,
    };
  }

  return {
    outcome: "settled_within_authorization",
    authorized_principal_tjs_minor: input.authorizedPrincipalTjsMinor,
    actual_authorized_expense_tjs_minor: input.actualAuthorizedExpenseTjsMinor,
    unused_principal_to_return_tjs_minor:
      input.authorizedPrincipalTjsMinor - input.actualAuthorizedExpenseTjsMinor,
    hidden_spread_tjs_minor: 0,
    agency_fee_earned_tjs_minor: input.purchaseVerified ? input.agreedAgencyFeeTjsMinor : 0,
    agency_fee_milestone: "verified_purchase",
    requires_renewed_consent_and_funding: false,
  };
}

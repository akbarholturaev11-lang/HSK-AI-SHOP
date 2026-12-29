// Monetary facts for a quote, not funds or an agency/settlement decision.
import type { BillingBasis } from "../carriers";
import { recoverableFxGate } from "./checkout-fx-gate";
import { computeRouteFreightMinor, convertToTjsMinor, getLatestVerifiedFxRate, type QuoteCurrency, type VerifiedFxRate } from "../pricing/quote";

export interface CustomCheckoutCostInput {
  source_unit_minor: number;
  source_currency: QuoteCurrency;
  quantity: number;
  revision: number;
  freight_currency: QuoteCurrency;
  billing_basis: BillingBasis;
  tariff_rate_minor: number;
  min_charge_minor: number;
  verified_parcel_grams: number | null;
  verified_parcel_cm3: number | null;
  quoted_total_minor: number | null;
  freight_deposit_minor: number | null;
  service_fee_minor: number | null;
  entrusted_freight_approved: number;
  expiry_hours: number;
  // When the draft's sum was worked out.
  priced_at: string;
}
export interface CheckoutCosts {
  supplier_original_minor: number;
  supplier_currency: QuoteCurrency;
  supplier_tjs_minor: number;
  supplier_fx_id: string | null;
  supplier_fx_micros: number;
  freight_mode: "carrier_direct" | "entrusted_agency_funds";
  freight_original_minor: number;
  freight_currency: QuoteCurrency;
  freight_tjs_minor: number;
  freight_fx_id: string | null;
  freight_fx_micros: number;
}

// The banks move their rates during the day. A price keeps the one it was worked
// out with, while that is in force; otherwise a sum prepared in the morning
// could not be sent in the afternoon.
async function orderFx(db: D1Database, currency: QuoteCurrency, deadline: Date, at: Date, pricedAt: Date | null) {
  const holds = (rate: VerifiedFxRate | null) => rate !== null && Date.parse(rate.expires_at) >= deadline.getTime();
  const pinned = pricedAt === null ? null : await getLatestVerifiedFxRate(db,currency,pricedAt);
  const fx = holds(pinned) ? pinned : await getLatestVerifiedFxRate(db,currency,at);
  if (!fx || !Number.isSafeInteger(fx.rate_micros) || fx.rate_micros <= 0 || !holds(fx)) return null;
  if (currency === "TJS") return fx;
  const supported = await db.prepare(`SELECT 1 FROM fx_rates f WHERE f.id = ? AND ${recoverableFxGate("f")}`).bind(fx.id).first();
  return supported ? fx : null;
}

type RouteQuoteInputs = Pick<CustomCheckoutCostInput, "source_unit_minor" | "source_currency" | "quantity" |
  "freight_currency" | "billing_basis" | "tariff_rate_minor" | "min_charge_minor" | "verified_parcel_grams" | "verified_parcel_cm3">;
type QuotedFreightMode = CheckoutCosts["freight_mode"];

async function calculateRouteCosts(db: D1Database, s: RouteQuoteInputs, mode: QuotedFreightMode,
  until: Date, at: Date, cache: Map<string, Promise<VerifiedFxRate | null>>, pricedAt: Date | null = null): Promise<CheckoutCosts | null> {
  const needsWeight = s.billing_basis === "weight_kg" || s.billing_basis === "max_weight_or_volume";
  const needsVolume = s.billing_basis === "volume_m3" || s.billing_basis === "max_weight_or_volume";
  if ((needsWeight && !s.verified_parcel_grams) || (needsVolume && !s.verified_parcel_cm3)) return null;
  const freight = computeRouteFreightMinor(s, {
    ...(s.verified_parcel_grams ? {weightKg:s.verified_parcel_grams/1000} : {}),
    ...(s.verified_parcel_cm3 ? {volumeM3:s.verified_parcel_cm3/1_000_000} : {}),
  });
  const original = s.source_unit_minor * s.quantity;
  if (!freight.ok || !Number.isSafeInteger(freight.amountMinor) || freight.amountMinor <= 0 || !Number.isSafeInteger(original) || original <= 0 ||
    !Number.isFinite(until.getTime()) || until <= at) return null;
  const rate = (currency:QuoteCurrency) => {
    const key = `${currency}:${until.toISOString()}`;
    let next = cache.get(key);
    if (!next) { next=orderFx(db,currency,until,at,pricedAt); cache.set(key,next); }
    return next;
  };
  const [source,freightFx] = await Promise.all([rate(s.source_currency),rate(s.freight_currency)]);
  if (!source || !freightFx) return null;
  const supplierTjs = convertToTjsMinor(original,source.rate_micros);
  const freightTjs = convertToTjsMinor(freight.amountMinor,freightFx.rate_micros);
  if (![supplierTjs,freightTjs].every((n) => Number.isSafeInteger(n) && n > 0)) return null;
  return {supplier_original_minor:original,supplier_currency:s.source_currency,supplier_tjs_minor:supplierTjs,
    supplier_fx_id:s.source_currency === "TJS" ? null : source.id,supplier_fx_micros:source.rate_micros,
    freight_mode:mode,freight_original_minor:freight.amountMinor,freight_currency:s.freight_currency,freight_tjs_minor:freightTjs,
    freight_fx_id:s.freight_currency === "TJS" ? null : freightFx.id,freight_fx_micros:freightFx.rate_micros};
}

export async function customCheckoutCosts(db: D1Database, s: CustomCheckoutCostInput, at = new Date(),
  cache = new Map<string, Promise<VerifiedFxRate | null>>()): Promise<CheckoutCosts | null> {
  const total = s.quoted_total_minor, deposit = s.freight_deposit_minor, fee = s.service_fee_minor;
  if (total === null || deposit === null || fee === null || ![total,deposit,fee].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    total <= 0 || (deposit > 0 && s.entrusted_freight_approved !== 1)) return null;
  const calculated = await calculateRouteCosts(db, s, deposit > 0 ? "entrusted_agency_funds" : "carrier_direct",
    new Date(at.getTime() + s.expiry_hours * 3600000), at, cache, new Date(s.priced_at));
  if (!calculated || (deposit > 0 && deposit !== calculated.freight_tjs_minor) ||
    total !== calculated.supplier_tjs_minor + deposit + fee) return null;
  return calculated;
}

// Alternate pickup is a non-binding calculation: keep the approved fee and
// freight authority; never add direct-to-carrier freight to the Shop total.
export async function previewCustomCheckoutCosts(db: D1Database, s: RouteQuoteInputs, mode: QuotedFreightMode,
  fee: number | null, until: Date, at: Date, pricedAt: Date | null = null, cache = new Map<string, Promise<VerifiedFxRate | null>>()) {
  if (fee === null || !Number.isSafeInteger(fee) || fee < 0) return null;
  const calculated = await calculateRouteCosts(db, s, mode, until, at, cache, pricedAt);
  if (!calculated) return null;
  const deposit = mode === "entrusted_agency_funds" ? calculated.freight_tjs_minor : 0;
  const total = calculated.supplier_tjs_minor + deposit + fee;
  if (!Number.isSafeInteger(total) || total <= 0) return null;
  return { ...calculated, service_fee_minor: fee, freight_deposit_minor: deposit, exact_total_minor: total };
}

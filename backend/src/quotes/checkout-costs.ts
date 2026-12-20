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

async function orderFx(db: D1Database, currency: QuoteCurrency, deadline: Date, at: Date) {
  const fx = await getLatestVerifiedFxRate(db,currency,at);
  if (!fx || !Number.isSafeInteger(fx.rate_micros) || fx.rate_micros <= 0 || Date.parse(fx.expires_at) < deadline.getTime()) return null;
  if (currency === "TJS") return fx;
  const supported = await db.prepare(`SELECT 1 FROM fx_rates f WHERE f.id = ? AND ${recoverableFxGate("f")}`).bind(fx.id).first();
  return supported ? fx : null;
}

export async function customCheckoutCosts(db: D1Database, s: CustomCheckoutCostInput, at = new Date(),
  cache = new Map<string, Promise<VerifiedFxRate | null>>()): Promise<CheckoutCosts | null> {
  const total = s.quoted_total_minor, deposit = s.freight_deposit_minor, fee = s.service_fee_minor;
  if (total === null || deposit === null || fee === null || ![total,deposit,fee].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    total <= 0 || (deposit > 0 && s.entrusted_freight_approved !== 1)) return null;
  const needsWeight = s.billing_basis === "weight_kg" || s.billing_basis === "max_weight_or_volume";
  const needsVolume = s.billing_basis === "volume_m3" || s.billing_basis === "max_weight_or_volume";
  if ((needsWeight && !s.verified_parcel_grams) || (needsVolume && !s.verified_parcel_cm3)) return null;
  const freight = computeRouteFreightMinor(s, {
    ...(s.verified_parcel_grams ? {weightKg:s.verified_parcel_grams/1000} : {}),
    ...(s.verified_parcel_cm3 ? {volumeM3:s.verified_parcel_cm3/1_000_000} : {}),
  });
  const original = s.source_unit_minor * s.quantity;
  if (!freight.ok || !Number.isSafeInteger(freight.amountMinor) || freight.amountMinor <= 0 || !Number.isSafeInteger(original) || original <= 0) return null;
  const until = new Date(at.getTime() + s.expiry_hours * 3600000);
  const rate = (currency:QuoteCurrency) => {
    const key = `${currency}:${until.toISOString()}`;
    let next = cache.get(key);
    if (!next) { next=orderFx(db,currency,until,at); cache.set(key,next); }
    return next;
  };
  const [source,freightFx] = await Promise.all([rate(s.source_currency),rate(s.freight_currency)]);
  if (!source || !freightFx) return null;
  const supplierTjs = convertToTjsMinor(original,source.rate_micros);
  const freightTjs = convertToTjsMinor(freight.amountMinor,freightFx.rate_micros);
  if (![supplierTjs,freightTjs].every((n) => Number.isSafeInteger(n) && n > 0) ||
    (deposit > 0 && deposit !== freightTjs) || total !== supplierTjs + deposit + fee) return null;
  return {supplier_original_minor:original,supplier_currency:s.source_currency,supplier_tjs_minor:supplierTjs,
    supplier_fx_id:s.source_currency === "TJS" ? null : source.id,supplier_fx_micros:source.rate_micros,
    freight_mode:deposit > 0 ? "entrusted_agency_funds" : "carrier_direct",freight_original_minor:freight.amountMinor,
    freight_currency:s.freight_currency,freight_tjs_minor:freightTjs,
    freight_fx_id:s.freight_currency === "TJS" ? null : freightFx.id,freight_fx_micros:freightFx.rate_micros};
}

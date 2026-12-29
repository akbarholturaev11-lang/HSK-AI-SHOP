// C06.1 acceptance of the exact bound quote, seller terms and warehouse site.
// Does not issue instructions, recognize money, or form an agency contract.
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { digestToken } from "../auth/credentials";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { prefixedHexId } from "../lib/ids";
import { maskPhoneForPreview } from "../profile/addresses";
import { quarantinedSql } from "../recovery/gates";
import { previewCustomCheckoutCosts, type CustomCheckoutCostInput } from "./checkout-costs";
import {
  customCheckoutCurrentDocs, customCheckoutCustomerEligible, customCheckoutMatchPinnedRoute, customCheckoutNoExistingObligation,
  customCheckoutPolicyEligible, customCheckoutRouteJoins, customCheckoutValidCustomer, newShopOrderAllowed, pinnedCustomQuoteCalculation, supplierProofOf,
} from "./checkout-authority";

const ACTION = "order.accept_reviewed_quote";
const rev = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1);
const acceptBody = z.object({
  expected_order_revision: rev, expected_quote_revision: rev, policy_version: rev,
  recipient_address_id: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/), recipient_address_revision: rev,
  terms_accepted: z.literal(true), displayed_locale: z.enum(["tj", "ru"]),
}).strict();

const consentBase = `FROM orders o
  JOIN customers c ON c.id = o.customer_id
  JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
  JOIN custom_quote_checkout_bindings binding ON binding.quote_id = q.id AND binding.order_id = o.id AND binding.quote_revision = q.quote_revision
  JOIN custom_checkout_policy_versions policy ON policy.version = binding.policy_version AND (${customCheckoutPolicyEligible})
  JOIN custom_checkout_source_reviews review ON review.id = binding.source_review_id AND review.order_id = o.id
    AND review.draft_id = q.draft_id AND review.supplier_evidence_ref = q.source_evidence_ref
  JOIN evidence_objects se ON se.id = review.supplier_evidence_ref AND se.kind = 'supplier_document'
    AND ${supplierProofOf("se", "review")} AND NOT ${quarantinedSql("evidence", "se.id")}`;
const consentContext = `${consentBase} ${customCheckoutRouteJoins}`;
const preConsentEligible = `o.customer_id = ? AND o.order_ref = ? AND o.order_kind = 'custom_inquiry' AND o.contract_model = 'wakalah_agency'
  AND o.order_status = 'quote_ready' AND (${customCheckoutNoExistingObligation})
  AND q.channel = 'custom_inquiry' AND q.contract_model = 'wakalah_agency' AND q.status = 'issued' AND q.accepted_at IS NULL
  AND q.currency = 'TJS' AND q.quoted_total_tjs_minor > 0 AND julianday(q.expires_at) > julianday('now')
  AND julianday(review.observed_at) <= julianday('now') AND julianday(review.valid_until) > julianday('now')
  AND julianday(binding.delivery_deadline_at) > julianday(q.expires_at)
  AND (${pinnedCustomQuoteCalculation}) AND (${customCheckoutValidCustomer}) AND (${customCheckoutCustomerEligible}) AND (${newShopOrderAllowed})
  AND NOT EXISTS (SELECT 1 FROM accepted_order_address_snapshots snap WHERE snap.order_id = o.id)`;
const eligible = `${preConsentEligible} AND (${customCheckoutMatchPinnedRoute})`;
const guardParams = (p: Principal, ref: string) => [p.ref, ref, p.credentialId, ...customCheckoutCurrentDocs];

export async function readCustomerCheckoutAgreement(db: D1Database, p: Principal, ref: string) {
  const bound = (await db.prepare(`SELECT EXISTS (SELECT 1 FROM orders o JOIN quote_versions q ON q.order_id = o.id
      AND q.quote_revision = o.active_quote_revision JOIN custom_quote_checkout_acceptances a ON a.order_id = o.id AND a.quote_id = q.id
      WHERE o.order_ref = ? AND o.customer_id = ? AND a.customer_id = ? AND q.accepted_at IS NOT NULL) AS accepted`)
    .bind(ref, p.ref, p.ref).first<{ accepted: number }>())?.accepted === 1;
  if (bound) return { state: "accepted" } as const;
  const context = await db.prepare(`SELECT o.revision AS order_revision, q.quote_revision, policy.version AS policy_version,
    policy.seller_legal_name, policy.terms_tj, policy.terms_ru, binding.delivery_locality_id,
    binding.pickup_city_label_tj AS locality_tj, binding.pickup_city_label_ru AS locality_ru, binding.pickup_point_name, binding.pickup_point_address,
    binding.earliest_delivery_days, binding.latest_delivery_days, binding.delivery_deadline_at,
    q.source_unit_cost_minor AS supplier_unit_minor, binding.supplier_original_minor, binding.supplier_currency, binding.supplier_tjs_minor,
    binding.supplier_fx_micros, binding.freight_mode, binding.freight_original_minor, binding.freight_currency, binding.freight_tjs_minor, binding.freight_fx_micros
    ${consentContext} WHERE ${eligible}`).bind(...guardParams(p, ref)).first<{
      order_revision: number; quote_revision: number; policy_version: number; seller_legal_name: string;
      terms_tj: string; terms_ru: string; delivery_locality_id: string; locality_tj: string; locality_ru: string;
      pickup_point_name: string; pickup_point_address: string; earliest_delivery_days: number; latest_delivery_days: number;
      delivery_deadline_at: string;
      supplier_unit_minor: number; supplier_original_minor: number; supplier_currency: string; supplier_tjs_minor: number;
      supplier_fx_micros: number; freight_mode: string; freight_original_minor: number; freight_currency: string;
      freight_tjs_minor: number; freight_fx_micros: number;
    }>();
  if (!context) return { state: "unavailable" } as const;
  return { state: "available", ...context, recipients: await checkoutRecipients(db, p.ref, context.delivery_locality_id) } as const;
}

async function checkoutRecipients(db: D1Database, owner: string, localityId: string) {
  const addresses = await db.prepare(`SELECT id, revision, recipient_name, contact_phone, is_default FROM customer_addresses
    WHERE customer_id = ? AND locality_id = ? ORDER BY is_default DESC, updated_at DESC, id LIMIT 50`)
    .bind(owner, localityId).all<{ id: string; revision: number; recipient_name: string; contact_phone: string; is_default: number }>();
  return addresses.results.map((a) => ({
    id: a.id, revision: a.revision, name: a.recipient_name, masked_phone: maskPhoneForPreview(a.contact_phone), is_default: a.is_default === 1,
  }));
}

type AlternatePickupRow = Pick<CustomCheckoutCostInput, "source_unit_minor" | "source_currency" | "quantity" |
  "freight_currency" | "billing_basis" | "tariff_rate_minor" | "min_charge_minor" | "verified_parcel_grams" | "verified_parcel_cm3"> & {
    coverage_id: string; coverage_revision: number; carrier_version: number; carrier_locality_revision: number; link_revision: number;
    expires_at: string; order_revision: number; quote_revision: number; policy_version: number;
    seller_legal_name: string; terms_tj: string; terms_ru: string;
    locality_id: string; locality_tj: string; locality_ru: string; pickup_point_name: string; pickup_point_address: string;
    earliest_delivery_days: number; latest_delivery_days: number; delivery_deadline_at: string;
    freight_mode: "carrier_direct" | "entrusted_agency_funds"; fee: number | null; priced_at: string;
  };

/** Read-only recalculation for a buyer-selected city, never a new issued or accepted quote. */
export async function readCustomerPickupPreview(db: D1Database, p: Principal, ref: string, localityId: string,
  orderRevision: number, quoteRevision: number) {
  const unavailable = { state: "unavailable", locality_id: localityId } as const;
  if (p.kind !== "customer") return unavailable;
  const where = `WITH anchor AS (
      SELECT q.id AS quote_id ${consentContext} WHERE ${eligible} AND o.revision = ? AND q.quote_revision = ?
    ) SELECT cov.id AS coverage_id, cov.revision AS coverage_revision, cs.version AS carrier_version,
      loc.revision AS carrier_locality_revision, map.revision AS link_revision,
      q.expires_at, o.revision AS order_revision, q.quote_revision, policy.version AS policy_version,
      policy.seller_legal_name, policy.terms_tj, policy.terms_ru,
      locality.id AS locality_id, locality.label_tj AS locality_tj, locality.label_ru AS locality_ru,
      cov.pickup_point_name, cov.pickup_point_address, cs.eta_min_days AS earliest_delivery_days, cs.eta_max_days AS latest_delivery_days,
      strftime('%Y-%m-%dT%H:%M:%fZ', q.expires_at, '+' || cs.eta_max_days || ' days') AS delivery_deadline_at,
      review.source_unit_cost_minor AS source_unit_minor, review.source_currency, q.quantity,
      cs.tariff_currency AS freight_currency, cs.billing_basis, cs.tariff_rate_minor, sv.min_charge_minor,
      review.verified_parcel_grams, review.verified_parcel_cm3, binding.freight_mode, q.service_fee_tjs_minor AS fee,
      -- Another pickup point keeps the rate of the price the buyer already has.
      COALESCE((SELECT f.observed_at FROM fx_rates f WHERE f.id = binding.supplier_fx_id), q.issued_at) AS priced_at
    ${consentContext} WHERE q.id = (SELECT quote_id FROM anchor)
      AND locality.id = ? AND locality.id <> binding.delivery_locality_id
      AND (binding.freight_mode = 'carrier_direct' OR policy.entrusted_freight_approved = 1)
    ORDER BY cov.id LIMIT 21`;
  const args = [...guardParams(p, ref), orderRevision, quoteRevision, localityId];
  const found = await db.prepare(where).bind(...args).all<AlternatePickupRow>();
  if (!found.results.length) return unavailable;
  if (found.results.length === 21) return { state: "choice_required", locality_id: localityId } as const;
  const now = new Date();
  const priced = [];
  for (const row of found.results) {
    const price = await previewCustomCheckoutCosts(db, row, row.freight_mode, row.fee, new Date(row.expires_at), now, new Date(row.priced_at));
    if (price) priced.push({ row, price });
  }
  if (!priced.length) return unavailable;
  if (priced.length !== 1) return { state: "choice_required", locality_id: localityId } as const;
  const selected = priced[0];
  if (!selected) return unavailable;
  const { row, price } = selected;
  const recipients = await checkoutRecipients(db, p.ref, localityId);
  // Recheck exact current quote and all eligible route identities after the
  // async FX/recipient reads instead of showing a stale selection as usable.
  const current = await db.prepare(where).bind(...args).all<AlternatePickupRow>();
  if (JSON.stringify(current.results) !== JSON.stringify(found.results)) return unavailable;
  const fresh = await previewCustomCheckoutCosts(db, row, row.freight_mode, row.fee, new Date(row.expires_at), new Date(), new Date(row.priced_at));
  if (JSON.stringify(fresh) !== JSON.stringify(price)) return unavailable;
  const {
    order_revision, quote_revision, policy_version, seller_legal_name, terms_tj, terms_ru, locality_id, locality_tj, locality_ru,
    pickup_point_name, pickup_point_address, earliest_delivery_days, latest_delivery_days, delivery_deadline_at,
  } = row;
  return { state: "review_required", order_revision, quote_revision, policy_version, seller_legal_name, terms_tj, terms_ru,
    locality_id, locality_tj, locality_ru, pickup_point_name, pickup_point_address, earliest_delivery_days, latest_delivery_days,
    delivery_deadline_at, currency: "TJS", exact_total_minor: price.exact_total_minor, service_fee_minor: price.service_fee_minor,
    supplier_tjs_minor: price.supplier_tjs_minor, freight_tjs_minor: price.freight_tjs_minor,
    freight_deposit_minor: price.freight_deposit_minor, freight_mode: price.freight_mode, recipients } as const;
}

export async function acceptCustomerReviewedQuote(db: D1Database, p: Principal, ref: string, key: string, raw: unknown) {
  const body = acceptBody.safeParse(raw);
  if (!body.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" } as const;
  if (p.kind !== "customer") return { outcome: "forbidden" } as const;
  const v = body.data;
  const auth = authorize(p, { action: ACTION, resource: { type: "order", ownerRef: p.ref }, operationKey: key, expectedRevision: v.expected_order_revision });
  if (!auth.allow) return { outcome: auth.code } as const;
  const actor = actorLabel(p), id = prefixedHexId("ome"), at = new Date().toISOString();
  const digest = await digestToken(JSON.stringify([ACTION, actor, ref, v]));
  const replay = async () => {
    const old = await journalEntry(db, key);
    if (!old) return null;
    if (old.actor !== actor || old.action !== ACTION || old.payload_hash !== digest || old.resource_type !== "orders") return { outcome: "operation_key_reused" } as const;
    const stillOwned = await db.prepare(`SELECT 1 FROM orders o JOIN customers c ON c.id = o.customer_id
      JOIN custom_quote_checkout_acceptances a ON a.order_id = o.id AND a.operation_key = ?
      WHERE o.id = ? AND o.order_ref = ? AND c.id = ? AND (${customCheckoutValidCustomer})`).bind(key, old.resource_id, ref, p.ref, p.credentialId).first();
    if (!stillOwned) return { outcome: "not_found" } as const;
    return { outcome: "replayed", order_revision: old.result_revision } as const;
  };
  const prior = await replay(); if (prior) return prior;
  const applied = `EXISTS (SELECT 1 FROM order_material_events marker WHERE marker.id = ? AND marker.order_id = o.id AND marker.operation_key = ?)`;
  const currentSelection = `${consentContext}
      JOIN customer_addresses addr ON addr.customer_id = c.id AND addr.locality_id = binding.delivery_locality_id
      WHERE (${eligible}) AND o.revision = ? AND q.quote_revision = ? AND policy.version = ? AND addr.id = ? AND addr.revision = ?
        AND length(trim(addr.recipient_name)) > 0 AND length(trim(addr.contact_phone)) >= 5
        AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`;
  const r = await db.batch([
    // The unique event acquires one exact, still-eligible consent context.
    db.prepare(`INSERT INTO order_material_events (id, order_id, event_type, actor_type, actor_id, reason, after_json, operation_key, created_at)
      SELECT ?, o.id, 'quote_accepted', 'customer', ?, 'accepted_exact_terms_and_pickup',
        json_object('quote_revision',q.quote_revision,'policy_version',policy.version,'locale',?), ?, ? ${currentSelection}`)
      .bind(id, p.ref, v.displayed_locale, key, at, ...guardParams(p, ref), v.expected_order_revision, v.expected_quote_revision,
        v.policy_version, v.recipient_address_id, v.recipient_address_revision, key),
    // Use the existing accepted-order recipient snapshot, omitting residential
    // details because this flow is warehouse pickup, not doorstep delivery.
    db.prepare(`INSERT INTO accepted_order_address_snapshots (order_id, customer_id, source_address_id, label, recipient_name, contact_phone,
      locality_id, locality_label_tj, locality_label_ru, street_details, delivery_note, captured_at)
      SELECT o.id, o.customer_id, addr.id, 'warehouse_pickup', addr.recipient_name, addr.contact_phone,
        binding.delivery_locality_id, binding.pickup_city_label_tj, binding.pickup_city_label_ru,
        NULL, NULL, ? FROM orders o JOIN customer_addresses addr ON addr.customer_id = o.customer_id AND addr.id = ? AND addr.revision = ?
      JOIN custom_quote_checkout_bindings binding ON binding.order_id = o.id AND binding.quote_revision = o.active_quote_revision
        AND binding.delivery_locality_id = addr.locality_id WHERE ${applied}`).bind(at, v.recipient_address_id, v.recipient_address_revision, id, key),
    db.prepare(`INSERT INTO custom_quote_checkout_acceptances (quote_id, order_id, customer_id, order_snapshot_id, policy_version,
      selected_address_revision, displayed_locale, accepted_at, operation_key)
      SELECT q.id, o.id, o.customer_id, o.id, binding.policy_version, ?, ?, ?, ? FROM orders o
      JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
      JOIN custom_quote_checkout_bindings binding ON binding.quote_id = q.id WHERE ${applied}`)
      .bind(v.recipient_address_revision, v.displayed_locale, at, key, id, key),
    db.prepare(`UPDATE quote_versions SET status = 'accepted', accepted_at = ?, auto_renew = 0
      WHERE id = (SELECT a.quote_id FROM custom_quote_checkout_acceptances a JOIN order_material_events m ON m.order_id = a.order_id
        AND m.operation_key = a.operation_key WHERE a.operation_key = ? AND m.id = ?)`).bind(at, key, id),
    // Awaiting payment is not a balance, receipt, or permission to pay. The
    // separate receiving/funds gate remains disabled by this operation.
    db.prepare(`UPDATE orders AS o SET order_status = 'awaiting_payment', payment_state = 'awaiting_payment', consent_revision = consent_revision + 1,
      revision = revision + 1, updated_at = ?, last_operation_key = ? WHERE ${applied}`).bind(at, key, id, key),
    db.prepare(`INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
      SELECT ?, ?, ?, ?, 'orders', o.id, ?, o.revision FROM orders o WHERE ${applied}`)
      .bind(key, actor, ACTION, digest, v.expected_order_revision, id, key),
    db.prepare(`INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome)
      SELECT ?, ?, 'order', m.order_id, 'applied' FROM order_material_events m WHERE m.id = ? AND m.operation_key = ?`)
      .bind(actor, ACTION, id, key),
  ]);
  if (r[0]?.meta.changes === 1) return { outcome: "applied", order_revision: v.expected_order_revision + 1 } as const;
  return await replay() ?? { outcome: "not_found" } as const;
}

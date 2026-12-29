// Owner issuer for exact reviewed Custom offers. Unlike the compatibility
// helper, this route never promotes caller cost/eligibility flags on send.
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { digestToken } from "../auth/credentials";
import { isOwner } from "../auth/owner-guard";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { prefixedHexId } from "../lib/ids";
import { quoteNoticeSource } from "../notifications/sources";
import { customCheckoutCosts, type CustomCheckoutCostInput } from "./checkout-costs";
import { recoverableFxGate } from "./checkout-fx-gate";
import { quarantinedSql } from "../recovery/gates";
import {
  customCheckoutCurrentDocs, customCheckoutCustomerEligible, customCheckoutNoExistingObligation, customCheckoutPolicyEligible,
  customCheckoutRouteJoins, customCheckoutValidOwner, newShopOrderAllowed, supplierProofOf,
} from "./checkout-authority";

const REVIEW = "order.verify_quote_source";
const SEND = "order.issue_reviewed_quote";
const revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1);
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const evidenceIdentifier = z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/);
export const supplierUrl = z.url({ protocol: /^https$/ }).min(8).max(500);
export const variantSpec = z.string().trim().min(1).max(240);
const sourceBody = z.object({
  expected_order_revision: revision.min(1), expected_draft_revision: revision.min(1),
  evidence_ref: evidenceIdentifier, source_unit_cost_minor: z.number().int().min(1).max(100_000_000),
  source_currency: z.enum(["CNY", "TJS", "USD"]), available_quantity: z.number().int().min(1).max(1000),
  parcel_grams: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
  parcel_cm3: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
  // The link and the exact choice on it: what is bought once the money came.
  source_url: supplierUrl, exact_variant_spec: variantSpec,
  observed_at: z.string().datetime({ offset: false }), valid_until: z.string().datetime({ offset: false }),
  exact_non_discounted_source_reviewed: z.literal(true), goods_and_shipment_terms_reviewed: z.literal(true),
}).strict();
const issueBody = z.object({
  expected_order_revision: revision.min(1), expected_draft_revision: revision.min(1), expected_quote_revision: revision,
  source_review: identifier, policy_version: revision.min(1), coverage_id: identifier, coverage_revision: revision.min(1),
  carrier_version: revision.min(1), delivery_locality_id: identifier, locality_link_revision: revision.min(1),
}).strict();
const localDraft = `FROM orders o JOIN customers c ON c.id = o.customer_id
  JOIN order_items item ON item.order_id = o.id AND item.customer_id = c.id AND item.line_no = 1
  JOIN quote_drafts draft ON draft.id = (SELECT d.id FROM quote_drafts d WHERE d.order_id = o.id
    AND d.status IN ('draft', 'pending_evidence') ORDER BY d.updated_at DESC, d.id DESC LIMIT 1)`;
const orderWithoutAuthority = `o.order_kind = 'custom_inquiry' AND o.contract_model = 'wakalah_agency'
  AND o.order_status IN ('inquiry_submitted', 'quote_pending', 'quote_ready', 'expired')
  AND draft.channel = 'custom_inquiry' AND draft.contract_model = 'wakalah_agency' AND draft.quantity = item.quantity
  AND (${customCheckoutNoExistingObligation})`;
const quoteReview = `JOIN custom_checkout_source_reviews review ON review.draft_id = draft.id AND review.draft_revision = draft.revision
    AND review.order_id = o.id AND review.verified_quantity >= item.quantity
  JOIN evidence_objects se ON se.id = review.supplier_evidence_ref AND se.kind = 'supplier_document'
    AND ${supplierProofOf("se", "review")} AND NOT ${quarantinedSql("evidence", "se.id")}`;
const reviewLive = `julianday(review.observed_at) <= julianday('now') AND julianday(review.valid_until) > julianday('now')`;

export async function recordOwnerQuoteSourceReview(db: D1Database, p: Principal, ref: string, key: string, raw: unknown) {
  const parsed = sourceBody.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" } as const;
  if (!isOwner(p)) return { outcome: "forbidden" } as const;
  const v = parsed.data;
  const auth = authorize(p, { action: REVIEW, resource: { type: "order" }, operationKey: key, expectedRevision: v.expected_order_revision });
  if (!auth.allow) return { outcome: auth.code } as const;
  const observed = Date.parse(v.observed_at), until = Date.parse(v.valid_until);
  if (!Number.isFinite(observed) || !Number.isFinite(until) || until <= observed) return { outcome: "invalid_request" } as const;
  const actor = actorLabel(p), id = prefixedHexId("csr");
  const digest = await digestToken(JSON.stringify([REVIEW, actor, ref, v]));
  const replay = async () => {
    const old = await journalEntry(db, key);
    if (!old) return null;
    if (old.actor !== actor || old.action !== REVIEW || old.payload_hash !== digest || old.resource_type !== "custom_checkout_source_reviews") {
      return { outcome: "operation_key_reused" } as const;
    }
    return { outcome: "replayed", source_review: old.resource_id } as const;
  };
  const old = await replay(); if (old) return old;
  const won = `EXISTS (SELECT 1 FROM custom_checkout_source_reviews WHERE id = ? AND operation_key = ?)`;
  const res = await db.batch([
    db.prepare(`INSERT INTO custom_checkout_source_reviews (id, draft_id, draft_revision, order_id, supplier_evidence_ref,
      source_unit_cost_minor, source_currency, verified_quantity, verified_parcel_grams, verified_parcel_cm3, source_url, exact_variant_spec, approved_by, observed_at, valid_until, operation_key)
      SELECT ?, draft.id, draft.revision, o.id, ev.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? ${localDraft}
      JOIN evidence_objects ev ON ev.id = ? AND ev.kind = 'supplier_document' AND ev.owner_kind = 'owner' AND ev.owner_ref = ?
        AND NOT ${quarantinedSql("evidence", "ev.id")}
      WHERE o.order_ref = ? AND o.revision = ? AND draft.revision = ? AND item.quantity <= ? AND ${orderWithoutAuthority}
        AND ${customCheckoutValidOwner} AND (${newShopOrderAllowed})
        AND julianday(?) <= julianday('now') AND julianday(?) > julianday('now')
        AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)
      ON CONFLICT DO NOTHING`)
      .bind(id, v.source_unit_cost_minor, v.source_currency, v.available_quantity, v.parcel_grams ?? null, v.parcel_cm3 ?? null, v.source_url, v.exact_variant_spec, p.ref, v.observed_at, v.valid_until, key,
        v.evidence_ref, p.ref, ref, v.expected_order_revision, v.expected_draft_revision, v.available_quantity,
        p.credentialId, p.ref, v.observed_at, v.valid_until, key),
    db.prepare(`INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
      SELECT ?, ?, ?, ?, 'custom_checkout_source_reviews', ?, 0, 1 WHERE ${won}`).bind(key, actor, REVIEW, digest, id, id, key),
    db.prepare(`INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome)
      SELECT ?, ?, 'quote_source', ?, 'applied' WHERE changes() = 1`).bind(actor, REVIEW, id),
  ]);
  if (res[0]?.meta.changes === 1) return { outcome: "applied", source_review: id } as const;
  return await replay() ?? { outcome: "state_conflict" } as const;
}

const validDraftAmounts = `draft.quoted_total_tjs_minor > 0 AND draft.service_fee_tjs_minor IS NOT NULL
  AND draft.shipping_estimate_tjs_minor IS NOT NULL AND draft.service_fee_tjs_minor < draft.quoted_total_tjs_minor
  AND draft.shipping_estimate_tjs_minor <= draft.quoted_total_tjs_minor - draft.service_fee_tjs_minor`;
const readiness = `${localDraft} ${quoteReview} JOIN custom_checkout_policy_versions policy ON (${customCheckoutPolicyEligible})
  ${customCheckoutRouteJoins}`;

const costingFields = `review.source_unit_cost_minor AS source_unit_minor, review.source_currency, item.quantity,
  o.revision, review.verified_parcel_grams, review.verified_parcel_cm3, cs.tariff_currency AS freight_currency, cs.billing_basis,
  cs.tariff_rate_minor, cs.min_charge_minor, draft.quoted_total_tjs_minor AS quoted_total_minor, draft.shipping_estimate_tjs_minor AS freight_deposit_minor,
  draft.service_fee_tjs_minor AS service_fee_minor, policy.entrusted_freight_approved, draft.expiry_hours, draft.updated_at AS priced_at`;

type ReadyRoute = CustomCheckoutCostInput & { policy_version: number; coverage_id: string; coverage_revision: number;
  carrier_version: number; delivery_locality_id: string; locality_link_revision: number; pickup_point_name: string; locality_tj: string; locality_ru: string };

export async function readOwnerQuoteCheckoutReadiness(db: D1Database, p: Principal, ref: string) {
  if (!isOwner(p)) return null;
  const current = await db.prepare(`SELECT o.revision AS order_revision, o.active_quote_revision AS quote_revision, draft.revision AS draft_revision,
    review.id AS source_review, review.source_url, review.exact_variant_spec, review.supplier_evidence_ref, review.prepared_by IS NOT NULL AS by_agent, (${validDraftAmounts}) AS has_amounts ${localDraft}
    LEFT JOIN custom_checkout_source_reviews review ON review.draft_id = draft.id AND review.draft_revision = draft.revision
      AND review.order_id = o.id AND (${reviewLive}) AND EXISTS (SELECT 1 FROM evidence_objects ev WHERE ev.id = review.supplier_evidence_ref
        AND ev.kind = 'supplier_document' AND ${supplierProofOf("ev", "review")} AND NOT ${quarantinedSql("evidence", "ev.id")})
    WHERE o.order_ref = ? AND ${orderWithoutAuthority} AND ${customCheckoutValidOwner}`)
    .bind(ref, p.credentialId, p.ref).first<{ order_revision: number; quote_revision: number; draft_revision: number; source_review: string | null;
      source_url: string | null; exact_variant_spec: string | null; supplier_evidence_ref: string | null; by_agent: number; has_amounts: number | null }>();
  if (!current) return null;
  const routes = await db.prepare(`SELECT policy.version AS policy_version, cov.id AS coverage_id, cov.revision AS coverage_revision,
      cs.version AS carrier_version, locality.id AS delivery_locality_id, map.revision AS locality_link_revision, cov.pickup_point_name,
      locality.label_tj AS locality_tj, locality.label_ru AS locality_ru, ${costingFields}
    ${readiness} WHERE o.order_ref = ? AND o.revision = ? AND draft.revision = ? AND ${orderWithoutAuthority}
      AND ${reviewLive} AND ${customCheckoutValidOwner} AND (${customCheckoutCustomerEligible}) AND (${newShopOrderAllowed})
    ORDER BY cs.priority ASC, locality.id ASC, cov.id ASC LIMIT 20`)
    .bind(ref, current.order_revision, current.draft_revision, p.credentialId, p.ref, ...customCheckoutCurrentDocs).all<ReadyRoute>();
  const checked = [];
  const at = new Date();
  const rates = new Map<string, ReturnType<typeof import("../pricing/quote").getLatestVerifiedFxRate>>();
  for (const r of routes.results) {
    const price = await customCheckoutCosts(db,r,at,rates);
    if (!price) continue;
    const {policy_version,coverage_id,coverage_revision,carrier_version,delivery_locality_id,locality_link_revision,pickup_point_name,locality_tj,locality_ru} = r;
    checked.push({policy_version,coverage_id,coverage_revision,carrier_version,delivery_locality_id,locality_link_revision,pickup_point_name,
      locality_tj,locality_ru,supplier_tjs_minor:price.supplier_tjs_minor,freight_tjs_minor:price.freight_tjs_minor,freight_mode:price.freight_mode});
  }
  return { ...current, by_agent: current.by_agent === 1, has_amounts: current.has_amounts === 1, pricing_unconfirmed: routes.results.length > 0 && checked.length === 0, routes: checked };
}

export async function issueOwnerReviewedQuote(db: D1Database, p: Principal, ref: string, key: string, raw: unknown) {
  const parsed = issueBody.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" } as const;
  if (!isOwner(p)) return { outcome: "forbidden" } as const;
  const v = parsed.data;
  const auth = authorize(p, { action: SEND, resource: { type: "order" }, operationKey: key, expectedRevision: v.expected_order_revision });
  if (!auth.allow) return { outcome: auth.code } as const;
  const actor = actorLabel(p), quote = prefixedHexId("qtv"), event = prefixedHexId("ome");
  const at = new Date().toISOString();
  const digest = await digestToken(JSON.stringify([SEND, actor, ref, v]));
  const nextQuote = v.expected_quote_revision + 1;
  const replay = async () => {
    const old = await journalEntry(db, key);
    if (!old) return null;
    if (old.actor !== actor || old.action !== SEND || old.payload_hash !== digest || old.resource_type !== "quote_versions") {
      return { outcome: "operation_key_reused" } as const;
    }
    return { outcome: "replayed", quote_revision: old.result_revision } as const;
  };
  const old = await replay(); if (old) return old;
  const issueEligible = `o.order_ref = ? AND o.revision = ? AND o.active_quote_revision = ? AND draft.revision = ?
    AND review.id = ? AND policy.version = ? AND cov.id = ? AND cov.revision = ? AND cs.version = ? AND locality.id = ? AND map.revision = ?
    AND ${orderWithoutAuthority} AND ${reviewLive} AND ${validDraftAmounts} AND ${customCheckoutValidOwner}
    AND (${customCheckoutCustomerEligible}) AND (${newShopOrderAllowed})
    AND julianday(review.valid_until) >= julianday(?, '+' || draft.expiry_hours || ' hours')
    AND julianday(policy.valid_until) >= julianday(?, '+' || draft.expiry_hours || ' hours')
    AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`;
  const issueParams = [ref, v.expected_order_revision, v.expected_quote_revision, v.expected_draft_revision, v.source_review, v.policy_version,
    v.coverage_id, v.coverage_revision, v.carrier_version, v.delivery_locality_id, v.locality_link_revision,
    p.credentialId, p.ref, ...customCheckoutCurrentDocs, at, at, key];
  const costing = await db.prepare(`SELECT ${costingFields} ${readiness} WHERE ${issueEligible}`).bind(...issueParams).first<CustomCheckoutCostInput>();
  const price = costing && await customCheckoutCosts(db,costing,new Date(at));
  if (!price) return await replay() ?? { outcome: "state_conflict" } as const;
  const due = new Date(Date.parse(at) + (costing?.expiry_hours ?? 0) * 3600000).toISOString();
  const sourceFxEligible = `(review.source_currency = 'TJS' OR EXISTS (SELECT 1 FROM fx_rates sf WHERE sf.id = ?
    AND sf.base_currency = review.source_currency AND sf.quote_currency = 'TJS' AND sf.rate_micros = ?
    AND julianday(sf.observed_at) <= julianday('now') AND julianday(sf.expires_at) >= julianday(?) AND ${recoverableFxGate("sf")}))`;
  const freightFxEligible = `(cs.tariff_currency = 'TJS' OR EXISTS (SELECT 1 FROM fx_rates ff WHERE ff.id = ?
    AND ff.base_currency = cs.tariff_currency AND ff.quote_currency = 'TJS' AND ff.rate_micros = ?
    AND julianday(ff.observed_at) <= julianday('now') AND julianday(ff.expires_at) >= julianday(?) AND ${recoverableFxGate("ff")}))`;
  const issued = `EXISTS (SELECT 1 FROM quote_versions winning WHERE winning.id = ? AND winning.order_id = o.id AND winning.operation_key = ?)`;
  const out = await db.batch([
    db.prepare(`INSERT INTO quote_versions (id, order_id, draft_id, quote_revision, supersedes_quote_id, channel, contract_model, sku_id,
      quantity, source_evidence_ref, source_unit_cost_minor, source_currency, shipping_estimate_tjs_minor, service_fee_tjs_minor,
      quoted_total_tjs_minor, currency, status, expiry_hours, auto_renew, issued_at, expires_at, issued_by_actor_type, issued_by_actor_id,
      material_change_reason, operation_key)
      SELECT ?, o.id, draft.id, ?, (SELECT previous.id FROM quote_versions previous WHERE previous.order_id = o.id AND previous.quote_revision = o.active_quote_revision),
        'custom_inquiry', 'wakalah_agency', item.sku_id, item.quantity, review.supplier_evidence_ref, review.source_unit_cost_minor,
        review.source_currency, draft.shipping_estimate_tjs_minor, draft.service_fee_tjs_minor, draft.quoted_total_tjs_minor, 'TJS', 'issued',
        draft.expiry_hours, 0, ?, strftime('%Y-%m-%dT%H:%M:%fZ', ?, '+' || draft.expiry_hours || ' hours'), 'owner', ?, NULL, ?
      ${readiness} WHERE ${issueEligible} AND ${sourceFxEligible} AND ${freightFxEligible}`)
      .bind(quote, nextQuote, at, at, p.ref, key, ...issueParams, price.supplier_fx_id, price.supplier_fx_micros, due,
        price.freight_fx_id, price.freight_fx_micros, due),
    db.prepare(`INSERT INTO custom_quote_checkout_bindings (quote_id, order_id, quote_revision, source_review_id, policy_version,
        delivery_locality_id, locality_link_revision, carrier_locality_id, carrier_locality_revision, carrier_id, carrier_version,
        coverage_id, coverage_revision, pickup_city_label_tj, pickup_city_label_ru, pickup_point_name, pickup_point_address, earliest_delivery_days, latest_delivery_days, delivery_deadline_at,
        supplier_original_minor, supplier_currency, supplier_tjs_minor, supplier_fx_id, supplier_fx_micros,
        freight_mode, freight_original_minor, freight_currency, freight_tjs_minor, freight_fx_id, freight_fx_micros)
      SELECT q.id, q.order_id, q.quote_revision, review.id, policy.version, locality.id, map.revision, loc.id, loc.revision, cs.id, cs.version,
        cov.id, cov.revision, locality.label_tj, locality.label_ru, cov.pickup_point_name, cov.pickup_point_address, cs.eta_min_days, cs.eta_max_days,
        strftime('%Y-%m-%dT%H:%M:%fZ', q.expires_at, '+' || cs.eta_max_days || ' days'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      FROM quote_versions q JOIN custom_checkout_source_reviews review ON review.id = ? AND review.draft_id = q.draft_id
      JOIN custom_checkout_policy_versions policy ON policy.version = ? ${customCheckoutRouteJoins}
      WHERE q.id = ? AND cov.id = ? AND locality.id = ? AND map.revision = ? AND q.operation_key = ?`)
      .bind(price.supplier_original_minor,price.supplier_currency,price.supplier_tjs_minor,price.supplier_fx_id,price.supplier_fx_micros,
        price.freight_mode,price.freight_original_minor,price.freight_currency,price.freight_tjs_minor,price.freight_fx_id,price.freight_fx_micros,
        v.source_review, v.policy_version, quote, v.coverage_id, v.delivery_locality_id, v.locality_link_revision, key),
    db.prepare(`UPDATE quote_versions SET status = 'superseded', auto_renew = 0 WHERE quote_revision = ? AND status IN ('issued','expired')
      AND accepted_at IS NULL AND order_id = (SELECT order_id FROM quote_versions WHERE id = ? AND operation_key = ?)`)
      .bind(v.expected_quote_revision, quote, key),
    db.prepare(`UPDATE quote_drafts SET status = 'issued', pending_reasons_json = '[]', revision = revision + 1, last_operation_key = ?, updated_at = ?
      WHERE id = (SELECT draft_id FROM quote_versions WHERE id = ? AND operation_key = ?)`).bind(key, at, quote, key),
    db.prepare(`UPDATE orders AS o SET order_status = 'quote_ready', procurement_state = 'quote_ready', active_quote_revision = ?,
      quoted_total_tjs_minor = (SELECT q.quoted_total_tjs_minor FROM quote_versions q WHERE q.id = ?), revision = revision + 1,
      last_operation_key = ?, updated_at = ? WHERE o.revision = ? AND ${issued}`)
      .bind(nextQuote, quote, key, at, v.expected_order_revision, quote, key),
    db.prepare(`INSERT INTO order_material_events (id, order_id, event_type, actor_type, actor_id, reason, after_json, evidence_ref, operation_key, created_at)
      SELECT ?, q.order_id, ?, 'owner', ?, 'verified_custom_review', json_object('quote_revision',q.quote_revision,'policy_version',a.policy_version),
        q.source_evidence_ref, ?, ? FROM quote_versions q JOIN custom_quote_checkout_bindings a ON a.quote_id = q.id WHERE q.id = ? AND q.operation_key = ?`)
      .bind(event, nextQuote === 1 ? "quote_issued" : "quote_reissued", p.ref, key, at, quote, key),
    // A created quote with a missing binding, order revision or material event
    // cannot create its non-null journal resource; D1 rolls back that batch.
    db.prepare(`INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
      SELECT ?, ?, ?, ?, 'quote_versions',
        (SELECT q.id FROM quote_versions q JOIN custom_quote_checkout_bindings a ON a.quote_id = q.id
         JOIN orders o ON o.id = q.order_id AND o.active_quote_revision = q.quote_revision AND o.last_operation_key = q.operation_key
         JOIN order_material_events m ON m.order_id = o.id AND m.id = ? AND m.operation_key = q.operation_key
         WHERE q.id = ?), ?, ? WHERE EXISTS (SELECT 1 FROM quote_versions WHERE id = ? AND operation_key = ?)`)
      .bind(key, actor, SEND, digest, event, quote, v.expected_quote_revision, nextQuote, quote, key),
    db.prepare(`INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome)
      SELECT ?, ?, 'quote', ?, 'applied' WHERE changes() = 1`).bind(actor, SEND, quote),
    ...await quoteNoticeSource(db, quote, p.ref, at),
  ]);
  if (out[0]?.meta.changes === 1) return { outcome: "applied", quote_revision: nextQuote } as const;
  return await replay() ?? { outcome: "state_conflict" } as const;
}

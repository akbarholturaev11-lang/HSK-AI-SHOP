// Panel plan, task 4.1. The part of a China order an agent does for the owner:
// it finds the goods and prepares the price, and after the purchase it moves
// the shipment. It reads what was ordered and never who ordered it: no name,
// phone, address, account or payment proof leaves this file. Sending the
// price, confirming money, buying and refunding are the owner's.
import type { SaveOrderRequest } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { journalEntry, pauseActive } from "../db";
import { prefixedHexId } from "../lib/ids";
import { convertToTjsMinor, getLatestVerifiedFxRate } from "../pricing/quote";
import { newShopOrderAllowed } from "../quotes/checkout-authority";
import { recoverableFxGate } from "../quotes/checkout-fx-gate";
import { CHECKOUT_TERMS_LIVE } from "../quotes/checkout-terms";
import { openDraft, quotableOrder } from "../quotes/owner-draft";
import { quarantinedSql } from "../recovery/gates";

type Denied = { outcome: "forbidden" | "not_found" | "paused" | "unauthorized" | "operation_key_reused" | "invalid_request" };
type Blocked = { outcome: "state_conflict"; reason: string };

// The price of the goods is looked at again after three days, like a LakLak price.
const REVIEW_LIFE_MS = 72 * 3_600_000;
const QUOTE_HOURS = 24;

export const LIVE_REVIEW = `EXISTS (SELECT 1 FROM quote_drafts d JOIN custom_checkout_source_reviews r ON r.draft_id = d.id AND r.draft_revision = d.revision
  WHERE d.order_id = o.id AND d.${openDraft} AND julianday(r.valid_until) > julianday('now'))`;
// A price can be sent only to a buyer with a connected channel.
export const REACHABLE = `EXISTS (SELECT 1 FROM customer_notification_guard g JOIN customer_notification_bindings n ON n.id = g.active_binding_id
  WHERE g.customer_id = o.customer_id AND n.status = 'active')`;
// What comes next, and whose turn it is. An agent acts on "quote" and "cargo".
// Before the contract terms are recorded no price can be sent, so none is asked for.
const TODO = `CASE WHEN o.order_status IN ('completed', 'cancelled') THEN 'closed'
  WHEN o.order_status IN ('inquiry_submitted', 'quote_pending') AND NOT ${REACHABLE} THEN 'buyer_connects_telegram'
  WHEN o.order_status IN ('inquiry_submitted', 'quote_pending') THEN CASE WHEN ${LIVE_REVIEW} THEN 'owner_sends_quote'
    WHEN ${CHECKOUT_TERMS_LIVE} THEN 'quote' ELSE 'owner_records_terms' END
  WHEN o.order_status IN ('quote_ready', 'expired') THEN 'buyer_answers'
  WHEN o.procurement_state = 'purchased' AND o.logistics_state IN ('not_started', 'cargo_accepted', 'in_transit') THEN 'cargo'
  WHEN o.procurement_state = 'purchased' AND o.logistics_state = 'arrived_tj'
    AND NOT EXISTS (SELECT 1 FROM cargo_parcels c WHERE c.order_ref = o.order_ref AND c.custody_state = 'released_to_warehouse') THEN 'cargo'
  WHEN o.procurement_state = 'purchased' THEN 'owner_hands_over'
  WHEN EXISTS (SELECT 1 FROM procurement_preparation_tasks t WHERE t.order_ref = o.order_ref) THEN 'owner_buys'
  ELSE 'buyer_pays' END`;

// A buyer may write a phone number or an account into the request. The agent
// does not need them; a link to the goods stays whole.
export const withoutContacts = (text: string | null) => text === null ? null
  : text.replace(/https?:\/\/\S+|@[A-Za-z0-9_]{4,}|\+?\d[\d\s().-]{7,}\d/g, (m) =>
    m.startsWith("http") || (!m.startsWith("@") && m.replace(/\D/g, "").length < 9) ? m : "…");

function reader(p: Principal) {
  return authorize(p, { action: "order.read_work", resource: { type: "order" } }).allow;
}

export async function listOrderWork(db: D1Database, p: Principal) {
  if (!reader(p)) return { outcome: "forbidden" } as const;
  const rows = await db.prepare(`SELECT * FROM (SELECT o.order_ref, ${TODO} AS todo, i.inquiry_description AS wanted, i.quantity, o.created_at
      FROM orders o JOIN order_items i ON i.order_id = o.id AND i.line_no = 1 WHERE o.order_kind = 'custom_inquiry')
    WHERE todo IN ('quote', 'cargo') ORDER BY created_at, order_ref LIMIT 50`).all<{ order_ref: string; todo: string; wanted: string | null; quantity: number; created_at: string }>();
  return { outcome: "ok", orders: rows.results.map((r) => ({ ...r, wanted: withoutContacts(r.wanted)?.slice(0, 200) ?? null })) } as const;
}

export async function readOrderWork(db: D1Database, p: Principal, ref: string) {
  if (!reader(p)) return { outcome: "forbidden" } as const;
  const [order, photos, quote, purchase, cargo] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT o.order_ref, ${TODO} AS todo, i.inquiry_description AS wanted, i.inquiry_preferences AS preferences,
      i.inquiry_source_url AS source_url, i.quantity, o.created_at
      FROM orders o JOIN order_items i ON i.order_id = o.id AND i.line_no = 1 WHERE o.order_ref = ? AND o.order_kind = 'custom_inquiry'`).bind(ref),
    db.prepare(`SELECT e.id FROM orders o JOIN order_items i ON i.order_id = o.id AND i.line_no = 1 JOIN json_each(i.attachment_evidence_ids) j
      JOIN evidence_objects e ON e.id = j.value WHERE o.order_ref = ? AND o.order_status IN ('inquiry_submitted', 'quote_pending')
        AND e.custom_reference_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AND NOT ${quarantinedSql("evidence", "e.id")} ORDER BY j.key`).bind(ref),
    db.prepare(`SELECT r.source_url, r.exact_variant_spec AS exact_variant, r.source_unit_cost_minor AS unit_cost_minor, r.source_currency AS currency,
      d.service_fee_tjs_minor, d.quoted_total_tjs_minor AS total_tjs_minor, d.status, r.valid_until
      FROM orders o JOIN quote_drafts d ON d.order_id = o.id JOIN custom_checkout_source_reviews r ON r.draft_id = d.id
      WHERE o.order_ref = ? ORDER BY r.observed_at DESC, r.id DESC LIMIT 1`).bind(ref),
    db.prepare(`SELECT s.source_url, s.exact_variant_spec AS exact_variant, s.quantity, a.external_order_id AS supplier_order, a.purchased_at
      FROM procurement_preparation_tasks t JOIN procurement_purchase_attempts a ON a.task_id = t.id AND a.status = 'confirmed_purchased'
      JOIN procurement_sources s ON s.id = a.source_id WHERE t.order_ref = ?`).bind(ref),
    db.prepare(`SELECT c.custody_state AS state, b.batch_code, c.tracking_code, c.accepted_at, c.dispatched_at, c.eta_at, c.arrived_at, c.released_at AS warehouse_at,
      s.provider_name AS carrier FROM cargo_parcels c JOIN cargo_batches b ON b.id = c.batch_id JOIN carrier_services s ON s.id = b.carrier_id
      WHERE c.order_ref = ? ORDER BY c.created_at DESC LIMIT 1`).bind(ref),
  ]);
  const o = order?.results[0];
  if (o === undefined) return { outcome: "not_found" } as const;
  // Ordered from a catalogue card: the seller's page saved with that variant.
  const sku = /\/p\/[a-z0-9-]+\?sku=(sku_[A-Za-z0-9_-]{22})$/.exec(String(o.source_url ?? ""))?.[1];
  const catalog = sku === undefined ? null : await db.prepare(`SELECT s.verified_url AS seller_url, s.source_price_minor / 100.0 AS price_cny, s.observed_at AS seen_at,
      k.variant_attributes AS attributes, k.pack_qty FROM supplier_sources s JOIN skus k ON k.id = s.sku_id
    WHERE s.sku_id = ? AND s.status = 'ACTIVE' AND s.currency = 'CNY' ORDER BY s.observed_at DESC, s.id LIMIT 1`).bind(sku)
    .first<{ seller_url: string; price_cny: number; seen_at: string; attributes: string; pack_qty: number }>();
  return { outcome: "ok", order: {
    ...o, wanted: withoutContacts(o.wanted as string | null), preferences: withoutContacts(o.preferences as string | null),
    photos: (photos?.results ?? []).map((r) => r.id), quote: quote?.results[0] ?? null, purchase: purchase?.results[0] ?? null, cargo: cargo?.results[0] ?? null,
    catalog: catalog === null ? null : { ...catalog, attributes: JSON.parse(catalog.attributes) as Record<string, string> },
  } } as const;
}

type Quote = NonNullable<SaveOrderRequest["quote"]>;
export interface PreparedQuote { goods_tjs: number; fee_tjs: number; total_tjs: number; valid_until: string }

// The server multiplies by the owner's rate; the agent never sends a total.
export async function prepareQuote(db: D1Database, p: Principal, ref: string, key: string, v: Quote):
Promise<{ outcome: "saved"; quote: PreparedQuote } | Denied | Blocked> {
  const auth = authorize(p, { action: "order.prepare_quote", resource: { type: "order" }, operationKey: key });
  if (!auth.allow) return { outcome: auth.code === "paused" ? "paused" : "forbidden" };
  const actor = actorLabel(p), action = "order.prepare_quote";
  const digest = await digestToken(JSON.stringify([action, actor, ref, v]));
  const earlier = async () => {
    const old = await journalEntry(db, key);
    if (!old) return null;
    if (old.actor !== actor || old.action !== action || old.payload_hash !== digest || old.result === null) return { outcome: "operation_key_reused" } as const;
    return { outcome: "saved", quote: JSON.parse(old.result) as PreparedQuote } as const;
  };
  const before = await earlier();
  if (before) return before;
  if (await pauseActive(db, ["automation", "new_orders"])) return { outcome: "paused" };

  const now = new Date();
  const at = now.toISOString(), until = new Date(now.getTime() + REVIEW_LIFE_MS).toISOString();
  const [terms, orders, grants, proofs] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${CHECKOUT_TERMS_LIVE} AS live`),
    db.prepare(`SELECT o.id, o.revision, i.quantity, d.id AS draft_id, COALESCE(d.revision, 0) AS draft_revision
      FROM orders o JOIN order_items i ON i.order_id = o.id AND i.line_no = 1
      LEFT JOIN quote_drafts d ON d.id = (SELECT id FROM quote_drafts WHERE order_id = o.id AND ${openDraft} ORDER BY updated_at DESC, id DESC LIMIT 1)
      WHERE ${quotableOrder}`).bind(ref),
    // The owner whose passkey connected this agent answers for its work.
    db.prepare(`SELECT opr.id FROM operators opr WHERE opr.status = 'active' AND opr.id = COALESCE(
      (SELECT owner_ref FROM mcp_oauth_grants WHERE 'shop-mcp:' || id = ?),
      (SELECT substr(actor, 7) FROM operation_journal WHERE resource_type = 'auth_credentials' AND resource_id = ? AND actor GLOB 'owner:*'))`).bind(p.ref, p.credentialId),
    db.prepare(`SELECT e.id, EXISTS (SELECT 1 FROM custom_checkout_source_reviews r WHERE r.supplier_evidence_ref = e.id) AS used FROM evidence_objects e
      WHERE e.id = ? AND e.kind = 'supplier_document' AND e.owner_kind = 'agent' AND e.owner_ref = ? AND NOT ${quarantinedSql("evidence", "e.id")}`).bind(v.evidence_id, p.ref),
  ]);
  const order = orders?.results[0] as { id: string; revision: number; quantity: number; draft_id: string | null; draft_revision: number } | undefined;
  const owner = grants?.results[0]?.id as string | undefined;
  if (order === undefined) return { outcome: "not_found" };
  if (owner === undefined) return { outcome: "unauthorized" };
  if (terms?.results[0]?.live !== 1) return { outcome: "state_conflict", reason: "owner_records_contract_terms" };
  if (proofs?.results[0] === undefined || proofs.results[0].used === 1) return { outcome: "state_conflict", reason: "needs_new_supplier_document" };
  if (v.available_qty < order.quantity) return { outcome: "state_conflict", reason: "not_enough_stock" };

  const unit = Math.round(v.unit_cost * 100), goods = unit * order.quantity;
  const rate = await getLatestVerifiedFxRate(db, v.currency, now);
  const usable = rate !== null && (v.currency === "TJS" || (Date.parse(rate.expires_at) > now.getTime() + QUOTE_HOURS * 3_600_000 &&
    await db.prepare(`SELECT 1 FROM fx_rates f WHERE f.id = ? AND ${recoverableFxGate("f")}`).bind(rate.id).first() !== null));
  if (!usable) return { outcome: "state_conflict", reason: "exchange_rate_unavailable_try_later" };
  const goodsTjs = convertToTjsMinor(goods, rate.rate_micros), fee = Math.round(v.service_fee_tjs * 100), total = goodsTjs + fee;
  const quote: PreparedQuote = { goods_tjs: goodsTjs / 100, fee_tjs: fee / 100, total_tjs: total / 100, valid_until: until };

  const draftId = order.draft_id ?? prefixedHexId("qdr"), next = order.draft_revision + 1, reviewId = prefixedHexId("csr");
  const gate = `EXISTS (SELECT 1 FROM orders o WHERE ${quotableOrder} AND o.id = ? AND o.revision = ?) AND (${newShopOrderAllowed})
    AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'automation' AND active = 1)
    AND EXISTS (SELECT 1 FROM auth_credentials a WHERE a.id = ? AND a.principal_ref = ? AND a.principal_kind = 'agent' AND a.revoked_at IS NULL
      AND julianday(a.expires_at) > julianday('now')) AND NOT EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`;
  const gateParams = [ref, order.id, order.revision, p.credentialId, p.ref, key];
  // The carrier is paid by the buyer on delivery, so the Shop's total has no freight.
  const amounts = [v.evidence_id, unit, v.currency, 0, fee, total, QUOTE_HOURS];
  const won = "EXISTS (SELECT 1 FROM quote_drafts WHERE id = ? AND revision = ? AND last_operation_key = ?)";
  const wonParams = [draftId, next, key];
  const res = await db.batch([
    order.draft_id === null
      ? db.prepare(`INSERT INTO quote_drafts (id, order_id, channel, contract_model, quantity, source_evidence_ref, source_unit_cost_minor, source_currency,
          shipping_estimate_tjs_minor, service_fee_tjs_minor, quoted_total_tjs_minor, expiry_hours, pending_reasons_json, cost_verified, halal_eligible, auto_renew,
          status, updated_by_actor_type, updated_by_actor_id, revision, last_operation_key, created_at, updated_at)
          SELECT ?, ?, 'custom_inquiry', 'wakalah_agency', ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, 0, 0, 'draft', 'agent', ?, 1, ?, ?, ?
          WHERE ${gate} AND NOT EXISTS (SELECT 1 FROM quote_drafts WHERE order_id = ? AND ${openDraft})`)
        .bind(draftId, order.id, order.quantity, ...amounts, p.ref, key, at, at, ...gateParams, order.id)
      : db.prepare(`UPDATE quote_drafts SET source_evidence_ref = ?, source_unit_cost_minor = ?, source_currency = ?, shipping_estimate_tjs_minor = ?,
          service_fee_tjs_minor = ?, quoted_total_tjs_minor = ?, expiry_hours = ?, pending_reasons_json = '[]', status = 'draft', updated_by_actor_type = 'agent',
          updated_by_actor_id = ?, revision = ?, last_operation_key = ?, updated_at = ? WHERE id = ? AND revision = ? AND ${openDraft} AND ${gate}`)
        .bind(...amounts, p.ref, next, key, at, draftId, order.draft_revision, ...gateParams),
    db.prepare(`INSERT INTO custom_checkout_source_reviews (id, draft_id, draft_revision, order_id, supplier_evidence_ref, source_unit_cost_minor, source_currency,
        verified_quantity, verified_parcel_grams, verified_parcel_cm3, source_url, exact_variant_spec, approved_by, prepared_by, observed_at, valid_until, operation_key)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${won}`)
      .bind(reviewId, draftId, next, order.id, v.evidence_id, unit, v.currency, Math.min(v.available_qty, 1000), v.parcel_grams ?? null, v.parcel_cm3 ?? null,
        v.source_url, v.exact_variant, owner, p.ref, at, until, key, ...wonParams),
    db.prepare(`INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision, result)
        SELECT ?, ?, ?, ?, 'custom_checkout_source_reviews', ?, 0, 1, ? WHERE ${won}`)
      .bind(key, actor, action, digest, reviewId, JSON.stringify(quote), ...wonParams),
    db.prepare(`INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome) SELECT ?, ?, 'quote_source', ?, 'applied' WHERE ${won}`)
      .bind(actor, action, reviewId, ...wonParams),
  ]);
  if (res[0]?.meta.changes === 1) return { outcome: "saved", quote };
  return await earlier() ?? { outcome: "state_conflict", reason: "order_changed" };
}

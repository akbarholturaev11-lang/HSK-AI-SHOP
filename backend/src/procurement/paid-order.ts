// Panel plan, task 4.1. What happens to a China order after the money came
// (PLAN S07.03a, S09.02): a confirmed payment prepares the purchase, the owner
// buys and records the result once, an agent moves the shipment.
//
// Every step is one guarded write on the order row, so two people or a repeated
// request can never buy twice or move the same order in two directions.
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { payloadHash } from "../auth/operator";
import { digestToken } from "../auth/credentials";
import { isOwner } from "../auth/owner-guard";
import { authorize, type Principal } from "../auth/policy";
import type { DependentInsert, DependentUpdate } from "../db";
import { prefixedHexId } from "../lib/ids";
import { SHOP_CUSTOMER_NOTICE_SOURCE, type CustomerNoticeSource } from "../notifications/sources";
import { eventPayload, runUpdate, storedResult } from "../operations";
import { convertToTjsMinor } from "../pricing/quote";
import { quarantinedSql } from "../recovery/gates";

const evidenceId = z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/);
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1);

// 1688, Taobao, Tmall and Pinduoduo by name, any other shop by its host.
export function supplierPlatform(url: string): string {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  const known = [["1688.com", "1688"], ["taobao.com", "Taobao"], ["tmall.com", "Tmall"], ["pinduoduo.com", "Pinduoduo"], ["yangkeduo.com", "Pinduoduo"]] as const;
  return known.find(([domain]) => host === domain || host.endsWith(`.${domain}`))?.[1] ?? host.slice(0, 40);
}

// The notice belongs to the purchase or the parcel, while the write is on the order.
const notice = (kind: CustomerNoticeSource, key: string, resourceType: string, id: string): DependentInsert => ({
  table: "outbox_events",
  values: { operation_key: key, event_type: SHOP_CUSTOMER_NOTICE_SOURCE, resource_type: resourceType, resource_id: id, payload: eventPayload(SHOP_CUSTOMER_NOTICE_SOURCE, { kind }) },
});

// ---------------------------------------------------------------------------
// 1. The payment is confirmed: the purchase is ready.

export interface PreparedPurchase {
  taskId: string;
  rows: DependentInsert[];
}

// The buyer accepted an exact quote: goods, link, price and carrier were checked
// for it and pinned. An exact payment in time is all that was missing.
export async function preparePurchase(db: D1Database, p: Principal, quoteId: string | null, commit: {
  id: string; instructionId: string; orderRef: string; bankTxId: string; key: string;
}): Promise<PreparedPurchase | null> {
  if (quoteId === null) return null;
  const q = await db.prepare(`SELECT b.supplier_tjs_minor, b.freight_mode, b.freight_tjs_minor, b.supplier_currency,
      r.source_url, r.exact_variant_spec, r.source_unit_cost_minor, r.supplier_evidence_ref, q.quantity
    FROM custom_quote_checkout_bindings b
    JOIN custom_quote_checkout_acceptances a ON a.quote_id = b.quote_id
    JOIN quote_versions q ON q.id = b.quote_id AND q.status = 'accepted'
    JOIN custom_checkout_source_reviews r ON r.id = b.source_review_id
    WHERE b.quote_id = ? AND r.source_url IS NOT NULL AND r.exact_variant_spec IS NOT NULL`)
    .bind(quoteId).first<{ supplier_tjs_minor: number; freight_mode: string; freight_tjs_minor: number; supplier_currency: string;
      source_url: string; exact_variant_spec: string; source_unit_cost_minor: number; supplier_evidence_ref: string; quantity: number }>();
  if (q === null) return null;
  const taskId = prefixedHexId("ppt");
  const common = { revision: 1, last_operation_key: commit.key };
  return { taskId, rows: [{
    table: "procurement_preparation_tasks",
    values: {
      id: taskId, commit_id: commit.id, instruction_id: commit.instructionId, order_ref: commit.orderRef, bank_tx_id: commit.bankTxId,
      contract_kind: "custom_agency", status: "ready_to_purchase", currency: "TJS",
      verified_funds_minor: q.supplier_tjs_minor + (q.freight_mode === "entrusted_agency_funds" ? q.freight_tjs_minor : 0),
      source_verified: 1, spend_check_passed: 1, cancellation_check_passed: 1, automated_spend_allowed: 0, created_by: p.ref, ...common,
    },
  }, {
    table: "procurement_sources",
    values: {
      id: prefixedHexId("pcs"), task_id: taskId, supplier_platform: supplierPlatform(q.source_url), source_url: q.source_url,
      exact_variant_spec: q.exact_variant_spec, quantity: q.quantity, unit_cost_minor: q.source_unit_cost_minor, currency: q.supplier_currency,
      is_primary: 1, status: "verified_exact", evidence_ref: q.supplier_evidence_ref, prepared_by: p.ref, ...common,
    },
  }] };
}

// ---------------------------------------------------------------------------
// 2. The owner bought it, could not, or does not know yet.

export const RECORD_PURCHASE = "order.record_purchase";
const HOLD_PURCHASE = "order.hold_purchase";
export const purchaseResultBody = z.discriminatedUnion("result", [
  z.object({
    result: z.literal("purchased"), expected_order_revision: revision,
    // The number of the order at the supplier, and all that was paid for it in
    // the currency of the quote.
    supplier_order: z.string().trim().min(2).max(120), paid_minor: z.number().int().min(1).max(100_000_000),
    purchased_at: z.string().datetime({ offset: false }), evidence_ref: evidenceId,
  }).strict(),
  // The supplier's answer is unclear: buying again stays closed until it is known.
  z.object({ result: z.literal("unknown"), expected_order_revision: revision }).strict(),
  z.object({ result: z.literal("not_purchased"), expected_order_revision: revision }).strict(),
]);

interface PurchaseRow {
  id: string; procurement_state: string; task_id: string; source_id: string; warehouse: string;
  supplier_original_minor: number; supplier_currency: "CNY" | "TJS" | "USD"; supplier_tjs_minor: number; supplier_fx_micros: number;
  fee_minor: number; paid_minor: number; intention_id: string; quantity: number; attempt_id: string | null; attempt_revision: number | null;
}

export type PaidOrderOutcome<T> =
  | ({ outcome: "saved" } & T)
  | { outcome: "invalid_request" | "forbidden" | "not_found" | "state_conflict" | "revision_conflict" | "step_up_required" | "unauthorized" | "operation_key_reused" | "paused" };

const writeOutcome = (outcome: "conflict" | "revoked" | "paused" | "step_up_required" | "key_reused") => ({
  outcome: outcome === "conflict" ? "revision_conflict" as const : outcome === "revoked" ? "unauthorized" as const
    : outcome === "key_reused" ? "operation_key_reused" as const : outcome,
});

export interface PurchaseResult { state: "purchased" | "unknown" | "ready_to_purchase"; order_revision: number; over_minor?: number; unused_tjs_minor?: number }

export async function recordPurchaseResult(db: D1Database, p: Principal, ref: string, key: string, raw: unknown, receipt?: string):
Promise<PaidOrderOutcome<{ payload: PurchaseResult }>> {
  const parsed = purchaseResultBody.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" };
  if (!isOwner(p)) return { outcome: "forbidden" };
  const v = parsed.data;
  const bought = v.result === "purchased" ? v : null;
  if (bought && !receipt) return { outcome: "step_up_required" };
  if (bought && Date.parse(bought.purchased_at) > Date.now() + 60_000) return { outcome: "invalid_request" };
  const action = bought ? RECORD_PURCHASE : HOLD_PURCHASE;
  const auth = authorize(p, { action, resource: { type: "order" }, operationKey: key, expectedRevision: v.expected_order_revision });
  if (!auth.allow) return { outcome: auth.code === "not_found" ? "not_found" : "forbidden" };

  const row = await db.prepare(`SELECT o.id, o.procurement_state, t.id AS task_id, s.id AS source_id,
      b.pickup_point_name || ', ' || b.pickup_point_address AS warehouse, b.supplier_original_minor, b.supplier_currency, b.supplier_tjs_minor,
      b.supplier_fx_micros, q.service_fee_tjs_minor AS fee_minor, pay.exact_amount_tjs_minor AS paid_minor, pay.intention_id, q.quantity,
      a.id AS attempt_id, a.revision AS attempt_revision
    FROM orders o JOIN procurement_preparation_tasks t ON t.order_ref = o.order_ref AND t.status = 'ready_to_purchase'
    JOIN payment_instructions pay ON pay.id = t.instruction_id JOIN quote_versions q ON q.id = pay.custom_quote_id
    JOIN custom_quote_checkout_bindings b ON b.quote_id = q.id
    JOIN procurement_sources s ON s.id = (SELECT id FROM procurement_sources WHERE task_id = t.id AND status = 'verified_exact'
      ORDER BY is_primary DESC, created_at DESC, id DESC LIMIT 1)
    LEFT JOIN procurement_purchase_attempts a ON a.task_id = t.id AND a.status IN ('in_progress', 'outcome_unknown', 'confirmed_purchased')
    WHERE o.order_ref = ? AND o.order_kind = 'custom_inquiry'`).bind(ref).first<PurchaseRow>();
  if (row === null) return { outcome: "not_found" };

  const at = new Date().toISOString();
  const attemptId = row.attempt_id ?? prefixedHexId("ppa");
  const spent = bought ? convertToTjsMinor(bought.paid_minor, row.supplier_fx_micros) : 0;
  const over = bought ? bought.paid_minor - row.supplier_original_minor : 0;
  const unused = bought ? Math.max(0, row.supplier_tjs_minor - spent) : 0;
  const facts: DependentInsert["values"] = bought ? {
    status: "confirmed_purchased", external_order_id: bought.supplier_order, actual_cost_minor: bought.paid_minor, actual_currency: row.supplier_currency,
    actual_quantity: row.quantity, purchased_at: bought.purchased_at, evidence_ref: bought.evidence_ref, price_discrepancy_minor: over,
    fee_earned_minor: row.fee_minor, unused_principal_owed_minor: unused,
  } : { status: v.result === "unknown" ? "outcome_unknown" : "failed_not_purchased" };
  const rows: DependentInsert[] = [];
  const updates: DependentUpdate[] = [];
  if (row.attempt_id === null) {
    // "Not bought" says something only after a purchase was open.
    if (v.result !== "not_purchased") rows.push({ table: "procurement_purchase_attempts", values: {
      id: attemptId, task_id: row.task_id, source_id: row.source_id, approved_ceiling_minor: row.supplier_original_minor,
      approved_currency: row.supplier_currency, cargo_instructions: row.warehouse, total_customer_paid_minor: row.paid_minor,
      agreed_fee_minor: row.fee_minor, authorized_principal_minor: row.supplier_tjs_minor, owner_ref: p.ref, revision: 1, last_operation_key: key, ...facts,
    } });
  } else {
    updates.push({ table: "procurement_purchase_attempts", set: { ...facts, updated_at: at, revision: (row.attempt_revision ?? 1) + 1, last_operation_key: key },
      where: [{ column: "id", op: "=", value: row.attempt_id }, { column: "status", op: "=", value: "outcome_unknown" }] });
  }
  if (bought) {
    updates.push({ table: "payable_intentions", set: { state: "committed", disposition_ref: attemptId, resolved_at: at },
      where: [{ column: "id", op: "=", value: row.intention_id }] });
    rows.push(...purchaseLedger({ attemptId, orderRef: ref, key, actor: p.ref, evidence: bought.evidence_ref, at: bought.purchased_at,
      spent, principal: row.supplier_tjs_minor, fee: row.fee_minor }), notice("purchased", key, "procurement", attemptId));
  }
  const state = bought ? "purchased" : v.result === "unknown" ? "purchasing" : "quote_ready";
  const payload: PurchaseResult = { state: bought ? "purchased" : v.result === "unknown" ? "unknown" : "ready_to_purchase",
    order_revision: v.expected_order_revision + 1, ...(bought ? { over_minor: Math.max(0, over), unused_tjs_minor: unused } : {}) };
  let res;
  try {
    res = await runUpdate(db, {
      table: "orders", id: row.id, expectedRevision: v.expected_order_revision, resourceType: "order", credentialId: p.credentialId,
      operation: { key, actor: p.ref, action, payloadHash: await payloadHash(action, ref, v) },
      ...(receipt && bought ? { stepUpReceiptId: receipt } : {}),
      set: { procurement_state: state, ...(bought ? { order_status: "active", payment_state: "verified_paid" } : {}), updated_at: at },
      conditions: [{ column: "order_status", op: "=", value: "awaiting_payment" },
        { column: "procurement_state", op: "=", value: v.result === "not_purchased" ? "purchasing" : row.attempt_id ? "purchasing" : "quote_ready" }],
      ...(bought ? { requireExisting: [{ table: "evidence_objects", where: [{ column: "id", op: "=" as const, value: bought.evidence_ref },
        { column: "owner_kind", op: "=" as const, value: "owner" }, { column: "owner_ref", op: "=" as const, value: p.ref },
        { column: "custom_reference_intent_key", op: "is_null" as const }] }],
      requireAbsent: [{ table: "recovery_quarantine", where: [{ column: "ref_type", op: "=" as const, value: "evidence" },
        { column: "ref_id", op: "=" as const, value: bought.evidence_ref }, { column: "state", op: "=" as const, value: "OPEN" }] }] } : {}),
      rows, updates, audit: { result: v.result, ...(bought ? { paid_minor: bought.paid_minor, over_minor: Math.max(0, over) } : {}) }, result: payload,
    });
  } catch (err) {
    // A refund was approved for this order at the same moment.
    if (err instanceof Error && err.message.includes("purchase_not_after_refund_approval")) return { outcome: "state_conflict" };
    throw err;
  }
  if (res.outcome === "applied" || res.outcome === "replayed") return { outcome: "saved", payload: storedResult(res, (x) => x as PurchaseResult) ?? payload };
  if (res.outcome !== "conflict") return writeOutcome(res.outcome);
  const now = await db.prepare("SELECT revision FROM orders WHERE id = ?").bind(row.id).first<number>("revision");
  return { outcome: now === v.expected_order_revision ? "state_conflict" : "revision_conflict" };
}

// The buyer's money pays the supplier at the rate the buyer agreed to, and the
// fee is earned only now (S01.04). What was not spent stays owed to the buyer;
// what was spent above the agreed price is the Shop's own cost.
function purchaseLedger(e: { attemptId: string; orderRef: string; key: string; actor: string; evidence: string; at: string; spent: number; principal: number; fee: number }): DependentInsert[] {
  const book = (suffix: string, source: string, category: string, minor: number, cash = 0): DependentInsert => ({
    table: "ledger_entries", values: {
      id: prefixedHexId("led"), posting_key: `purchase_${suffix}_${e.attemptId}`, journal_group: `jgrp_${e.attemptId}`, direction: "custom_agency",
      source_kind: source, source_ref: e.attemptId, category, accounting_effect: minor > 0 ? "increase" : "decrease", signed_amount_minor: minor,
      currency: "TJS", entry_kind: "original", is_cash_movement: cash, order_id: e.orderRef, evidence_ref: e.evidence, actor_ref: e.actor,
      effective_at: e.at, revision: 1, last_operation_key: e.key,
    },
  });
  const covered = Math.min(e.spent, e.principal);
  return [
    book("cash", "supplier_purchase", "cash", -e.spent, 1),
    book("goods", "supplier_purchase", "agency_principal_liability", -covered),
    ...(e.spent > covered ? [book("over", "supplier_purchase", "operating_expense", e.spent - covered)] : []),
    ...(e.fee > 0 ? [book("feedue", "agency_fee", "agency_principal_liability", -e.fee), book("fee", "agency_fee", "agency_fee_revenue", e.fee)] : []),
  ];
}

// ---------------------------------------------------------------------------
// 3. The shipment: at the carrier in China, on the way, in Tajikistan, at the
//    pick-up warehouse.

export const CARGO_STAGES = ["accepted", "dispatched", "arrived", "warehouse"] as const;
type CargoStage = (typeof CARGO_STAGES)[number];
const STAGE = {
  accepted: { batch: "accepted", custody: "carrier_accepted", order: "cargo_accepted", time: "accepted_at" },
  dispatched: { batch: "dispatched", custody: "in_transit", order: "in_transit", time: "dispatched_at" },
  arrived: { batch: "arrived", custody: "arrived_unreleased", order: "arrived_tj", time: "arrived_at" },
  warehouse: { batch: "released", custody: "released_to_warehouse", order: "arrived_tj", time: "released_at" },
} as const;
const BATCH_ORDER = ["booked", "accepted", "dispatched", "arrived", "released"];
const custodyRank = (custody: string) => CARGO_STAGES.findIndex((s) => STAGE[s].custody === custody);

export interface CargoUpdate {
  stage: CargoStage; at: string; evidence_id: string; batch_code?: string | undefined; tracking_code?: string | undefined; eta_at?: string | undefined;
}
interface CargoRow {
  id: string; revision: number; item_id: string; quantity: number; carrier_id: string; locality_id: string; mode: string; purchased_at: string;
  parcel_id: string | null; batch_id: string | null; custody_state: string | null; parcel_revision: number | null; parcel_eta: string | null; parcels: number;
}

export async function recordCargo(db: D1Database, p: Principal, ref: string, key: string, v: CargoUpdate):
Promise<PaidOrderOutcome<{ payload: { order_ref: string; stage: CargoStage } }>> {
  const auth = authorize(p, { action: "order.move_shipment", resource: { type: "order" }, operationKey: key });
  if (!auth.allow) return { outcome: "forbidden" };
  if (Date.parse(v.at) > Date.now() + 60_000) return { outcome: "invalid_request" };
  const operation = { key, actor: p.ref, action: "order.move_shipment", payloadHash: await digestToken(JSON.stringify([ref, v])) };
  // An answer lost on the way: the order has moved on, so look for the first result.
  const before = await db.prepare("SELECT expected_revision FROM operation_journal WHERE operation_key = ?").bind(key).first<number>("expected_revision");
  const row = await db.prepare(`SELECT o.id, o.revision, i.id AS item_id, i.quantity, b.carrier_id, b.carrier_locality_id AS locality_id,
      s.service_mode AS mode, a.purchased_at, c.id AS parcel_id, c.batch_id, c.custody_state, c.revision AS parcel_revision, c.eta_at AS parcel_eta,
      (SELECT count(*) FROM cargo_parcels n WHERE n.order_ref = o.order_ref) AS parcels
    FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
    JOIN custom_quote_checkout_bindings b ON b.order_id = o.id AND b.quote_revision = o.active_quote_revision
    JOIN carrier_services s ON s.id = b.carrier_id
    JOIN procurement_preparation_tasks t ON t.order_ref = o.order_ref
    JOIN procurement_purchase_attempts a ON a.task_id = t.id AND a.status = 'confirmed_purchased'
    LEFT JOIN cargo_parcels c ON c.order_ref = o.order_ref AND c.item_ref = i.id
    WHERE o.order_ref = ? AND o.order_kind = 'custom_inquiry' AND o.procurement_state = 'purchased'
      AND (? = 1 OR (o.order_status = 'active' AND o.logistics_state IN ('not_started', 'cargo_accepted', 'in_transit', 'arrived_tj')))`)
    .bind(ref, before === null ? 0 : 1).first<CargoRow>();
  if (row === null) return { outcome: "not_found" };
  const proof = await db.prepare(`SELECT 1 FROM evidence_objects e WHERE e.id = ? AND e.kind = 'delivery_proof' AND e.owner_kind = ? AND e.owner_ref = ?
    AND NOT ${quarantinedSql("evidence", "e.id")}`).bind(v.evidence_id, p.kind, p.ref).first();
  if (proof === null) return { outcome: "invalid_request" };
  // Goods never go back a step, and one order travels as one parcel (S09.03b).
  if (before === null && (row.parcels > 1 || (row.custody_state !== null && custodyRank(row.custody_state) > CARGO_STAGES.indexOf(v.stage)))) return { outcome: "state_conflict" };

  const s = STAGE[v.stage];
  const at = new Date().toISOString();
  const code = (v.batch_code ?? v.tracking_code ?? ref).trim();
  const batch = row.batch_id !== null
    ? await db.prepare("SELECT id, carrier_id, status FROM cargo_batches WHERE id = ?").bind(row.batch_id).first<{ id: string; carrier_id: string; status: string }>()
    : await db.prepare("SELECT id, carrier_id, status FROM cargo_batches WHERE batch_code = ?").bind(code).first<{ id: string; carrier_id: string; status: string }>();
  if (batch !== null && batch.carrier_id !== row.carrier_id) return { outcome: "state_conflict" };
  const batchId = batch?.id ?? `cb_${(await digestToken(`cb:${code}`)).slice(0, 22)}`;
  const parcelId = row.parcel_id ?? `cp_${(await digestToken(`cp:${batchId}:${ref}`)).slice(0, 22)}`;
  const moved = { evidence_ref: v.evidence_id, [s.time]: v.at, ...(v.tracking_code ? { tracking_code: v.tracking_code } : {}), ...(v.eta_at ? { eta_at: v.eta_at } : {}), actor_ref: p.ref };
  const rows: DependentInsert[] = [];
  const updates: DependentUpdate[] = [];
  if (batch === null) rows.push({ table: "cargo_batches", values: { id: batchId, carrier_id: row.carrier_id, batch_code: code, destination_locality_id: row.locality_id,
    transport_mode: row.mode === "air" ? "air" : "land", status: s.batch, booked_at: row.purchased_at, ...moved, revision: 1, last_operation_key: key } });
  else if (BATCH_ORDER.indexOf(batch.status) <= BATCH_ORDER.indexOf(s.batch)) updates.push({ table: "cargo_batches",
    set: { status: s.batch, ...moved, updated_at: at }, where: [{ column: "id", op: "=", value: batchId }] });
  if (row.parcel_id === null) rows.push({ table: "cargo_parcels", values: { id: parcelId, batch_id: batchId, order_ref: ref, item_ref: row.item_id, component_code: "main",
    required_qty: row.quantity, affected_qty: row.quantity, parcel_code: (v.tracking_code ?? ref).slice(0, 80), custody_state: s.custody, booked_at: row.purchased_at,
    ...moved, revision: 1, last_operation_key: key } });
  else updates.push({ table: "cargo_parcels", set: { custody_state: s.custody, ...moved, updated_at: at, revision: (row.parcel_revision ?? 1) + 1, last_operation_key: key },
    where: [{ column: "id", op: "=", value: parcelId }] });
  const left = v.stage === "dispatched" && (row.custody_state === null || custodyRank(row.custody_state) < CARGO_STAGES.indexOf("dispatched"));
  const later = v.stage === "dispatched" && !left && v.eta_at !== undefined && row.parcel_eta !== null && Date.parse(v.eta_at) > Date.parse(row.parcel_eta);
  if (left) rows.push(notice("parcel_dispatched", key, "logistics", parcelId));
  if (later) rows.push(notice("delivery_delayed", key, "logistics", parcelId));

  const payload = { order_ref: ref, stage: v.stage };
  const res = await runUpdate(db, {
    table: "orders", id: row.id, expectedRevision: before ?? row.revision, resourceType: "logistics", credentialId: p.credentialId, operation,
    set: { logistics_state: s.order, updated_at: at }, rows, updates, audit: { stage: v.stage }, result: payload,
  });
  if (res.outcome === "applied" || res.outcome === "replayed") return { outcome: "saved", payload };
  return writeOutcome(res.outcome);
}

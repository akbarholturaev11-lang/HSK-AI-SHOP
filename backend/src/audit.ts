// Step 3.3. Redacted, append-only audit trail (PLAN S15.01a "attributable,
// redacted audit history"; S15.03a "audit sensitive access").
// The detail object is built only from allowlisted fields whose values are
// short enums, ids or numbers produced by server code. Free text from a
// request, a file or a supplier never reaches it. Every winning business
// write adds its row through operations/ (step 3.4).
import type { DependentInsert } from "./db";

export type AuditOutcome = "applied" | "read" | "denied";

// Allowed detail keys per action, with the value shape each may hold.
const DETAIL_FIELDS: Record<string, Record<string, "enum" | "int">> = {
  "credential.grant_catalog": {},
  "credential.grant_mcp_oauth": {},
  // Why remote agent access ended by itself: code_reused, refresh_reused, host_request.
  "credential.revoke": { reason: "enum" },
  // S04.01k–m, S15.03a. The buyer's own account. Never a name, phone or text.
  "support.create": { channel: "enum" },
  "support.answer": { status: "enum", replied: "int" },
  "account.save_address": {},
  "account.edit_address": {},
  "account.default_address": {},
  "account.edit_settings": { changed: "int" },
  "account.request_deletion": {},
  "evidence.upload": { kind: "enum", content_type: "enum", byte_size: "int" },
  "evidence.ticket": {},
  "evidence.read": {},
  // Step 3.4.
  "shop.set_pause": { scope: "enum", active: "int" },
  // Step 3.6. Durable jobs.
  "job.create": { kind: "enum", priority: "int" },
  "job.claim": { generation: "int", attempts: "int" },
  "job.renew": { generation: "int" },
  "job.checkpoint": { seq: "int", outputs: "int", effect: "enum" },
  "job.takeover": { generation: "int", from: "enum" },
  "job.release": { to: "enum" },
  "job.handback": { to: "enum" },
  "job.expire": { generation: "int", to: "enum" },
  "job.retry": { attempts: "int", to: "enum" },
  "job.block": { blocker: "enum" },
  "job.fail": { code: "enum" },
  "job.complete": {},
  "job.cancel": { from: "enum" },
  "job.unblock": {},
  // Step 3.8. Restore and reconciliation.
  "recovery.resolve": { kind: "enum", resolution: "enum" },
  "recovery.unlock": {},
  // Step 4.1. Canonical catalog.
  "product.create": { scope: "enum" },
  "product.set_categories": { count: "int" },
  "product.edit_text": { changed: "int" },
  "product.publish": {},
  "product.unpublish": {},
  "sku.resolve": { pack_qty: "int" },
  "sku.edit_names": { named: "int" },
  "offer.create": { channel: "enum" },
  "offer.edit": { channel: "enum", changed: "int" },
  "offer.observe_listing": { changed: "int", held: "int" },
  "offer.take_off_sale": {},
  "source.attach": { verified: "int" },
  "source.observe": { changed: "int" },
  "source.retire": {},
  "source.restore": { to_revision: "int" },
  "bundle.set_composition": { components: "int", version: "int" },
  // Step 5.2. SKU media provenance and review.
  "media.bind": { rights: "enum" },
  "media.review": { status: "enum", rights: "enum", accuracy: "enum" },
  // PLAN S12.04g. Product video and the catalog snapshot sent to HSK AI.
  "product.set_learning_tags": { count: "int" },
  "video.upload": { duration: "int", byte_size: "int" },
  "video.review": { status: "enum", rights: "enum", languages: "int" },
  "video.retire": {},
  "parent.send_snapshot": { outcome: "enum", offers: "int" },
  // Step 5.3. Periodic source monitoring cadence.
  "source.configure_monitor": { interval_hours: "int" },
  // Step 5.4. Scoped autonomous website publication.
  "offer.publish_website": { channel: "enum", margin_bps: "int" },
  // Step 10.1. Append-only financial ledger.
  "ledger.post": { category: "enum", direction: "enum", currency: "enum", amount_minor: "int" },
  "finance.owner_time": { scope: "enum" },
  "ledger.correct": { kind: "enum", category: "enum", currency: "enum", amount_minor: "int" },
  // Step 10.2. Finance settings versions and atomic capacity reservations.
  "finance.settings_update": { version: "int", min_margin_bps: "int", target_margin_bps: "int" },
  "capacity.reserve": { purpose: "enum", funding_source: "enum", amount_minor: "int" },
  "capacity.release": { to_state: "enum" },
  // Step 10.3. Cargo carriers, localities and storage day config (A04.1).
  "locality.create": { region_type: "enum" },
  "locality.toggle": { active: "int" },
  "marketing.private_draft": { state: "enum" },
  "recommendations.curate": { active: "int", version: "int" },
  "carrier.create": { service_mode: "enum", status: "enum", version: "int" },
  "carrier.update": { status: "enum", version: "int" },
  "carrier.coverage_set": { active: "int" },
  "carrier.coverage_verified": { active: "int", carrier_version: "int" },
  // Step 10.4. Verified FX rates and concluded Salam commercial quotes.
  "fx.record": { base_currency: "enum", rate_micros: "int" },
  "fx.record_bank": { base_currency: "enum", rate_micros: "int" },
  "quote.conclude_salam": { fixed_total_minor: "int", margin_bps: "int" },
  // Step 10.5. Single-transaction conditional reserve & payable intentions.
  "reserve.intention_create": { kind: "enum", total_minor: "int", residual_minor: "int" },
  "reserve.funds_mark": { certainty: "enum" },
  "reserve.dispose": { to_state: "enum" },
  "reserve.expire": { to_state: "enum" },
  // Step 10.6. Versioned lawful receiving methods & C06/C07 instructions.
  "receiving.create": { active: "int", verified: "int", version: "int" },
  "receiving.activate_method": { active: "int", version: "int" },
  "receiving.deactivate_method": { active: "int", version: "int" },
  "receiving.prepare_draft": { active: "int", verified: "int", version: "int" },
  "receiving.update": { active: "int", verified: "int", version: "int" },
  "payment.issue_instruction": { screen: "enum", amount_minor: "int", rm_version: "int" },
  "payment.submit_receipt": { status: "enum" },
  // Step 10.7. Owner-only A06.2 actual bank evidence reconciliation.
  "payment.reconcile_bank": {
    status: "enum",
    amount_minor: "int",
    shortfall_minor: "int",
    excess_minor: "int",
    is_late: "int",
  },
  "payment.reject_receipt": { reason: "enum" },
  "payment.flag_ambiguous": { count: "int" },
  "payment.settle_excess_refund": { amount_minor: "int" },
  // Step 10.8. Atomic matched-receipt commit to ledger, outbox & procurement task guard.
  "payment.commit_receipt": { status: "enum", amount_minor: "int", task_created: "int", ready: "int" },
  // Step 11.1. A03.3 exact source preparation & owner-only manual purchase.
  "procurement.prepare_source": { is_primary: "int", unit_cost_minor: "int" },
  "procurement.start_purchase": { ceiling_minor: "int" },
  "procurement.mark_unknown": { status: "enum" },
  "procurement.confirm_purchase": { actual_cost_minor: "int", fee_earned_minor: "int", unused_owed_minor: "int" },
  "procurement.cancel_purchase": { refund_owed_minor: "int" },
  // Panel plan 4.1. The owner's record of a purchase and the shipment after it.
  "refund.record_payback": { amount_minor: "int", status: "enum" },
  "order.record_purchase": { result: "enum", paid_minor: "int", over_minor: "int" },
  "order.hold_purchase": { result: "enum" },
  "order.move_shipment": { stage: "enum" },
  "order.prepare_quote": { source_currency: "enum", total_minor: "int" },
  // Step 11.2. Cargo batches, parcel custody & verified vs schematic tracking (A04.2).
  "logistics.batch_create": { mode: "enum" },
  "logistics.kit_define": { components: "int" },
  "logistics.parcel_attach": { affected_qty: "int", cost_minor: "int" },
  "logistics.parcel_event": { kind: "enum", custody_state: "enum" },
  // Step 11.3. Warehouse release, carrier identification & handover (C09.1, A04.3).
  "logistics.release_prepare": { status: "enum", id_mode: "enum" },
  "logistics.reviewed_pickup": { status: "enum", id_mode: "enum" },

  "logistics.release_mode": { mode: "enum", status: "enum" },
  "logistics.release_reminder": { status: "enum" },
  "logistics.release_handover": { mode: "enum" },
  // Step 11.4. Single handover intent, optional carrier delivery & direct fee consent (C09.2).
  "logistics.carrier_request": { state: "enum" },
  "logistics.carrier_request_sent": { state: "enum" },
  "logistics.carrier_quote": { state: "enum" },
  "logistics.carrier_accept": { state: "enum" },
  "logistics.carrier_dispatch_unknown": { state: "enum" },
  "logistics.carrier_dispatch_not_sent": { state: "enum" },
  "logistics.carrier_choose_pickup": { state: "enum" },
  "logistics.carrier_dispatch_confirmed": { state: "enum" },
  "logistics.intent_open": { mode: "enum", state: "enum", fee_minor: "int" },
  "logistics.intent_consent": { state: "enum", fee_minor: "int" },
  "logistics.intent_dispatch": { state: "enum" },
  "logistics.intent_withdraw": { state: "enum" },
  "logistics.intent_switch": { mode: "enum", state: "enum" },
  // Step 11.5. Common per-unit receipt authority & 24h/72h/storage notices (C09.3).
  "logistics.receipt_open": { total_units: "int" },
  "logistics.receipt_confirm": { source: "enum", qty_received: "int", qty_disputed: "int", status: "enum" },
  "logistics.receipt_notice": { count: "int" },
  "logistics.storage_exception": { status: "enum" },
  // Step 12.1. Return/cancellation cases & support fallback (C10.1-C10.4, A05.1).
  "cases.open": { route: "enum", reason: "enum", support_assisted: "int" },
  "cases.refund_complete": { amount_minor: "int", status: "enum" },
  // Step 12.4. Refund payout execution & destination versioning (A06.3).
  "refunds.destination_register": { version: "int" },
  "refunds.destination_review": { version: "int", status: "enum" },
  "cases.owner_review": { status: "enum" },
  "refund.approve_reviewed_return": { status: "enum", amount_minor: "int" },
  "refund.record_reviewed_transfer": { status: "enum", amount_minor: "int" },
  "refunds.approve": { amount_minor: "int", source: "enum", destination_version: "int" },
  "refunds.transfer_initiate": { attempt: "int", destination_version: "int" },
  "refunds.transfer_unknown": { attempt: "int" },
  "refunds.transfer_failed": { attempt: "int" },
  "refunds.transfer_confirm": { amount_minor: "int", obligations_ended: "int" },
  // Step 13.1. Shop-owned stock lots & FIFO movements (A02.4).
  "stock.lot_post": { qty: "int", unit_cost_minor: "int", custody: "enum" },
  "stock.fifo_allocate": { mode: "enum", qty: "int" },
  "stock.lot_freeze": { status: "enum" },
  // Step 13.3. Manual LakLak marketplace facts & commission profiles.
  "laklak.fact_ingest": { kind: "enum", channel: "enum" },
  "laklak.commission_profile": { rate_bps: "int" },
  // Tasks 18.3–18.5: P7 reward campaigns, per-unit Pro QR claims & milestone coupons.
  "rewards.campaign_create": { kind: "enum", max_grants: "int", budget_minor: "int" },
  "rewards.campaign_state": { state: "enum" },
  "rewards.unit_mint": { count: "int" },
  "rewards.unit_claim": { outcome: "enum" },
  "rewards.unit_reconcile": { outcome: "enum" },
  "rewards.coupon_load": { count: "int" },
  "rewards.milestone_claim": { outcome: "enum" },
};

const ENUM_VALUE = /^[a-z][a-z0-9_./-]{0,40}$/;
const RESOURCE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface AuditEvent {
  actor: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: AuditOutcome;
  detail?: Record<string, string | number>;
}

export function auditDetail(action: string, detail: Record<string, string | number> = {}): string {
  const allowed = DETAIL_FIELDS[action];
  if (allowed === undefined) throw new Error(`no audit allowlist for ${action}`);
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(detail)) {
    const shape = allowed[key];
    if (shape === "enum" && typeof value === "string" && ENUM_VALUE.test(value)) out[key] = value;
    else if (shape === "int" && typeof value === "number" && Number.isSafeInteger(value)) out[key] = value;
    else throw new Error(`audit field ${key} not allowed for ${action}`);
  }
  return JSON.stringify(out);
}

// A resource id that is not well formed (for example a probe with injected
// text) is recorded as "invalid", never verbatim.
export function safeResourceId(id: string): string {
  return RESOURCE_ID.test(id) ? id : "invalid";
}

function values(e: AuditEvent): Record<string, string> {
  return {
    actor: e.actor,
    action: e.action,
    resource_type: e.resourceType,
    resource_id: safeResourceId(e.resourceId),
    outcome: e.outcome,
    detail: auditDetail(e.action, e.detail),
  };
}

// For a guarded write: commits only if the guard won.
export function auditInsert(e: AuditEvent): DependentInsert {
  return { table: "audit_events", values: values(e) };
}

export async function recordAudit(db: D1Database, e: AuditEvent): Promise<void> {
  const v = values(e);
  await db
    .prepare("INSERT INTO audit_events (actor, action, resource_type, resource_id, outcome, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(v.actor, v.action, v.resource_type, v.resource_id, v.outcome, v.detail)
    .run();
}

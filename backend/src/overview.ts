// Step 4.5. A01.1 overview: the read model behind the Shop section of the
// single admin panel (S11.01a four sections, S11.03a one owner queue).
//
// Every count comes from a canonical table read in this request. A count
// without canonical records is null (the whole demand section still is), so
// the panel shows "unknown" and never a zero it did not read.
//
// The single owner queue reads held work and current finance obligations from
// existing canonical records. It does not write, approve, or execute anything.
// Urgency then recorded age, with no inferred obligation deadlines.
import type { AdminOverview, AdminQueueItem, AdminSection, AdminSectionOverview, PauseState } from "@hsk-ai-shop/shared";
import { CATALOG_JOB_TARGETS, ownerQueueRecordRefSchema, pauseScopeSchema } from "@hsk-ai-shop/shared";
import { quarantinedSql } from "./recovery/gates";
import { OWED_TO_BUYERS } from "./refunds/payback";

export const QUEUE_LIMIT = 50;

// Section of a queued job, by what it acts on. Decided by default: catalog
// records go to Products, money records to Finance, marketing and analysis
// to Demand, everything else (orders, batches, quotes, cargo, carriers) to
// Orders/Batches, which owns cargo and carriers as children (S11.01a).
const PRODUCT_TARGETS = new Set<string>(CATALOG_JOB_TARGETS);
const FINANCE_TARGETS = new Set(["payment", "refund", "payout", "reserve", "ledger", "settlement"]);
const DEMAND_TARGETS = new Set(["campaign", "recommendation", "analysis", "demand"]);

export function sectionOfTarget(targetKind: string, priority: number): AdminSection {
  if (PRODUCT_TARGETS.has(targetKind)) return "products";
  if (FINANCE_TARGETS.has(targetKind)) return "finance";
  if (DEMAND_TARGETS.has(targetKind) || priority === 4) return "demand";
  return "orders";
}

function unavailable(section: AdminSection, keys: readonly string[]): AdminSectionOverview {
  return { section, available: false, counts: Object.fromEntries(keys.map((k) => [k, null])), as_of: null };
}

// Listed so the panel lays out the same slots before the module exists.
const PENDING_DEMAND = ["requests_open", "unmet_searches"] as const;

interface OrderCounts {
  open: number;
  to_quote: number;
  to_purchase: number;
  in_transit: number;
  at_warehouse: number;
  batches_open: number;
  support_open: number;
}

async function orderCounts(db: D1Database): Promise<OrderCounts> {
  const row = await db.prepare(
    `SELECT
       (SELECT count(*) FROM orders WHERE order_status NOT IN ('completed', 'cancelled', 'expired')) AS open,
       (SELECT count(*) FROM orders WHERE order_status IN ('inquiry_submitted', 'quote_pending')) AS to_quote,
       -- Paid and not bought yet: the purchase opens with the payment (task 4.1).
       (SELECT count(*) FROM procurement_preparation_tasks t JOIN orders o ON o.order_ref = t.order_ref
          WHERE o.order_status IN ('awaiting_payment', 'active') AND o.procurement_state NOT IN ('purchased', 'exception')) AS to_purchase,
       (SELECT count(*) FROM orders WHERE order_status = 'active' AND logistics_state IN ('cargo_accepted', 'in_transit')) AS in_transit,
       (SELECT count(*) FROM orders WHERE order_status = 'active'
          AND logistics_state IN ('arrived_tj', 'ready_for_collection', 'delivery_requested')) AS at_warehouse,
       (SELECT count(*) FROM cargo_batches WHERE status <> 'released') AS batches_open,
       (SELECT count(*) FROM support_cases WHERE status <> 'resolved') AS support_open`,
  ).first<OrderCounts>();
  if (row === null) throw new Error("count query returned no row");
  return row;
}

interface ProductCounts {
  products_draft: number;
  products_published: number;
  products_unpublished: number;
  offers_published: number;
  offers_stale: number;
  sources_need_check: number;
}

async function productCounts(db: D1Database, now: string): Promise<ProductCounts> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT count(*) FROM products WHERE status = 'DRAFT') AS products_draft,
         (SELECT count(*) FROM products WHERE status = 'PUBLISHED') AS products_published,
         (SELECT count(*) FROM products WHERE status = 'UNPUBLISHED') AS products_unpublished,
         (SELECT count(*) FROM offers WHERE status = 'PUBLISHED') AS offers_published,
         (SELECT count(*) FROM offers WHERE status = 'PUBLISHED'
            AND (availability_state = 'unknown' OR observed_at IS NULL OR expires_at IS NULL OR expires_at <= ?1)) AS offers_stale,
         (SELECT count(*) FROM supplier_sources WHERE status = 'ACTIVE'
            AND (verification_state <> 'VERIFIED' OR expires_at <= ?1)) AS sources_need_check`,
    )
    .bind(now)
    .first<ProductCounts>();
  if (row === null) throw new Error("count query returned no row");
  return row;
}

interface QueueRow {
  source: "job" | "receipt" | "refund" | "payback";
  id: string;
  kind: string;
  target_kind: string;
  target_ref: string;
  state: string;
  priority: number;
  blocker_code: string | null;
  external_effect_state: string;
  created_at: string;
  order_ref: string | null;
  case_ref: string | null;
  queue_total: number;
}

const WAITS_ON_OWNER = `state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED')
  AND (external_effect_state = 'UNKNOWN' OR state = 'BLOCKED' OR (state = 'RUNNING' AND lease_owner_kind = 'owner'))`;

function queueItem(r: QueueRow, nowMs: number): AdminQueueItem {
  const elapsed = Math.floor((nowMs - Date.parse(r.created_at)) / 1000);
  const fields = {
    priority: r.priority, created_at: r.created_at, age_seconds: Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0,
    blocker_code: r.blocker_code, target_ref: r.target_ref,
  };
  if (r.source === "receipt" && r.order_ref) return {
    ...fields, action_id: `payment:${r.id}`, job_id: null, section: "finance", kind: "payment_receipt_review",
    target_kind: "payment", order_ref: r.order_ref, reason: r.blocker_code ? "blocked" : "receipt_pending",
  };
  if (r.source === "refund" && r.order_ref && r.case_ref) return {
    ...fields, action_id: `refund:${r.id}`, job_id: null, section: "finance", kind: "refund_review", target_kind: "refund",
    order_ref: r.order_ref, case_ref: r.case_ref, reason: r.external_effect_state === "UNKNOWN" ? "effect_unknown" : "refund_pending",
  };
  if (r.source === "payback" && r.order_ref) return {
    ...fields, action_id: `payback:${r.id}`, job_id: null, section: "finance", kind: "buyer_payback", target_kind: "refund",
    order_ref: r.order_ref, reason: "refund_pending",
  };
  if (r.source !== "job") throw new Error("missing canonical queue reference");
  const order = ownerQueueRecordRefSchema.safeParse(r.order_ref);
  return {
    ...fields, action_id: `job:${r.id}`, job_id: r.id, section: sectionOfTarget(r.target_kind, r.priority),
    kind: r.kind, target_kind: r.target_kind,
    ...(order.success ? { order_ref: order.data } : {}),
    reason: r.external_effect_state === "UNKNOWN" ? "effect_unknown" : r.state === "BLOCKED" ? "blocked" : "owner_holding",
  };
}

// Exact finance work that waits for the owner. The queue and the finance counts
// read the same rows, so the two can never disagree.
const OBLIGATIONS = `
       -- One review per instruction, not one per attached image. In particular a
       -- legitimate late receipt can coexist with an expired instruction.
       SELECT 'receipt' AS source, p.id, 'payment_receipt_review' AS kind, 'payment' AS target_kind,
         o.order_ref AS target_ref, 'OPEN' AS state, 2 AS priority,
         CASE WHEN max(e.id IS NOT NULL) = 0 THEN 'receipt_evidence_unavailable' END AS blocker_code,
         'NONE' AS external_effect_state, min(r.submitted_at) AS created_at, o.order_ref, NULL AS case_ref
       FROM payment_instruction_receipts r JOIN payment_instructions p ON p.id = r.instruction_id
       JOIN orders o ON o.order_ref = p.order_ref AND o.customer_id = r.submitted_by
       LEFT JOIN evidence_objects e ON e.id = r.evidence_ref AND e.kind = 'payment_receipt'
         AND e.owner_kind = 'customer' AND e.owner_ref = o.customer_id AND NOT ${quarantinedSql("evidence", "e.id")}
       WHERE o.order_kind = 'custom_inquiry' AND p.screen_code = 'C07' AND p.payment_state <> 'verified_paid'
         AND r.status = 'pending_owner_verification'
       GROUP BY p.id, o.order_ref
       UNION ALL
       -- Exact existing Custom finance record. Approval is not transfer, and
       -- recorded age is not a due date. Non-authoritative in-flight work waits.
       SELECT 'refund', r.id, 'refund_review', 'refund', r.id, 'OPEN',
         CASE WHEN r.status = 'unknown_reconciling' OR k.status = 'refunded'
           OR r.transfer_evidence_ref IS NOT NULL OR r.verified_at IS NOT NULL THEN 0 ELSE 1 END,
         NULL, CASE WHEN r.status = 'unknown_reconciling' OR k.status = 'refunded'
           OR r.transfer_evidence_ref IS NOT NULL OR r.verified_at IS NOT NULL THEN 'UNKNOWN' ELSE 'NONE' END,
         r.created_at, o.order_ref, k.id
       FROM refund_intents r JOIN return_cases k ON k.id = r.case_id AND k.authorized_customer_ref = r.customer_id
       JOIN orders o ON o.order_ref = k.order_ref AND o.customer_id = r.customer_id
       WHERE r.contract_kind = 'custom_agency' AND r.entitlement_source = 'agency_12_3'
         AND k.contract_kind = 'custom_agency' AND o.order_kind = 'custom_inquiry'
         AND r.status IN ('approved_pending', 'unknown_reconciling')
       UNION ALL
       -- A buyer who cancelled named an account: the owner checks it and approves.
       SELECT 'refund', x.case_id, 'refund_review', 'refund', x.case_id, 'OPEN', 1, NULL, 'NONE', k.created_at, x.order_ref, x.case_id
       FROM return_cases k JOIN owner_pre_purchase_return_refund_basis x ON x.case_id = k.id
       WHERE k.status = 'active' AND k.route = 'pre_purchase_cancellation'
         AND NOT EXISTS (SELECT 1 FROM owner_reviewed_refund_bindings b WHERE b.case_id = k.id)
       UNION ALL
       SELECT 'payback', owed.id, 'buyer_payback', 'refund', owed.id, 'OPEN', 1, NULL, 'NONE', owed.since, owed.order_ref, NULL
       FROM (${OWED_TO_BUYERS}) owed`;

async function financeCounts(db: D1Database): Promise<{ payments_to_confirm: number; refunds_due: number }> {
  const row = await db.prepare(`WITH obligations AS (${OBLIGATIONS}) SELECT count(*) FILTER (WHERE source = 'receipt') AS payments_to_confirm,
    count(*) FILTER (WHERE source IN ('refund', 'payback')) AS refunds_due FROM obligations`).first<{ payments_to_confirm: number; refunds_due: number }>();
  if (row === null) throw new Error("count query returned no row");
  return row;
}

async function ownerQueue(db: D1Database, nowMs: number): Promise<AdminOverview["queue"]> {
  const rows = await db.prepare(
    `WITH obligations AS (${OBLIGATIONS}
     ), actions AS (
       SELECT * FROM obligations
       UNION ALL
       SELECT 'job', j.id, j.kind, j.target_kind, j.target_ref, j.state, j.priority, j.blocker_code,
         j.external_effect_state, j.created_at,
         -- Use a proven record, never hand a raw job target to the Quotes route.
         -- An old public ref and an internal ID may not select different orders.
         CASE WHEN j.target_kind = 'order' THEN (
           SELECT CASE WHEN count(*) = 1 THEN max(CASE WHEN o.order_kind = 'custom_inquiry'
             AND o.contract_model = 'wakalah_agency'
             AND EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.customer_id = o.customer_id
               AND i.line_no = 1 AND i.inquiry_description IS NOT NULL) THEN o.order_ref END) END
           FROM orders o WHERE o.id = j.target_ref OR o.order_ref = j.target_ref
         ) END, NULL
       FROM agent_jobs j WHERE ${WAITS_ON_OWNER}
         AND NOT EXISTS (SELECT 1 FROM obligations o WHERE o.kind = j.kind AND o.target_kind = j.target_kind
           AND o.id = j.target_ref AND (j.external_effect_state <> 'UNKNOWN' OR o.external_effect_state = 'UNKNOWN'))
     )
     SELECT actions.*, count(*) OVER () AS queue_total FROM actions
     ORDER BY priority ASC, created_at ASC, source ASC, id ASC LIMIT ?`,
  ).bind(QUEUE_LIMIT).all<QueueRow>();
  return { total: rows.results[0]?.queue_total ?? 0, items: rows.results.map((r) => queueItem(r, nowMs)) };
}

async function pauses(db: D1Database): Promise<PauseState[]> {
  const rows = await db
    .prepare("SELECT id, active, revision, reason, changed_at FROM shop_pauses ORDER BY id")
    .all<{ id: string; active: number; revision: number; reason: string | null; changed_at: string | null }>();
  return rows.results.map((r) => ({
    scope: pauseScopeSchema.parse(r.id),
    active: r.active === 1,
    revision: r.revision,
    reason: r.reason,
    changed_at: r.changed_at,
  }));
}

export async function readOverview(db: D1Database, now: Date = new Date()): Promise<AdminOverview> {
  const at = now.toISOString();
  const [products, orders, finance, queue, pauseStates] = await Promise.all([
    productCounts(db, at), orderCounts(db), financeCounts(db), ownerQueue(db, now.getTime()), pauses(db)]);
  return {
    generated_at: at,
    sections: [
      { section: "products", available: true, counts: { ...products }, as_of: at },
      { section: "orders", available: true, counts: { ...orders }, as_of: at },
      { section: "finance", available: true, counts: { ...finance }, as_of: at },
      unavailable("demand", PENDING_DEMAND),
    ],
    queue,
    pauses: pauseStates,
  };
}

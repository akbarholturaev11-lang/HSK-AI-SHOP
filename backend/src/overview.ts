// Step 4.5. A01.1 overview: the read model behind the Shop section of the
// single admin panel (S11.01a four sections, S11.03a one owner queue).
//
// Every count comes from a canonical table read in this request. A section
// whose records do not exist yet (orders, finance, demand) is reported as
// unavailable with every count null, so the panel shows "unknown" and never
// a zero it did not read. Each section is filled in by its own task as its
// module lands.
//
// The owner queue lists only jobs that wait on the owner: an external effect
// that must be reconciled, a blocked job, or a job the owner has taken over.
// Queued, running, retrying and finished automated work is excluded. Urgent
// first (priority class), then oldest. One action id per job.
import type { AdminOverview, AdminQueueItem, AdminSection, AdminSectionOverview, PauseState } from "@hsk-ai-shop/shared";
import { pauseScopeSchema } from "@hsk-ai-shop/shared";

export const QUEUE_LIMIT = 50;

// Section of a queued job, by what it acts on. Decided by default: catalog
// records go to Products, money records to Finance, marketing and analysis
// to Demand, everything else (orders, batches, quotes, cargo, carriers) to
// Orders/Batches, which owns cargo and carriers as children (S11.01a).
const PRODUCT_TARGETS = new Set(["product", "sku", "offer", "source", "bundle", "category", "intake"]);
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

// Counts each later section will fill in. Listed so the panel lays out the
// same slots before and after the module exists.
export const PENDING_COUNTS = {
  orders: ["needs_action", "open", "batches_open"],
  finance: ["payments_to_confirm", "refunds_due", "payouts_pending"],
  demand: ["requests_open", "unmet_searches"],
} as const;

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
  id: string;
  kind: string;
  target_kind: string;
  target_ref: string;
  state: string;
  priority: number;
  lease_owner_kind: string | null;
  blocker_code: string | null;
  external_effect_state: string;
  created_at: string;
}

const WAITS_ON_OWNER = `state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT', 'BLOCKED')
  AND (external_effect_state = 'UNKNOWN' OR state = 'BLOCKED' OR (state = 'RUNNING' AND lease_owner_kind = 'owner'))`;

function queueItem(r: QueueRow, nowMs: number): AdminQueueItem {
  const reason = r.external_effect_state === "UNKNOWN" ? "effect_unknown" : r.state === "BLOCKED" ? "blocked" : "owner_holding";
  return {
    action_id: `job:${r.id}`,
    job_id: r.id,
    section: sectionOfTarget(r.target_kind, r.priority),
    kind: r.kind,
    target_kind: r.target_kind,
    target_ref: r.target_ref,
    reason,
    blocker_code: r.blocker_code,
    priority: r.priority,
    created_at: r.created_at,
    age_seconds: Math.max(0, Math.floor((nowMs - Date.parse(r.created_at)) / 1000)),
  };
}

async function ownerQueue(db: D1Database, nowMs: number): Promise<AdminOverview["queue"]> {
  const total = await db.prepare(`SELECT count(*) AS n FROM agent_jobs WHERE ${WAITS_ON_OWNER}`).first<{ n: number }>();
  const rows = await db
    .prepare(
      `SELECT id, kind, target_kind, target_ref, state, priority, lease_owner_kind, blocker_code, external_effect_state, created_at
       FROM agent_jobs WHERE ${WAITS_ON_OWNER}
       ORDER BY priority ASC, created_at ASC, id ASC LIMIT ?`,
    )
    .bind(QUEUE_LIMIT)
    .all<QueueRow>();
  return { total: total?.n ?? 0, items: rows.results.map((r) => queueItem(r, nowMs)) };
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
  const [products, queue, pauseStates] = await Promise.all([productCounts(db, at), ownerQueue(db, now.getTime()), pauses(db)]);
  return {
    generated_at: at,
    sections: [
      { section: "products", available: true, counts: { ...products }, as_of: at },
      unavailable("orders", PENDING_COUNTS.orders),
      unavailable("finance", PENDING_COUNTS.finance),
      unavailable("demand", PENDING_COUNTS.demand),
    ],
    queue,
    pauses: pauseStates,
  };
}

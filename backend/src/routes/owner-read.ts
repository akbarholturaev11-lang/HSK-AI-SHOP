// S07.04a / S11.03a: read-only owner projections. This router is mounted under
// the existing owner-only middleware; it carries no mutation or provider I/O.
import { Hono } from "hono";
import { OPERATION_KEY_HEADER, operationKeySchema, type OwnerCustomRequestQueue, type OwnerLakLakSnapshot } from "@hsk-ai-shop/shared";
import { authorize } from "../auth/policy";
import { fail, sameOriginWrite, type AppEnv } from "../http";
import { getCurrentFinanceSettings } from "../finance/capacity";
import { getLakLakReconciliationSummary } from "../laklak";
import { CUSTOM_SOURCING_EVENT, prepareCustomSourcing } from "../outbox/custom-sourcing";

export const ownerRead = new Hono<AppEnv>();

ownerRead.get("/marketplace/laklak/summary", async (c) => {
  // Defense in depth: no owner token means no ledger access, even if remounted.
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  const period = c.req.query("period");
  if (period !== undefined && period !== "today" && period !== "week" && period !== "month") return fail(c, "invalid_request");
  const to = new Date();
  const from = period === undefined ? undefined : new Date(Date.UTC(
    to.getUTCFullYear(), to.getUTCMonth(), period === "month" ? 1 : to.getUTCDate() - (period === "week" ? 6 : 0),
  ));
  const source = await getLakLakReconciliationSummary(c.env.SHOP_DB, undefined, { to, ...(from ? { from } : {}) });
  const latest = source.latestStockProjection;
  const hasFinancialEvidence = source.latestFinancialFactAt !== null;
  // A partial total, no stock evidence and unsupplied fees must not read as
  // verified zero. Only describe the last SKU observation, never total stock.
  const completeAmounts = hasFinancialEvidence && !source.hasUnknownAmount;
  const result: OwnerLakLakSnapshot = {
    currency: "TJS",
    sale_count: source.saleCount,
    return_count: source.returnCount,
    settlement_count: source.settlementCount,
    gross_sales_minor: completeAmounts ? source.totalGrossSalesMinor : null,
    returns_minor: completeAmounts ? source.totalReturnsMinor : null,
    known_fees_minor: hasFinancialEvidence ? source.totalKnownFeesMinor : null,
    settlements_minor: completeAmounts ? source.totalSettlementsMinor : null,
    receivable_minor: period === undefined && completeAmounts ? source.receivableOutstandingMinor : null,
    has_unknown_fee: source.hasUnknownFee,
    latest_financial_fact_at: source.latestFinancialFactAt,
    latest_stock: latest.sku !== null && latest.eventAt !== null
      ? { sku: latest.sku, quantity: latest.qty, observed_at: latest.eventAt }
      : null,
  };
  return c.json(result, 200);
});

ownerRead.get("/queue/custom-requests", async (c) => {
  const principal = c.get("principal");
  if (principal?.kind !== "owner") return fail(c, "forbidden");
  const decision = authorize(principal, { action: "order.read", resource: { type: "order" } });
  if (!decision.allow) return fail(c, decision.code);
  // These are already recorded, open requests; nothing is enqueued, priced,
  // sent or accepted by viewing them. No customer IDs or private media refs.
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT o.order_ref AS public_ref, i.inquiry_description AS text, i.quantity,
            o.created_at, o.order_status AS status,
            CASE WHEN e.planned_at IS NOT NULL THEN 'prepared'
                 WHEN e.id IS NOT NULL THEN 'pending' ELSE 'not_available' END AS sourcing
     FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id
     LEFT JOIN outbox_events e ON e.resource_id = o.id AND e.resource_type = 'order' AND e.event_type = ?
     WHERE o.order_kind = 'custom_inquiry' AND o.order_status IN ('inquiry_submitted', 'quote_pending')
       AND i.item_kind = 'custom_inquiry' AND i.line_no = 1 AND i.inquiry_description IS NOT NULL
     ORDER BY o.created_at ASC, o.id ASC LIMIT 51`,
  ).bind(CUSTOM_SOURCING_EVENT).all<OwnerCustomRequestQueue["requests"][number]>();
  const result: OwnerCustomRequestQueue = { requests: rows.results.slice(0, 50), has_more: rows.results.length > 50 };
  return c.json(result, 200);
});

// Owner explicitly prepares one internal job; viewing the queue never starts it.
ownerRead.post("/queue/custom-requests/:ref/prepare", async (c) => {
  if (!sameOriginWrite(c)) return fail(c, "forbidden");
  const principal = c.get("principal");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const ref = c.req.param("ref");
  if (!key.success || !/^[A-Z0-9-]{8,64}$/.test(ref)) return fail(c, "invalid_request");
  const result = await prepareCustomSourcing(c.env.SHOP_DB, principal, ref, key.data);
  if (result.outcome === "prepared") return c.json({ sourcing: "prepared" }, 200);
  if (result.outcome === "not_found") return fail(c, "not_found");
  if (result.outcome === "forbidden") return fail(c, "forbidden");
  return fail(c, "state_conflict");
});

ownerRead.get("/operations/history", async (c) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  const view = c.req.query("view") ?? "important";
  if (view === "audit") {
    if(c.get("principal").via==="bridge")return fail(c,"forbidden");
    const rows=await c.env.SHOP_DB.prepare(`SELECT at AS created_at, outcome,
      CASE WHEN action LIKE 'payment.%' OR action LIKE 'receiving.%' THEN 'payment'
        WHEN action LIKE 'refund.%' OR action LIKE 'refunds.%' OR action LIKE 'cases.%' THEN 'returns'
        WHEN action LIKE 'stock.%' OR action LIKE 'catalog.%' OR action LIKE 'offer.%' THEN 'products'
        WHEN action LIKE 'carrier.%' OR action LIKE 'logistics.%' THEN 'delivery'
        WHEN action LIKE 'marketing.%' OR action LIKE 'links.%' THEN 'marketing'
        WHEN action LIKE 'order.%' OR action LIKE 'quote.%' THEN 'orders'
        ELSE 'access' END AS category
      FROM audit_events
      WHERE action LIKE 'payment.%' OR action LIKE 'receiving.%' OR action LIKE 'refund.%' OR action LIKE 'refunds.%'
        OR action LIKE 'cases.%' OR action LIKE 'stock.%' OR action LIKE 'catalog.%' OR action LIKE 'offer.%'
        OR action LIKE 'carrier.%' OR action LIKE 'logistics.%' OR action LIKE 'marketing.%' OR action LIKE 'links.%'
        OR action LIKE 'order.%' OR action LIKE 'quote.%' OR action LIKE 'auth.%' OR action LIKE 'shop.%'
      ORDER BY id DESC LIMIT 50`).all();
    return c.json({kind:"audit",items:rows.results},200,{"Cache-Control":"private, no-store"});
  }
  if (view === "reports") {
    const rows = await c.env.SHOP_DB.prepare(
      `SELECT grain, period_key, timezone, completeness, telegram_delivery_status, generated_at
       FROM deterministic_report_snapshots ORDER BY generated_at DESC, id DESC LIMIT 30`,
    ).all();
    return c.json({ kind: "reports", items: rows.results }, 200);
  }
  if (view === "quotas") {
    const rows = await c.env.SHOP_DB.prepare(
      `WITH kinds(resource_kind) AS (VALUES ('worker_requests'), ('d1_storage'), ('d1_reads'), ('r2_storage'),
         ('job_queue'), ('agent_health'), ('backup_freshness'))
       SELECT q.resource_kind, q.utilization_pct, q.status, q.measured_at
       FROM kinds JOIN resource_quota_snapshots q ON q.id = (
         SELECT newer.id FROM resource_quota_snapshots newer WHERE newer.resource_kind = kinds.resource_kind
         ORDER BY newer.measured_at DESC, newer.id DESC LIMIT 1
       ) ORDER BY q.resource_kind LIMIT 7`,
    ).all();
    return c.json({ kind: "quotas", items: rows.results }, 200);
  }
  if (view !== "important" && view !== "all" && view !== "telegram" && view !== "agent") return fail(c, "invalid_request");
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT id, revision, category, severity, channel, state, delivery_status, created_at,
            CASE WHEN canonical_action_path IN ('/admin/queue', '/admin/payments', '/admin/products', '/admin/catalog-jobs',
              '/admin/marketplace', '/admin/settings', '/admin/finance', '/admin/marketing', '/admin/demand')
              THEN canonical_action_path END AS action_path
     FROM owner_alerts
     WHERE CASE ?
       WHEN 'important' THEN severity IN ('critical', 'material') AND state <> 'RESOLVED'
       WHEN 'agent' THEN category IN ('job_failure', 'agent_health', 'source_degraded')
       WHEN 'telegram' THEN channel = 'telegram'
       ELSE 1 END
     ORDER BY created_at DESC, id DESC LIMIT 50`,
  ).bind(view).all();
  return c.json({ kind: "alerts", items: rows.results }, 200);
});


ownerRead.get("/finance/settings", async (c) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  const saved = await getCurrentFinanceSettings(c.env.SHOP_DB);
  // The policy's fallback margin constants are not a saved owner decision.
  if (saved.version === 0) return c.json({ settings: null }, 200);
  return c.json({ settings: {
    version: saved.version,
    budget_tjs_minor: saved.budget_tjs_minor,
    protected_reserve_tjs_minor: saved.protected_reserve_tjs_minor,
    min_margin_bps: saved.min_margin_bps,
    target_margin_bps: saved.target_margin_bps,
    effective_at: saved.effective_at,
  } }, 200);
});

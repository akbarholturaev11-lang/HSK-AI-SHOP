// S07.04a / S11.03a: read-only owner projections. This router is mounted under
// the existing owner-only middleware; it carries no mutation or provider I/O.
import { Hono } from "hono";
import { z } from "zod";
import { readOwnerWorkTime,saveOwnerWorkTime } from "../finance/owner-time";
import { quarantinedSql } from "../recovery/gates";
import { OPERATION_KEY_HEADER, operationKeySchema, type OwnerCustomRequestQueue, type OwnerLakLakSnapshot } from "@hsk-ai-shop/shared";
import { isOwner } from "../auth/owner-guard";
import { authorize } from "../auth/policy";
import { fail, type AppEnv } from "../http";
import { computeAvailableCapacity, getCurrentFinanceSettings } from "../finance/capacity";
import { formatRedactedFinanceCsv, queryVerifiedShopFinanceSummary } from "../finance/summary";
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
  // Photo IDs only for an open sourcing request. Actual bytes need a ticket.
  const referencePhotos = c.get("config").customReferenceTtlSeconds !== null
    ? `, (SELECT json_group_array(a.id) FROM (
      SELECT DISTINCT e.id FROM json_each(i.attachment_evidence_ids) j JOIN evidence_objects e ON j.value=e.id
      WHERE e.owner_kind='customer' AND e.owner_ref=o.customer_id AND e.custom_reference_intent_key=o.intent_key
        AND e.custom_reference_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now') AND NOT ${quarantinedSql("evidence","e.id")}
      ORDER BY e.id LIMIT 8) a) AS reference_photo_ids` : "";
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT o.order_ref AS public_ref, i.inquiry_description AS text, i.quantity,
            o.created_at, o.order_status AS status,
            CASE WHEN e.planned_at IS NOT NULL THEN 'prepared'
                 WHEN e.id IS NOT NULL THEN 'pending' ELSE 'not_available' END AS sourcing ${referencePhotos}
     FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id
     LEFT JOIN outbox_events e ON e.resource_id = o.id AND e.resource_type = 'order' AND e.event_type = ?
     WHERE o.order_kind = 'custom_inquiry' AND o.order_status IN ('inquiry_submitted', 'quote_pending')
       AND i.item_kind = 'custom_inquiry' AND i.line_no = 1 AND i.inquiry_description IS NOT NULL
     ORDER BY o.created_at ASC, o.id ASC LIMIT 51`,
  ).bind(CUSTOM_SOURCING_EVENT).all<OwnerCustomRequestQueue["requests"][number] & { reference_photo_ids?: string }>();
  const result: OwnerCustomRequestQueue = {
    requests: rows.results.slice(0, 50).map(({ reference_photo_ids, ...row }) => {
      const refs = reference_photo_ids ? z.array(z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/)).max(8)
        .safeParse(JSON.parse(reference_photo_ids)) : null;
      return { ...row, ...(refs?.success && refs.data.length ? { reference_photos: refs.data } : {}) };
    }), has_more: rows.results.length > 50,
  };
  return c.json(result, 200);
});

// Owner explicitly prepares one internal job; viewing the queue never starts it.
ownerRead.post("/queue/custom-requests/:ref/prepare", async (c) => {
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
            -- Alert texts stay private here; a product notice holds only its public name and price.
            CASE WHEN canonical_action_path GLOB '/admin/products?record=prd_*' OR dedupe_key = 'bank_rates' THEN title END AS title,
            CASE WHEN canonical_action_path GLOB '/admin/products?record=prd_*' OR dedupe_key = 'bank_rates' THEN summary END AS summary,
            CASE WHEN canonical_action_path IN ('/admin/queue', '/admin/payments', '/admin/products', '/admin/catalog-jobs',
              '/admin/marketplace', '/admin/settings', '/admin/finance', '/admin/marketing', '/admin/demand')
              OR canonical_action_path GLOB '/admin/products?record=prd_*'
              THEN canonical_action_path END AS action_path
     FROM owner_alerts
     WHERE CASE ?
       WHEN 'important' THEN severity IN ('critical', 'material') AND state <> 'RESOLVED'
       WHEN 'agent' THEN category IN ('job_failure', 'agent_health', 'source_degraded')
       WHEN 'telegram' THEN channel = 'telegram'
       ELSE 1 END
     ORDER BY created_at DESC, id DESC LIMIT 50`,
  ).bind(view).all<{ title: string | null; summary: string | null }>();
  const items = rows.results.map(({ title, summary, ...item }) => (title === null ? item : { ...item, title, summary }));
  return c.json({ kind: "alerts", items }, 200);
});


ownerRead.get("/finance/settings", async (c) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  // Opt in from the existing Shop Admin without changing the legacy read shape.
  const now = new Date();
  const capacity = c.req.query("include") === "capacity" ? await computeAvailableCapacity(c.env.SHOP_DB, now.toISOString()) : null;
  const saved = capacity?.settings ?? await getCurrentFinanceSettings(c.env.SHOP_DB);
  // The policy's fallback margin constants are not a saved owner decision.
  const settings = saved.version === 0 ? null : {
    version: saved.version,
    budget_tjs_minor: saved.budget_tjs_minor,
    protected_reserve_tjs_minor: saved.protected_reserve_tjs_minor,
    min_margin_bps: saved.min_margin_bps,
    target_margin_bps: saved.target_margin_bps,
    effective_at: saved.effective_at,
  };
  if (capacity === null) return c.json({ settings }, 200);
  const settingsEffective = saved.effective_at !== null && Date.parse(saved.effective_at) <= now.getTime();
  // Neither an empty ledger nor future/uncertain finance evidence can establish
  // coverage. The underlying accounting and new-commitment guards are unchanged.
  const liquidity_shortage = settingsEffective && capacity.funding_ready && capacity.has_recorded_tjs_cash
    && !capacity.has_unusable_tjs_capacity_evidence ? capacity.shortage_alert : null;
  return c.json({ settings, liquidity_shortage }, 200);
});

// A06.4 exact protected ledger activity. Each accounting category is
// displayed separately; a receipt and its liability are not added as profit.
ownerRead.get("/finance/shop-ledger",async(c)=>{
  const p=c.get("principal");
  if(!isOwner(p))return fail(c,"forbidden");
  const v=z.object({days:z.enum(["7","30","90"]).default("30"),currency:z.enum(["TJS","CNY","USD"]).default("TJS"),
    filter:z.enum(["all","cash","liability","expense","adjustment"]).default("all"),
    offset:z.string().regex(/^\d{1,4}$/).default("0")}).strict().safeParse(c.req.query());
  if(!v.success||Number(v.data.offset)%25)return fail(c,"invalid_request");
  const {days,currency,filter,offset}=v.data;
  const now=Date.now(),dushanbe=new Date(now+5*3_600_000);
  dushanbe.setUTCHours(0,0,0,0);
  const from=new Date(dushanbe.getTime()-5*3_600_000-(Number(days)-1)*86_400_000).toISOString();
  const to=new Date(now).toISOString();
  const r=await c.env.SHOP_DB.prepare(`WITH entries AS (
    SELECT l.id,l.category,l.entry_kind,l.accounting_effect,l.effective_at,l.signed_amount_minor,
      CASE WHEN l.is_cash_movement=1 AND l.entry_kind='original' THEN 1 ELSE 0 END AS cash_movement,
      CASE WHEN EXISTS (SELECT 1 FROM evidence_objects e WHERE e.id=l.evidence_ref AND e.custom_reference_intent_key IS NULL AND NOT ${quarantinedSql("evidence","e.id")})
        THEN 1 ELSE 0 END AS proof_available
    FROM ledger_entries l WHERE l.direction IN ('custom_agency','china_catalog','shared_unallocated') AND l.currency=?
      AND julianday(l.effective_at)>=julianday(?) AND julianday(l.effective_at)<=julianday(?)
      AND CASE ? WHEN 'cash' THEN l.category='cash'
        WHEN 'liability' THEN l.category IN ('customer_advance_liability','agency_principal_liability','refund_liability')
        WHEN 'expense' THEN l.category IN ('agency_principal_expense','operating_expense','seller_freight_expense','cogs')
        WHEN 'adjustment' THEN l.entry_kind IN ('correction','reversal') ELSE 1 END
    ORDER BY julianday(l.effective_at) DESC,l.id DESC LIMIT 26 OFFSET ?
  ) SELECT id,category,entry_kind,accounting_effect,effective_at,cash_movement,proof_available,
      CASE WHEN proof_available=1 THEN signed_amount_minor END AS amount_minor FROM entries`)
    .bind(currency,from,to,filter,Number(offset)).all();
  return c.json({items:r.results.slice(0,25),currency,from,to,next_offset:r.results.length>25&&Number(offset)<9975?Number(offset)+25:null},200,{"Cache-Control":"private, no-store"});
});


ownerRead.get("/finance/owner-work-time",async(c)=>{
  const input=c.req.queries("week");
  if(input&&input.length!==1)return fail(c,"invalid_request");
  const r=await readOwnerWorkTime(c.env.SHOP_DB,c.get("principal"),input?.[0]);
  if(r.outcome!=="ok")return fail(c,r.outcome);
  return c.json(r.value,200,{"Cache-Control":"private,no-store"});
});
ownerRead.post("/finance/owner-work-time",async(c)=>{
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));if(!key.success)return fail(c,"invalid_request");
  const r=await saveOwnerWorkTime(c.env.SHOP_DB,c.get("principal"),key.data,await c.req.json().catch(()=>null));
  if(r.outcome!=="ok")return fail(c,r.outcome);
  return c.json(r.value,200,{"Cache-Control":"private,no-store"});
});

const financeSummaryQuerySchema = z
  .object({
    period: z.enum(["today", "week", "month"]).default("week"),
    days: z.enum(["7", "30", "90"]).optional(),
    channel: z.enum(["all", "laklak", "china_aggregate", "china_catalog", "custom_agency"]).default("all"),
    currency: z.enum(["TJS", "CNY", "USD"]).default("TJS"),
  })
  .strict();

ownerRead.get("/finance/shop-summary", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const parsed = financeSummaryQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return fail(c, "invalid_request");
  const days = parsed.data.days ? (Number(parsed.data.days) as 7 | 30 | 90) : undefined;
  const { report, from, to, unverifiedProofCount, sharedUnallocatedCostMinor, ownerWorkTime } =
    await queryVerifiedShopFinanceSummary(c.env.SHOP_DB, p, {
      period: parsed.data.period,
      ...(days !== undefined ? { days } : {}),
      channel: parsed.data.channel,
      currency: parsed.data.currency,
      includeDirectOwnerTime: true,
    });
  return c.json(
    {
      from,
      to,
      ...(days !== undefined ? { days } : {}),
      unverified_proof_count: unverifiedProofCount,
      shared_unallocated_cost_minor: sharedUnallocatedCostMinor,
      owner_work_time: ownerWorkTime,
      report,
    },
    200,
    { "Cache-Control": "private, no-store" },
  );
});

ownerRead.get("/finance/export", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const parsed = financeSummaryQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return fail(c, "invalid_request");
  const days = parsed.data.days ? (Number(parsed.data.days) as 7 | 30 | 90) : undefined;
  const { report, rawRows } = await queryVerifiedShopFinanceSummary(
    c.env.SHOP_DB,
    p,
    {
      period: parsed.data.period,
      ...(days !== undefined ? { days } : {}),
      channel: parsed.data.channel,
      currency: parsed.data.currency,
      includeDirectOwnerTime: false,
    },
  );
  const csv = formatRedactedFinanceCsv(p, report, rawRows);
  if (!csv.ok) return fail(c, csv.outcome);
  return new Response(csv.csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="shop-finance-${parsed.data.period}-${parsed.data.channel}.csv"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});

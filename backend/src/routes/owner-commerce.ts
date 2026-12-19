// Owner-only read projections for the existing Custom commerce sections.
// No publish, acceptance, payment/reconciliation or refund action lives here.
import { Hono } from "hono";
import { authorize } from "../auth/policy";
import { fail, type AppEnv } from "../http";

export const ownerCommerce = new Hono<AppEnv>();
ownerCommerce.use("*", async (c, next) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  await next();
});

ownerCommerce.get("/custom-commerce/quotes", async (c) => {
  const decision = authorize(c.get("principal"), { action: "order.read", resource: { type: "order" } });
  if (!decision.allow) return fail(c, decision.code);
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT o.order_ref, i.inquiry_description AS label, i.quantity,
            o.active_quote_revision AS quote_revision,
            q.status AS quote_status, q.currency, q.quoted_total_tjs_minor AS total_minor, q.expires_at,
            d.status AS draft_status, d.cost_verified, q.source_unit_cost_minor,
            q.source_currency, q.shipping_estimate_tjs_minor, q.service_fee_tjs_minor
     FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
     LEFT JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
       AND q.channel = 'custom_inquiry' AND q.contract_model = 'wakalah_agency'
     LEFT JOIN quote_drafts d ON d.id = (
       SELECT qd.id FROM quote_drafts qd WHERE qd.order_id = o.id ORDER BY qd.updated_at DESC, qd.id DESC LIMIT 1
     )
     WHERE o.order_kind = 'custom_inquiry' AND i.inquiry_description IS NOT NULL
     ORDER BY o.created_at DESC, o.id DESC LIMIT 50`,
  ).all();
  return c.json({ items: rows.results }, 200);
});

ownerCommerce.get("/custom-commerce/purchases", async (c) => {
  const decision = authorize(c.get("principal"), { action: "order.read", resource: { type: "order" } });
  if (!decision.allow) return fail(c, decision.code);
  // Surface the current canonical evidence, not any new purchase authority.
  // Live/undetermined outcomes take precedence over historical failed attempts.
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT t.order_ref, t.status AS task_status, t.contract_kind,
            s.supplier_platform, s.exact_variant_spec, s.quantity,
            a.status AS attempt_status, a.approved_ceiling_minor, a.approved_currency,
            CASE WHEN a.status = 'confirmed_purchased' AND a.evidence_ref IS NOT NULL AND a.purchased_at IS NOT NULL
              THEN a.actual_cost_minor END AS actual_cost_minor,
            CASE WHEN a.status = 'confirmed_purchased' AND a.evidence_ref IS NOT NULL AND a.purchased_at IS NOT NULL
              THEN a.actual_currency END AS actual_currency,
            CASE WHEN a.status = 'confirmed_purchased' AND a.evidence_ref IS NOT NULL AND a.purchased_at IS NOT NULL
              THEN a.purchased_at END AS purchased_at
     FROM procurement_preparation_tasks t
     LEFT JOIN procurement_purchase_attempts a ON a.id = (
       SELECT id FROM procurement_purchase_attempts WHERE task_id = t.id
       ORDER BY CASE WHEN status IN ('in_progress', 'outcome_unknown', 'confirmed_purchased') THEN 0 ELSE 1 END,
         updated_at DESC, id DESC LIMIT 1
     )
     LEFT JOIN procurement_sources s ON s.id = COALESCE(a.source_id, (
       SELECT id FROM procurement_sources WHERE task_id = t.id AND status = 'verified_exact'
       ORDER BY is_primary DESC, created_at DESC, id DESC LIMIT 1
     )) AND s.task_id = t.id
     ORDER BY t.created_at DESC, t.id DESC LIMIT 50`,
  ).all();
  return c.json({ items: rows.results }, 200);
});

ownerCommerce.get("/custom-commerce/payments", async (c) => {
  // Only authoritative matched bank transactions contribute, never receipt
  // screenshots. Snapshot account/card, bank references and evidence are private.
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT p.order_ref, p.currency, p.exact_amount_tjs_minor AS due_minor, p.payment_state,
            (SELECT SUM(t.amount_minor) FROM bank_reconciliation_transactions t
             WHERE t.instruction_id = p.id AND t.currency = p.currency) AS verified_minor
     FROM payment_instructions p JOIN orders o ON o.order_ref = p.order_ref
     WHERE o.order_kind = 'custom_inquiry' AND p.screen_code = 'C07'
     ORDER BY p.issued_at DESC, p.id DESC LIMIT 50`,
  ).all();
  return c.json({ items: rows.results }, 200);
});

ownerCommerce.get("/custom-commerce/refunds", async (c) => {
  // Refund approval alone is not a bank payout. An inconsistent terminal
  // record is presented as unknown until authoritative evidence is reconciled.
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT r.id AS row_ref, o.order_ref, r.currency, r.amount_minor,
            CASE WHEN r.status = 'verified_refund' AND (r.transfer_evidence_ref IS NULL OR r.verified_at IS NULL)
              THEN 'unknown_reconciling' ELSE r.status END AS status
     FROM refund_intents r JOIN return_cases k ON k.id = r.case_id AND k.authorized_customer_ref = r.customer_id
     JOIN orders o ON o.order_ref = k.order_ref AND o.customer_id = r.customer_id
     WHERE r.contract_kind = 'custom_agency' AND r.entitlement_source = 'agency_12_3'
       AND k.contract_kind = 'custom_agency' AND o.order_kind = 'custom_inquiry'
     ORDER BY r.created_at DESC, r.id DESC LIMIT 50`,
  ).all();
  return c.json({ items: rows.results }, 200);
});

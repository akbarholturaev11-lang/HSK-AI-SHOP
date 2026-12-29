// S04.01j: verified movements only. Receipt uploads and unverified refund
// liabilities belong to order/case views, never this transaction history.
import { Hono } from "hono";
import { z } from "zod";
import { canAccessRestrictedService } from "../account/deletion";
import { authorize } from "../auth/policy";
import { fail, type AppEnv } from "../http";

const CURSOR_ID = /^[A-Za-z0-9_-]{1,80}$/;
const querySchema = z.object({
  filter: z.enum(["all", "payments", "refunds"]).default("all"),
  before_at: z.iso.datetime().optional(),
  before_id: z.string().regex(CURSOR_ID).optional(),
}).strict().refine((query) => (query.before_at === undefined) === (query.before_id === undefined));

type IncomingStatus = "exact" | "partial_shortfall" | "excess_overpaid" | "late_preserved";
type HistoryRow = {
  id: string;
  kind: "payment" | "refund";
  status: IncomingStatus | "verified_refund";
  amount_minor: number;
  currency: "TJS" | "CNY" | "USD";
  occurred_at: string;
  order_ref: string;
};

const PAGE_SIZE = 20;

export const customerPaymentHistory = new Hono<AppEnv>();

customerPaymentHistory.get("/", async (c) => {
  const principal = c.get("principal");
  const permission = authorize(principal, { action: "order.read", resource: { type: "order", ownerRef: principal.ref } });
  if (!permission.allow) return fail(c, permission.code);
  const access = await canAccessRestrictedService(c.env.SHOP_DB, principal.ref);
  if (!access.allowed) return fail(c, "not_found");

  const parsed = querySchema.safeParse(c.req.query());
  if (!parsed.success || Object.values(c.req.queries()).some((values) => values?.length !== 1)) {
    return fail(c, "invalid_request");
  }

  const { filter, before_at, before_id } = parsed.data;
  const results = await c.env.SHOP_DB.prepare(
    `WITH owned_orders AS (
       SELECT order_ref FROM orders WHERE customer_id = ?1
     ), movable AS (
       SELECT tx.id AS id, 'payment' AS kind, tx.reconciliation_status AS status,
              tx.amount_minor, tx.currency, tx.received_at AS actual_at, o.order_ref
       FROM owned_orders o
       JOIN payment_instructions p ON p.order_ref = o.order_ref
       JOIN bank_reconciliation_transactions tx ON tx.instruction_id = p.id
       WHERE ?2 <> 'refunds'
       UNION ALL
       SELECT r.id, 'refund', 'verified_refund', r.amount_minor, r.currency, r.verified_at, o.order_ref
       FROM owned_orders o
       JOIN return_cases cases ON cases.order_ref = o.order_ref AND cases.authorized_customer_ref = ?1
       JOIN refund_intents r ON r.case_id = cases.id AND r.customer_id = ?1
       WHERE ?2 <> 'payments' AND r.status = 'verified_refund'
         AND length(trim(r.transfer_evidence_ref)) >= 3
       UNION ALL
       SELECT e.id, 'refund', 'verified_refund', e.excess_minor, e.currency, e.settled_at, o.order_ref
       FROM owned_orders o
       JOIN payment_instructions p ON p.order_ref = o.order_ref
       JOIN excess_refund_liabilities e ON e.instruction_id = p.id
       JOIN bank_reconciliation_transactions tx ON tx.id = e.bank_tx_id AND tx.instruction_id = p.id
       WHERE ?2 <> 'payments' AND e.status = 'refunded_manually'
         AND length(trim(e.refund_evidence_ref)) >= 3
         AND NOT EXISTS (SELECT 1 FROM buyer_paybacks b WHERE b.source_ref = e.id)
         AND NOT EXISTS (
           SELECT 1 FROM refund_intents ri WHERE ri.status = 'verified_refund'
             AND ri.transfer_evidence_ref = e.refund_evidence_ref
         )
         AND NOT EXISTS (
           SELECT 1 FROM excess_refund_liabilities duplicate
           WHERE duplicate.id <> e.id AND duplicate.status = 'refunded_manually'
             AND duplicate.refund_evidence_ref = e.refund_evidence_ref
         )
       UNION ALL
       SELECT b.id, 'refund', 'verified_refund', b.amount_minor, b.currency, b.paid_at, o.order_ref
       FROM owned_orders o JOIN buyer_paybacks b ON b.order_ref = o.order_ref
       WHERE ?2 <> 'payments'
     ), normalized AS (
       SELECT id, kind, status, amount_minor, currency,
              strftime('%Y-%m-%dT%H:%M:%fZ', actual_at) AS occurred_at, order_ref
       FROM movable
       WHERE currency IN ('TJS','CNY','USD') AND amount_minor > 0
         AND length(id) BETWEEN 1 AND 80 AND id NOT GLOB '*[^A-Za-z0-9_-]*'
         AND order_ref NOT GLOB '*[^A-Z0-9-]*'
         AND amount_minor <= 9007199254740991
     )
     SELECT id, kind, status, amount_minor, currency, occurred_at, order_ref
     FROM normalized WHERE occurred_at IS NOT NULL
       AND (?3 IS NULL OR occurred_at < ?3 OR (occurred_at = ?3 AND id < ?4))
     ORDER BY occurred_at DESC, id DESC LIMIT ?5`,
  ).bind(principal.ref, filter, before_at ?? null, before_id ?? null, PAGE_SIZE + 1).all<HistoryRow>();

  const items = results.results.slice(0, PAGE_SIZE);
  const last = results.results.length > PAGE_SIZE ? items.at(-1) : undefined;
  return c.json({
    items, scope: "verified_shop_only" as const,
    next: last ? { before_at: last.occurred_at, before_id: last.id } : null,
  }, 200, { "Cache-Control": "private, no-store" });
});

customerPaymentHistory.all("/", (c) => fail(c, "method_not_allowed", { Allow: "GET" }));

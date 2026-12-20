import { Hono } from "hono";
import { customerReturnsSchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { fail, type AppEnv } from "../http";

export const customerReturns = new Hono<AppEnv>();

// This is a viewer of committed, owner-scoped cases, not an authorization for money movement.
customerReturns.get("/", async (c) => {
  const p = c.get("principal");
  if (p.kind !== "customer") return fail(c, "forbidden");
  if (!(await canAccessRestrictedService(c.env.SHOP_DB, p.ref)).allowed) return fail(c, "not_found");
  const tab = c.req.query("tab") ?? "active";
  if (tab !== "active" && tab !== "history") return fail(c, "invalid_request");
  const order = c.req.query("order_ref") ?? null;
  if (order !== null && !/^HSK-[A-Z0-9-]{4,28}$/.test(order)) return fail(c, "invalid_request");
  const result = await c.env.SHOP_DB.prepare(`
    SELECT r.id AS case_ref, o.order_ref,
      COALESCE(i.title_tj_snapshot, i.inquiry_description, i.title_ru_snapshot, o.order_ref) AS title_tj,
      COALESCE(i.title_ru_snapshot, i.inquiry_description, i.title_tj_snapshot, o.order_ref) AS title_ru,
      r.quantity, r.reason_code AS reason,
      CASE WHEN r.status = 'refunded' AND (r.refunded_at IS NULL OR r.refund_transfer_evidence_ref IS NULL)
        THEN 'verification_pending' ELSE r.status END AS status, r.updated_at,
      CASE WHEN r.refunded_at IS NOT NULL AND r.refund_transfer_evidence_ref IS NOT NULL
        AND r.refunded_minor > 0 THEN r.refunded_minor ELSE NULL END AS verified_refund_tjs_minor
    FROM return_cases r JOIN orders o ON o.order_ref = r.order_ref AND o.customer_id = r.authorized_customer_ref
    JOIN order_items i ON i.id = r.item_ref AND i.order_id = o.id AND i.customer_id = o.customer_id
    WHERE r.authorized_customer_ref = ?1 AND (?2 IS NULL OR o.order_ref = ?2) AND
      CASE WHEN ?3 = 'active' THEN r.status = 'active' OR (r.status = 'refunded' AND (r.refunded_at IS NULL OR r.refund_transfer_evidence_ref IS NULL))
        ELSE r.status = 'closed' OR (r.status = 'refunded' AND r.refunded_at IS NOT NULL AND r.refund_transfer_evidence_ref IS NOT NULL) END
    ORDER BY r.updated_at DESC, r.id DESC LIMIT 51
  `).bind(p.ref, order, tab).all();
  return c.json(customerReturnsSchema.parse({ cases: result.results.slice(0, 50), has_more: result.results.length > 50 }), 200, {
    "Cache-Control": "private, no-store",
  });
});

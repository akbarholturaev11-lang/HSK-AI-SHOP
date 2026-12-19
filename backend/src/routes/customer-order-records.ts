import { Hono } from "hono";
import { customerOrderRecordsSchema, customerOrderTrackingSchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { authorize } from "../auth/policy";
import { fail, type AppContext, type AppEnv } from "../http";

const PAGE_SIZE = 50;
const REF = /^HSK-[A-Z0-9-]{4,28}$/;

export const customerOrderRecords = new Hono<AppEnv>();

async function isAllowed(c: AppContext) {
  const customer = c.get("principal");
  const decision = authorize(customer, { action: "order.read", resource: { type: "order", ownerRef: customer.ref } });
  return decision.allow && (await canAccessRestrictedService(c.env.SHOP_DB, customer.ref)).allowed;
}

// Shape uses only independently meaningful status fields, not a fake amount,
// ETA, tracking ID or warehouse release. Receipt state does not infer a contract
// or paid amount. An unresolved remedy keeps an order active.
const candidateSql = `
  SELECT o.order_ref AS ref, o.order_kind AS source,
    COALESCE(i.title_tj_snapshot, i.inquiry_description, i.title_ru_snapshot, o.order_ref) AS title_tj,
    COALESCE(i.title_ru_snapshot, i.inquiry_description, i.title_tj_snapshot, o.order_ref) AS title_ru,
    i.quantity, o.order_status, o.logistics_state AS logistics, o.payment_state AS payment, o.updated_at,
    EXISTS (SELECT 1 FROM return_cases r
      WHERE r.order_ref = o.order_ref AND r.authorized_customer_ref = o.customer_id AND r.status = 'active') AS case_open
  FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
  WHERE o.customer_id = ? AND o.order_status NOT IN ('inquiry_submitted','quote_pending','quote_ready','expired')`;

const statusSql = `
  SELECT ref, source, title_tj, title_ru, quantity, logistics, payment, updated_at, case_open,
    CASE
      WHEN case_open = 1 THEN 'active'
      WHEN order_status = 'completed' AND logistics = 'received' THEN 'completed'
      WHEN order_status = 'cancelled' THEN 'cancelled'
      WHEN order_status IN ('exception','awaiting_payment') THEN order_status
      ELSE 'active'
    END AS status
  FROM candidate`;

function project(raw: Record<string, unknown>) {
  return { ...raw, case_open: raw.case_open === 1 };
}

customerOrderRecords.get("/records", async (c) => {
  const customer = c.get("principal");
  if (!(await isAllowed(c))) return fail(c, "not_found");
  const tab = c.req.query("tab") ?? "active";
  if (tab !== "active" && tab !== "history") return fail(c, "invalid_request");
  const read = await c.env.SHOP_DB.prepare(`
    WITH candidate AS (${candidateSql}), projected AS (${statusSql})
    SELECT * FROM projected
    WHERE CASE WHEN ? = 'history' THEN status IN ('completed','cancelled')
      ELSE status NOT IN ('completed','cancelled') END
    ORDER BY updated_at DESC, ref DESC LIMIT ?
  `).bind(customer.ref, tab, PAGE_SIZE + 1).all<Record<string, unknown>>();
  return c.json(customerOrderRecordsSchema.parse({
    orders: read.results.slice(0, PAGE_SIZE).map(project), has_more: read.results.length > PAGE_SIZE,
  }), 200);
});

customerOrderRecords.get("/records/:ref", async (c) => {
  const customer = c.get("principal");
  const ref = c.req.param("ref");
  if (!REF.test(ref) || !(await isAllowed(c))) return fail(c, "not_found");
  const row = await c.env.SHOP_DB.prepare(`
    WITH candidate AS (${candidateSql} AND o.order_ref = ?)
    ${statusSql}
  `).bind(customer.ref, ref).first<Record<string, unknown>>();
  if (!row) return fail(c, "not_found");
  // The owned record above fixes the scope. A second ownership join avoids
  // displaying logistics if the order ceases to be visible in the meantime.
  const parcels = await c.env.SHOP_DB.prepare(`
    SELECT CASE WHEN LENGTH(p.tracking_code) <= 120 THEN p.tracking_code ELSE NULL END AS tracking_code,
      p.accepted_at, p.dispatched_at, p.arrived_at, p.eta_at
    FROM cargo_parcels p
    JOIN orders o ON o.order_ref = p.order_ref AND o.customer_id = ?
    JOIN order_items i ON i.id = p.item_ref AND i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
    WHERE p.order_ref = ? AND p.accepted_at IS NOT NULL
    ORDER BY p.accepted_at DESC, p.id DESC LIMIT 9
  `).bind(customer.ref, ref).all();
  return c.json(customerOrderTrackingSchema.parse({
    ...project(row), parcels: parcels.results.slice(0, 8), has_more_parcels: parcels.results.length > 8,
  }), 200);
});

import { Hono } from "hono";
import { customerHandoverSchema, customerOrderRecordsSchema, customerOrderTrackingSchema, customerPaymentResultSchema } from "@hsk-ai-shop/shared";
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
      WHERE r.order_ref = o.order_ref AND r.authorized_customer_ref = o.customer_id
        AND (r.status = 'active' OR (r.status = 'refunded' AND
          (r.refunded_at IS NULL OR r.refund_transfer_evidence_ref IS NULL)))) AS case_open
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
    , projected AS (${statusSql}), no_conflicting_matches AS (
      SELECT p.order_ref, p.snap_bank_name AS method,
        MAX(b.amount_minor) AS amount_tjs_minor,
        MAX(strftime('%Y-%m-%dT%H:%M:%fZ', b.received_at)) AS received_at
      FROM projected q
      JOIN payment_instructions p ON p.order_ref = q.ref
      JOIN bank_reconciliation_transactions b ON p.id = b.instruction_id
      WHERE p.payment_state = 'verified_paid' AND b.reconciliation_status = 'exact'
        AND b.is_late = 0 AND b.currency = 'TJS'
        AND b.amount_minor = p.exact_amount_tjs_minor
        AND b.applied_to_intent_minor = p.exact_amount_tjs_minor
        AND b.shortfall_minor = 0 AND b.excess_minor = 0
      GROUP BY p.order_ref, p.snap_bank_name HAVING COUNT(*) = 1
    )
    SELECT q.*, c.amount_tjs_minor, c.received_at, c.method
    FROM projected q LEFT JOIN no_conflicting_matches c ON q.ref = c.order_ref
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
  const { amount_tjs_minor, received_at, method, ...record } = row;
  const payment = customerPaymentResultSchema.safeParse({ amount_tjs_minor, received_at, method });
  return c.json(customerOrderTrackingSchema.parse({
    ...project(record), parcels: parcels.results.slice(0, 8), has_more_parcels: parcels.results.length > 8,
    payment_result: payment.success ? payment.data : null,
  }), 200, { "Cache-Control": "private, no-store" });
});

// One bounded snapshot: the first order line is the same scope as C08.4.
// Join all private facts under the existing owner and service restriction.
customerOrderRecords.get("/records/:ref/handover", async (c) => {
  const customer = c.get("principal");
  const ref = c.req.param("ref");
  if (!REF.test(ref) || !(await isAllowed(c))) return fail(c, "not_found");
  const data = await c.env.SHOP_DB.prepare(`
    SELECT w.status AS pickup_status, w.required_id_mode AS identification,
      w.warehouse_name, w.warehouse_address, w.warehouse_contact,
      w.recipient_name, w.recipient_phone, w.salam_freight_paid_by_seller, w.contract_kind,
      d.state AS delivery_state, d.carrier_covers_destination, d.quoted_fee_tjs_minor,
      d.consented_fee_tjs_minor, d.fee_consented_at, d.mode,
      r.status AS receipt_state, r.total_units, r.received_units, r.disputed_units
    FROM orders o
    JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
    LEFT JOIN warehouse_releases w ON w.order_ref = o.order_ref AND w.item_ref = i.id AND w.authorized_customer_ref = o.customer_id
    LEFT JOIN handover_intents d ON d.release_id = w.id
    LEFT JOIN handover_receipts r ON r.release_id = w.id AND r.authorized_customer_ref = o.customer_id
    WHERE o.customer_id = ? AND o.order_ref = ?
      AND o.order_status NOT IN ('inquiry_submitted','quote_pending','quote_ready','expired','cancelled')
    LIMIT 1
  `).bind(customer.ref, ref).first<Record<string, unknown>>();
  if (!data) return fail(c, "not_found");

  // Only a usable self-pickup step discloses contact; the session owner never
  // receives stored QR/evidence references. A closed/unknown delivery is not pickup.
  const canShowPickup = data.pickup_status === "ready_for_pickup" &&
    (data.delivery_state == null || data.delivery_state === "pickup_active" || data.delivery_state === "cancelled_verified" ||
      data.delivery_state === "delivery_quote_pending_consent");
  const quoted = data.carrier_covers_destination === 1 && data.mode === "carrier_delivery" &&
    ["delivery_quote_pending_consent", "delivery_consented", "delivery_dispatched", "completed"].includes(String(data.delivery_state))
    ? data.quoted_fee_tjs_minor : null;
  const consented = quoted !== null && data.fee_consented_at && data.consented_fee_tjs_minor === quoted &&
    ["delivery_consented", "delivery_dispatched", "completed"].includes(String(data.delivery_state))
    ? quoted : null;
  c.header("Cache-Control", "private, no-store");
  return c.json(customerHandoverSchema.parse({
    pickup: !data.pickup_status ? null : {
      status: data.pickup_status,
      warehouse_name: canShowPickup ? data.warehouse_name : null,
      warehouse_address: canShowPickup ? data.warehouse_address : null,
      warehouse_contact: canShowPickup ? data.warehouse_contact : null,
      identification: canShowPickup ? data.identification : null,
      recipient_name: canShowPickup && data.identification === "name_and_phone" ? data.recipient_name : null,
      recipient_phone: canShowPickup && ["name_and_phone", "phone_only"].includes(String(data.identification)) ? data.recipient_phone : null,
      seller_freight_paid: canShowPickup && data.contract_kind === "salam" && data.salam_freight_paid_by_seller === 1,
    },
    delivery: !data.delivery_state ? null : { state: data.delivery_state, quoted_fee: quoted, consented_fee: consented },
    receipt: !data.receipt_state ? null : {
      state: data.receipt_state, total: data.total_units, received: data.received_units, disputed: data.disputed_units,
    },
  }), 200);
});

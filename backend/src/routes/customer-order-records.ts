import { Hono } from "hono";
import { carrierDeliveryBuyerCommand, OPERATION_KEY_HEADER, operationKeySchema, customerHandoverSchema, customerOrderRecordsSchema, customerOrderTrackingSchema, customerPaymentResultSchema, type CustomerHandover } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { authorize } from "../auth/policy";
import { fail, jsonBody, type AppContext, type AppEnv } from "../http";
import { hasVerifiedRequiredId } from "../logistics/release";
import { readBuyerReviewedDelivery, reviewedDeliveryCommand } from "../logistics/reviewed-delivery";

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
  // A stored estimate is not a current ETA while shipment is under review.
  const parcels = await c.env.SHOP_DB.prepare(`
    SELECT CASE WHEN LENGTH(p.tracking_code) <= 120 THEN p.tracking_code ELSE NULL END AS tracking_code,
      p.accepted_at, p.dispatched_at, p.arrived_at,
      CASE WHEN o.logistics_state <> 'exception' THEN p.eta_at ELSE NULL END AS eta_at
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

function hasEvidence(value: unknown, length: number): value is string {
  return typeof value === "string" && value.trim().length >= length;
}

function hasTimestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function nonnegativeUnits(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function corroboratedReceipt(data: Record<string, unknown>): CustomerHandover["receipt"] {
  const total = data.total_units;
  const received = data.received_units;
  const disputed = data.disputed_units;
  if (!nonnegativeUnits(total) || total === 0 || !nonnegativeUnits(received) || !nonnegativeUnits(disputed)
    || received > total || disputed > total || received !== data.evidenced_received || disputed !== data.evidenced_disputed) return null;
  const state = received === total ? "received" : received > 0 ? "partially_received" : "open";
  return data.receipt_state === state ? { state, total, received, disputed } : null;
}

// One bounded snapshot: the first order line is the same scope as C08.4.
// Join all private facts under the existing owner and service restriction.
customerOrderRecords.get("/records/:ref/handover", async (c) => {
  const customer = c.get("principal");
  const ref = c.req.param("ref");
  if (!REF.test(ref) || !(await isAllowed(c))) return fail(c, "not_found");
  const data = await c.env.SHOP_DB.prepare(`
    SELECT w.status AS pickup_status, w.required_id_mode AS identification,
      w.warehouse_name, w.warehouse_address, w.warehouse_contact,
      w.recipient_name, w.recipient_phone, w.carrier_qr_ref,
      CASE WHEN NOT EXISTS (SELECT 1 FROM reviewed_warehouse_pickup m0 WHERE m0.release_id=w.id)
        OR EXISTS(SELECT 1 FROM supported_reviewed_pickup_releases m WHERE m.release_id=w.id)
        THEN 1 ELSE 0 END AS pickup_currently_supported,
      w.handover_evidence_ref, w.handed_over_at, w.salam_freight_paid_by_seller, w.contract_kind,
      d.state AS delivery_state, d.carrier_covers_destination, d.quoted_fee_tjs_minor,
      d.reviewed_delivery_parcel_id IS NOT NULL AS has_reviewed_intent, proof.fee_tjs_minor AS proven_dispatch_fee,
      EXISTS(SELECT 1 FROM reviewed_carrier_no_dispatch_evidence e WHERE e.release_id=w.id) AS proven_no_dispatch,
      d.consented_fee_tjs_minor, d.fee_consented_at, d.dispatch_evidence_ref, d.cancellation_verified_at, d.mode,
      r.status AS receipt_state, r.total_units, r.received_units, r.disputed_units,
      (SELECT COALESCE(SUM(e.quantity_received),0) FROM handover_receipt_events e
        WHERE e.receipt_id = r.id AND LENGTH(TRIM(e.evidence_ref)) >= 3 AND julianday(e.occurred_at) IS NOT NULL
          AND LENGTH(TRIM(e.actor_ref)) > 0 AND (e.source = 'carrier_handover' OR e.actor_ref = r.authorized_customer_ref)) AS evidenced_received,
      (SELECT COALESCE(SUM(e.quantity_disputed),0) FROM handover_receipt_events e
        WHERE e.receipt_id = r.id AND LENGTH(TRIM(e.evidence_ref)) >= 3 AND julianday(e.occurred_at) IS NOT NULL
          AND LENGTH(TRIM(e.actor_ref)) > 0 AND (e.source = 'carrier_handover' OR e.actor_ref = r.authorized_customer_ref)) AS evidenced_disputed
    FROM orders o
    JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
    LEFT JOIN warehouse_releases w ON w.order_ref = o.order_ref AND w.item_ref = i.id AND w.authorized_customer_ref = o.customer_id
    LEFT JOIN handover_intents d ON d.release_id = w.id
    LEFT JOIN reviewed_carrier_dispatch_handover proof ON proof.release_id=w.id
    LEFT JOIN handover_receipts r ON r.release_id = w.id AND r.authorized_customer_ref = o.customer_id
    WHERE o.customer_id = ? AND o.order_ref = ?
      AND o.order_status NOT IN ('inquiry_submitted','quote_pending','quote_ready','expired','cancelled')
    LIMIT 1
  `).bind(customer.ref, ref).first<Record<string, unknown>>();
  if (!data) return fail(c, "not_found");

  // Stored enums are not proof; an incomplete or legacy row must not create a
  // pickup invitation, paid instruction, dispatch confirmation or receipt.
  const receipt = corroboratedReceipt(data);
  const handedOver = data.pickup_status === "handed_over" && hasEvidence(data.handover_evidence_ref, 4)
    && hasTimestamp(data.handed_over_at) && (!receipt || receipt.state === "received");
  const identification = data.identification;
  const hasRequiredId = (identification === "phone_only" || identification === "name_and_phone" || identification === "carrier_qr")
    && hasVerifiedRequiredId(identification,
      typeof data.recipient_name === "string" ? data.recipient_name : null,
      typeof data.recipient_phone === "string" ? data.recipient_phone : null,
      typeof data.carrier_qr_ref === "string" ? data.carrier_qr_ref : null);

  // Use the raw intent for the competing-pickup fence. Downgrading the
  // customer-facing state must never reopen pickup after a possible dispatch.
  const rawDeliveryState = data.delivery_state;
  const verifiedCancellation = hasTimestamp(data.cancellation_verified_at) &&
    (data.has_reviewed_intent!==1 || data.proven_no_dispatch===1);
  const hasDispatchRef = hasEvidence(data.dispatch_evidence_ref, 4);
  const competingDispatch = hasDispatchRef && !verifiedCancellation;
  const canUsePickup = rawDeliveryState == null || (rawDeliveryState === "cancelled_verified" && verifiedCancellation) ||
    (!competingDispatch && ((rawDeliveryState === "pickup_active" && data.mode === "self_pickup") ||
      (rawDeliveryState === "delivery_quote_pending_consent" && data.mode === "carrier_delivery")));
  const readyWarehouse = hasEvidence(data.warehouse_name, 2) && hasEvidence(data.warehouse_address, 3);
  const canShowPickup = data.pickup_status === "ready_for_pickup" && canUsePickup && readyWarehouse && hasRequiredId && data.pickup_currently_supported===1;
  let pickupState = data.pickup_status;
  if (pickupState === "ready_for_pickup" && !canShowPickup) {
    pickupState = !canUsePickup ? "delivery_outcome_unknown" : !hasRequiredId ? "held_missing_carrier_id" : "pending_readiness";
  }
  if (pickupState === "handed_over" && !handedOver) pickupState = null;

  const reviewed = c.get("config").reviewedCarrierDeliveryFixture
    ? await readBuyerReviewedDelivery(c.env.SHOP_DB,customer,ref) : null;
  const rawFee = data.has_reviewed_intent === 1
    ? reviewed?.phase==="awaiting_consent" || reviewed?.phase==="delivery_consented" ? reviewed.quote.fee_minor :
      data.proven_dispatch_fee
    : data.quoted_fee_tjs_minor;
  const carrierQuote = data.carrier_covers_destination === 1 && data.mode === "carrier_delivery" && nonnegativeUnits(rawFee) ? rawFee : null;
  const currentConsent = carrierQuote !== null && data.consented_fee_tjs_minor === carrierQuote && hasTimestamp(data.fee_consented_at);
  const confirmedDispatch = currentConsent && hasDispatchRef;
  let deliveryState = rawDeliveryState;
  if ((deliveryState === "pickup_active" || deliveryState === "cancelled_verified" ||
    deliveryState === "delivery_quote_pending_consent") && !canUsePickup) deliveryState = "dispatch_outcome_unknown";
  if (deliveryState === "delivery_consented" && !currentConsent) deliveryState = "delivery_quote_pending_consent";
  if (deliveryState === "delivery_dispatched" && !confirmedDispatch) deliveryState = "dispatch_outcome_unknown";
  if (deliveryState === "completed" && !handedOver && receipt?.state !== "received") {
    deliveryState = confirmedDispatch ? "delivery_dispatched" : "dispatch_outcome_unknown";
  }
  const quoted = ["delivery_quote_pending_consent", "delivery_consented", "delivery_dispatched", "completed"].includes(String(deliveryState))
    ? carrierQuote : null;
  const consented = currentConsent && ["delivery_consented", "delivery_dispatched", "completed"].includes(String(deliveryState))
    ? quoted : null;
  c.header("Cache-Control", "private, no-store");
  return c.json(customerHandoverSchema.parse({
    ...(reviewed ? {reviewed_delivery:reviewed} : {}),
    pickup: !pickupState ? null : {
      status: pickupState,
      warehouse_name: canShowPickup ? data.warehouse_name : null,
      warehouse_address: canShowPickup ? data.warehouse_address : null,
      warehouse_contact: canShowPickup ? data.warehouse_contact : null,
      identification: canShowPickup ? identification : null,
      recipient_name: canShowPickup && identification === "name_and_phone" ? data.recipient_name : null,
      recipient_phone: canShowPickup && (identification === "name_and_phone" || identification === "phone_only") ? data.recipient_phone : null,
      seller_freight_paid: canShowPickup && data.contract_kind === "salam" && data.salam_freight_paid_by_seller === 1,
    },
    delivery: !deliveryState ? null : { state: deliveryState, quoted_fee: quoted, consented_fee: consented },
    receipt,
  }), 200);
});


customerOrderRecords.post("/records/:ref/handover/delivery", async (c)=>{
  if(!c.get("config").reviewedCarrierDeliveryFixture)return fail(c,"not_found");
  const p=c.get("principal"),ref=c.req.param("ref");
  if(!REF.test(ref)||!(await isAllowed(c)))return fail(c,"not_found");
  const owned=await c.env.SHOP_DB.prepare("SELECT 1 FROM orders WHERE order_ref=? AND customer_id=?").bind(ref,p.ref).first();
  if(!owned)return fail(c,"not_found");
  const value=carrierDeliveryBuyerCommand.safeParse(await jsonBody(c,2048));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!value.success||!key.success)return fail(c,"invalid_request");
  const result=await reviewedDeliveryCommand(c.env.SHOP_DB,p,{customer:p.ref,orderRef:ref},key.data,value.data);
  return result.outcome==="saved"?c.json(result.payload,200,{"Cache-Control":"private, no-store"}):fail(c,result.outcome);
});

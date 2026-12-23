import { Hono } from "hono";
import { z } from "zod";
import { carrierDeliveryOwnerCommand, OPERATION_KEY_HEADER, operationKeySchema, ownerLogisticsBatchesSchema, ownerLogisticsBatchDetailSchema, ownerLogisticsHandoverSchema } from "@hsk-ai-shop/shared";
import { fail, jsonBody, type AppEnv } from "../http";
import { loadEvidence } from "../evidence/store";
import { recordParcelMilestone } from "../logistics/batches";
import { quarantinedSql } from "../recovery/gates";
import { confirmPhysicalHandover } from "../logistics/release";
import { registerReviewedPickup,reviewedPickupBody } from "../logistics/owner-pickup";
import { readOwnerReviewedDelivery, reviewedDeliveryCommand } from "../logistics/reviewed-delivery";

export const ownerLogistics = new Hono<AppEnv>();
const batchRef = /^cb_[A-Za-z0-9_-]{22}$/;
const parcelRef = /^cp_[A-Za-z0-9_-]{22}$/;
const privateRead = { "Cache-Control": "private, no-store" };
const batchShape = `b.id, b.batch_code AS code, s.provider_name AS carrier_name, b.transport_mode AS mode,
  b.status AS state, l.name_tj AS locality_tj, l.name_ru AS locality_ru`;
const source = "FROM cargo_batches b JOIN carrier_services s ON s.id = b.carrier_id LEFT JOIN localities l ON l.id = b.destination_locality_id";

function offsetOf(raw: string | undefined, size: number) {
  if (raw === undefined) return 0;
  if (!/^\d{1,5}$/.test(raw)) return null;
  const n = Number(raw);
  return n % size === 0 && n <= 20_000 ? n : null;
}

function cost(minor: unknown, currency: unknown) {
  // A database default zero is not evidence of an actual zero bill.
  return typeof minor === "number" && Number.isSafeInteger(minor) && minor > 0 &&
    ["TJS", "CNY", "USD"].includes(String(currency)) ? { minor, currency } : null;
}

ownerLogistics.get("/logistics/batches", async (c) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  const offset = offsetOf(c.req.query("offset"), 20);
  if (offset === null) return fail(c, "invalid_request");
  const result = await c.env.SHOP_DB.prepare(`SELECT ${batchShape} ${source} ORDER BY b.booked_at DESC, b.id DESC LIMIT 21 OFFSET ?`)
    .bind(offset).all();
  return c.json(ownerLogisticsBatchesSchema.parse({
    items: result.results.slice(0, 20),
    next_offset: result.results.length > 20 && offset + 20 <= 20_000 ? offset + 20 : null,
  }), 200, privateRead);
});

ownerLogistics.get("/logistics/batches/:batch", async (c) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  const id = c.req.param("batch");
  const offset = offsetOf(c.req.query("offset"), 30);
  if (!batchRef.test(id) || offset === null) return fail(c, "invalid_request");
  const batch = await c.env.SHOP_DB.prepare(`
    SELECT ${batchShape}, NULLIF(trim(b.tracking_code),'') AS tracking_code,
      b.accepted_at, b.dispatched_at, b.arrived_at, b.released_at, b.billable_cost_minor, b.billable_currency,
      NULLIF(trim(b.evidence_ref),'') IS NOT NULL AS has_carrier_evidence
    ${source} WHERE b.id = ?
  `).bind(id).first<Record<string, unknown>>();
  if (!batch) return fail(c, "not_found");
  const rows = await c.env.SHOP_DB.prepare(`
    SELECT id, parcel_code AS code, order_ref, affected_qty AS quantity, custody_state AS custody,
      attributable_cost_minor, cost_currency, NULLIF(trim(evidence_ref),'') IS NOT NULL AS has_evidence
    FROM cargo_parcels WHERE batch_id = ? ORDER BY id LIMIT 31 OFFSET ?
  `).bind(id, offset).all<Record<string, unknown>>();
  return c.json(ownerLogisticsBatchDetailSchema.parse({
    batch, tracking_code: batch.tracking_code, accepted_at: batch.accepted_at, dispatched_at: batch.dispatched_at,
    arrived_at: batch.arrived_at, released_at: batch.released_at, cost: batch.state !== "booked" && batch.has_carrier_evidence === 1 ? cost(batch.billable_cost_minor, batch.billable_currency) : null,
    has_carrier_evidence: batch.has_carrier_evidence === 1,
    parcels: rows.results.slice(0, 30).map((row) => ({ ...row, cost: row.custody !== "booked" && row.has_evidence === 1 ? cost(row.attributable_cost_minor, row.cost_currency) : null, has_evidence: row.has_evidence === 1 })),
    next_offset: rows.results.length > 30 && offset + 30 <= 20_000 ? offset + 30 : null,
  }), 200, privateRead);
});

ownerLogistics.get("/logistics/batches/:batch/parcels/:parcel", async (c) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  const id = c.req.param("batch");
  const parcel = c.req.param("parcel");
  if (!batchRef.test(id) || !parcelRef.test(parcel)) return fail(c, "invalid_request");
  const row = await c.env.SHOP_DB.prepare(`
    SELECT p.parcel_code AS code, NULLIF(trim(p.tracking_code),'') AS tracking_code,
      p.arrived_at, p.affected_qty AS quantity, p.revision AS parcel_revision, p.evidence_ref AS direct_evidence_ref, NULLIF(trim(p.evidence_ref),'') IS NOT NULL AS parcel_has_evidence,
      CASE WHEN o.order_status = 'active' AND o.payment_state = 'verified_paid' AND o.procurement_state = 'purchased'
        AND p.affected_qty = i.quantity AND p.custody_state = 'released_to_warehouse' AND b.status = 'released'
        AND NOT EXISTS (SELECT 1 FROM cargo_parcels sibling WHERE sibling.order_ref = p.order_ref AND sibling.item_ref = i.id AND sibling.id <> p.id)
        AND (r.id IS NULL OR (r.disputed_units = 0 AND r.storage_exception_open = 0))
        AND ((w.handover_mode = 'self_pickup' AND w.status = 'ready_for_pickup' AND o.logistics_state = 'ready_for_collection'
                AND (d.id IS NULL OR (d.state = 'pickup_active' AND d.mode = 'self_pickup' AND d.dispatch_evidence_ref IS NULL)
                  OR (d.state = 'cancelled_verified' AND d.cancellation_verified_at IS NOT NULL
                    AND (d.reviewed_delivery_parcel_id IS NULL OR EXISTS(SELECT 1 FROM reviewed_carrier_no_dispatch_evidence e WHERE e.release_id=w.id)))))
          OR (w.handover_mode = 'carrier_delivery' AND w.status IN ('delivery_requested','delivery_outcome_unknown')
                AND o.logistics_state = 'out_for_delivery' AND d.state = 'delivery_dispatched' AND d.carrier_covers_destination = 1
                AND d.mode = 'carrier_delivery' AND d.direct_to_carrier_only = 1 AND d.fee_consented_at IS NOT NULL
                AND julianday(d.fee_consented_at) <= julianday(d.updated_at) AND d.cancellation_verified_at IS NULL
                AND d.quoted_fee_tjs_minor = d.consented_fee_tjs_minor
                AND EXISTS (SELECT 1 FROM evidence_objects dp WHERE dp.id = d.dispatch_evidence_ref
                  AND dp.kind = 'delivery_proof' AND dp.owner_kind = 'owner' AND NOT ${quarantinedSql("evidence","dp.id")})
                AND (d.reviewed_delivery_parcel_id IS NULL OR proven.release_id IS NOT NULL)))
        THEN w.revision END AS release_edit_revision,
      CASE WHEN NOT EXISTS(SELECT 1 FROM reviewed_warehouse_pickup m0 WHERE m0.release_id=w.id)
        OR EXISTS(SELECT 1 FROM supported_reviewed_pickup_releases m WHERE m.release_id=w.id)
        THEN 1 ELSE 0 END AS pickup_currently_supported,
      w.status AS release_state, NULLIF(trim(w.warehouse_name),'') AS warehouse_name, w.handover_mode,
      w.handed_over_at, (w.status = 'handed_over' AND NULLIF(trim(w.handover_evidence_ref),'') IS NOT NULL) AS release_has_evidence,
      (w.contract_kind = 'salam' AND w.salam_freight_paid_by_seller = 1) AS seller_freight_paid,
      d.state AS intent_state, d.mode AS intent_mode, d.carrier_covers_destination,
      d.reviewed_delivery_parcel_id IS NOT NULL AS has_reviewed_intent, proven.fee_tjs_minor AS proven_dispatch_fee, d.quoted_fee_tjs_minor, d.consented_fee_tjs_minor, d.fee_consented_at,
      r.status AS receipt_state, r.total_units, r.received_units, r.disputed_units, r.storage_exception_open
    , CASE WHEN w.id IS NULL AND o.logistics_state='arrived_tj' AND EXISTS (SELECT 1 FROM current_reviewed_pickup_basis basis
        WHERE basis.parcel_id=p.id AND basis.batch_id=b.id) THEN o.revision END AS pickup_order_revision
    FROM cargo_parcels p
    JOIN cargo_batches b ON b.id = p.batch_id
    LEFT JOIN orders o ON o.order_ref = p.order_ref
    LEFT JOIN order_items i ON i.id = p.item_ref AND i.order_id = o.id AND i.customer_id = o.customer_id
    LEFT JOIN warehouse_releases w ON w.order_ref = o.order_ref AND w.item_ref = i.id AND w.authorized_customer_ref = o.customer_id
    LEFT JOIN handover_intents d ON d.release_id = w.id AND d.carrier_id = b.carrier_id
    LEFT JOIN reviewed_carrier_dispatch_handover proven ON proven.release_id=w.id AND proven.parcel_id=p.id AND proven.batch_id=b.id
    LEFT JOIN handover_receipts r ON r.release_id = w.id AND r.authorized_customer_ref = o.customer_id
    WHERE p.batch_id = ? AND p.id = ?
  `).bind(id, parcel).first<Record<string, unknown>>();
  if (!row) return fail(c, "not_found");

  const principal = c.get("principal");
  const proof = typeof row.direct_evidence_ref === "string" && principal.via !== "bridge"
    ? await loadEvidence(c.env.SHOP_DB, row.direct_evidence_ref) : null;
  const editable = proof?.kind === "delivery_proof" && proof.owner_kind === "owner" && proof.owner_ref === principal.ref;
  const releaseOnHold=row.release_state==="ready_for_pickup"&&row.pickup_currently_supported===0;
  const legacyConfirmed = row.intent_mode === "carrier_delivery" && row.carrier_covers_destination === 1 &&
    Boolean(row.fee_consented_at) && typeof row.quoted_fee_tjs_minor === "number" && row.quoted_fee_tjs_minor === row.consented_fee_tjs_minor &&
    ["delivery_consented", "delivery_dispatched", "completed"].includes(String(row.intent_state));
  const reviewed = c.get("config").reviewedCarrierDeliveryFixture
    ? await readOwnerReviewedDelivery(c.env.SHOP_DB,principal,id,parcel) : null;
  const acceptedFee = row.has_reviewed_intent===1 ?
    reviewed?.phase==="delivery_consented" ? reviewed.quote?.fee_minor??null : row.proven_dispatch_fee
    : legacyConfirmed ? row.consented_fee_tjs_minor : null;
  return c.json(ownerLogisticsHandoverSchema.parse({
    ...(reviewed ? {reviewed_delivery:reviewed} : {}),
    parcel: { code: row.code, tracking_code: row.tracking_code, arrived_at: row.arrived_at, quantity: row.quantity, has_evidence: row.parcel_has_evidence === 1 },
    release: row.release_state === null ? null : {
      state: releaseOnHold?"pending_readiness":row.release_state, warehouse_name: row.warehouse_name, mode: row.handover_mode,
      handed_over_at: row.release_state === "handed_over" ? row.handed_over_at : null,
      has_evidence: row.release_has_evidence === 1, seller_freight_paid: row.seller_freight_paid === 1,
    },
    tracking_edit_revision: editable ? row.parcel_revision : null,
    ...(principal.via !== "bridge" && row.pickup_order_revision ?
      {pickup_edits:{order_revision:row.pickup_order_revision,parcel_revision:row.parcel_revision}}:{}),
    ...(principal.via !== "bridge" && row.release_edit_revision && !releaseOnHold ? {handover_edits:{release_revision:row.release_edit_revision,parcel_revision:row.parcel_revision}}:{}),
    delivery: row.intent_state === null ? null : { state: row.intent_state, consent_confirmed: typeof acceptedFee==="number", accepted_fee_minor: typeof acceptedFee==="number"?acceptedFee:null },
    receipt: row.receipt_state === null ? null : {
      status: row.receipt_state, received: row.received_units, total: row.total_units, disputed: row.disputed_units, storage_exception: row.storage_exception_open === 1,
    },
  }), 200, privateRead);
});

const trackingObservation = z.object({
  expected_revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  tracking_code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 ._-]{1,79}$/),
  observed_at: z.string().datetime({ offset: false }).optional(),
}).strict();

ownerLogistics.post("/logistics/batches/:batch/parcels/:parcel/tracking", async (c) => {
  const principal = c.get("principal");
  if (principal.kind !== "owner" || principal.via === "bridge") return fail(c, "forbidden");
  const batch = c.req.param("batch"), parcel = c.req.param("parcel");
  const parsed = trackingObservation.safeParse(await jsonBody(c));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!batchRef.test(batch) || !parcelRef.test(parcel) || !key.success || !parsed.success) return fail(c, "invalid_request");
  const now = new Date();
  const observed = parsed.data.observed_at === undefined ? now : new Date(parsed.data.observed_at);
  if (!Number.isFinite(observed.getTime()) || observed > now) return fail(c, "invalid_request");
  const current = await c.env.SHOP_DB.prepare(`SELECT evidence_ref, booked_at FROM cargo_parcels WHERE id = ? AND batch_id = ?`)
    .bind(parcel, batch).first<{ evidence_ref: string | null; booked_at: string }>();
  if (!current) return fail(c, "not_found");
  const proof = current.evidence_ref ? await loadEvidence(c.env.SHOP_DB, current.evidence_ref) : null;
  if (!proof || proof.kind !== "delivery_proof" || proof.owner_kind !== "owner" || proof.owner_ref !== principal.ref) {
    return fail(c, "state_conflict");
  }
  if (observed.getTime() < Date.parse(current.booked_at)) return fail(c, "invalid_request");
  const result = await recordParcelMilestone(c.env.SHOP_DB, principal, {
    key: key.data, parcelId: parcel, expectedRevision: parsed.data.expected_revision, kind: "tracking_update",
    occurredAt: observed.toISOString(), trackingCode: parsed.data.tracking_code,
    verifiedTrackingProof: proof.id, verifiedTrackingBatch: batch,
    serverRecordedTracking: parsed.data.observed_at === undefined,
  });
  if (result.outcome === "applied" || result.outcome === "replayed") return c.json({ revision: result.revision }, 200);
  if (result.outcome === "invalid") return fail(c, "invalid_request");
  if (result.outcome === "conflict") return fail(c, "revision_conflict");
  if (result.outcome === "revoked") return fail(c, "unauthorized");
  if (result.outcome === "key_reused") return fail(c, "operation_key_reused");
  return fail(c, result.outcome);
});

const actualHandover=z.object({
  expected_release_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1),
  expected_parcel_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1),
  evidence_ref:z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/), occurred_at:z.string().datetime(),
  confirmed_physical_handover_to_authorized_recipient:z.literal(true),
}).strict();
ownerLogistics.post("/logistics/batches/:batch/parcels/:parcel/handover",async(c)=>{
  const p=c.get("principal");
  if(p.kind!=="owner"||p.via==="bridge")return fail(c,"forbidden");
  const batch=c.req.param("batch"),parcel=c.req.param("parcel");
  const parsed=actualHandover.safeParse(await jsonBody(c)),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!batchRef.test(batch)||!parcelRef.test(parcel)||!key.success||!parsed.success)return fail(c,"invalid_request");
  const v=parsed.data;
  const target=await c.env.SHOP_DB.prepare(`SELECT w.id FROM cargo_parcels p JOIN orders o ON o.order_ref = p.order_ref
    JOIN order_items i ON i.order_id = o.id AND i.id = p.item_ref AND i.customer_id = o.customer_id
    JOIN warehouse_releases w ON w.order_ref = o.order_ref AND w.item_ref = i.id AND w.authorized_customer_ref = o.customer_id
    WHERE p.id = ? AND p.batch_id = ?`).bind(parcel,batch).first<{id:string}>();
  if(!target)return fail(c,"not_found");
  const r=await confirmPhysicalHandover(c.env.SHOP_DB,p,{key:key.data,releaseId:target.id,expectedRevision:v.expected_release_revision,
    handedOverAt:v.occurred_at,handoverEvidenceRef:v.evidence_ref,
    verifiedHandover:{batchId:batch,parcelId:parcel,parcelRevision:v.expected_parcel_revision}});
  if(r.outcome==="applied"||r.outcome==="replayed")return c.json({revision:r.revision,status:r.status},200,privateRead);
  if(r.outcome==="blocked")return fail(c,"state_conflict");
  if(r.outcome==="conflict")return fail(c,"revision_conflict");
  if(r.outcome==="revoked")return fail(c,"unauthorized");
  if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
  if(r.outcome==="invalid")return fail(c,"invalid_request");
  if(r.outcome==="step_up_required")return fail(c,"forbidden");
  return fail(c,r.outcome);
});


ownerLogistics.post("/logistics/batches/:batch/parcels/:parcel/pickup-ready",async(c)=>{
  const batch=c.req.param("batch"),parcel=c.req.param("parcel");
  const r=reviewedPickupBody.safeParse(await jsonBody(c));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!batchRef.test(batch)||!parcelRef.test(parcel)||!key.success||!r.success)return fail(c,"invalid_request");
  const out=await registerReviewedPickup(c.env.SHOP_DB,c.get("principal"),batch,parcel,key.data,r.data);
  if(out.outcome==="saved")return c.json(out.payload,200,privateRead);
  return fail(c,out.outcome);
});


ownerLogistics.post("/logistics/batches/:batch/parcels/:parcel/delivery",async(c)=>{
  if(!c.get("config").reviewedCarrierDeliveryFixture)return fail(c,"not_found");
  const p=c.get("principal"),batch=c.req.param("batch"),parcel=c.req.param("parcel");
  const value=carrierDeliveryOwnerCommand.safeParse(await jsonBody(c,8192));
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!batchRef.test(batch)||!parcelRef.test(parcel)||!value.success||!key.success)return fail(c,"invalid_request");
  const result=await reviewedDeliveryCommand(c.env.SHOP_DB,p,{batch,parcel},key.data,value.data);
  return result.outcome==="saved"?c.json(result.payload,200,privateRead):fail(c,result.outcome);
});

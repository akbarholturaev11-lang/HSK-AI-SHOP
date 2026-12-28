import { Hono } from "hono";
import { z } from "zod";
import { registerRefundDestination } from "../refunds";
import { refundAccount, refundBank, refundProofKey } from "../refunds/destination-proof";
import { openReturnCase } from "../cases";
import { returnCaseRef } from "../cases/owner-review";
import { OPERATION_KEY_HEADER, operationKeySchema, customerReturnsSchema } from "@hsk-ai-shop/shared";
import { canAccessRestrictedService } from "../account/deletion";
import { fail, jsonBody, type AppEnv } from "../http";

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

// Customer provides their own complete account privately; neither public
// evidence nor masked legacy rows can supply a customer bank instruction.
customerReturns.post("/:case/refund-destination",async(c)=>{
  const p=c.get("principal");
  if(p.kind!=="customer"||p.via==="bridge"||!(await canAccessRestrictedService(c.env.SHOP_DB,p.ref)).allowed)return fail(c,"not_found");
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER)),id=returnCaseRef.safeParse(c.req.param("case"));
  const body=z.object({bank:refundBank,recipient:z.string().trim().min(2).max(120),account:refundAccount,
    confirmed_own_refund_account:z.literal(true)}).strict().safeParse(await jsonBody(c));
  if(!key.success||!id.success||!body.success)return fail(c,"invalid_request");
  const own=await c.env.SHOP_DB.prepare(`SELECT 1 FROM return_cases r JOIN orders o ON o.order_ref=r.order_ref AND o.customer_id=r.authorized_customer_ref
    JOIN order_items i ON i.id=r.item_ref AND i.order_id=o.id AND i.customer_id=o.customer_id
    WHERE r.id=? AND r.authorized_customer_ref=? AND r.status='active' AND o.order_kind='custom_inquiry' AND r.route='pre_purchase_cancellation'
      AND NOT EXISTS (SELECT 1 FROM owner_reviewed_refund_bindings b WHERE b.case_id=r.id)`).bind(id.data,p.ref).first();
  if(!own)return fail(c,"not_found");
  const accountKey=refundProofKey(c.env.SHOP_REFUND_DESTINATION_HMAC_KEY);
  if(!accountKey)return fail(c,"state_conflict");
  try{
    const b=body.data,r=await registerRefundDestination(c.env.SHOP_DB,p,{key:key.data,caseId:id.data,customerId:p.ref,bankName:b.bank,
      recipientName:b.recipient,accountOrCard:b.account,protectedAccountKey:accountKey});
    if(r.outcome==="applied"||r.outcome==="replayed")return c.json({version:r.destination.version,state:"pending_review"},200,{"Cache-Control":"private,no-store"});
    if(r.outcome==="revoked")return fail(c,"unauthorized");
    if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
    if(r.outcome==="conflict")return fail(c,"revision_conflict");
    if(r.outcome==="invalid")return fail(c,"invalid_request");
    if(r.outcome==="step_up_required")return fail(c,"forbidden");
    return fail(c,r.outcome);
  }catch(err){
    if(err instanceof Error&&/exact_customer_refund_destination_gate|UNIQUE constraint failed: refund_destinations/.test(err.message)){
      return fail(c,"state_conflict");
    }
    throw err;
  }
});

customerReturns.get("/:case/refund-destination",async(c)=>{
  const p=c.get("principal"),id=returnCaseRef.safeParse(c.req.param("case"));
  if(p.kind!=="customer"||!id.success||!(await canAccessRestrictedService(c.env.SHOP_DB,p.ref)).allowed)return fail(c,"not_found");
  if(!refundProofKey(c.env.SHOP_REFUND_DESTINATION_HMAC_KEY))return c.json({available:false},200,{"Cache-Control":"private, no-store"});
  const row=await c.env.SHOP_DB.prepare(`SELECT k.id,
    (SELECT d.review_status FROM refund_destinations d JOIN exact_customer_refund_destinations x ON x.destination_id=d.id
      WHERE d.case_id=k.id AND d.customer_id=o.customer_id ORDER BY d.version DESC LIMIT 1) AS status,
    EXISTS(SELECT 1 FROM owner_reviewed_refund_bindings b WHERE b.case_id=k.id) AS locked
    FROM return_cases k JOIN orders o ON o.order_ref=k.order_ref AND o.customer_id=k.authorized_customer_ref
    WHERE k.id=? AND k.authorized_customer_ref=? AND k.status='active' AND o.order_kind='custom_inquiry' AND k.route='pre_purchase_cancellation'`)
    .bind(id.data,p.ref).first<{id:string;status:string|null;locked:number}>();
  if(!row)return fail(c,"not_found");
  return c.json({available:row.locked===0,state:row.status},200,{"Cache-Control":"private,no-store"});
});

const order=z.string().regex(/^HSK-[A-Z0-9-]{4,28}$/);
const cancellationQuery=`SELECT o.id, i.id AS item, i.quantity
  FROM orders o JOIN order_items i ON i.order_id=o.id AND i.customer_id=o.customer_id
  JOIN payment_instructions pay ON pay.order_ref=o.order_ref AND pay.screen_code='C07'
  WHERE o.order_ref=? AND o.customer_id=? AND o.order_kind='custom_inquiry' AND o.order_status='awaiting_payment'
    AND o.procurement_state IN ('not_started','sourcing','quote_ready','quote_expired') AND o.logistics_state='not_started'
    AND NOT EXISTS(SELECT 1 FROM order_items other WHERE other.order_id=o.id AND other.id<>i.id)
    AND NOT EXISTS(SELECT 1 FROM order_capital_applications x WHERE x.order_ref=o.order_ref)
    AND NOT EXISTS(SELECT 1 FROM procurement_preparation_tasks t JOIN procurement_purchase_attempts a ON a.task_id=t.id
      AND a.status IN ('in_progress','outcome_unknown','confirmed_purchased') WHERE t.order_ref=o.order_ref)
    AND NOT EXISTS(SELECT 1 FROM cargo_parcels cp WHERE cp.order_ref=o.order_ref)`;
customerReturns.get("/orders/:order/cancellation",async(c)=>{
  const p=c.get("principal"),id=order.safeParse(c.req.param("order"));
  if(p.kind!=="customer"||!id.success||!(await canAccessRestrictedService(c.env.SHOP_DB,p.ref)).allowed)return fail(c,"not_found");
  const row=await c.env.SHOP_DB.prepare(cancellationQuery+` AND NOT EXISTS (SELECT 1 FROM return_cases k
    WHERE k.order_ref=o.order_ref AND k.issue_key='buyer_pre_purchase_cancel')`).bind(id.data,p.ref).first();
  return c.json({available:row!==null},200,{"Cache-Control":"private,no-store"});
});
customerReturns.post("/orders/:order/cancellation",async(c)=>{
  const p=c.get("principal"),id=order.safeParse(c.req.param("order")),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(p.kind!=="customer"||!id.success||!(await canAccessRestrictedService(c.env.SHOP_DB,p.ref)).allowed)return fail(c,"not_found");
  if(!key.success||!z.object({confirmed_request:z.literal(true)}).strict().safeParse(await jsonBody(c)).success)return fail(c,"invalid_request");
  const own=await c.env.SHOP_DB.prepare(cancellationQuery).bind(id.data,p.ref).first<{id:string;item:string;quantity:number}>();
  if(!own)return fail(c,"not_found");
  const r=await openReturnCase(c.env.SHOP_DB,p,{key:key.data,orderRef:id.data,itemRef:own.item,issueKey:"buyer_pre_purchase_cancel",
    authorizedCustomerRef:p.ref,contractKind:"custom_agency",formed:false,purchased:false,custodyState:"pre_purchase",reasonCode:"cancel_before_purchase",
    quantity:own.quantity,eligibleAmountMinor:0,currency:"TJS",evidenceUnavailable:true,supportAssisted:true});
  if(r.outcome==="applied"||r.outcome==="existing"||r.outcome==="replayed")return c.json({case_ref:r.caseView.caseId,state:r.caseView.status},200);
  if(r.outcome==="invalid")return fail(c,"invalid_request");
  if(r.outcome==="conflict"||r.outcome==="blocked")return fail(c,"state_conflict");
  if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
  if(r.outcome==="revoked")return fail(c,"unauthorized");
  if(r.outcome==="step_up_required")return fail(c,"forbidden");
  return fail(c,r.outcome);
});

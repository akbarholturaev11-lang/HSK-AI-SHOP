// S07.01e–g: one same-carrier delivery intent, actual manual evidence,
// customer-owned consent and an atomic handover/order progression.
import { z } from "zod";
import { carrierDeliveryBuyerCommand, carrierDeliveryOwnerCommand, reviewedDeliveryActionSchema,
  type OwnerReviewedCarrierDelivery, type ReviewedCarrierDelivery } from "@hsk-ai-shop/shared";
import { actorLabel, type Principal } from "../auth/policy";
import { digestToken } from "../auth/credentials";
import { journalEntry, type Condition, type DependentInsert, type SqlValue } from "../db";
import { loadEvidence } from "../evidence/store";
import { prefixedHexId } from "../lib/ids";
import { runCreate, runUpdate } from "../operations";
import { quarantinedSql } from "../recovery/gates";

type Buyer = z.infer<typeof carrierDeliveryBuyerCommand>;
type Owner = z.infer<typeof carrierDeliveryOwnerCommand>;
type ActionResult = z.infer<typeof reviewedDeliveryActionSchema>;
type Ref = { customer: string; orderRef: string } | { batch: string; parcel: string };
type Outcome = { outcome: "saved"; payload: ActionResult } |
  { outcome: "not_found" | "forbidden" | "invalid_request" | "state_conflict" | "operation_key_reused" | "unauthorized" | "paused" };

const TABLE = "handover_intents";
const businessTable = "reviewed_last_mile_parcel_basis";
const addressTable = "reviewed_last_mile_customer_addresses";
const quoteTable = "reviewed_carrier_delivery_quotes";
const eq = (column: string, value: SqlValue): Condition => ({column, op: "=", value});
const gt = (column: string, value: SqlValue): Condition => ({column, op: ">", value});

interface Basis {
  release_id: string; release_revision: number; release_status: string;
  parcel_id: string; parcel_revision: number; parcel_proof: string; batch_id: string; batch_proof: string | null;
  carrier_id: string; order_id: string; order_revision: number; order_ref: string; customer_id: string;
  logistics_state: string; carrier_version: number; carrier_name: string;
  intent_id?: string | null; intent_revision?: number | null; intent_state?: string | null;
  address_id?: string | null; address_revision?: number | null; destination_snapshot?:string|null;
  request_proof?: string | null; quote_revision?: number | null; consent_revision?: number | null; dispatch_proof?: string | null;
}
interface Address {
  address_id: string; address_revision: number; label: string;
  recipient_name: string; contact_phone: string; street_details: string; label_ru: string;
  coverage_id: string; coverage_revision: number; destination_snapshot:string;
}
interface Quote {
  quote_revision: number; fee_tjs_minor: number; terms_tj: string; terms_ru: string; expires_at: string;
  request_proof: string; quote_proof: string; carrier_version: number; coverage_id: string; coverage_revision: number;
}

interface Attempt {
  intent_id:string; intent_revision:number; release_id:string; release_revision:number;
  order_id:string; order_revision:number; order_ref:string; customer_id:string; parcel_id:string; parcel_revision:number;
  batch_id:string; intent_state:"dispatch_outcome_unknown"|"cancelled_verified"; attempt_proof:string;
  parcel_proof:string; batch_proof:string|null; readiness_proof:string; request_proof:string; quote_proof:string;
  no_dispatch_proof:string|null; quote_revision:number; fee_tjs_minor:number; reviewed_delivery_destination:string;
}
const attemptTable="reviewed_carrier_attempt_basis";
const returnTable="reviewed_delivery_pickup_return_basis";
async function attempt(db:D1Database,ref:Ref,pickup=false){
  return db.prepare(`SELECT * FROM ${pickup?returnTable:attemptTable} WHERE ${"customer" in ref?
    "customer_id=? AND order_ref=?":"batch_id=? AND parcel_id=?"}`)
    .bind(...("customer" in ref?[ref.customer,ref.orderRef]:[ref.batch,ref.parcel])).first<Attempt>();
}
const frozenRecipient=z.object({name:z.string(),phone:z.string(),street:z.string(),locality:z.string()});
async function basis(db: D1Database, ref: Ref) {
  return db.prepare(`SELECT b.*,d.id AS intent_id,d.revision AS intent_revision,d.state AS intent_state,
    d.reviewed_delivery_address_id AS address_id,d.reviewed_delivery_address_revision AS address_revision,
    d.reviewed_delivery_destination AS destination_snapshot,
    d.reviewed_delivery_request_proof AS request_proof,d.reviewed_delivery_quote_revision AS quote_revision,d.reviewed_delivery_consent_revision AS consent_revision,
    d.dispatch_evidence_ref AS dispatch_proof
    FROM reviewed_last_mile_parcel_basis b LEFT JOIN handover_intents d ON d.release_id=b.release_id
    WHERE ${"customer" in ref ? "b.customer_id=? AND b.order_ref=?" : "b.batch_id=? AND b.parcel_id=?"}`)
    .bind(...("customer" in ref ? [ref.customer,ref.orderRef] : [ref.batch,ref.parcel])).first<Basis>();
}
async function address(db: D1Database, release: string, id: string | null | undefined, revision: number | null | undefined) {
  if (!id || revision == null) return null;
  return db.prepare(`SELECT * FROM ${addressTable} WHERE release_id=? AND address_id=? AND address_revision=?`)
    .bind(release,id,revision).first<Address>();
}
async function quote(db: D1Database,b: Basis,a: Address,now: string) {
  if (!b.intent_id || b.quote_revision == null) return null;
  return db.prepare(`SELECT q.* FROM ${quoteTable} q
    JOIN evidence_objects rp ON rp.id=q.request_proof AND rp.kind='delivery_proof' AND rp.owner_kind='owner'
    JOIN evidence_objects qp ON qp.id=q.quote_proof AND qp.kind='delivery_proof' AND qp.owner_kind='owner' AND qp.owner_ref=q.reviewed_by
    WHERE q.intent_id=? AND q.quote_revision=? AND q.expires_at>?
      AND q.coverage_id=? AND q.coverage_revision=? AND q.carrier_version=?
      AND NOT ${quarantinedSql("evidence","rp.id")} AND NOT ${quarantinedSql("evidence","qp.id")}`)
    .bind(b.intent_id,b.quote_revision,now,a.coverage_id,a.coverage_revision,b.carrier_version).first<Quote>();
}
const quoteView = (q: Quote) => ({revision:q.quote_revision,fee_minor:q.fee_tjs_minor, terms_tj:q.terms_tj,
  terms_ru:q.terms_ru,expires_at:q.expires_at});

export async function readBuyerReviewedDelivery(db: D1Database, p: Principal, orderRef: string): Promise<ReviewedCarrierDelivery | null> {
  if (p.kind !== "customer") return null;
  const ref={customer:p.ref,orderRef};
  const history=await attempt(db,ref);
  if(history?.intent_state==="dispatch_outcome_unknown")return {phase:"dispatch_outcome_unknown"};
  if(history?.intent_state==="cancelled_verified"){
    const available=await attempt(db,ref,true);
    return available?{phase:"pickup_option",intent_revision:available.intent_revision}:{phase:"delivery_unavailable"};
  }
  const b = await basis(db,ref);
  if (!b) return null;
  if(b.intent_state==="cancelled_verified")return null;
  if (!b.intent_id && b.release_status==="ready_for_pickup" && b.logistics_state==="ready_for_collection") {
    const choices = (await db.prepare(`SELECT address_id AS id,address_revision AS revision,label
      FROM ${addressTable} WHERE release_id=? ORDER BY address_id LIMIT 20`)
      .bind(b.release_id).all<{id:string;revision:number;label:string}>()).results;
    return choices.length ? {phase:"request_option",release_revision:b.release_revision, order_revision:b.order_revision,
      parcel_revision:b.parcel_revision, carrier_name:b.carrier_name, addresses:choices} : null;
  }
  if (b.address_id == null || b.intent_revision == null) return null; // legacy intent is not a reviewed quote
  if (b.intent_state==="dispatch_outcome_unknown") return {phase:"dispatch_outcome_unknown"};
  if (b.intent_state==="delivery_dispatched") {
    const dispatch=await db.prepare("SELECT fee_tjs_minor FROM reviewed_carrier_dispatch_handover WHERE release_id=?")
      .bind(b.release_id).first<{fee_tjs_minor:number}>();
    return dispatch?{phase:"delivery_dispatched",fee_minor:dispatch.fee_tjs_minor}:{phase:"dispatch_outcome_unknown"};
  }
  const a=await address(db,b.release_id,b.address_id,b.address_revision);
  if (!a||a.destination_snapshot!==b.destination_snapshot) return {phase:"review_required"};
  if (!b.quote_revision) return {phase:"carrier_pending"};
  const q=await quote(db,b,a,new Date().toISOString());
  if (!q) return {phase:"review_required"};
  if (b.intent_state==="delivery_consented" && b.consent_revision===q.quote_revision) return {phase:"delivery_consented",quote:quoteView(q)};
  if (b.intent_state!=="delivery_quote_pending_consent") return {phase:"review_required"};
  return {phase:"awaiting_consent",carrier_name:b.carrier_name,intent_revision:b.intent_revision,address_label:a.label,quote:quoteView(q)};
}
export async function readOwnerReviewedDelivery(db: D1Database, p: Principal, batch: string, parcel: string): Promise<OwnerReviewedCarrierDelivery | null> {
  if(p.kind!=="owner" || p.via==="bridge")return null;
  const ref={batch,parcel};
  const history=await attempt(db,ref);
  if(history){
    const unknown=history.intent_state==="dispatch_outcome_unknown";
    const recipient=unknown?frozenRecipient.safeParse(JSON.parse(history.reviewed_delivery_destination)):null;
    return {phase:unknown?"dispatch_outcome_unknown":"delivery_unavailable",intent_revision:history.intent_revision,
      recipient:recipient?.success?recipient.data:null,request_proof:history.request_proof,
      ...(unknown?{attempt_proof:history.attempt_proof}:{}),quote:null};
  }
  const b=await basis(db,ref);
  if(!b?.intent_id || !b.address_id || b.intent_revision==null || b.intent_state==="cancelled_verified")return null;
  const latest=await address(db,b.release_id,b.address_id,b.address_revision);
  const a=latest?.destination_snapshot===b.destination_snapshot?latest:null;
  const q=a?await quote(db,b,a,new Date().toISOString()):null;
  const request=b.request_proof?await loadEvidence(db,b.request_proof):null;
  const dispatch=b.intent_state==="delivery_dispatched"?
    await db.prepare("SELECT 1 FROM reviewed_carrier_dispatch_handover WHERE release_id=?").bind(b.release_id).first():null;
  const state = b.intent_state==="delivery_dispatched" ? dispatch ? "delivery_dispatched" : "dispatch_outcome_unknown" :
    b.intent_state==="dispatch_outcome_unknown" ? b.intent_state :
    !a || (b.quote_revision && !q) ? "review_required" :
      b.intent_state==="delivery_consented" ? "delivery_consented" : q ? "awaiting_consent" : "carrier_pending";
  return {phase:state,intent_revision:b.intent_revision,
    recipient:a && (state==="carrier_pending" || state==="awaiting_consent" || state==="delivery_consented") ? {
      name:a.recipient_name,phone:a.contact_phone,street:a.street_details,locality:a.label_ru,
    }:null,request_proof:request?.kind==="delivery_proof" && request.owner_kind==="owner" ? request.id : null,
    quote:q&&state!=="dispatch_outcome_unknown"?quoteView(q):null};
}

export async function reviewedDeliveryCommand(db:D1Database,p:Principal,ref:Ref,key:string,v:Buyer|Owner):Promise<Outcome>{
  const buyer=v.action==="request" || v.action==="accept" || v.action==="choose_pickup";
  if (p.credentialId===null || (buyer ? p.kind!=="customer" || !("customer" in ref) || ref.customer!==p.ref
    : p.kind!=="owner" || p.via==="bridge" || !("batch" in ref))) return {outcome:"forbidden"};
  const action=`logistics.carrier_${v.action}`, actor=actorLabel(p);
  const hash=await digestToken(JSON.stringify([ref,v]));
  const replay=async ():Promise<Outcome|null>=>{
    const j=await journalEntry(db,key);
    if(!j)return null;
    if(j.actor!==actor||j.action!==action||j.resource_type!==TABLE||j.payload_hash!==hash)return {outcome:"operation_key_reused"};
    const parsed=reviewedDeliveryActionSchema.safeParse(j.result===null?null:JSON.parse(j.result));
    return parsed.success?{outcome:"saved",payload:parsed.data}:{outcome:"state_conflict"};
  };
  const prior=await replay();if(prior)return prior;
  const at=new Date().toISOString();
  const op={key,actor,action,payloadHash:hash};
  const conflict={outcome:"state_conflict"} as const;
  const rows=(subject:{order_id:string},phase:ActionResult["phase"], proof?:string):DependentInsert[]=>[{table:"order_material_events",values:{
    id:prefixedHexId("ome",12),order_id:subject.order_id,event_type:`carrier_${v.action}`,actor_type:p.kind,actor_id:p.ref,
    after_json:JSON.stringify({phase}), evidence_ref:proof??null, operation_key:key,created_at:at,
  }}];
  const proofOf=async (target:{parcel_proof:string;batch_proof:string|null},id:string)=>{
    const e=await loadEvidence(db,id);
    return e?.kind==="delivery_proof"&&e.owner_kind==="owner"&&e.owner_ref===p.ref&&id!==target.parcel_proof&&id!==target.batch_proof;
  };
  const answer=(r:{outcome:string},payload:ActionResult):Outcome=>{
    if(r.outcome==="applied"||r.outcome==="replayed")return {outcome:"saved",payload};
    if(r.outcome==="key_reused")return {outcome:"operation_key_reused"};
    if(r.outcome==="revoked")return {outcome:"unauthorized"};
    if(r.outcome==="paused")return {outcome:"paused"};
    return conflict;
  };
  const scope={table:TABLE, resourceType:"logistics", credentialId:p.credentialId, operation:op};
  try{

    if(v.action==="choose_pickup"||v.action==="dispatch_not_sent"||
      (v.action==="dispatch_confirmed"&&v.expected_attempt_proof)){
      const pickup=v.action==="choose_pickup";
      const h=await attempt(db,ref,pickup);
      if(!h||h.intent_revision!==v.intent_revision)return conflict;
      const requireExisting=[{table:pickup?returnTable:attemptTable,where:[
        eq("intent_id",h.intent_id),eq("intent_revision",h.intent_revision),eq("release_id",h.release_id),
        eq("release_revision",h.release_revision),eq("order_id",h.order_id),eq("order_revision",h.order_revision),
        eq("parcel_revision",h.parcel_revision),eq("attempt_proof",h.attempt_proof),eq("quote_revision",h.quote_revision),
      ]}];
      const requireAbsent:{table:string;where:Condition[]}[]=[];
      const conditions=[eq("state",h.intent_state),eq("dispatch_evidence_ref",h.attempt_proof)];
      const actorFields={actor_ref:p.ref,updated_at:at};
      const args={...scope,id:h.intent_id,expectedRevision:h.intent_revision,requireExisting,requireAbsent,conditions};
      if(pickup){
        requireExisting.push({table:"customers",where:[eq("id",p.ref),eq("status","active"),{column:"acknowledged_at",op:"not_null"}]});
        const payload={phase:"pickup_selected",revision:h.intent_revision+1} as const;
        const result=await runUpdate(db,{...args,set:{...actorFields,mode:"self_pickup"},
          updates:[
            {table:"warehouse_releases",where:[eq("id",h.release_id),eq("revision",h.release_revision)],
              set:{handover_mode:"self_pickup",status:"ready_for_pickup",revision:h.release_revision+1,updated_at:at,last_operation_key:key}},
            {table:"orders",where:[eq("id",h.order_id),eq("revision",h.order_revision)],
              set:{logistics_state:"ready_for_collection",revision:h.order_revision+1,updated_at:at,last_operation_key:key}},
          ],audit:{state:payload.phase},rows:rows(h,payload.phase,h.no_dispatch_proof??undefined),result:payload});
        return answer(result,payload);
      }
      if(h.intent_state!=="dispatch_outcome_unknown"||v.expected_attempt_proof!==h.attempt_proof)return conflict;
      const negative=v.action==="dispatch_not_sent";
      const proof=negative?v.cancellation_proof:v.dispatch_proof;
      if([h.attempt_proof,h.request_proof,h.quote_proof,h.readiness_proof].includes(proof)||!(await proofOf(h,proof)))return conflict;
      requireExisting.push({table:"evidence_objects",where:[eq("id",proof),eq("kind","delivery_proof"),eq("owner_kind","owner"),eq("owner_ref",p.ref)]});
      requireAbsent.push({table:"recovery_quarantine",where:[eq("ref_type","evidence"),eq("ref_id",proof),eq("state","OPEN")]});
      const payload={phase:negative?"delivery_unavailable":"delivery_dispatched",revision:h.intent_revision+1} as const;
      const result=await runUpdate(db,{...args,set:negative?{...actorFields,state:"cancelled_verified",
          cancellation_verified_at:at,reviewed_delivery_not_dispatched_proof:proof}
        :{...actorFields,state:"delivery_dispatched",dispatch_evidence_ref:proof},
        ...(negative?{}:{updates:[
          {table:"warehouse_releases",where:[eq("id",h.release_id),eq("revision",h.release_revision)],
            set:{status:"delivery_requested",optional_last_mile_fee_minor:h.fee_tjs_minor,revision:h.release_revision+1,updated_at:at,last_operation_key:key}},
          {table:"orders",where:[eq("id",h.order_id),eq("revision",h.order_revision)],
            set:{logistics_state:"out_for_delivery",revision:h.order_revision+1,updated_at:at,last_operation_key:key}},
        ]}),audit:{state:payload.phase},rows:rows(h,payload.phase,proof),result:payload});
      return answer(result,payload);
    }
    const b=await basis(db,ref);
    if(!b)return {outcome:"not_found"};
    if(v.action==="request"){
      const selected=await address(db,b.release_id,v.address_id,v.address_revision);
      if(b.intent_id||b.release_revision!==v.release_revision||b.order_revision!==v.order_revision||
        b.parcel_revision!==v.parcel_revision||b.logistics_state!=="ready_for_collection"||!selected)return conflict;
      const id=`hi_${(await digestToken(`hi:${b.release_id}`)).slice(0,22)}`;
      const payload={phase:"carrier_pending",revision:1} as const;
      const result=await runCreate(db,{...scope,id,values:{
        release_id:b.release_id, carrier_id:b.carrier_id, mode:"carrier_delivery", state:"delivery_quote_pending_consent",
        actor_ref:p.ref, reviewed_delivery_parcel_id:b.parcel_id, reviewed_delivery_address_id:v.address_id,
        reviewed_delivery_address_revision:v.address_revision,reviewed_delivery_destination:selected.destination_snapshot,
        reviewed_delivery_base_order_revision:b.order_revision,
        reviewed_delivery_base_release_revision:b.release_revision,reviewed_delivery_base_parcel_revision:b.parcel_revision,created_at:at,updated_at:at,
      },audit:{state:payload.phase}, rows:rows(b,payload.phase),result:payload});
      return answer(result,payload);
    }
    if(!b.intent_id||!b.address_id||b.intent_revision==null||b.intent_revision!==v.intent_revision||
      (b.logistics_state!=="delivery_requested"&&b.intent_state!=="dispatch_outcome_unknown"))return conflict;
    const a=await address(db,b.release_id,b.address_id,b.address_revision);
    if(!a||a.destination_snapshot!==b.destination_snapshot)return conflict;
    const requireExisting=[
      {table:businessTable,where:[eq("release_id",b.release_id),eq("release_revision",b.release_revision),
        eq("order_revision",b.order_revision),eq("parcel_revision",b.parcel_revision),eq("carrier_version",b.carrier_version)]},
      {table:addressTable,where:[eq("release_id",b.release_id),eq("address_id",a.address_id),
        eq("address_revision",a.address_revision),eq("coverage_id",a.coverage_id),eq("coverage_revision",a.coverage_revision),
        eq("destination_snapshot",a.destination_snapshot)]},
    ];
    const requireAbsent:{table:string;where:Condition[]}[]=[];
    const proofFence=(id:string)=>{
      requireExisting.push({table:"evidence_objects",where:[eq("id",id),eq("kind","delivery_proof"),eq("owner_kind","owner")]});
      requireAbsent.push({table:"recovery_quarantine",where:[eq("ref_type","evidence"),eq("ref_id",id),eq("state","OPEN")]});
    };
    const common={...scope,id:b.intent_id,expectedRevision:b.intent_revision,requireExisting,requireAbsent,
      conditions:[eq("state",b.intent_state??""),eq("reviewed_delivery_parcel_id",b.parcel_id)]};
    const actorFields={actor_ref:p.ref,updated_at:at};
    if(v.action==="request_sent"){
      if(b.intent_state!=="delivery_quote_pending_consent"||b.request_proof||b.quote_revision||
        !(await proofOf(b,v.request_proof)))return conflict;
      proofFence(v.request_proof);
      const payload={phase:"carrier_pending",revision:b.intent_revision+1} as const;
      const result=await runUpdate(db,{...common,set:{...actorFields,reviewed_delivery_request_proof:v.request_proof},
        audit:{state:payload.phase},rows:rows(b,payload.phase,v.request_proof),result:payload});
      return answer(result,payload);
    }
    if(v.action==="quote"){
      if(!["delivery_quote_pending_consent","delivery_consented"].includes(b.intent_state??"")||
        Date.parse(v.expires_at)<=Date.parse(at)||b.request_proof!==v.request_proof||v.request_proof===v.quote_proof||
        !(await proofOf(b,v.quote_proof)))return conflict;
      const sent=await loadEvidence(db,v.request_proof);
      if(sent?.kind!=="delivery_proof"||sent.owner_kind!=="owner")return conflict;
      if(b.quote_revision){
        const last=await db.prepare(`SELECT request_proof FROM ${quoteTable} WHERE intent_id=? AND quote_revision=?`)
          .bind(b.intent_id,b.quote_revision).first<{request_proof:string}>();
        if(last?.request_proof!==v.request_proof)return conflict;
      }
      proofFence(v.request_proof);proofFence(v.quote_proof);
      const revision=(b.quote_revision??0)+1;
      const payload={phase:"awaiting_consent",revision:b.intent_revision+1} as const;
      const result=await runUpdate(db,{...common,set:{...actorFields,state:"delivery_quote_pending_consent",
        carrier_covers_destination:1,quoted_fee_tjs_minor:v.fee_minor,reviewed_delivery_quote_revision:revision,
        reviewed_delivery_consent_revision:null,consented_fee_tjs_minor:null,fee_consented_at:null},audit:{state:payload.phase},
        rows:[{table:quoteTable,values:{intent_id:b.intent_id,quote_revision:revision,coverage_id:a.coverage_id,
          coverage_revision:a.coverage_revision,carrier_version:b.carrier_version,request_proof:v.request_proof,quote_proof:v.quote_proof,
          fee_tjs_minor:v.fee_minor,terms_tj:v.terms_tj,terms_ru:v.terms_ru,expires_at:v.expires_at,
          reviewed_by:p.ref,recorded_at:at}},...rows(b,payload.phase,v.quote_proof)],result:payload});
      return answer(result,payload);
    }
    const q=await quote(db,b,a,at);
    if(!q)return conflict;
    proofFence(q.request_proof);proofFence(q.quote_proof);
    requireExisting.push({table:quoteTable,where:[eq("intent_id",b.intent_id),eq("quote_revision",q.quote_revision),gt("expires_at",at)]});
    if(v.action==="accept"){
      requireExisting.push({table:"customers",where:[eq("id",p.ref),eq("status","active"),{column:"acknowledged_at",op:"not_null"}]});
      if(b.intent_state!=="delivery_quote_pending_consent"||q.quote_revision!==v.quote_revision)return conflict;
      const payload={phase:"delivery_consented",revision:b.intent_revision+1} as const;
      const result=await runUpdate(db,{...common,set:{...actorFields,state:payload.phase,
        reviewed_delivery_consent_revision:q.quote_revision,consented_fee_tjs_minor:q.fee_tjs_minor,fee_consented_at:at},
        audit:{state:payload.phase},rows:rows(b,payload.phase,q.quote_proof),result:payload});
      return answer(result,payload);
    }
    if(b.consent_revision!==q.quote_revision||b.intent_state!=="delivery_consented")return conflict;
    const unknown=v.action==="dispatch_unknown";
    const proof=unknown?v.attempt_proof:v.dispatch_proof;
    if(proof===q.request_proof||proof===q.quote_proof||proof===b.dispatch_proof||!(await proofOf(b,proof)))return conflict;
    proofFence(proof);
    const phase=unknown?"dispatch_outcome_unknown":"delivery_dispatched";
    const payload={phase,revision:b.intent_revision+1} as const;
    const updates=[
      {table:"warehouse_releases",where:[eq("id",b.release_id),eq("revision",b.release_revision)],set:{
        status:unknown?"delivery_outcome_unknown":"delivery_requested",revision:b.release_revision+1,last_operation_key:key,updated_at:at,
        ...(!unknown?{optional_last_mile_fee_minor:q.fee_tjs_minor}:{})}},
      {table:"orders",where:[eq("id",b.order_id),eq("revision",b.order_revision)],set:{
        logistics_state:unknown?"delivery_requested":"out_for_delivery",revision:b.order_revision+1,last_operation_key:key,updated_at:at}},
    ];
    const result=await runUpdate(db,{...common,set:{...actorFields,state:phase,dispatch_evidence_ref:proof,
      ...(unknown?{reviewed_delivery_attempted_at:at}:{})},
      updates,audit:{state:phase},rows:rows(b,phase,proof),result:payload});
    return answer(result,payload);
  }catch(e){
    if(e instanceof Error && /reviewed_carrier_request_|UNIQUE constraint failed|guarded create lost/.test(e.message))return (await replay())??conflict;
    throw e;
  }
}

import { z } from "zod";
import { digestToken } from "../auth/credentials";
import { isOwner } from "../auth/owner-guard";
import type { Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { loadEvidence } from "../evidence/store";
import { customerNoticeSource } from "../notifications/sources";
import { runCreate, storedResult } from "../operations";

export const reviewedPickupBody = z.object({
  expected_parcel_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1),
  expected_order_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1),
  evidence_ref:z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
  id_mode:z.enum(["phone_only","name_and_phone"]),
  confirmed_carrier_warehouse_ready_and_identification_reviewed:z.literal(true),
}).strict();

interface Basis {
  parcel_revision:number;order_revision:number;order_ref:string;item_id:string;customer_id:string;recipient_name:string;
  warehouse_name:string;warehouse_address:string;warehouse_contact:string;recipient_phone:string;
}

const action="logistics.reviewed_pickup",table="warehouse_releases";
type Success={status:"ready_for_pickup";revision:number};

export async function registerReviewedPickup(db:D1Database,p:Principal,batch:string,parcel:string,key:string,input:z.infer<typeof reviewedPickupBody>){
  if(!isOwner(p))return {outcome:"forbidden"} as const;
  const hash=await digestToken(JSON.stringify([batch,parcel,input]));
  const previous=await journalEntry(db,key);
  if(previous){
    if(previous.actor!==p.ref||previous.action!==action||previous.resource_type!==table||previous.payload_hash!==hash)
      return {outcome:"operation_key_reused"} as const;
    return {outcome:"saved",payload:{status:"ready_for_pickup",revision:previous.result_revision}} as const;
  }
  const proof=await loadEvidence(db,input.evidence_ref);
  if(proof?.kind!=="delivery_proof"||proof.owner_kind!=="owner"||proof.owner_ref!==p.ref)return {outcome:"state_conflict"} as const;
  const b=await db.prepare(`SELECT x.* FROM current_reviewed_pickup_basis x WHERE x.batch_id=? AND x.parcel_id=?
    AND x.logistics_state='arrived_tj' AND NOT EXISTS(SELECT 1 FROM warehouse_releases r WHERE r.order_ref=x.order_ref AND r.item_ref=x.item_id)`)
    .bind(batch,parcel).first<Basis>();
  if(!b||b.parcel_revision!==input.expected_parcel_revision||b.order_revision!==input.expected_order_revision||
    (input.id_mode==="name_and_phone"&&b.recipient_name.trim().length<2))return {outcome:"state_conflict"} as const;
  const id=`wr_${(await digestToken(`wr:${b.order_ref}:${b.item_id}`)).slice(0,22)}`;
  const payload:Success={status:"ready_for_pickup",revision:1};
  try{
    const result=await runCreate(db,{table,id,resourceType:"logistics",credentialId:p.credentialId,
      operation:{key,actor:p.ref,action,payloadHash:hash},values:{
        order_ref:b.order_ref,item_ref:b.item_id,contract_kind:"custom_agency",authorized_customer_ref:b.customer_id,handover_mode:"self_pickup",
        warehouse_name:b.warehouse_name,warehouse_address:b.warehouse_address,warehouse_contact:b.warehouse_contact,
        required_id_mode:input.id_mode,recipient_name:input.id_mode==="name_and_phone"?b.recipient_name:null,recipient_phone:b.recipient_phone,
        status:"ready_for_pickup",actor_ref:p.ref,
      },rows:[{table:"reviewed_warehouse_pickup",values:{release_id:id,parcel_id:parcel,parcel_revision:b.parcel_revision,order_revision:b.order_revision,
        evidence_ref:input.evidence_ref,actor_ref:p.ref}}],audit:{status:"ready_for_pickup",id_mode:input.id_mode},
      events:[customerNoticeSource("ready_for_pickup")],result:payload,
    });
    if(result.outcome==="applied"||result.outcome==="replayed")return {outcome:"saved",payload:storedResult(result,(v)=>v as Success)??payload} as const;
    if(result.outcome==="revoked")return {outcome:"unauthorized"} as const;
    if(result.outcome==="key_reused")return {outcome:"operation_key_reused"} as const;
    return {outcome:result.outcome};
  }catch(e:unknown){
    if(e instanceof Error&&(/reviewed_pickup_(exact|order_changed)|UNIQUE constraint failed/.test(e.message)||
      (e.message.includes("guarded create lost without a known reason")
        &&await db.prepare("SELECT 1 FROM warehouse_releases WHERE id=?").bind(id).first())))return {outcome:"state_conflict"} as const;
    throw e;
  }
}

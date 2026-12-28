import { z } from "zod";
import { digestToken } from "../auth/credentials";
import { isOwner } from "../auth/owner-guard";
import type { Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { runUpdate } from "../operations";
import { loadEvidence } from "../evidence/store";

export const returnCaseRef = z.string().regex(/^cs_[A-Za-z0-9_-]{6,70}$/);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const disposition = z.discriminatedUnion("decision",[
  z.object({expected_revision:revision,decision:z.literal("needs_evidence")}).strict(),
  z.object({expected_revision:revision,decision:z.literal("remedy_reviewed"),
    evidence_ref:z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),confirmed_case_evidence:z.literal(true)}).strict(),
]);
export async function readOwnerReturnReview(db:D1Database, id:string) {
  return db.prepare(`SELECT k.revision,k.status, r.disposition AS decision,
    EXISTS(SELECT 1 FROM owner_return_decisions d WHERE d.case_id=k.id AND d.disposition='prepurchase_refund_approved') AS payout_exists
    FROM return_cases k JOIN orders o ON o.order_ref = k.order_ref AND o.customer_id = k.authorized_customer_ref
    JOIN order_items i ON i.id = k.item_ref AND i.order_id = o.id AND i.customer_id = o.customer_id
    LEFT JOIN owner_return_decisions r ON r.case_id=k.id AND r.case_revision=k.revision WHERE k.id = ?`).bind(id)
    .first<{revision:number;status:string;decision:string|null;payout_exists:number}>();
}

export async function saveOwnerReturnReview(db:D1Database,p:Principal,id:string,key:string,raw:unknown){
  if(!isOwner(p))return {outcome:"forbidden"} as const;
  const value=disposition.safeParse(raw);
  if(!value.success)return {outcome:"invalid_request"} as const;
  const body=value.data,action="cases.owner_review";
  const hash=await digestToken(JSON.stringify([action,id,body]));
  const prior=await journalEntry(db,key);
  if(prior){
    if(prior.action!==action||prior.actor!==p.ref||prior.payload_hash!==hash||prior.resource_id!==id||
      prior.resource_type!=="return_cases"||prior.expected_revision!==body.expected_revision)return {outcome:"operation_key_reused"} as const;
    return {outcome:"saved",revision:prior.result_revision,decision:body.decision} as const;
  }
  const row=await readOwnerReturnReview(db,id);
  if(!row)return {outcome:"not_found"} as const;
  if(row.revision!==body.expected_revision)return {outcome:"revision_conflict"} as const;
  if(row.status!=="active"||row.payout_exists===1)return {outcome:"state_conflict"} as const;
  if(body.decision==="remedy_reviewed"){
    const proof=await loadEvidence(db,body.evidence_ref);
    if(!proof||!["delivery_proof","supplier_document"].includes(proof.kind)||proof.owner_kind!=="owner"||proof.owner_ref!==p.ref){
      return {outcome:"state_conflict"} as const;
    }
  }
  const done={revision:row.revision+1,decision:body.decision};
  try{
    const res=await runUpdate(db,{table:"return_cases",id,expectedRevision:row.revision,credentialId:p.credentialId,
      resourceType:"cases",operation:{key,action,actor:p.ref,payloadHash:hash},
      conditions:[{column:"status",op:"=",value:"active"}],
      set:{updated_at:new Date().toISOString(),actor_ref:p.ref},
      rows:[{table:"owner_return_decisions",values:{id:`crd_${crypto.randomUUID().replace(/-/g,"")}`,
        case_id:id,case_revision:row.revision+1,disposition:body.decision,reviewed_by:p.ref,
        reason_code:body.decision==="needs_evidence"?"still_needed":"evidence_verified",
        evidence_ref:body.decision==="remedy_reviewed"?body.evidence_ref:null}}],
      audit:{status:body.decision},result:done,
    });
    if(res.outcome==="applied"||res.outcome==="replayed")return {outcome:"saved",...done} as const;
    if(res.outcome==="revoked")return {outcome:"unauthorized"} as const;
    if(res.outcome==="conflict")return {outcome:"revision_conflict"} as const;
    if(res.outcome==="key_reused")return {outcome:"operation_key_reused"} as const;
    if(res.outcome==="step_up_required")return {outcome:"forbidden"} as const;
    return {outcome:res.outcome};
  }catch(err){
    if(err instanceof Error&&err.message.includes("owner_return_decision_exact"))return {outcome:"state_conflict"} as const;
    throw err;
  }
}

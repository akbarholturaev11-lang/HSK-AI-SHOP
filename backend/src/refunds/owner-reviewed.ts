// Shop Admin A05.1 / A06.3: an exact unspent Custom bank deposit. Separate
// owner passkeys approve the case and record an already completed transfer.
// Neither endpoint initiates a real bank transaction or starts deletion.
import { z } from "zod";
import { payloadHash } from "../auth/operator";
import { authorize, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { loadEvidence } from "../evidence/store";
import { bindRefundDestination, refundAccount, refundBank, refundBindingKeyTag } from "./destination-proof";
import { customerNoticeSource } from "../notifications/sources";
import { runUpdate } from "../operations";

export const approveReviewedRefundAction="refund.approve_reviewed_return";
export const confirmReviewedRefundAction="refund.record_reviewed_transfer";
const revision=z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1);
const proof=z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/);
const approval=z.object({expected_revision:revision,destination_version:revision,destination_revision:revision,
  confirmed_customer_destination_and_whole_unused_deposit:z.literal(true)}).strict();
const certify=z.object({destination_version:revision,expected_revision:revision,bank_statement_proof:proof,
  confirmed_customer_requested_destination:z.literal(true),bank_account:refundAccount,bank_name:refundBank}).strict();
const confirm=z.object({expected_revision:revision,receiving_destination_version:revision,statement_evidence:proof,
  bank_reference:z.string().trim().min(4).max(120).regex(/^[A-Za-z0-9._ /:-]+$/),
  bank_amount_minor:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),account_suffix:z.string().length(4),
  occurred_at:z.string().datetime(),confirmed_actual_outgoing_bank_transfer:z.literal(true),bank_account:refundAccount,bank_name:refundBank}).strict();

type Basis={case_id:string;case_revision:number;order_id:string;order_ref:string;customer_id:string;bank_tx_id:string;
  amount_minor:number;payable_id:string;payable_revision:number;order_revision:number;destination_id:string;destination_version:number;destination_revision:number;account_suffix:string;destination_status:string;account_tag:string;key_tag:string};
type Binding=Basis&{intent_id:string;intent_revision:number;status:string;created_at:string;approve_evidence:string};
const original = (db:D1Database,id:string) => db.prepare("SELECT * FROM owner_pre_purchase_return_refund_basis WHERE case_id = ?")
  .bind(id).first<Basis>();
const linked = (db:D1Database,id:string) => db.prepare(`SELECT x.*,b.intent_id,r.revision AS intent_revision,r.status,r.created_at,b.destination_evidence_ref AS approve_evidence
  FROM owner_reviewed_refund_bindings b JOIN refund_intents r ON r.id=b.intent_id JOIN owner_pre_purchase_return_refund_basis x
    ON x.case_id=b.case_id AND x.order_id=b.order_id AND x.bank_tx_id=b.bank_tx_id AND x.destination_id=b.destination_id
    AND x.destination_revision=b.destination_revision AND x.destination_status='approved' WHERE b.intent_id = ?`).bind(id).first<Binding>();

export async function readReviewedReturnRefund(db:D1Database,caseId:string,accountKey:string|null){
  const linkedRow=await db.prepare(`SELECT r.id,r.amount_minor,r.status,r.revision FROM owner_reviewed_refund_bindings l
    JOIN refund_intents r ON r.id=l.intent_id WHERE l.case_id=?`).bind(caseId).first<{id:string;amount_minor:number;status:string;revision:number}>();
  if(linkedRow){
    if(linkedRow.status==="verified_refund")return {refund:{...linkedRow,can_record_transfer:false}} as const;
    const candidate=accountKey?await linked(db,linkedRow.id):null;
    const gate=candidate&&accountKey&&await refundBindingKeyTag(accountKey)===candidate.key_tag?candidate:null;
    return {refund:{...linkedRow,can_record_transfer:gate!==null,destination_version:gate?.destination_version,account_suffix:gate?.account_suffix}} as const;
  }
  const candidate=accountKey?await original(db,caseId):null;
  const b=candidate&&accountKey&&await refundBindingKeyTag(accountKey)===candidate.key_tag?candidate:null;
  const review=b?.destination_status==="approved"?await checkedDestination(db,b):null;
  return {eligible:b&&review?{ amount_minor:b.amount_minor,destination_version:b.destination_version,destination_revision:b.destination_revision,
    account_suffix:b.account_suffix,case_revision:b.case_revision }:null,
    destination:b?.destination_status==="pending_review"?{version:b.destination_version,revision:b.destination_revision,account_suffix:b.account_suffix}:null} as const;
}
async function checkedDestination(db:D1Database,b:Basis){
  return db.prepare(`SELECT e.id FROM owner_refund_destination_checks v JOIN evidence_objects e ON e.id=v.evidence_ref
    WHERE v.destination_id=? AND v.checked_revision=? AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q
      WHERE q.ref_type='evidence' AND q.ref_id=e.id AND q.state='OPEN')`).bind(b.destination_id,b.destination_revision).first<{id:string}>();
}
export async function certifyOwnerRefundDestination(db:D1Database,p:Principal,id:string,key:string,raw:unknown,accountKey:string|null){
  if(p.kind!=="owner"||p.via==="bridge"||p.credentialId===null)return {outcome:"forbidden"} as const;
  if(!accountKey)return {outcome:"state_conflict"} as const;
  const parsed=certify.safeParse(raw);if(!parsed.success)return {outcome:"invalid_request"} as const;
  const {bank_account,bank_name,...row}=parsed.data,action="refunds.destination_review";
  const binding=await original(db,id);
  if(!binding||binding.destination_version!==row.destination_version||await refundBindingKeyTag(accountKey)!==binding.key_tag)return {outcome:"state_conflict"} as const;
  const compared=await bindRefundDestination(accountKey,id,binding.customer_id,bank_name,bank_account);
  if (compared!==binding.account_tag)return {outcome:"state_conflict"} as const;
  const hash=await payloadHash(action,id,{...row,account_tag:compared});
  const past=await journalEntry(db,key);
  if(past){
    if(past.actor!==p.ref||past.action!==action||past.payload_hash!==hash||past.resource_type!=="refund_destinations"||
      past.expected_revision!==row.expected_revision)return {outcome:"operation_key_reused"} as const;
    return {outcome:"saved",revision:past.result_revision} as const;
  }
  const b=binding;
  if(b.destination_status!=="pending_review"||b.destination_version!==row.destination_version)return {outcome:"state_conflict"} as const;
  if(b.destination_revision!==row.expected_revision)return {outcome:"revision_conflict"} as const;
  const ev=await loadEvidence(db,row.bank_statement_proof);
  if(ev?.kind!=="payment_receipt"||ev.owner_kind!=="owner"||ev.owner_ref!==p.ref)return {outcome:"state_conflict"} as const;
  try{
    const result=await runUpdate(db,{table:"refund_destinations",id:b.destination_id,expectedRevision:row.expected_revision,
      credentialId:p.credentialId,resourceType:"refunds",operation:{key,action,actor:p.ref,payloadHash:hash},
      conditions:[{column:"review_status",op:"=",value:"pending_review"}],
      set:{review_status:"approved",reviewed_by:p.ref,reviewed_at:new Date().toISOString()},
      rows:[{table:"owner_refund_destination_checks",values:{id:`rdc_${crypto.randomUUID().replace(/-/g,"")}`,destination_id:b.destination_id,
        checked_revision:row.expected_revision+1,evidence_ref:ev.id,verified_by:p.ref}}],
      audit:{version:b.destination_version,status:"approved"},result:{revision:row.expected_revision+1},
    });
    if(result.outcome==="applied"||result.outcome==="replayed")return {outcome:"saved",revision:result.revision} as const;
    return mapped(result.outcome);
  }catch(e){if(refundError(e))return {outcome:"state_conflict"} as const;throw e;}
}
async function known(db:D1Database,p:Principal,key:string,action:string,id:string,table:string,rev:number,hash:string){
  const row=await journalEntry(db,key);
  if(!row)return null;
  if(row.actor!==p.ref||row.action!==action||row.resource_id!==id||row.resource_type!==table||row.expected_revision!==rev||row.payload_hash!==hash){
    return {outcome:"operation_key_reused"} as const;
  }
  if(!row.result)return {outcome:"state_conflict"} as const;
  return {outcome:"saved",result:JSON.parse(row.result) as {id:string;state:"approved_pending"|"verified_refund";paid:boolean}} as const;
}
function refundError(e:unknown){
  return e instanceof Error && /owner_reviewed_refund_binding_exact|owner_actual_refund_transfer_exact|owner_refund_destination_checks_exact|UNIQUE constraint failed: (owner_reviewed_refund_bindings|owner_actual_refund_transfers|owner_refund_destination_checks|refund_intents.transfer_evidence_ref)/.test(e.message);
}
export async function approveReviewedReturnRefund(db:D1Database,p:Principal,id:string,key:string,raw:unknown,receipt:string|undefined,accountKey:string|null){
  if(p.kind!=="owner"||p.via==="bridge"||p.credentialId===null)return {outcome:"forbidden"} as const;
  if(!accountKey)return {outcome:"state_conflict"} as const;
  const parsed=approval.safeParse(raw);if(!parsed.success)return {outcome:"invalid_request"} as const;
  if(!receipt)return {outcome:"step_up_required"} as const;
  const row=parsed.data,action=approveReviewedRefundAction;
  const authority=authorize(p,{action,resource:{type:"refund"},operationKey:key,expectedRevision:row.expected_revision});
  if(!authority.allow)return {outcome:authority.code} as const;
  const hash=await payloadHash(action,id,row), past=await known(db,p,key,action,id,"return_cases",row.expected_revision,hash);
  if(past)return past;
  const b=await original(db,id);
  if(!b||await refundBindingKeyTag(accountKey)!==b.key_tag||b.destination_status!=="approved"||b.destination_revision!==row.destination_revision||
    b.destination_version!==row.destination_version)return {outcome:"state_conflict"} as const;
  if(b.case_revision!==row.expected_revision)return {outcome:"revision_conflict"} as const;
  const ev=await checkedDestination(db,b);
  if(!ev)return {outcome:"state_conflict"} as const;
  const intent=`rfnd_${crypto.randomUUID().replace(/-/g,"")}`;
  const result={id:intent,state:"approved_pending" as const,paid:false as const};
  try{
    const saved=await runUpdate(db,{
      table:"return_cases",id,expectedRevision:row.expected_revision,credentialId:p.credentialId,stepUpReceiptId:receipt,
      resourceType:"refunds",operation:{key,action,actor:p.ref,payloadHash:hash},
      conditions:[{column:"status",op:"=",value:"active"}],set:{eligible_amount_minor:b.amount_minor,updated_at:new Date().toISOString()},
      rows:[
        {table:"refund_intents",values:{id:intent,case_id:id,customer_id:b.customer_id,contract_kind:"custom_agency",entitlement_source:"agency_12_3",
          amount_minor:b.amount_minor,currency:"TJS",destination_version:b.destination_version,status:"approved_pending",actor_ref:p.ref,last_operation_key:key}},
        {table:"owner_reviewed_refund_bindings",values:{intent_id:intent,case_id:id,order_id:b.order_id,bank_tx_id:b.bank_tx_id,destination_id:b.destination_id,
          destination_revision:b.destination_revision,destination_evidence_ref:ev.id,approved_by:p.ref}},
        {table:"owner_return_decisions",values:{id:`crd_${crypto.randomUUID().replace(/-/g,"")}`,case_id:id,case_revision:row.expected_revision+1,
          disposition:"prepurchase_refund_approved",reason_code:"cancel_before_purchase",reviewed_by:p.ref}},
      ],
      audit:{amount_minor:b.amount_minor,status:result.state},result,
    });
    if(saved.outcome==="applied")return {outcome:"saved",result} as const;
    if(saved.outcome==="replayed")return (await known(db,p,key,action,id,"return_cases",row.expected_revision,hash))??{outcome:"state_conflict"} as const;
    return mapped(saved.outcome);
  }catch(e){if(refundError(e))return {outcome:"state_conflict"} as const;throw e;}
}

export async function recordReviewedRefundTransfer(db:D1Database,p:Principal,caseId:string,id:string,key:string,raw:unknown,receipt:string|undefined,accountKey:string|null){
  if(p.kind!=="owner"||p.via==="bridge"||p.credentialId===null)return {outcome:"forbidden"} as const;
  if(!accountKey)return {outcome:"state_conflict"} as const;
  const parsed=confirm.safeParse(raw);if(!parsed.success)return {outcome:"invalid_request"} as const;
  if(!receipt)return {outcome:"step_up_required"} as const;
  const {bank_account,bank_name,...row}=parsed.data,action=confirmReviewedRefundAction;
  const authority=authorize(p,{action,resource:{type:"refund"},operationKey:key,expectedRevision:row.expected_revision});
  if(!authority.allow)return {outcome:authority.code} as const;
  const fixed=await db.prepare(`SELECT a.account_tag,a.key_tag,a.customer_id FROM owner_reviewed_refund_bindings b
    JOIN exact_customer_refund_destinations a ON a.destination_id=b.destination_id AND a.case_id=b.case_id
    WHERE b.case_id=? AND b.intent_id=?`).bind(caseId,id).first<{account_tag:string;key_tag:string;customer_id:string}>();
  if(!fixed)return {outcome:"not_found"} as const;
  if(await refundBindingKeyTag(accountKey)!==fixed.key_tag)return {outcome:"state_conflict"} as const;
  const compared=await bindRefundDestination(accountKey,caseId,fixed.customer_id,bank_name,bank_account);
  if(compared!==fixed.account_tag)return {outcome:"state_conflict"} as const;
  const hash=await payloadHash(action,id,row), past=await known(db,p,key,action,id,"refund_intents",row.expected_revision,hash);
  if(past)return past;
  const b=await linked(db,id);
  if(!b||b.case_id!==caseId||!["approved_pending","unknown_reconciling","transfer_in_progress"].includes(b.status)||
    b.amount_minor!==row.bank_amount_minor||b.account_suffix!==row.account_suffix||b.destination_version!==row.receiving_destination_version||
    Date.parse(row.occurred_at)<Date.parse(b.created_at)||Date.parse(row.occurred_at)>Date.now())return {outcome:"state_conflict"} as const;
  if(b.intent_revision!==row.expected_revision)return {outcome:"revision_conflict"} as const;
  const ev=await loadEvidence(db,row.statement_evidence);
  if(ev?.kind!=="payment_receipt"||ev.owner_kind!=="owner"||ev.owner_ref!==p.ref)return {outcome:"state_conflict"} as const;
  const result={id,state:"verified_refund" as const,paid:true as const};
  const history={statement_evidence:ev.id,at:row.occurred_at,amount:b.amount_minor};
  try{
    const saved=await runUpdate(db,{
      table:"refund_intents",id,expectedRevision:row.expected_revision,credentialId:p.credentialId,stepUpReceiptId:receipt,
      resourceType:"refunds",operation:{key,action,actor:p.ref,payloadHash:hash},
      conditions:[{column:"status",op:"=",value:b.status}],set:{status:result.state,transfer_evidence_ref:history.statement_evidence,
        verified_at:history.at,obligations_ended:0,actor_ref:p.ref,updated_at:new Date().toISOString()},
      rows:[
        {table:"owner_actual_refund_transfers",values:{intent_id:id,bank_reference:row.bank_reference,bank_document_ref:ev.id,amount_minor:b.amount_minor,
          occurred_at:history.at,recorded_by:p.ref,case_revision:b.case_revision,order_revision:b.order_revision,payable_revision:b.payable_revision}},
        ...(["cash","agency_principal_liability"] as const).map((category)=>({table:"ledger_entries",values:{
          id:`led_${crypto.randomUUID().replace(/-/g,"")}`,posting_key:`refund_${category}_${id}`,journal_group:`refund_${id}`,
          direction:"custom_agency",source_kind:"refund_transfer",source_ref:id,category,accounting_effect:"decrease",signed_amount_minor:-b.amount_minor,
          currency:"TJS",entry_kind:"original",is_cash_movement:category==="cash"?1:0,order_id:b.order_ref,evidence_ref:ev.id,
          actor_ref:p.ref,effective_at:history.at,last_operation_key:key,
        }})),
      ],
      updates:[{table:"return_cases",where:[{column:"id",op:"=",value:caseId},{column:"revision",op:"=",value:b.case_revision}],
        set:{status:"refunded",refunded_minor:b.amount_minor,refunded_at:history.at,refund_transfer_evidence_ref:ev.id,
          revision:b.case_revision+1,last_operation_key:key,updated_at:new Date().toISOString()}},
        {table:"orders",where:[{column:"id",op:"=",value:b.order_id},{column:"revision",op:"=",value:b.order_revision}],
          set:{order_status:"cancelled",payment_state:"refunded",revision:b.order_revision+1,last_operation_key:key,updated_at:new Date().toISOString()}},
        {table:"payable_intentions",where:[{column:"id",op:"=",value:b.payable_id},{column:"revision",op:"=",value:b.payable_revision}],
          set:{state:"released",disposition_ref:id,resolved_at:history.at,revision:b.payable_revision+1,last_operation_key:key}}],
      events:[customerNoticeSource("refund_completed")],audit:{amount_minor:b.amount_minor,status:result.state},result,
    });
    if(saved.outcome==="applied"||saved.outcome==="replayed")return {outcome:"saved",result} as const;
    return mapped(saved.outcome);
  }catch(e){if(refundError(e))return {outcome:"state_conflict"} as const;throw e;}
}
function mapped(outcome:"revoked"|"conflict"|"key_reused"|"step_up_required"|"paused"){
  return {outcome:outcome==="revoked"?"unauthorized":outcome==="conflict"?"revision_conflict":outcome==="key_reused"?"operation_key_reused":outcome} as const;
}

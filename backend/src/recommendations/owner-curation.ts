import { z } from "zod";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { loadEvidence } from "../evidence/store";
import { runCreate, runUpdate } from "../operations";

const product=z.string().regex(/^prd_[A-Za-z0-9_-]{6,60}$/);
const rev=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1);
const schema=z.discriminatedUnion("state",[
  z.object({state:z.literal("active"),source:product,complement:product,expected_revision:rev,
    relation:z.enum(["workbook_pair","writing_practice","flashcards_pair","audio_companion","study_bundle_addon"]),
    evidence_ref:z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),confirmed_learning_relevance:z.literal(true)}).strict(),
  z.object({state:z.literal("inactive"),source:product,complement:product,expected_revision:rev.min(1)}).strict(),
]);
export function directCurator(p:Principal){return p.kind==="owner"&&p.via!=="bridge"&&p.credentialId!==null;}
const TABLE="complementary_product_links";
export async function curateComplement(db:D1Database,p:Principal,key:string,raw:unknown){
  if(!directCurator(p))return {outcome:"forbidden"} as const;
  const parsed=schema.safeParse(raw);
  if(!parsed.success||parsed.data.source===parsed.data.complement)return {outcome:"invalid_request"} as const;
  const v=parsed.data,action="recommendations.curate";
  const hash=await digestToken(JSON.stringify([action,v]));
  const past=await journalEntry(db,key);
  if(past){
    if(past.action!==action||past.actor!==p.ref||past.expected_revision!==v.expected_revision||past.resource_type!==TABLE||
      past.payload_hash!==hash)return {outcome:"operation_key_reused"} as const;
    return {outcome:"saved",id:past.resource_id,revision:past.result_revision} as const;
  }
  const row=await db.prepare("SELECT id,revision,relation_kind,active FROM complementary_product_links WHERE source_product_id=? AND complementary_product_id=?")
    .bind(v.source,v.complement).first<{id:string;revision:number;relation_kind:string;active:number}>();
  if((row?.revision??0)!==v.expected_revision)return {outcome:"revision_conflict"} as const;
  if(v.state==="inactive"&&row?.active!==1)return {outcome:"state_conflict"} as const;
  const id=row?.id??`cpl_${crypto.randomUUID().replace(/-/g,"")}`;
  const version=v.expected_revision+1;
  const op={key,actor:p.ref,action,payloadHash:hash},active=v.state==="active"?1:0,now=new Date().toISOString();
  const result={id,revision:version}, audit={active,version};
  const relation=v.state==="active"?v.relation:row?.relation_kind??"workbook_pair";
  const rows=[];
  if(v.state==="active"){
    const e=await loadEvidence(db,v.evidence_ref);
    if(e?.kind!=="supplier_document"||e.owner_kind!=="owner"||e.owner_ref!==p.ref)return {outcome:"state_conflict"} as const;
    rows.push({table:"owner_reviewed_complementary_links",values:{id:`cpr_${crypto.randomUUID().replace(/-/g,"")}`,
      link_id:id,link_revision:version,relation_kind:v.relation,evidence_ref:e.id,reviewed_by:p.ref}});
  }
  try{
    const r=row?await runUpdate(db,{table:TABLE,id,expectedRevision:v.expected_revision,resourceType:"offer",
      operation:op,credentialId:p.credentialId,set:{active,relation_kind:relation,updated_at:now},rows,result,audit})
    :await runCreate(db,{table:TABLE,id,resourceType:"offer",operation:op,credentialId:p.credentialId,values:{
      source_product_id:v.source,complementary_product_id:v.complement,active,relation_kind:relation,created_at:now,updated_at:now,created_by:p.ref,
    },rows,result,audit});
    if(r.outcome==="applied"||r.outcome==="replayed")return {outcome:"saved",...result} as const;
    if(r.outcome==="key_reused")return {outcome:"operation_key_reused"} as const;
    if(r.outcome==="revoked")return {outcome:"unauthorized"} as const;
    if(r.outcome==="conflict")return {outcome:"revision_conflict"} as const;
    if(r.outcome==="step_up_required")return {outcome:"forbidden"} as const;
    return {outcome:r.outcome};
  }catch(err){
    if(err instanceof Error&&/owner_complementary_link_gate|UNIQUE constraint failed: complementary_product_links|FOREIGN KEY constraint failed/.test(err.message))
      return {outcome:"state_conflict"} as const;
    throw err;
  }
}

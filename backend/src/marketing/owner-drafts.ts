import { z } from "zod";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { runCreate, runUpdate } from "../operations";
import { containsPersonalizedIdentifier } from "./materials";

const fields={headline:z.string().trim().min(1).max(160),copy:z.string().trim().min(1).max(4000)};
const draft=z.discriminatedUnion("kind",[
  z.object({kind:z.literal("create"),...fields,product:z.string().regex(/^prd_[A-Za-z0-9_-]{6,60}$/),locale:z.enum(["tg","ru"])}).strict(),
  z.object({kind:z.literal("edit"),...fields,id:z.string().regex(/^mat_[A-Za-z0-9_-]{10,68}$/),
    expected_revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER-1)}).strict(),
]);
export function directMarketingOwner(p:Principal){return p.kind==="owner"&&p.via!=="bridge"&&p.credentialId!==null;}
export async function savePrivateMaterial(db:D1Database,p:Principal,key:string,raw:unknown){
  if(!directMarketingOwner(p))return {outcome:"forbidden"} as const;
  const checked=draft.safeParse(raw);
  if(!checked.success)return {outcome:"invalid_request"} as const;
  const v=checked.data,action="marketing.private_draft",table="marketing_materials";
  if(containsPersonalizedIdentifier(v.headline)||containsPersonalizedIdentifier(v.copy))return {outcome:"state_conflict"} as const;
  const previous=await journalEntry(db,key),hash=await digestToken(JSON.stringify([action,v]));
  if(previous){
    if(previous.actor!==p.ref||previous.action!==action||previous.resource_type!==table||previous.payload_hash!==hash)
      return {outcome:"operation_key_reused"} as const;
    return {outcome:"saved",id:previous.resource_id,revision:previous.result_revision} as const;
  }
  const actor=`owner:${p.ref}`;
  const now=new Date().toISOString();
  const id=v.kind==="edit"?v.id:`mat_${crypto.randomUUID().replace(/-/g,"")}`;
  const operation={key,actor:p.ref,action,payloadHash:hash};
  if(v.kind==="create"&&!await db.prepare("SELECT 1 FROM products WHERE id=? AND scope='educational' AND status='PUBLISHED'").bind(v.product).first()){
    return {outcome:"not_found"} as const;
  }
  const r=v.kind==="create"?await runCreate(db,{
    table,id,operation,credentialId:p.credentialId,resourceType:"marketing_material",values:{
      creative_key:`private-${id.slice(4)}`,version:1,locale:v.locale,headline:v.headline,body_copy:v.copy,media_refs:"[]",
      state:"DRAFT",shop_private_draft:1,created_by:actor,created_at:now,updated_at:now,
    },
    rows:[{table:"material_products",values:{material_id:id,product_id:v.product}}],audit:{state:"draft"},result:{id,revision:1},
  }):await runUpdate(db,{table,id,operation,credentialId:p.credentialId,resourceType:"marketing_material",expectedRevision:v.expected_revision,
    conditions:[{column:"shop_private_draft",op:"=",value:1},{column:"state",op:"=",value:"DRAFT"},{column:"created_by",op:"=",value:actor}],
    set:{headline:v.headline,body_copy:v.copy,updated_at:now},audit:{state:"draft"},result:{id,revision:v.expected_revision+1},
  });
  if(r.outcome==="applied"||r.outcome==="replayed"){
    const replay=await journalEntry(db,key);
    return {outcome:"saved",id:replay?.resource_id??id,revision:replay?.result_revision??1} as const;
  }
  if(r.outcome==="revoked")return {outcome:"unauthorized"} as const;
  if(r.outcome==="key_reused")return {outcome:"operation_key_reused"} as const;
  if(r.outcome==="step_up_required")return {outcome:"forbidden"} as const;
  if(r.outcome==="conflict")return {outcome:"revision_conflict"} as const;
  return {outcome:r.outcome};
}

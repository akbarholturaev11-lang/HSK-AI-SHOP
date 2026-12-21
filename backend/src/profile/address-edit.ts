// C13 edits the owning buyer's address-book row only, never an order snapshot.
import { customerAddressEditRecordSchema, type CustomerAddressEditRequest } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { journalEntry, type GuardedWrite, type SqlValue } from "../db";
import { runUpdate, type UpdateCommand } from "../operations";
import { quarantinedSql } from "../recovery/gates";
import { getProfilePreferences, getSavedAddress, maskPhoneForPreview } from "./addresses";

const action="customer.address_edit";
const resource="customer_addresses";
const currentOwner = `JOIN customers c ON c.id = a.customer_id AND c.status = 'active'
  JOIN auth_credentials k ON k.id = ? AND k.principal_ref = c.id AND k.principal_kind = 'customer'
    AND k.revoked_at IS NULL AND julianday(k.expires_at) > julianday('now') AND NOT ${quarantinedSql("credential","k.id")}
  WHERE a.id = ? AND a.customer_id = ?`;

export async function readOwnedAddressEdit(db:D1Database,p:Principal,id:string) {
  if(p.kind!=="customer")return null;
  const row=await db.prepare(`SELECT a.id,a.revision,a.label,a.recipient_name,a.contact_phone,a.locality_id,
      a.street_details,a.delivery_note,l.label_tj,l.label_ru,l.status AS locality_status
    FROM customer_addresses a JOIN delivery_localities l ON l.id = a.locality_id ${currentOwner}`)
    .bind(p.credentialId,id,p.ref).first<{
      id:string;revision:number;label:string;recipient_name:string;contact_phone:string;locality_id:string;
      street_details:string|null;delivery_note:string|null;label_tj:string;label_ru:string;locality_status:string;
    }>();
  return row?customerAddressEditRecordSchema.parse({id:row.id,revision:row.revision,label:row.label,recipient_name:row.recipient_name,
    masked_phone:maskPhoneForPreview(row.contact_phone),locality:{id:row.locality_id,label_tj:row.label_tj,label_ru:row.label_ru,available:row.locality_status==="ACTIVE"},
    street:row.street_details,delivery_note:row.delivery_note}):null;
}

export async function editOwnedAddress(db:D1Database,p:Principal,id:string,key:string,patch:CustomerAddressEditRequest) {
  if(p.kind!=="customer"||!await readOwnedAddressEdit(db,p,id))return {outcome:"not_found"} as const;
  const address=await getSavedAddress(db,p.ref,id);
  if(!address)return {outcome:"not_found"} as const;
  const revision=patch.expected_revision;
  // Bind the replay to the normalized patch, not the latest address contents.
  // No before/after PII enters the audit or the stored result.
  const signature=await digestToken(JSON.stringify([key,action,p.ref,id,revision,
    patch.label,patch.recipient_name,patch.contact_phone,patch.locality_id,
    patch.street===undefined?[]:[patch.street],patch.delivery_note===undefined?[]:[patch.delivery_note]]));
  const prior=await journalEntry(db,key);
  if(prior){
    if(prior.actor!==p.ref||prior.action!==action||prior.resource_type!==resource||prior.resource_id!==id||prior.expected_revision!==revision||prior.payload_hash!==signature){
      return {outcome:"key_reused"} as const;
    }
    return {outcome:"replayed",revision:prior.result_revision,changed:true} as const;
  }
  if(address.revision!==revision)return {outcome:"conflict"} as const;

  const locality=patch.locality_id??address.localityId;
  const fields:Record<string,SqlValue>={};
  if(patch.label!==undefined&&patch.label!==address.label)fields.label=patch.label;
  if(patch.recipient_name!==undefined&&patch.recipient_name!==address.recipientName)fields.recipient_name=patch.recipient_name;
  if(patch.contact_phone!==undefined&&patch.contact_phone!==address.contactPhone)fields.contact_phone=patch.contact_phone;
  if(patch.street!==undefined&&patch.street!==address.streetDetails)fields.street_details=patch.street;
  if(patch.delivery_note!==undefined&&patch.delivery_note!==address.deliveryNote)fields.delivery_note=patch.delivery_note;
  if(locality!==address.localityId)fields.locality_id=locality;
  const changed=Object.keys(fields).length;
  if(changed===0)return {outcome:"applied",revision,changed:false} as const;

  if(!await db.prepare("SELECT 1 FROM delivery_localities WHERE id = ? AND status = 'ACTIVE'").bind(locality).first())return {outcome:"invalid_locality"} as const;
  const now=new Date().toISOString();
  const conditions:NonNullable<GuardedWrite["conditions"]>[number][]=[{column:"customer_id",op:"=",value:p.ref}];
  const required:NonNullable<GuardedWrite["requireExisting"]>[number][]=[
    {table:"customers",where:[{column:"id",op:"=",value:p.ref},{column:"status",op:"=",value:"active"}]},
    {table:"auth_credentials",where:[{column:"id",op:"=",value:p.credentialId},{column:"principal_ref",op:"=",value:p.ref},{column:"principal_kind",op:"=",value:"customer"}]},
    {table:"delivery_localities",where:[{column:"id",op:"=",value:locality},{column:"status",op:"=",value:"ACTIVE"}]},
  ];
  const updates:NonNullable<UpdateCommand["updates"]>[number][]=[];
  if(locality!==address.localityId){
    conditions.push({column:"is_default",op:"=",value:address.isDefault?1:0});
    if(address.isDefault){
      const preference=await getProfilePreferences(db,p.ref);
      if(preference.defaultAddressId!==id)return {outcome:"conflict"} as const;
      const where=[{column:"customer_id",op:"=",value:p.ref},{column:"default_address_id",op:"=",value:id},
        {column:"default_revision",op:"=",value:preference.defaultRevision}] as const;
      required.push({table:"customer_profile_preferences",where});
      updates.push({table:"customer_profile_preferences",where,set:{default_locality_id:locality,default_revision:preference.defaultRevision+1,updated_at:now}});
    }
  }
  const result=await runUpdate(db,{table:resource,id,expectedRevision:revision,resourceType:"customer_address",credentialId:p.credentialId,
    operation:{key,actor:p.ref,action,payloadHash:signature},set:{...fields,updated_at:now},conditions,requireExisting:required,updates,
    requireAbsent:[{table:"recovery_quarantine",where:[{column:"ref_type",op:"=",value:"credential"},{column:"ref_id",op:"=",value:p.credentialId},{column:"state",op:"=",value:"OPEN"}]},
      {table:"recovery_runs",where:[{column:"state",op:"=",value:"LOCKED"}]}],
    audit:{fields_changed:changed,revision:revision+1},result:{revision:revision+1,changed:true}});
  return result.outcome==="applied"||result.outcome==="replayed"?{outcome:result.outcome,revision:result.revision,changed:true} as const:result;
}

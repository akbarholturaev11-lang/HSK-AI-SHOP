import { digestToken } from "../auth/credentials";
import { isOwner } from "../auth/owner-guard";
import type { Principal } from "../auth/policy";
import { journalEntry, priorCreate, type DependentInsert } from "../db";
import { loadEvidence } from "../evidence/store";
import { runCreate, runUpdate } from "../operations";

// Imported into all runtime projections. The atomic trigger additionally
// uses the same DB view, never a separately coded approval check.
export const currentCoverageReview = (coverage: "cov" | "v", service: "cs" | "p", destination?: "locality") => `(
  NOT EXISTS (SELECT 1 FROM carrier_service_reviews old WHERE old.carrier_id = ${service}.id)
  OR EXISTS (SELECT 1 FROM current_carrier_coverage_authority e WHERE e.coverage_id = ${coverage}.id
    AND e.carrier_id = ${service}.id AND e.carrier_version = ${service}.version
    ${destination ? `AND e.delivery_locality_id = ${destination}.id` : ""})
)`;

type CoverageInput = { key:string; carrierId:string; carrierVersion:number; localityId:string; destinationId:string;
  proof:string; pickupName:string;pickupAddress:string;lastMile:boolean;expectedRevision:number;effectiveAt:string;validUntil:string|null };
export async function createReviewedCoverage(db:D1Database,p:Principal,v:CoverageInput){
  if(!isOwner(p))return {outcome:"forbidden"} as const;
  const hash=await digestToken(JSON.stringify(["carrier.coverage_verified",v.carrierId,v.carrierVersion,v.localityId,v.destinationId,
    v.proof,v.pickupName,v.pickupAddress,v.lastMile,v.expectedRevision,v.effectiveAt,v.validUntil]));
  const id=`clc_${(await digestToken(`clc:${v.carrierId}:${v.localityId}`)).slice(0,20)}`;
  const operation={key:v.key,actor:p.ref,action:"carrier.coverage_verified",payloadHash:hash};
  if(v.expectedRevision===0){
    const prior=await priorCreate(db,"carrier_locality_coverage",operation);
    if(prior)return prior;
  }else{
    const prior=await journalEntry(db,v.key);
    if(prior){
      if(prior.actor!==p.ref||prior.action!==operation.action||prior.resource_type!=="carrier_locality_coverage"||
        prior.expected_revision!==v.expectedRevision||prior.payload_hash!==hash)return {outcome:"key_reused"} as const;
      return {outcome:"replayed",id:prior.resource_id} as const;
    }
  }
  const proof=await loadEvidence(db,v.proof);
  if(proof?.kind!=="delivery_proof"||proof.owner_kind!=="owner"||proof.owner_ref!==p.ref)return {outcome:"state_conflict"} as const;
  const pre=await db.prepare(`SELECT link.carrier_locality_id AS mapped, loc.revision AS locality_revision, link.revision AS link_revision, link.evidence_ref AS link_proof
    FROM delivery_localities d CROSS JOIN localities loc
    LEFT JOIN custom_checkout_locality_links link ON link.delivery_locality_id = d.id
    WHERE loc.id = ? AND loc.active = 1 AND d.id = ? AND d.status = 'ACTIVE'`)
    .bind(v.localityId,v.destinationId).first<{mapped:string|null;locality_revision:number;link_revision:number|null;link_proof:string|null}>();
  if(!pre||pre.mapped&&pre.mapped!==v.localityId)return {outcome:"state_conflict"} as const;
  const old=await db.prepare(`SELECT id, revision FROM carrier_locality_coverage WHERE carrier_service_id = ? AND locality_id = ?`)
    .bind(v.carrierId,v.localityId).first<{id:string;revision:number}>();
  if((old?.revision??0)!==v.expectedRevision)return {outcome:"conflict"} as const;
  const rowId=old?.id??id;
  const rows:DependentInsert[]=[
    ...(pre.mapped===null?[{table:"custom_checkout_locality_links",values:{
      delivery_locality_id:v.destinationId,carrier_locality_id:v.localityId,evidence_ref:v.proof,approved_by:p.ref,enabled:1,revision:1,
    }}]:[]),
    {table:"carrier_route_reviews",values:{
      id:`crr_${crypto.randomUUID().replace(/-/g,"")}`,coverage_id:rowId,coverage_revision:v.expectedRevision+1,
      carrier_service_id:v.carrierId,carrier_version:v.carrierVersion,delivery_locality_id:v.destinationId,proof_ref:v.proof,verified_by:p.ref,
      effective_at:v.effectiveAt,valid_until:v.validUntil,carrier_locality_revision:pre.locality_revision,
      location_link_revision:pre.link_revision??1,location_link_proof:pre.link_proof??v.proof,
    }},
  ];
  const audit={active:1,carrier_version:v.carrierVersion};
  const values={pickup_point_name:v.pickupName,pickup_point_address:v.pickupAddress,supports_last_mile:v.lastMile?1:0,active:1,actor_ref:p.ref};
  try {
    if(old){
      const r=await runUpdate(db,{table:"carrier_locality_coverage",id:rowId,expectedRevision:v.expectedRevision,resourceType:"offer",
        operation,credentialId:p.credentialId,set:values,audit,rows,result:{id:rowId}});
      return {...r,id:rowId};
    }
    return await runCreate(db,{
      table:"carrier_locality_coverage",id:rowId,resourceType:"offer",operation,credentialId:p.credentialId,
      values:{carrier_service_id:v.carrierId,locality_id:v.localityId,...values},rows,audit,result:{id:rowId},
    });
  }catch(error){
    if(error instanceof Error&&/reviewed_carrier_coverage_gate|UNIQUE constraint failed: (carrier_locality_coverage|custom_checkout_locality_links)|FOREIGN KEY constraint failed/.test(error.message)){
      return {outcome:"state_conflict"} as const;
    }
    throw error;
  }
}

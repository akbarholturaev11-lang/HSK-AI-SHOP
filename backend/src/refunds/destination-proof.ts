// Private, domain-separated exact account binding. No full account is stored,
// exposed in an owner list, or included in an unkeyed operation fingerprint.
import { z } from "zod";
export const refundAccount=z.string().trim().min(8).max(48)
  .refine((value)=>/^[A-Za-z0-9]{8,34}$/.test(value.replace(/[ -]/g,"")));
export const refundBank=z.string().trim().min(2).max(80);
export function canonicalRefundAccount(value:string){return value.replace(/[ -]/g,"").toUpperCase();}
function normalizedBank(value:string){return value.trim().normalize("NFKC").toUpperCase().replace(/\s+/g," ");}
export function refundProofKey(raw:unknown):string|null{
  if(typeof raw!=="string"||!/^[0-9a-f]{64}$/i.test(raw)||/^([0-9a-f])\1{63}$/i.test(raw))return null;
  return raw;
}
async function keyedRefundProof(secret:string,parts:readonly string[]){
  const key=await crypto.subtle.importKey("raw",Uint8Array.from(secret.match(/.{2}/g)??[],(hex)=>parseInt(hex,16)),
    {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const tag=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(tag),(byte)=>byte.toString(16).padStart(2,"0")).join("");
}
export function refundBindingKeyTag(secret:string){
  return keyedRefundProof(secret,["hsk-shop:refund-destination-key-tag:v1"]);
}
export function bindRefundDestination(secret:string,caseId:string,customerId:string,bank:string,account:string){
  return keyedRefundProof(secret,[
    "hsk-shop:refund-destination:v1",caseId,customerId,normalizedBank(bank),canonicalRefundAccount(account),
  ]);
}

import { z } from "zod";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { priorCreate } from "../db";
import { runCreate,storedResult } from "../operations";

const mutation=z.object({
  week_monday:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expected_version:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER-1),
  worked_minutes:z.number().int().min(0).max(10080),
  hourly_value_tjs_minor:z.number().int().min(0).max(100_000_000).nullable(),
}).strict();
const table="shop_owner_work_time_versions";
export const directTimeOwner=(p:Principal)=>p.kind==="owner"&&p.via!=="bridge"&&p.credentialId!==null;
function currentWeek(now:Date){
  const day=new Date(now.getTime()+5*3600_000);
  day.setUTCHours(0,0,0,0);
  day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
  return day.toISOString().slice(0,10);
}
function validWeek(raw:string,latest:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(raw)||raw>latest||raw<"2000-01-01")return false;
  const date=new Date(raw+"T00:00:00Z");
  return !Number.isNaN(date.getTime())&&date.getUTCDay()===1&&date.toISOString().slice(0,10)===raw;
}
type Facts={version:number;worked_minutes:number|null;hourly_value_tjs_minor:number|null};
function view(week:string,current:string,row:Facts){
  const {worked_minutes:min,hourly_value_tjs_minor:rate}=row;
  return {week_monday:week,current_week:current,...row,time_cost_tjs_minor:min===null||rate===null?null:Math.floor((min*rate+30)/60),
    is_cash_expense:false as const};
}
type TimeView=ReturnType<typeof view>;
async function find(db:D1Database,p:Principal,week:string){
  return db.prepare(`SELECT version,worked_minutes,hourly_value_tjs_minor FROM shop_owner_work_time_versions
    WHERE owner_ref=? AND week_monday=? ORDER BY version DESC LIMIT 1`).bind(p.ref,week).first<Facts>();
}
export async function readOwnerWorkTime(db:D1Database,p:Principal,date?:string){
  if(!directTimeOwner(p))return {outcome:"forbidden"} as const;
  const current=currentWeek(new Date()),week=date??current;
  if(!validWeek(week,current))return {outcome:"invalid_request"} as const;
  const row=await find(db,p,week);
  return {outcome:"ok",value:view(week,current,row??{version:0,worked_minutes:null,hourly_value_tjs_minor:null})} as const;
}
export async function saveOwnerWorkTime(db:D1Database,p:Principal,key:string,raw:unknown){
  if(!directTimeOwner(p))return {outcome:"forbidden"} as const;
  const parsed=mutation.safeParse(raw),now=new Date(),current=currentWeek(now);
  if(!parsed.success||!validWeek(parsed.data.week_monday,current))return {outcome:"invalid_request"} as const;
  const v=parsed.data;
  const operation={key,actor:p.ref,action:"finance.owner_time",payloadHash:await digestToken(JSON.stringify(v))};
  const previous=await priorCreate(db,table,operation);
  if(previous?.outcome==="key_reused")return {outcome:"operation_key_reused"} as const;
  if(previous?.outcome==="replayed")return {outcome:"ok",value:storedResult(previous,(data)=>data as TimeView)} as const;
  if(((await find(db,p,v.week_monday))?.version??0)!==v.expected_version)return {outcome:"revision_conflict"} as const;
  const facts={version:v.expected_version+1,worked_minutes:v.worked_minutes,hourly_value_tjs_minor:v.hourly_value_tjs_minor};
  const value=view(v.week_monday,current,facts);
  try{
    const r=await runCreate(db,{table,id:`swt_${crypto.randomUUID().replace(/-/g,"")}`,
      credentialId:p.credentialId,operation,resourceType:"owner_time",values:{owner_ref:p.ref,week_monday:v.week_monday,...facts,recorded_at:now.toISOString()},
      result:value,audit:{scope:"analytical_only"}});
    if(r.outcome==="applied"||r.outcome==="replayed")return {outcome:"ok",value:storedResult(r,(data)=>data as TimeView)??value} as const;
    if(r.outcome==="revoked")return {outcome:"unauthorized"} as const;
    if(r.outcome==="key_reused")return {outcome:"operation_key_reused"} as const;
    return {outcome:r.outcome};
  }catch(e:unknown){
    if(e instanceof Error&&/shop_owner_work_time_version_conflict|UNIQUE constraint failed: shop_owner_work_time_versions/.test(e.message))
      return {outcome:"revision_conflict"} as const;
    throw e;
  }
}

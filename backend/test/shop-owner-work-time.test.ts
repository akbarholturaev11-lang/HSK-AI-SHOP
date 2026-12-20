import { afterAll,beforeAll,expect,it } from "vitest";
import { type Miniflare } from "miniflare";
import { issueCredential } from "../src/auth/credentials";
import { app } from "../src/index";
import { applyMigrations,localD1,seedOperators,testEnvBindings } from "./helpers";

let mf:Miniflare,db:D1Database,owner:string,other:string;
const path="/api/v1/owner/finance/owner-work-time",origin="http://localhost:5173";
const call=(token:string,url=path,body?:unknown,key="fixture-work-time-operation",o=origin)=>app.request(url,{
  method:body===undefined?"GET":"POST",...(body===undefined?{}:{body:JSON.stringify(body)}),
  headers:{Cookie:`__Host-hsk_shop_owner=${token}`,Origin:o,"Content-Type":"application/json","Idempotency-Key":key},
},testEnvBindings({SHOP_DB:db}));
beforeAll(async()=>{
  ({mf,db}=await localD1());await applyMigrations(db);await seedOperators(db,["work-time-owner","different-time-owner"]);
  owner=(await issueCredential(db,{kind:"owner",ref:"work-time-owner",ttlSeconds:600})).token;
  other=(await issueCredential(db,{kind:"owner",ref:"different-time-owner",ttlSeconds:600})).token;
});
afterAll(async()=>{await mf?.dispose();});

it("stores exact Dushanbe weekly actual time privately; keeps unknown and zero distinct with immutable snapshots and no accounting",async()=>{
  expect((await call("")).status).toBe(401);
  const asOf=await (await call(owner)).json<{week_monday:string;version:number;worked_minutes:number|null;hourly_value_tjs_minor:number|null;time_cost_tjs_minor:number|null;is_cash_expense:boolean}>();
  expect(asOf).toMatchObject({version:0,worked_minutes:null,hourly_value_tjs_minor:null,time_cost_tjs_minor:null,is_cash_expense:false});
  expect(new Date(asOf.week_monday+"T00:00:00Z").getUTCDay()).toBe(1);
  const week=asOf.week_monday,url=path+"?week="+week,entry={week_monday:week,expected_version:0,worked_minutes:90,hourly_value_tjs_minor:null};
  expect((await call(owner,path,entry,"fixture-work-time-external","https://invalid.example")).status).toBe(403);
  expect((await call(owner,path,{...entry,week_monday:"2099-12-28"},"fixture-work-time-future")).status).toBe(400);
  expect((await call(owner,path,{...entry,worked_minutes:10081},"fixture-work-time-impossible")).status).toBe(400);
  expect(await (await call(owner,path,entry)).json()).toMatchObject({version:1,worked_minutes:90,time_cost_tjs_minor:null,is_cash_expense:false});
  expect(await (await call(owner,path,entry)).json()).toMatchObject({version:1});
  expect((await call(owner,path,{...entry,worked_minutes:60})).status).toBe(409);
  expect(await (await call(other,url)).json()).toMatchObject({version:0,worked_minutes:null});
  const atRevision={...entry,expected_version:1,hourly_value_tjs_minor:4000};
  const [first,second]=await Promise.all([
    call(owner,path,atRevision,"fixture-work-time-snapshot"),
    call(owner,path,atRevision,"fixture-work-time-concurrent"),
  ]);
  expect([first.status,second.status].sort()).toEqual([200,409]);
  expect(await (first.status===200?first:second).json()).toMatchObject({version:2,time_cost_tjs_minor:6000,is_cash_expense:false});
  expect((await call(owner,path,atRevision,"fixture-work-time-stale")).status).toBe(409);
  expect(await (await call(owner,path,{...entry,expected_version:2,worked_minutes:0,hourly_value_tjs_minor:4000},"fixture-work-time-zero")).json())
    .toMatchObject({version:3,time_cost_tjs_minor:0});
  expect((await db.prepare("SELECT version,worked_minutes,hourly_value_tjs_minor FROM shop_owner_work_time_versions ORDER BY version").all()).results)
    .toEqual([{version:1,worked_minutes:90,hourly_value_tjs_minor:null},{version:2,worked_minutes:90,hourly_value_tjs_minor:4000},
      {version:3,worked_minutes:0,hourly_value_tjs_minor:4000}]);
  for(const table of ["ledger_entries","orders","outbox_events"]){
    expect(await db.prepare(`SELECT count(*) n FROM ${table}`).first("n")).toBe(0);
  }
});

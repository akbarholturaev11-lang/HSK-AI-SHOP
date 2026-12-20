import { afterAll,beforeAll,expect,it } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { reviewedReportPeriod } from "../src/reports/owner-report-period";
import { applyMigrations,localD1,seedOperators,testEnvBindings } from "./helpers";

let mf:Miniflare,db:D1Database,token:string;
const operator="shop-admin-fixture-owner",p1="prd_fixture_source",p2="prd_fixture_complement",sku="sku_"+"Q".repeat(22);
const title="ev_"+"S".repeat(22),custody="ev_"+"D".repeat(22),relation="ev_"+"R".repeat(22), now="2026-12-20T00:00:00.000Z";
const call=(route:string,body?:unknown,key="fixture-owner-admin-post")=>app.request("/api/v1/owner"+route,{
  method:body===undefined?"GET":"POST",
  ...(body===undefined?{}:{body:JSON.stringify(body)}),
  headers:{Cookie:`__Host-hsk_shop_owner=${token}`,Origin:"http://localhost:5173","Content-Type":"application/json","Idempotency-Key":key},
},testEnvBindings({SHOP_DB:db}));
beforeAll(async()=>{
  ({mf,db}=await localD1());await applyMigrations(db);await seedOperators(db,[operator]);
  token=(await issueCredential(db,{kind:"owner",ref:operator,ttlSeconds:1800})).token;
  for(const [key,slug] of [[p1,"fixture-source"],[p2,"fixture-complement"]]){
    await db.prepare(`INSERT INTO products (id,slug,title_tj,title_ru,scope,status,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,?,?,'educational','PUBLISHED',?,?,?,'fixture-catalog-init')`).bind(key,slug,slug,slug,operator,now,now).run();
  }
  await db.prepare(`INSERT INTO skus (id,product_id,variant_key,pack_qty,created_by,created_at,updated_at,last_operation_key)
    VALUES (?,?,'pack=1',1,?,?,?,'fixture-catalog-init')`).bind(sku,p1,operator,now,now).run();
  for(const [id,kind] of [[title,"supplier_document"],[custody,"delivery_proof"],[relation,"supplier_document"]]){
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,?,'owner',?,'application/pdf',1,?,?,?)`).bind(id,kind,operator,"b".repeat(64),`evidence/${id}`,`fixture-${id}`).run();
  }
});
afterAll(async()=>{await mf?.dispose();});

it("uses the completed Dushanbe range, refuses caller-supplied financial numbers, and reports evidence without sending",async()=>{
  expect(reviewedReportPeriod("weekly","2026-12-20",new Date("2026-12-25T00:00:00Z"))).toMatchObject({
    periodKey:"2026-12-14",periodStart:"2026-12-13T19:00:00.000Z",periodEnd:"2026-12-20T19:00:00.000Z",
  });
  expect(reviewedReportPeriod("monthly","2026-11-31",new Date("2026-12-25T00:00:00Z"))).toBeNull();
  expect((await call("/reports/generate-reviewed",{grain:"daily",date:"2026-11-10",knownCostsTjsMinor:0})).status).toBe(400);
  const report=await call("/reports/generate-reviewed",{grain:"daily",date:"2026-11-10"});
  expect(report.status,await report.clone().text()).toBe(200);
  expect(await report.json()).toMatchObject({report:{grain:"daily",period_key:"2026-11-10",completeness:"partial",sales:{netContributionTjsMinor:null}}});
  expect(await db.prepare("SELECT telegram_delivery_status FROM deterministic_report_snapshots WHERE period_key=?").bind("2026-11-10").first("telegram_delivery_status"))
    .toBe("NOT_SCHEDULED");
});

it("binds physical stock intake to exact SKU and distinct Shop title/custody proofs; records one movement and leaves offer unchanged",async()=>{
  const path=`/skus/${sku}/stock-ledger`,intake={title_evidence:title,custody_evidence:custody,quantity:3,unit_cost_minor:110,currency:"TJS",
    intake_at:now,confirmed_shop_title_and_actual_sellable_custody:true};
  expect((await call(path+"/intake",{...intake,custody_evidence:title},"fixture-intake-wrong-proof")).status).toBe(409);
  const saved=await call(path+"/intake",intake,"fixture-intake-exact");
  expect(saved.status,await saved.clone().text()).toBe(200);
  const exact=await saved.json();
  expect(await (await call(path+"/intake",intake,"fixture-intake-exact")).json()).toEqual(exact);
  expect((await call(path+"/intake",intake,"fixture-intake-duplicate")).status).toBe(409);
  expect(await (await call(path)).json()).toMatchObject({counts:{lots:1,sellable:3,unsupported_lots:0},movements:[{qty:3,kind:"intake",location:"dushanbe_warehouse"}]});
  expect(await db.prepare("SELECT count(*) n FROM offers").first("n")).toBe(0);
  const audit=await (await call("/operations/history?view=audit")).json();
  expect(audit).toMatchObject({kind:"audit",items:[{category:"products",outcome:"applied"}]});
  expect(JSON.stringify(audit)).not.toMatch(/fixture-owner|evidence|operation|custody/);
});

it("curates only an evidenced pair of distinct published products and pauses it without publishing",async()=>{
  const path="/recommendations/reviewed-complementary",entry={source:p1,complement:p2,state:"active",
    expected_revision:0,relation:"workbook_pair",evidence_ref:relation,confirmed_learning_relevance:true};
  expect((await call(path,{...entry,complement:p1},"fixture-self-recommendation")).status).toBe(400);
  expect((await call(path,{...entry,evidence_ref:custody},"fixture-wrong-recommendation-proof")).status).toBe(409);
  const created=await call(path,entry,"fixture-curate-link");
  expect(created.status,await created.clone().text()).toBe(200);
  const saved=await created.json();
  expect(await (await call(path,entry,"fixture-curate-link")).json()).toEqual(saved);
  expect(await (await call(path)).json()).toMatchObject({links:[{source:p1,complement:p2,revision:1,active:1,reviewed:1}]});
  expect(await call(path,{source:p1,complement:p2,expected_revision:1,state:"inactive"},"fixture-keep-recommendation-paused").then(x=>x.status)).toBe(200);
  expect(await (await call(path)).json()).toMatchObject({links:[{source:p1,complement:p2,revision:2,active:0,reviewed:0}]});
  expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type LIKE 'marketing.%'").first("n")).toBe(0);
});

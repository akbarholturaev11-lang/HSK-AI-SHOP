// Offline browser fixture smoke; no dependency installation and no live network.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const requestedUrl = new URL(process.env.SHOP_FIXTURE_ORIGIN ?? "http://127.0.0.1:5413");
assert.ok(requestedUrl.protocol === "http:" && ["127.0.0.1", "localhost"].includes(requestedUrl.hostname)
  && requestedUrl.pathname === "/" && !requestedUrl.search && !requestedUrl.hash
  && !requestedUrl.username && !requestedUrl.password, "fixture must run on an isolated local HTTP server");
const OUT = process.env.SHOP_FIXTURE_OUTPUT;
const CASE = process.env.SHOP_FIXTURE_CASE;
if (OUT) mkdirSync(OUT, { recursive: true });
const BASE=requestedUrl.origin, DATE="2026-12-20T00:00:00.000Z", UNTIL="2027-01-21T00:00:00.000Z";
const REF="HSK-FIXTURE-1234", OLD="HSK-FIXTURE-EXPIRED", OTH="HSK-FIXTURE-5555", AMOUNT=2900;
const batch={id:"cb_AAAAAAAAAAAAAAAAAAAAAA", code:"BATCH-FIXTURE", carrier_name:"Fixture Carrier", mode:"land",state:"arrived",locality_tj:"Душанбе",locality_ru:"Душанбе"};
const parcel={id:"cp_BBBBBBBBBBBBBBBBBBBBBB",code:"PARCEL-FIXTURE",order_ref:REF,quantity:2,custody:"arrived_unreleased",cost:null,has_evidence:true};
const order={ref:REF,source:"custom_inquiry",title_tj:"Дафтар озмоиш",title_ru:"Тестовая тетрадь",quantity:2,status:"active",logistics:"arrived_tj",payment:"verified_paid",case_open:true,updated_at:DATE};
const returnCase={case_ref:"cs_fixture_R48",order_ref:REF,title_tj:order.title_tj,title_ru:order.title_ru,quantity:1,reason:"other_lawful_remedy",status:"verification_pending",updated_at:DATE,verified_refund_tjs_minor:null};
const address={id:"address_fixture_1",label:"Warehouse #1",recipient_name:"Fixture Name",masked_phone:"+992 **** 42",is_default:true,locality:{id:"loc_fixture",label_tj:"Душанбе",label_ru:"Душанбе",available:true}};
const secondAddress={id:"address_fixture_2",label:"Warehouse #2",recipient_name:"Other Recipient",masked_phone:"+99290 **** 07",is_default:false,locality:{id:"loc_fixture_b",label_tj:"Хуҷанд",label_ru:"Худжанд",available:true}};
const areas=[
  {id:"loc_fixture",label_tj:"Душанбе",label_ru:"Душанбе",region_tj:"Душанбе",region_ru:"Душанбе"},
  {id:"loc_fixture_b",label_tj:"Хуҷанд",label_ru:"Худжанд",region_tj:"Суғд",region_ru:"Согдийская область"},
  {id:"loc_fixture_c",label_tj:"Бохтар",label_ru:"Бохтар",region_tj:"Хатлон",region_ru:"Хатлонская область"},
];
const all = [];
async function run(browser, size, ru) {
 const capture = (label) => OUT && page.screenshot({path:join(OUT, `${label}-${browser.browserType().name()}-${size}-${ru?"ru":"tj"}.png`)});
 const context=await browser.newContext({viewport:{width:size,height:846},serviceWorkers:"block", reducedMotion:"reduce"});
 const page=await context.newPage();
 page.setDefaultTimeout(12000);
 let paid=true, guest=false, channelReady=false, directoryOffline=false, directoryTruncated=false, postKeys=[], postDrafts=[], errs=[];
 let inquiryReceipt="matching", referenceMode=false, referenceUploads=[];
 let inquirySessionUnavailable=false;
 let inquirySwitchAtCommit=null, inquiryOwnerMismatch=0;
 const initialCheckoutScope="a".repeat(64);
 let fixtureCustomer="fixture-owner", fixtureCheckoutScope=initialCheckoutScope, remedyOrderReadFailures=0;
 let shortQuote=false, omitLocality=false, inactiveRecipient=false, boundQuote=null;
 let checkoutAccess=null, watchCheckoutAuth=null;
 let receivedForRemedy=false, mismatchedRemedyRef=false, paymentStateForRead=null;
 let trackingForRead=null;
 let handoverForRead=null;
 let reviewedDeliveryWrite=null;
 let ownerReviewedRead=null, ownerReviewedWrite=null;
 let ownerSourcing=null;
 let ownerPublish=null;
 const ownerProductId="prd_"+"P".repeat(22), ownerSkuId="sku_"+"S".repeat(22), ownerOfferId="ofr_"+"O".repeat(22);
 const ownerProductPath=`/api/v1/owner/products/${ownerProductId}`, ownerPublishPath=`/api/v1/owner/offers/${ownerOfferId}/publish`;
 const publishedOfferReceipt={offer_id:ownerOfferId,product_id:ownerProductId,channel:"laklak",canonical_url:"/p/fixture-workbook",
   offer_revision:2,product_revision:2,website_published:true,policy_revision:1,contribution_margin_bps:null,
   social_status:"not_dispatched",social_job_id:null};
 const fixtureOffer=(published,revision)=>({
   id:ownerOfferId,sku_id:ownerSkuId,channel:"laklak",status:published?"PUBLISHED":"DRAFT",price_tjs_minor:2500,
   availability_state:"in_stock",available_qty:5,observed_at:DATE,expires_at:UNTIL,fresh:true,
   eta_min_days:null,eta_max_days:null,destination_ref:"https://laklak.example.invalid/items/fixture-workbook",
   revision,updated_at:DATE,
 });
 const fixtureProduct=(published,revision,parentRevision=1,skuRevision=1)=>({
   id:ownerProductId,slug:"fixture-workbook",title_tj:"Дафтари санҷишӣ",title_ru:"Тестовая тетрадь",
   description_tj:"Тавсиф",description_ru:"Описание",scope:"educational",status:published?"PUBLISHED":"DRAFT",categories:["books"],tags:[],
   revision:parentRevision,updated_at:DATE,skus:[{id:ownerSkuId,variant_key:"pack=1",attributes:{},pack_qty:1,barcode:null,weight_g:null,
     status:"ACTIVE",revision:skuRevision,offers:[fixtureOffer(published,revision)],sources:[]}],pending_jobs:[],
 });
 let financeShortage;
 await page.clock.install({time:new Date(DATE)});
 page.on("pageerror", e => errs.push(e.message));
 await page.route("**/*", async route => {
  const req=route.request(), u=new URL(req.url());
  if(u.origin!==BASE) return route.abort("blockedbyclient");
  if(!u.pathname.startsWith("/api/v1/")) return route.continue();
  const x=u.pathname;
  const send=json=>route.fulfill({json});
  if(x.endsWith("/customer/orders/custom-requests") && req.method()==="POST"){
   if(inquirySwitchAtCommit) {
    fixtureCustomer=inquirySwitchAtCommit; inquirySwitchAtCommit=null;
    const expected=req.headers()["x-shop-expected-customer"];
    if(expected!==undefined&&expected!==fixtureCustomer) {
     inquiryOwnerMismatch++;
     return route.fulfill({status:409,json:{error:{code:"state_conflict"}}});
    }
   }
   postKeys.push(req.headers()["idempotency-key"]);
   const draft=req.postDataJSON(); postDrafts.push(draft);
    return send({public_ref:REF,revision:1,order_status:"inquiry_submitted",
        request_text:inquiryReceipt==="mismatched"?"Different inquiry in fixture":draft.request_text,
        request_quantity:inquiryReceipt==="mismatched"?2:draft.request_quantity});
  }
  if(x.endsWith("/customer/bot/pair/start"))return route.fulfill({status:201,json:{challenge_id:`bpr_${"0".repeat(32)}`,bot_username:"hsk_shop_fixture_bot",
   start_payload:`pair_${"0".repeat(36)}`,expires_at:new Date(Date.now()+18e5).toISOString()}});
  if(x.endsWith("/customer/bot/binding"))return send({binding_revision:null});
  if(boundQuote && x.endsWith(`/custom-requests/${REF}/agreement`)){
   const b=boundQuote;
   if(req.method()==="POST"){
    b.events.push("post");
    b.posts.push({key:req.headers()["idempotency-key"], payload:req.postDataJSON()});
    if(b.posts.length===1 && b.pendingPost) await b.pendingPost;
    if(b.outcome==="normal"){
     b.accepted=true;
     return send({state:"accepted",order_revision:5});
    }
    if(b.posts.length===1){
     if(b.outcome==="committed") b.accepted=true;
     if(b.outcome==="changed") b.version=3;
     return route.fulfill({status:b.outcome==="not-committed"?408:503,json:{error:{code:"unavailable"}}});
    }
    if(b.outcome==="changed") return route.fulfill({status:409,json:{error:{code:"revision_conflict"}}});
    b.accepted=true;
    return send({state:"accepted",order_revision:5});
   }
   assert.equal(req.method(),"GET");
   const previewCity=u.searchParams.get("pickup_preview");
   if(previewCity!==null){
    const requestedQuote=Number(u.searchParams.get("quote_revision"));
    assert.equal(requestedQuote,b.version,"must revalidate the selected city on the current quote");
    assert.equal(Number(u.searchParams.get("order_revision")),b.version+2);
    (b.previews??=[]).push({city:previewCity,quote:requestedQuote});
    if(previewCity!==secondAddress.locality.id) return send({state:"unavailable",locality_id:previewCity});
    return send({state:"review_required",order_revision:b.version+2,quote_revision:b.version,policy_version:b.version,
     seller_legal_name:"Fixture seller",terms_tj:"Қоидаи нақлиёти санҷишӣ",terms_ru:"Условия тестовой перевозки",
     locality_id:previewCity,locality_tj:secondAddress.locality.label_tj,locality_ru:secondAddress.locality.label_ru,
     pickup_point_name:"Fixture alternate warehouse",pickup_point_address:"Fixture alternate address",earliest_delivery_days:5,latest_delivery_days:11,
     delivery_deadline_at:UNTIL,currency:"TJS",exact_total_minor:3600,service_fee_minor:900,supplier_tjs_minor:2200,
     freight_tjs_minor:500,freight_deposit_minor:500,freight_mode:"entrusted_agency_funds",
     recipients:[{id:secondAddress.id,revision:1,name:secondAddress.recipient_name,masked_phone:"+992 **** 07",is_default:false}]});
   }
   b.events.push("read");
   if(b.pendingReconcile && b.events.filter(event=>event==="read").length===2) await b.pendingReconcile;
   if(b.outcome==="carrier-hold") return send({state:"unavailable"});
   if(b.outcome==="provider-error") return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
   if(b.outcome==="not-committed"&&b.events.filter(v=>v==="read").length===2){
    return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
   }
   if(b.accepted) return send({state:"accepted"});
   const currentCity=areas.find(city=>city.id===b.currentCity)??areas[0];
   return send({state:"available",order_revision:b.version+2,quote_revision:b.version,policy_version:b.version,
     seller_legal_name:"Fixture seller",terms_tj:`Шартҳои санҷишӣ ${b.version}`,terms_ru:`Проверочные условия ${b.version}`,
     delivery_locality_id:currentCity.id,locality_tj:currentCity.label_tj,locality_ru:currentCity.label_ru,
     pickup_point_name:b.currentCity?"Fixture new issued warehouse":"Fixture warehouse",
     pickup_point_address:"Fixture address",earliest_delivery_days:4,latest_delivery_days:10,delivery_deadline_at:UNTIL,
     supplier_unit_minor:1100,supplier_original_minor:2200,supplier_currency:"TJS",supplier_tjs_minor:2200,supplier_fx_micros:1000000,
     freight_mode:"carrier_direct",freight_original_minor:100,freight_currency:"TJS",freight_tjs_minor:100,freight_fx_micros:1000000,
     recipients:[{id:b.currentCity?"fixture-issued-recipient":address.id,revision:1,name:address.recipient_name,masked_phone:address.masked_phone,is_default:true}]});
  }
  if(ownerPublish && (x===ownerProductPath||x===ownerPublishPath)){
   const f=ownerPublish;
   if(x===ownerProductPath){
    assert.equal(req.method(),"GET");
    f.events.push("read"); f.reads++;
    if(f.reads===2&&f.mode==="unavailable-read") return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
    if(f.reads===2&&f.mode==="held-read"){
     await f.gate;
     return send({product:fixtureProduct(true,2,2)}).catch(()=>{}); // Late stale result must not render.
    }
    if(f.reads===2&&f.mode==="disagreement"){
     const partial=fixtureProduct(false,2);
     partial.skus[0].offers[0].status="PUBLISHED";
     return send({product:partial});
    }
    return send({product:fixtureProduct(f.published,f.revision,f.parentRevision,f.skuRevision)});
   }
   assert.equal(req.method(),"POST");
   const data=req.postDataJSON();
   assert.equal(data.dispatch_social,false);
   const key=req.headers()["idempotency-key"];
   assert.ok(key);
   const reviewed={expected_revision:f.revision,expected_product_revision:f.parentRevision,expected_sku_revision:f.skuRevision,dispatch_social:false};
   if(data.dry_run===true){
    assert.deepEqual(data,{...reviewed,dry_run:true});
    f.events.push("preflight");
    return send({evaluation:{offerId:ownerOfferId,skuId:ownerSkuId,channel:"laklak",eligible:true,blockers:[]}});
   }
   assert.deepEqual(data,reviewed,"the actual POST must carry the exact earlier review");
   f.events.push("post"); f.posts.push({key,data});
   if(f.posts.length===1){
    if(f.mode==="wrong-receipt") return send({receipt:{...publishedOfferReceipt,offer_id:"ofr_"+"X".repeat(22)}});
    if(["changed","changed-parent","changed-sku"].includes(f.mode)){
     if(f.mode==="changed") f.revision++;
     else if(f.mode==="changed-parent") f.parentRevision++;
     else f.skuRevision++;
     return route.fulfill({status:409,json:{error:{code:"revision_conflict"}}});
    }
    if(f.mode==="held-post"){
     await f.gate;
     return send({receipt:publishedOfferReceipt}).catch(()=>{}); // Late ACK from an expired leg.
    }
    if(["committed-loss","published-newer-parent","published-other-sku"].includes(f.mode)){
     f.published=true; f.revision++; f.parentRevision++;
     if(f.mode==="published-newer-parent") f.parentRevision++;
     if(f.mode==="published-other-sku") f.skuRevision++;
     return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
    }
    if(["held-read","unavailable-read","disagreement"].includes(f.mode)) return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
   }
   f.published=true; f.revision++; f.parentRevision++;
   return send({receipt:{...publishedOfferReceipt,offer_revision:f.revision,product_revision:f.parentRevision}});
  }
  if(ownerSourcing && x.startsWith("/api/v1/owner/queue/custom-requests")){
   const f=ownerSourcing;
   if(req.method()==="POST"){
    const ref=x.split("/").at(-2);
    assert.equal(x,`/api/v1/owner/queue/custom-requests/${ref}/prepare`);
    f.events.push("post");
    f.posts.push({ref,key:req.headers()["idempotency-key"]});
    if(f.posts.length===1 && f.mode==="timeout-before-ack"){
     f.prepared=true;
     await f.gate;
     return send({sourcing:"prepared"});
    }
    if(f.posts.length===1 && f.mode==="timeout-read") return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
    if(f.posts.length===1 && f.mode==="committed"){
     f.prepared=true;
     return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
    }
    if(f.posts.length===1 && f.mode==="invalid-success") return send({sourcing:"pending"});
    if(f.posts.length===1 && (f.mode==="unknown"||f.mode==="unavailable")) return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
    if(f.posts.length===1 && f.mode==="expired-owner") return route.fulfill({status:401,json:{error:{code:"unauthorized"}}});
    f.prepared=true;
    return send({sourcing:"prepared"});
   }
   assert.equal(x,"/api/v1/owner/queue/custom-requests");
   assert.equal(req.method(),"GET");
   f.events.push("get");
   if((f.mode==="timeout-read"&&f.events.length===3)||(f.mode==="timeout-initial"&&f.events.length===1)){
    await f.gate;
    return send({requests:[{public_ref:REF,text:"Old fixture response",quantity:2,created_at:DATE,status:"inquiry_submitted",sourcing:"prepared"}],has_more:false});
   }
   if(f.mode==="unknown"&&f.events.length===3) return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
   if(f.mode==="unknown"&&f.events.length===4) return send({requests:[{public_ref:OTH,text:"Second Custom fixture",quantity:1,created_at:DATE,status:"inquiry_submitted",sourcing:"pending"}],has_more:true});
   return send({requests:[
    {public_ref:REF,text:"First Custom fixture",quantity:2,created_at:DATE,status:"inquiry_submitted",sourcing:f.prepared?"prepared":f.mode==="unavailable"&&f.events.length===3?"not_available":"pending"},
    {public_ref:OTH,text:"Second Custom fixture",quantity:1,created_at:DATE,status:"inquiry_submitted",sourcing:"pending"},
   ],has_more:false});
  }
  if (x.endsWith("/customer/evidence") && req.method()==="POST") {
   assert.ok(referenceMode && !guest && u.searchParams.get("kind")==="custom_reference_photo");
   const key=req.headers()["idempotency-key"];
   assert.ok(key.startsWith(`ref_${u.searchParams.get("intent")}_`));
   assert.equal(req.headers()["x-shop-expected-customer"],fixtureCustomer);
   assert.equal(req.headers()["content-type"],"image/png");
   // Chromium can omit blob request bytes in the interception protocol.
   // Actual bytes go through the mounted Worker test; assert them here when exposed.
   if (req.postDataBuffer()) assert.deepEqual(req.postDataBuffer(),Buffer.from("synthetic-photo"));
   referenceUploads.push({key,intent:u.searchParams.get("intent")});
   return send({id:"ev_"+"a".repeat(22),kind:"custom_reference_photo",content_type:"image/png",byte_size:15,
     sha256:"a".repeat(64),created_at:DATE});
  }
  if(req.method()==="POST" && ownerReviewedWrite && x.endsWith("/"+parcel.id+"/delivery"))
    return ownerReviewedWrite(route,send);
  if(req.method()==="POST" && reviewedDeliveryWrite && x.endsWith("/orders/records/"+REF+"/handover/delivery"))
    return reviewedDeliveryWrite(route,send);
  assert.equal(req.method(),"GET","only the intercepted fixture submissions may POST");
  const unauthorized=()=>route.fulfill({status:401,json:{error:{code:"unauthorized"}}});
  if(x.endsWith("/auth/session")) {
   if(inquirySessionUnavailable) return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
   watchCheckoutAuth?.push("session");
   return send({...guest?{authenticated:false}:{authenticated:true,customer_id:fixtureCustomer,status:"active",
     acknowledgements_accepted:true,expires_at:UNTIL,checkout_draft_scope:fixtureCheckoutScope},
     ...(referenceMode?{custom_reference_photos:true}:{})});
  }
  if(x.endsWith("/owner/me")) return guest?unauthorized():send({display_name:"Fixture Operator",session_expires_at:UNTIL});
  if(x.endsWith("/owner/pauses"))return send({pauses:[]});
  if(x.endsWith("/owner/overview"))return send({generated_at:DATE,sections:[],queue:{items:[],total:0},pauses:[]});
  if(x.endsWith("/customer/settings"))return send({preferences:{source:"defaults",locale:ru?"ru":"tj",order_notifications_enabled:true,promotional_notifications_enabled:false},destination:channelReady?{status:"verified_destination",channel:"telegram",verified_at:DATE}:{status:"not_verified"}});
  if(x.endsWith("/customer/addresses/localities"))return directoryOffline
    ? route.fulfill({status:503,json:{error:{code:"unavailable"}}})
    : send({localities:areas.filter((area)=>!omitLocality||area.id!=="loc_fixture_b"),has_more:directoryTruncated});
  if(x.endsWith("/customer/addresses"))return send({default_locality:address.locality,default_locality_unavailable:false,
    addresses:[address,{...secondAddress,locality:{...secondAddress.locality,available:!inactiveRecipient}}],has_more:false});
  if(x.endsWith("/customer/return-cases"))throw Error("Wrong boundary");
  if(x.endsWith("/owner/return-cases"))return send({items:[{case_ref:returnCase.case_ref,order_ref:REF,quantity:1,reason_code:"other_lawful_remedy",route:"pre_receipt_remedy_review",custody_state:"in_transit",status:"unknown_reconciling",evidence_status:"unavailable_support_fallback",support_assisted:1,contract_kind:"custom_agency",title_ru:order.title_ru,title_tj:order.title_tj,line_no:1,verified_refunded_minor:null,finance_link:0}],next_offset:null});
  if(x.endsWith("/owner/logistics/batches"))return send({items:[batch],next_offset:null});
  if(x.endsWith("/"+batch.id)) return send({batch,tracking_code:null,accepted_at:DATE,dispatched_at:DATE,arrived_at:DATE,released_at:null,cost:null,has_carrier_evidence:true,parcels:[parcel],next_offset:null});
  if(ownerReviewedRead && x.endsWith("/"+parcel.id))return send(ownerReviewedRead);
  if(x.endsWith("/"+parcel.id)) return send({parcel:{code:parcel.code,tracking_code:null,arrived_at:DATE,quantity:2,has_evidence:true},release:{state:"handed_over",warehouse_name:"Fixture warehouse",mode:"self_pickup",handed_over_at:DATE,has_evidence:true,seller_freight_paid:true},delivery:null,receipt:null});
  if(x.endsWith("/owner/finance/settings")) {
   const settings={version:3,budget_tjs_minor:100000,protected_reserve_tjs_minor:80000,min_margin_bps:2000,target_margin_bps:3000,effective_at:DATE};
   return send({settings,...u.searchParams.get("include")==="capacity"&&financeShortage!==undefined
    ?{liquidity_shortage:financeShortage}:{} });
  }
  if(x.endsWith("/owner/finance/shop-ledger")) {
   const expense={id:"fixture-expense",category:"operating_expense",entry_kind:"original",accounting_effect:"decrease",effective_at:DATE,cash_movement:0,proof_available:1,amount_minor:-1200};
   const cash={id:"fixture-cash",category:"cash",entry_kind:"original",accounting_effect:"increase",effective_at:DATE,cash_movement:1,proof_available:1,amount_minor:3000};
   return send({currency:"TJS",from:DATE,to:UNTIL,next_offset:null,items:u.searchParams.get("filter")==="expense"?[expense]:[cash,expense]});
  }
  if(x.endsWith("/owner/marketplace/laklak/summary"))return send({currency:"TJS",sale_count:1,return_count:0,settlement_count:1,gross_sales_minor:10000,returns_minor:0,known_fees_minor:100,settlements_minor:9000,receivable_minor:1000,has_unknown_fee:false,latest_financial_fact_at:DATE,latest_stock:null});
  if(x.endsWith("/orders/records"))return send({orders:u.searchParams.get("tab")==="history"?[{...order,ref:OTH,status:"completed",logistics:"received",case_open:false}]:[order],has_more:false});
  if(x.endsWith("/orders/records/"+REF)&&remedyOrderReadFailures>0){
   remedyOrderReadFailures--;
   return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
  }
  if(x.endsWith("/orders/records/"+REF))return send({...order,ref:mismatchedRemedyRef?OTH:REF,...(receivedForRemedy?{status:"completed",logistics:"received"}:{}),
    parcels:[{tracking_code:"TRACK-FIXTURE",accepted_at:DATE,dispatched_at:DATE,arrived_at:DATE,eta_at:null}],has_more_parcels:false,
    ...(paymentStateForRead ? {payment:paymentStateForRead} : {}),
    payment_result:paid&&!paymentStateForRead?{amount_tjs_minor:AMOUNT,method:"Fixture method",received_at:DATE}:null,
    ...trackingForRead});
  if(handoverForRead && x.endsWith("/orders/records/"+REF+"/handover")) return send(handoverForRead);
  if(x.endsWith("/returns")) {
   const tab=u.searchParams.get("tab");
   if(boundQuote?.outcome==="provider-error") return send({cases:tab==="history"?[{
    ...returnCase,case_ref:"cs_separate_refund",order_ref:OTH,status:"refunded",verified_refund_tjs_minor:1100,
   }]:[],has_more:false});
   return send({cases:tab==="active"&&u.searchParams.get("order_ref")!==OTH?[returnCase]:[],has_more:false});
  }
  if(x.endsWith("/checkout")) {
   const ref=x.split("/").at(-2);
   watchCheckoutAuth?.push(`checkout:${ref}`);
   if(checkoutAccess===401) return unauthorized();
   if(checkoutAccess===404) return route.fulfill({status:404,json:{error:{code:"not_found"}}});
   if(boundQuote&&ref===REF)return send({public_ref:ref,item_label:"Fixture quote",quantity:2,...boundQuote.accepted?{status:"accepted"}:{
    status:"review",quote_revision:boundQuote.version,exact_total_minor:boundQuote.version===2?AMOUNT:3900,
    deadline:boundQuote.deadline??UNTIL,currency:"TJS",agreement_configured:true,
   }});
   return send({public_ref:ref,item_label:"Fixture quote",quantity:2,...ref===OLD?{status:"expired"}:{status:"review",quote_revision:2,exact_total_minor:AMOUNT,deadline:shortQuote?new Date(Date.parse(DATE)+45*60_000).toISOString():UNTIL,currency:"TJS"}});
  }
  if(x.endsWith("/payment-history")){
   const kind=u.searchParams.get("filter"); const refund={id:"fixture-refund",kind:"refund",status:"verified_refund",amount_minor:1100,order_ref:REF,currency:"TJS",occurred_at:DATE};
   const payment={id:"fixture-payment",kind:"payment",status:"exact",amount_minor:AMOUNT,order_ref:REF,currency:"TJS",occurred_at:DATE};
   return send({items:kind==="refunds"?[refund]:kind==="payments"?[payment]:[payment,refund],scope:"verified_shop_only",next:null});
  }
  return route.fulfill({status:404,json:{error:{code:"not_found"}}});
 });
 const get=id=>page.getByTestId(id);
 const byText=(tj,rus,role="button")=>page.getByRole(role,{name:ru?rus:tj,exact:true});
 const goto = async (p, admin=false) => {
  const r=await page.goto(BASE+(ru&&!admin?"/ru":"")+p); assert.equal(r.status(),200);
  if(admin&&ru){
   const current=page.getByRole("button",{name:"TJ",exact:true}).filter({visible:true});
   if(await current.count()) await current.first().click();
  }
 };
 const verify = async (id, cb) => {
  if (CASE && !id.startsWith(CASE)) return;
  try { await cb(); all.push([browser.browserType().name(),size,ru?"ru":"tj",id,"PASS"]); }
  catch(e) { all.push([browser.browserType().name(),size,ru?"ru":"tj",id,"FAIL",e.message.slice(0,500)]);}
 };
 const overflow=async()=>assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth>globalThis.innerWidth),false);
 await verify("Admin navy / open and close",async()=>{
  await goto("/admin",true); await get("admin-overview").waitFor();
  assert.equal(await get("admin").evaluate(el=>globalThis.getComputedStyle(el).backgroundColor),"rgb(11, 20, 36)");
  if(size<1024){
   const dock=get("admin-mobile-nav"); await dock.waitFor();
   const more=dock.locator("button"); await more.click();
   const dialog=page.getByRole("dialog"); await dialog.waitFor();
   assert.deepEqual(await dialog.getByRole("link").evaluateAll(links=>links.map(link=>link.getAttribute("href"))),
    ["/admin/carriers","/admin/returns","/admin/demand","/admin/marketing"]);
   await dialog.locator("button").click(); assert.equal(await dialog.isVisible(),false);
   await more.click(); await dialog.getByRole("link",{name:"Етказиш",exact:true}).click();
   await page.waitForURL("**/admin/carriers");
   assert.equal(await dialog.isVisible(),false);
   const header=get("shop-admin-top");
   await header.getByRole("link",{name:"Хабарлар",exact:true}).waitFor();
   await header.getByRole("link",{name:"Созламалар",exact:true}).click();
   await page.waitForURL("**/admin/settings");
   assert.equal(await dialog.isVisible(),false);
  } else { await get("admin-section-nav").waitFor(); assert.equal(await get("admin-mobile-nav").isVisible(),false); }
  await overflow();
 });
 for(const mode of ["normal","wrong-receipt","committed-loss","changed","changed-parent","changed-sku","published-newer-parent","published-other-sku","unavailable-read","disagreement","held-post","held-read"]) await verify(`A02.2 / LakLak website publication ${mode}`,async()=>{
  const gate=Promise.withResolvers();
  const f={mode,published:false,revision:1,parentRevision:1,skuRevision:1,events:[],reads:0,posts:[],gate:gate.promise};
  ownerPublish=f;
  const card=get("offer-editor-laklak"), tab=page.getByRole("button",{name:"LakLak",exact:true});
  const preflight=card.getByRole("button",{name:"Нашрга тайёрлигини текшириш",exact:true});
  const publish=card.getByRole("button",{name:"Дўконда нашр қилиш",exact:true});
  const retry=card.getByRole("button",{name:"Нашр қилишни қайта синаш",exact:true});
  const recheck=card.getByRole("button",{name:"Нашр ҳолатини текшириш",exact:true});
  const success=card.getByText("LakLak таклифининг нашр ҳолати сақланди.",{exact:true});
  const waitEvents=async count=>{
   for(let i=0;i<50&&f.events.length<count;i++) await new Promise(resolve=>globalThis.setTimeout(resolve,20));
   assert.ok(f.events.length>=count,JSON.stringify(f.events));
  };
  try {
   await goto("/admin/products?record="+ownerProductId,true);
   await tab.click(); await card.waitFor();
   assert.equal(await publish.isDisabled(),true);
   await preflight.click();
   await card.getByText("Сақланган версия нашр текширувидан ўтди.",{exact:true}).waitFor();
   await publish.click();
   await waitEvents(3);
   assert.deepEqual(f.events.slice(0,3),["read","preflight","post"]);
   if(mode==="held-post"||mode==="held-read"){
    if(mode==="held-read") await waitEvents(4);
    const pending=card.getByRole("button",{name:"Нашр ҳолати текшириляпти…",exact:true});
    await pending.waitFor(); assert.equal(await pending.getAttribute("aria-busy"),"true");
    const other=page.getByRole("button",{name:"Хитой",exact:true});
    await other.click(); await tab.click();
    await page.clock.fastForward(mode==="held-post"?17_000:13_000);
   }
   if(mode==="normal"||mode==="committed-loss"){
    await waitEvents(4);
    if(!(await card.isVisible())) await tab.click();
    await success.waitFor();
    assert.equal(f.published,true); assert.equal(f.posts.length,1);
    await card.getByText("Нашр қилинган",{exact:true}).waitFor();
   } else if(mode==="published-newer-parent"||mode==="published-other-sku"){
    await card.getByText("Маълумот бошқа жойдан ўзгарган. Янгилаб, қайта урининг.",{exact:true}).waitFor();
    assert.equal(await success.count(),0,"a different published revision is not confirmation of the attempted review");
    assert.equal(await retry.count(),0);
    assert.deepEqual(f.events,["read","preflight","post","read"]);
    assert.equal(f.posts.length,1);
   } else if(["changed","changed-parent","changed-sku"].includes(mode)){
    await card.getByText("Маълумот бошқа жойдан ўзгарган. Янгилаб, қайта урининг.",{exact:true}).waitFor();
    assert.equal(await publish.isDisabled(),true);
    assert.equal(await retry.count(),0);
    assert.equal(await success.count(),0);
    assert.equal(f.posts.length,1);
    await preflight.click();
    await card.getByText("Сақланган версия нашр текширувидан ўтди.",{exact:true}).waitFor();
    assert.deepEqual(f.events,["read","preflight","post","read","preflight"]);
   } else {
    if(["unavailable-read","held-read","disagreement"].includes(mode)){
     await recheck.waitFor();
     assert.equal(await success.count(),0);
     assert.equal(f.posts.length,1);
     gate.resolve();
     await recheck.click();
     await retry.waitFor();
     assert.equal(f.posts.length,1,"read-only recheck must not issue another publication");
    } else {
     await retry.waitFor();
     gate.resolve();
    }
    assert.equal(await success.count(),0,"invalid, timed out or lost acknowledgement is not success");
    assert.equal(f.posts.length,1);
    assert.equal(f.published,false);
    await retry.click(); await waitEvents(["unavailable-read","held-read","disagreement"].includes(mode)?7:6);
    assert.deepEqual(f.posts[1],f.posts[0],"explicit retry must reuse the same key and body");
    if(!(await card.isVisible())) await tab.click();
    await success.waitFor();
    assert.equal(f.posts.length,2);
    assert.equal(f.published,true);
   }
  } finally {
   gate.resolve();
   ownerPublish=null;
  }
 });
 for(const mode of ["normal","committed","invalid-success","unknown","unavailable","expired-owner"]) await verify(`A03.1 / Custom prepare ${mode}`,async()=>{
  const f={mode,prepared:false,events:[],posts:[]};
  ownerSourcing=f;
  try {
   await goto("/admin/queue",true);
   await page.getByRole("button",{name:"Сўровлар",exact:true}).click();
   const queue=get("owner-custom-requests");
   const first=queue.getByRole("listitem").filter({hasText:REF});
   const second=queue.getByRole("listitem").filter({hasText:OTH});
   const original="Қидирув вазифасини тайёрлаш";
   const confirmed="Вазифа тайёр. Қидирув ҳали бошланмаган.";
   await queue.getByRole("heading",{name:"Товар қидириш сўровлари",exact:true}).waitFor();
   const retry="Қайта уриниш";
   const recheck="Ҳолатни текшириш";
   await first.getByRole("button",{name:original}).click();
   if(mode==="expired-owner"){
    await page.getByRole("heading",{name:"Кириш",exact:true}).waitFor();
    assert.equal(await queue.count(),0,"expired owner must not see a prior authenticated queue");
    assert.deepEqual(f.events,["get","post"]);
    return;
   }
   if(mode==="unavailable"){
    await first.getByText("Вазифани тайёрлаш ҳозир мумкин эмас.",{exact:true}).waitFor();
    assert.equal(await first.getByText(confirmed).count(),0);
    assert.deepEqual(f.events,["get","post","get"]);
   } else if(mode==="normal"||mode==="committed"){
    await first.getByText(confirmed).waitFor();
    assert.deepEqual(f.events,mode==="normal"?["get","post"]:["get","post","get"]);
   } else {
    if(mode==="unknown"){
     await first.getByRole("button",{name:recheck}).click();
     await first.getByRole("button",{name:recheck}).waitFor();
     await first.getByRole("button",{name:recheck}).click();
     assert.equal(f.posts.length,1,"failed or missing exact queue read cannot write again");
    }
    const explicit=first.getByRole("button",{name:retry});
    await explicit.waitFor({timeout:4500});
    assert.equal(await first.getByText(confirmed).count(),0,"uncertain response must not pretend success");
    assert.equal(f.posts.length,1);
    await explicit.click();
    await first.getByText(confirmed).waitFor();
    assert.deepEqual(f.events,mode==="unknown"?["get","post","get","get","get","post"]:["get","post","get","post"]);
    assert.equal(f.posts[1].key,f.posts[0].key,"explicit retry must reuse the original operation key");
   }
   assert.equal(await first.getByRole("button").count(),0);
   assert.equal(await second.getByText(confirmed).count(),0,"do not alter a different pending request");
   await second.getByRole("button",{name:original}).waitFor();
   assert.ok(f.posts.every(post=>post.ref===REF&&typeof post.key==="string"&&post.key.length>0));
   if(mode==="committed"){
    await page.reload();
    await page.getByRole("button",{name:"Сўровлар",exact:true}).click();
    await first.getByText(confirmed,{exact:true}).waitFor();
    assert.deepEqual(f.events,["get","post","get","get"],"reopening must read the durable state without another write");
   }
  } finally {ownerSourcing=null;}
 });
 for(const mode of ["timeout-before-ack","timeout-read","timeout-initial"]) await verify(`A03.1 / Custom prepare ${mode}`,async()=>{
  const g=Promise.withResolvers(), f={mode,prepared:false,events:[],posts:[],gate:g.promise};
  ownerSourcing=f;
  try {
   await goto("/admin/queue",true);
   const readRequest=()=>page.waitForRequest(r=>r.method()==="GET"&&new URL(r.url()).pathname==="/api/v1/owner/queue/custom-requests");
   const initial=readRequest();
   await page.getByRole("button",{name:"Сўровлар",exact:true}).click();
   await initial;
   const queue=get("owner-custom-requests");
   const title="Товар қидириш сўровлари";
   const original="Қидирув вазифасини тайёрлаш";
   const first=queue.getByRole("listitem").filter({hasText:REF});
   const second=queue.getByRole("listitem").filter({hasText:OTH});
   if(mode==="timeout-initial"){
    await page.clock.fastForward(13_000);
    const retry=page.getByRole("button",{name:"Қайта уриниш",exact:true});
    await retry.waitFor({timeout:3000});
    await retry.click();
    await queue.getByRole("heading",{name:title,exact:true}).waitFor();
    g.resolve();
    await first.getByRole("button",{name:original,exact:true}).waitFor();
    assert.deepEqual(f.events,["get","get"]);
    assert.deepEqual(f.posts,[]);
    return;
   }
   await queue.getByRole("heading",{name:title,exact:true}).waitFor();
   const post=page.waitForRequest(r=>r.method()==="POST"&&r.url().endsWith("/prepare"));
   const read=mode==="timeout-read"?readRequest():null;
   await first.getByRole("button",{name:original,exact:true}).click();
   await post;
   if(read) await read;
   assert.equal(await first.getByRole("button",{name:original,exact:true}).getAttribute("aria-busy"),"true");
   assert.equal(await second.getByRole("button",{name:original,exact:true}).isDisabled(),true);
   await page.clock.fastForward(mode==="timeout-before-ack"?17_000:13_000);
   const confirmed=first.getByText("Вазифа тайёр. Қидирув ҳали бошланмаган.",{exact:true});
   if(mode==="timeout-before-ack") {
    await confirmed.waitFor({timeout:3000});
    g.resolve();
    assert.deepEqual(f.events,["get","post","get"]);
    assert.equal(f.posts.length,1);
   } else {
    const recheck=first.getByRole("button",{name:"Ҳолатни текшириш",exact:true});
    await recheck.waitFor({timeout:3000});
    assert.equal(await second.getByRole("button",{name:original,exact:true}).isEnabled(),true);
    assert.deepEqual(f.events,["get","post","get"]);
    assert.equal(f.posts.length,1);
    g.resolve(); // This old read would have claimed prepared; it is no longer authoritative.
    await recheck.click();
    const retry=first.getByRole("button",{name:"Қайта уриниш",exact:true});
    await retry.waitFor();
    assert.equal(await confirmed.count(),0);
    assert.equal(f.posts.length,1);
    await retry.click();
    await confirmed.waitFor();
    assert.deepEqual(f.events,["get","post","get","get","post"]);
    assert.equal(f.posts[1].key,f.posts[0].key);
   }
   assert.equal(await second.getByRole("button",{name:original,exact:true}).isEnabled(),true);
  } finally {g.resolve();ownerSourcing=null;}
 });
 await verify("A04.3",async()=>{
  await goto("/admin/batches",true);
  await page.getByRole("button",{name:/BATCH-FIXTURE/}).click();
  await page.getByRole("button",{name:/PARCEL-FIXTURE/}).click();
  await page.getByText("Fixture warehouse",{exact:true}).waitFor(); await overflow();
  await capture("handover");
 });
 await verify("A05.1",async()=>{
  await goto("/admin/returns",true);
  await page.getByRole("button",{name:/cs_fixture_R48/}).click();
  await page.getByRole("heading",{name:/cs_fixture_R48/}).waitFor();
  assert.equal(await page.getByRole("link",{name:/выплатах|далелҳои молиявӣ/}).count(),0); await overflow();
 });
 await verify("A06.4",async()=>{
  await goto("/admin/finance",true);
  await page.getByRole("button",{name:"Ҳисоб дафтарини очиш",exact:true}).click();
  const ledger=get("shop-ledger-evidence");
  const cash=ledger.getByText("Ҳақиқий пул ҳаракати",{exact:true});
  await cash.waitFor();
  const request=page.waitForRequest(r=>{
   const url=new URL(r.url());
   return url.pathname==="/api/v1/owner/finance/shop-ledger"&&url.searchParams.get("filter")==="expense";
  });
  const expense=ledger.getByRole("button",{name:"Харажат",exact:true});
  await expense.click();
  assert.equal((await request).method(),"GET");
  assert.equal(await expense.getAttribute("aria-pressed"),"true");
  await cash.waitFor({state:"hidden"});
  await ledger.getByText("Иш харажати",{exact:true}).waitFor();
  await ledger.getByText("-12.00 TJS",{exact:true}).waitFor();
  assert.equal(await get("finance-evidence-summary").count(),0,"Shop ledger is separate from LakLak");
  await overflow();
 });
 for(const mode of ["shortage","covered","unknown","legacy"]) await verify(`A06.5 / Liquidity ${mode}`,async()=>{
  financeShortage=mode==="shortage"?true:mode==="covered"?false:mode==="unknown"?null:undefined;
  try {
   const reading=page.waitForRequest(r=>new URL(r.url()).pathname==="/api/v1/owner/finance/settings");
   if(mode==="shortage") {
    await goto("/admin/finance",true);
    await get("finance-overview").getByRole("link",{name:"Молия созламалари",exact:true}).click();
    await page.waitForURL("**/admin/finance-settings");
   } else await goto("/admin/finance-settings",true);
   const request=await reading;
   assert.equal(request.method(),"GET");
   const panel=get("finance-settings-panel");
   await panel.getByText("Сақланган бюджет",{exact:true}).waitFor();
   const shortage=panel.getByRole("alert").getByText("Ҳисоб дафтаридаги тасдиқланган маблағ ҳимояланган захира ва мавжуд мажбуриятларга етмайди. Шу маблағга боғлиқ янги мажбуриятлар тўхтатилган.",{exact:true});
   const unknown=panel.getByText("Захира учун маблағ етарлилиги ҳозирча тасдиқланмаган.",{exact:true});
   assert.equal(await shortage.isVisible(),mode==="shortage","only known ledger shortage raises the scoped owner alert");
   assert.equal(await unknown.isVisible(),mode==="unknown"||mode==="legacy","missing evidence must not look like covered capacity");
   assert.equal(new URL(request.url()).searchParams.get("include"),"capacity");
   assert.equal(await panel.locator("form").count(),0);
   await overflow();
   if(mode==="shortage") await capture("finance-shortage");
  } finally {financeShortage=undefined;}
 });
 await verify("C05.1-ok",async()=>{
  await goto("/order"); await get("order-open-custom-cta").click();
  await get("custom-draft-query").fill("Preserved fixture draft");
  await get("custom-draft-submit").click();
  // Accepted before any channel; the one step on is the Shop's bot.
  await page.locator('[data-c052-action="open-requests"]').waitFor();
  assert.equal(postKeys.length,1);
  assert.equal(await get("telegram-link").getAttribute("href"),`https://t.me/hsk_shop_fixture_bot?start=pair_${"0".repeat(36)}`);
 });
 await verify("C05.1-review / approved Order CTA is still a no-payment inquiry",async()=>{
  await goto("/order"); await get("order-open-custom-cta").click();
  await byText("Фармоиш аз Чин","Заказ из Китая","heading").waitFor({timeout:3000});
  const submit=byText("Фармоиш додан","Заказать"); await submit.waitFor({timeout:3000});
  await get("custom-draft-query").fill("   "); assert.equal(await submit.isDisabled(),true);
  await get("custom-draft-query").fill("One synthetic workbook");
  await page.getByText(ru?"Сейчас оплата не нужна. Это запрос на проверку цены и возможности покупки."
    :"Ҳоло пардохт лозим нест. Ин дархост барои санҷиши нарх ва имкони харид аст.",{exact:true}).waitFor();
  assert.deepEqual(await get("custom-request-form").locator("textarea[name],input[name]").evaluateAll(els=>els.map(el=>el.name)),["query","sourceUrl","notes"]);
  await get("custom-draft-back").click(); await overflow();
 });
 await verify("C05.1-review / mismatched receipt preserves the one deliberate retry",async()=>{
  const initialChannel=channelReady, before=postKeys.length, text="One synthetic workbook", notes="Blue cover";
  channelReady=true; inquiryReceipt="mismatched";
  const input=get("custom-draft-query"), submit=get("custom-draft-submit");
  const warning=page.getByRole("alert").filter({hasText:/Отправка не подтверждена|Фиристодан тасдиқ нашуд/});
  try {
   await goto("/order"); await get("order-open-custom-cta").click();
   await input.fill(text); await get("custom-draft-notes").fill(notes); await submit.click();
   await warning.waitFor({timeout:3000});
   assert.equal(await page.locator('[data-c052-inquiry-submitted]').count(),0);
   assert.equal(await input.inputValue(),text); assert.equal(await input.isDisabled(),true);
   assert.equal(await get("custom-draft-notes").isDisabled(),true);
   assert.equal(postKeys.length,before+1);

   await page.reload(); await get("custom-request-draft-screen").waitFor({timeout:3000}); await warning.waitFor();
   assert.equal(await input.inputValue(),text); assert.equal(await input.isDisabled(),true);
   assert.equal(await get("custom-draft-notes").inputValue(),notes);
   assert.equal(postKeys.length,before+1,"refresh must not submit automatically");
   inquiryReceipt="matching"; await submit.click();
   await page.locator('[data-c052-action="open-requests"]').waitFor();
   assert.equal(postKeys.length,before+2);
   assert.equal(postKeys[before],postKeys[before+1]);
   assert.deepEqual(postDrafts[before],postDrafts[before+1]);
   assert.deepEqual(Object.keys(postDrafts[before]).sort(),["intent_key","request_preferences","request_quantity","request_text"]);
   assert.equal(await page.locator('[data-c052-inquiry-submitted]').getAttribute("data-c052-inquiry-submitted"),REF);
  } finally {channelReady=initialChannel; inquiryReceipt="matching";}
 });
 await verify("C05.1-review / guest draft returns to one deliberate submission",async()=>{
  const initialChannel=channelReady, before=postKeys.length, text="Synthetic guest workbook", notes="Paper cover";
  guest=true; channelReady=true;
  try {
   await goto("/order"); await get("order-open-custom-cta").click();
   await get("custom-draft-query").fill(text); await get("custom-draft-notes").fill(notes);
   await byText("Ворид шудан","Войти").click(); await page.waitForURL(/\/auth(?:[/?]|$)/);
   assert.equal(postKeys.length,before,"the guest can save a draft but not submit it");
   guest=false; // Synthetic authenticated browser state; no issuer is contacted.
   await goto("/order");
   await byText("Фармоиш додан","Заказать").waitFor();
   await page.waitForFunction(()=>globalThis.document.querySelector('[data-testid="custom-draft-submit"]')?.disabled===false);
   assert.equal(await get("custom-draft-query").inputValue(),text);
   assert.equal(await get("custom-draft-notes").inputValue(),notes);
   assert.equal(postKeys.length,before,"return alone must not submit");
   await get("custom-draft-submit").click();
   await page.locator('[data-c052-action="open-requests"]').waitFor();
   assert.equal(postKeys.length,before+1);
   assert.equal(postDrafts[before]?.request_quantity,1);
   assert.equal(await page.locator('[data-c052-inquiry-submitted]').getAttribute("data-c052-inquiry-submitted"),REF);
  } finally {guest=false; channelReady=initialChannel;}
 });
 await verify("C05.1 reference photo / guest stays private, missing file restored, one exact retry",async()=>{
  const initialChannel=channelReady, before=postKeys.length, text="Reference photo fixture";
  referenceMode=true; referenceUploads=[]; guest=true; channelReady=true;
  const photo={name:"local-private-name.png",mimeType:"image/png",buffer:Buffer.from("synthetic-photo")};
  try {
   await goto("/order"); await get("order-open-custom-cta").click();
   await get("custom-draft-query").fill(text);
   await get("custom-draft-photo").setInputFiles(photo);
   assert.equal(await get("custom-draft-photo-slot").count(),1);
   assert.equal(referenceUploads.length,0);
   assert.equal(postKeys.length,before);
   assert.ok(!(await page.evaluate(()=>globalThis.sessionStorage.getItem("hsk_shop_custom_draft_v1"))).includes(photo.name));
   await byText("Ворид шудан","Войти").click(); await page.waitForURL(/\/auth(?:[/?]|$)/);
   guest=false;
   await goto("/order");
   await get("custom-draft-photo-slot").waitFor();
   assert.equal(await get("custom-draft-query").inputValue(),text);
   assert.equal(await get("custom-draft-submit").isDisabled(),true);
   assert.equal(referenceUploads.length,0,"auth callback does not upload");
   assert.equal(postKeys.length,before);
   await get("custom-draft-photo-slot").locator("input[type=file]").setInputFiles(photo);
   inquiryReceipt="mismatched";
   await get("custom-draft-submit").click();
   await page.getByRole("alert").filter({hasText:/Отправка не подтверждена|Фиристодан тасдиқ нашуд/}).waitFor();
   assert.equal(referenceUploads.length,1);
   assert.equal(postKeys.length,before+1);
   assert.equal(referenceUploads[0].intent,postKeys[before]);
   assert.deepEqual(postDrafts[before].request_media_refs,["ev_"+"a".repeat(22)]);
   await page.reload(); await get("custom-request-draft-screen").waitFor();
   assert.equal(referenceUploads.length,1,"reload does not upload");
   assert.equal(postKeys.length,before+1,"reload does not submit");
   inquiryReceipt="matching";
   await get("custom-draft-submit").click();
   await page.locator('[data-c052-action="open-requests"]').waitFor();
   assert.equal(referenceUploads.length,1,"same private receipt reused");
   assert.equal(postKeys.length,before+2);
   assert.equal(postKeys[before],postKeys[before+1]);
   assert.deepEqual(postDrafts[before],postDrafts[before+1]);
  } finally {referenceMode=false;guest=false;channelReady=initialChannel;inquiryReceipt="matching";}
 });
 for(const mode of ["signed-in author","verified guest handoff","unavailable session","unclaimed without handoff","abandoned handoff"]) await verify(`C05.1 ownership / ${mode}`,async()=>{
  const startOwner=fixtureCustomer, startGuest=guest, postedBefore=postKeys.length;
  const creator="fixture-draft-owner-a", other="fixture-draft-owner-b";
  const text="Private fixture workbook", notes="Private fixture blue cover", source="https://example.invalid/workbook";
  const product=get("custom-draft-query"), preferences=get("custom-draft-notes"), link=get("custom-draft-url");
  const published=()=>page.waitForResponse(r=>new URL(r.url()).pathname==="/api/v1/auth/session");
  const open=async()=>{
   if(!(await get("custom-request-draft-screen").isVisible())) await get("order-open-custom-cta").click();
   await product.waitFor();
  };
  const expectBlank=async()=>{
   assert.equal(await product.inputValue(),"","a different or unverified owner must not see the inquiry");
   assert.equal(await preferences.inputValue(),"");
   assert.equal(await link.inputValue(),"");
  };
  const expectOwned=async()=>{
   await page.waitForFunction(text=>globalThis.document.querySelector('[data-testid="custom-draft-query"]')?.value===text,text);
   assert.equal(await preferences.inputValue(),notes);
   assert.equal(await link.inputValue(),source);
  };
  try {
   fixtureCustomer=creator; guest=mode==="verified guest handoff"||mode==="unclaimed without handoff"||mode==="abandoned handoff";
   let session=published(); await goto("/order?auth=complete"); await open(); await session;
   await byText(guest?"Ворид шудан":"Фармоиш додан",guest?"Войти":"Заказать").waitFor();
   await product.fill(text); await preferences.fill(notes); await link.fill(source);
   if(guest){
    session=published(); await page.reload(); await session; await open();
    await byText("Ворид шудан","Войти").waitFor(); await expectOwned();
    if(mode==="unclaimed without handoff") {
     fixtureCustomer=other; guest=false;
     session=published(); await page.reload(); await session; await open(); await expectBlank();
     assert.equal(postKeys.length,postedBefore,"ordinary account entry cannot claim a guest draft");
     return;
    }
    await byText("Ворид шудан","Войти").click(); await page.waitForURL(/\/auth(?:[/?]|$)/);
    if(mode==="abandoned handoff") {
     session=published(); await goto("/order?auth=complete"); await session; await open();
     await byText("Ворид шудан","Войти").waitFor(); await expectOwned();
     fixtureCustomer=other; guest=false;
     session=published(); await page.evaluate(()=>globalThis.dispatchEvent(new globalThis.Event("online"))); await session;
     await page.waitForFunction(()=>globalThis.document.querySelector('[data-testid="custom-draft-query"]')?.value==="");
     await expectBlank();
     assert.equal(postKeys.length,postedBefore,"a return confirmed signed out must not remain claimable");
     return;
    }
    guest=false;
    session=published(); await goto("/order?auth=complete"); await session; await open();
    await byText("Фармоиш додан","Заказать").waitFor();
    await expectOwned();
   }
   session=published(); await page.reload(); await session; await open(); await expectOwned();

   if(mode==="unavailable session") {
    inquirySessionUnavailable=true;
    session=published(); await page.reload(); assert.equal((await session).status(),503); await open();
    await page.getByText(ru?"Не удалось проверить аккаунт. Черновик сохранён.":"Ҳисоб санҷида нашуд. Пешнавис нигоҳ дошта шуд.",{exact:true}).waitFor();
    await expectBlank();
    assert.equal(await product.isDisabled(),true,"an unverified owner cannot edit a hidden draft");
    assert.equal(await preferences.isDisabled(),true);
    inquirySessionUnavailable=false;
    session=published(); await byText("Аз нав кӯшиш кардан","Повторить").click(); await session; await expectOwned();
   }
   fixtureCustomer=other;
   session=published(); await page.reload(); await session; await open(); await expectBlank();
   assert.equal(await get("custom-draft-submit").isDisabled(),true);
   await get("custom-draft-back").click();
   await byText("Профил","Профиль").click(); await page.waitForURL(/\/profile$/);
   await page.goBack(); await page.waitForURL(/\/order(?:[?]|$)/); await open(); await expectBlank();
   assert.equal(postKeys.length,postedBefore,"ownership and navigation never send a request");
  } finally {
   fixtureCustomer=startOwner; guest=startGuest; inquirySessionUnavailable=false;
   await page.evaluate(()=>{
    globalThis.sessionStorage.removeItem("hsk_shop_custom_draft_v1"); globalThis.sessionStorage.removeItem("hsk_shop_custom_resume_v1");
   });
  }
 });
 for(const mode of ["quick account return","unchanged account return","submit preflight","change at commit"]) await verify(`C05.1 session fence / ${mode}`,async()=>{
  const startOwner=fixtureCustomer, startGuest=guest,startChannel=channelReady, before=postKeys.length;
  const author="fixture-fenced-author", replacement="fixture-fenced-replacement", text="Private fixture writing supplies";
  const product=get("custom-draft-query"), notes=get("custom-draft-notes"), submit=get("custom-draft-submit");
  const sessions=[];
  const watch=r=>{ if(new URL(r.url()).pathname==="/api/v1/auth/session") sessions.push(fixtureCustomer); };
  const sessionRead=()=>page.waitForResponse(r=>new URL(r.url()).pathname==="/api/v1/auth/session");
  try {
   fixtureCustomer=author; guest=false; channelReady=true; page.on("request",watch);
   const initial=sessionRead(); await goto("/order?auth=complete"); await get("order-open-custom-cta").click(); await initial;
   await byText("Фармоиш додан","Заказать").waitFor();
   await product.fill(text); await notes.fill("Private fixture preference");
   await page.waitForFunction(()=>globalThis.document.querySelector('[data-testid="custom-draft-submit"]')?.disabled===false);
   const priorReads=sessions.length;
   if(mode==="submit preflight") {
    fixtureCustomer=replacement;
    await submit.click();
   } else if(mode==="change at commit") {
    inquirySwitchAtCommit=replacement;
    const priorMismatches=inquiryOwnerMismatch;
    const response=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/api/v1/customer/orders/custom-requests");
    await submit.click(); assert.equal((await response).status(),409);
    assert.equal(inquiryOwnerMismatch,priorMismatches+1);
   } else {
    if(mode==="quick account return") fixtureCustomer=replacement;
    await page.evaluate(()=>{
     let lifecycle="hidden";
     Object.defineProperty(globalThis.document,"visibilityState",{get:()=>lifecycle,configurable:true});
     globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
     lifecycle="visible";
     globalThis.document.dispatchEvent(new globalThis.Event("visibilitychange"));
     Reflect.deleteProperty(globalThis.document,"visibilityState");
     globalThis.dispatchEvent(new globalThis.Event("focus"));
    });
    await get("custom-draft-back").click();
    await byText("Профил","Профиль").click(); await page.waitForURL(/\/profile$/);
    await page.goBack(); await page.waitForURL(/\/order(?:[?]|$)/);
    await get("order-open-custom-cta").click(); await product.waitFor();
    if(mode==="quick account return"&&await product.inputValue()!==""&&await submit.isEnabled()) await submit.click();
   }
   if(mode==="unchanged account return") {
    await page.waitForFunction(text=>globalThis.document.querySelector('[data-testid="custom-draft-query"]')?.value===text,text);
    assert.equal(await notes.inputValue(),"Private fixture preference");
   } else {
    await page.waitForFunction(()=>globalThis.document.querySelector('[data-testid="custom-draft-query"]')?.value==="");
    assert.equal(await notes.inputValue(),"");
    assert.equal(await submit.isDisabled(),true);
   }
   assert.ok(sessions.length>priorReads,"the existing session read must be revalidated for this interaction");
   assert.equal(postKeys.length,before,"no request may reach the replacement customer or replay automatically");
  } finally {
   page.off("request",watch); inquirySwitchAtCommit=null; channelReady=startChannel;
   fixtureCustomer=startOwner; guest=startGuest;
   await page.evaluate(()=>{
    globalThis.sessionStorage.removeItem("hsk_shop_custom_draft_v1"); globalThis.sessionStorage.removeItem("hsk_shop_custom_resume_v1");
   });
  }
 });
 for(const replaced of [false,true]) await verify(`C05.1 session fence / submitted receipt ${replaced?"replacement":"same owner"}`,async()=>{
  const startOwner=fixtureCustomer,startGuest=guest,startChannel=channelReady,before=postKeys.length;
  const reads=[];
  const watch=r=>{ if(new URL(r.url()).pathname==="/api/v1/auth/session") reads.push(fixtureCustomer); };
  const receipt=page.locator("[data-c052-inquiry-submitted]");
  const text="Private fixture receipt";
  try {
   fixtureCustomer="fixture-receipt-author"; guest=false; channelReady=true; page.on("request",watch);
   await goto("/order?auth=complete"); await get("order-open-custom-cta").click();
   await byText("Фармоиш додан","Заказать").waitFor();
   await get("custom-draft-query").fill(text); await get("custom-draft-submit").click();
   await receipt.waitFor(); assert.equal(await receipt.getAttribute("data-c052-inquiry-submitted"),REF);
   const beforeReturn=reads.length;
   if(replaced) fixtureCustomer="fixture-receipt-replacement";
   await page.evaluate(()=>{
    globalThis.dispatchEvent(new globalThis.Event("blur"));
   });
   await receipt.waitFor({state:"hidden",timeout:3000});
   const currentRead=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/v1/auth/session");
   await page.evaluate(()=>globalThis.dispatchEvent(new globalThis.Event("focus")));
   await currentRead;
   if(replaced) {
    await get("order-open-custom-cta").waitFor(); assert.equal(await receipt.isVisible(),false);
   } else {
    await receipt.waitFor(); assert.equal(await receipt.getAttribute("data-c052-inquiry-submitted"),REF);
   }
   assert.ok(reads.length>beforeReturn);
   assert.equal(postKeys.length,before+1,"receipt resumption never repeats the prior inquiry");
  } finally {
   page.off("request",watch); fixtureCustomer=startOwner; guest=startGuest; channelReady=startChannel;
  }
 });
 const prepareBoundQuote=async (outcome, options={})=>{
  boundQuote={outcome,version:2,accepted:false,events:[],posts:[],...options};
  await goto("/orders/"+REF+"/checkout");
  const panel=get("bound-quote-agreement");
  await panel.getByRole("combobox").selectOption(address.id);
  await panel.getByRole("checkbox").check();
  return panel;
 };
 const reviewBoundQuote=async (outcome, options={})=>{
  const panel=await prepareBoundQuote(outcome,options);
  await byText("Ба пардохт","Перейти к оплате").click();
  if(outcome!=="normal")await panel.getByRole("alert").waitFor();
  return panel;
 };
 const checkAgreement=()=>byText("Аз нав санҷидан","Проверить снова").and(page.locator("button:enabled"));
 await verify("C06 agreement recovery / accepted response lost, reconcile without a second submit",async()=>{
  try{
   await reviewBoundQuote("committed");
   await checkAgreement().click();
   await get("bound-quote-accepted").waitFor({timeout:4000});
   assert.deepEqual(boundQuote.events,["read","post","read"]);
   assert.equal(boundQuote.posts.length,1);
  }finally{boundQuote=null;}
 });
 await verify("C06 agreement recovery / uncertain read holds and only explicit exact retry resends",async()=>{
  try{
   const panel=await reviewBoundQuote("not-committed");
   assert.equal(await panel.getByRole("combobox").isDisabled(),true);
   await checkAgreement().click();
   await checkAgreement().waitFor({timeout:4000}); // first reconciliation still unavailable
   assert.deepEqual(boundQuote.events,["read","post","read"]);
   assert.equal(boundQuote.posts.length,1);
   await checkAgreement().click();
   const resend=byText("Дубора фиристодан","Отправить повторно");
   await resend.waitFor({timeout:4000});
   assert.deepEqual(boundQuote.events,["read","post","read","read"]);
   assert.equal(boundQuote.posts.length,1);
   await resend.click();
   await get("bound-quote-accepted").waitFor({timeout:4000});
   assert.deepEqual(boundQuote.events,["read","post","read","read","post"]);
   assert.equal(boundQuote.posts.length,2);
   assert.match(boundQuote.posts[0].key,/^[0-9a-f-]{36}$/);
   assert.deepEqual(boundQuote.posts[1],boundQuote.posts[0]);
  }finally{boundQuote=null;}
 });
 await verify("C06 agreement recovery / changed terms require a fresh unselected consent",async()=>{
  try{
   const panel=await reviewBoundQuote("changed");
   await checkAgreement().click();
   await panel.getByText(/Шартҳо ё масир дигар дастрас нестанд|Условия или маршрут больше недоступны/).waitFor();
   assert.deepEqual(boundQuote.events,["read","post","read"]);
   assert.equal(boundQuote.posts.length,1);
   await checkAgreement().click();
   await get("checkout-quote-costs").getByText("39 TJS",{exact:true}).waitFor();
   assert.equal(await panel.getByRole("checkbox").isChecked(),false);
   assert.equal(await panel.getByRole("combobox").inputValue(),address.id);
   assert.equal(await byText("Ба пардохт","Перейти к оплате").isDisabled(),true);
   assert.equal(boundQuote.posts.length,1);
  }finally{boundQuote=null;}
 });
 await verify("C06 agreement recovery / normal acceptance still submits once",async()=>{
  try{
   await reviewBoundQuote("normal");
   await get("bound-quote-accepted").waitFor({timeout:4000});
   assert.deepEqual(boundQuote.events,["read","post"]);
   assert.equal(boundQuote.posts.length,1);
  }finally{boundQuote=null;}
 });
 const agreementRequest=(method)=>page.waitForRequest(r=>r.method()===method&&
  new URL(r.url()).pathname.endsWith(`/custom-requests/${REF}/agreement`));
 const actionGeometry=(control)=>control.evaluate(el=>{
  const rect=el.getBoundingClientRect();
  return {top:rect.top+globalThis.scrollY,height:rect.height};
 });
 const assertStableAction=async (control,before,label)=>{
  const after=await actionGeometry(control);
  assert.ok(Math.abs(after.top-before.top)<=1,`${label} must keep its document position: ${before.top} → ${after.top}`);
  assert.ok(Math.abs(after.height-before.height)<=1,`${label} must keep its height: ${before.height} → ${after.height}`);
 };
 const assertBusyButton=async control=>{
  const busy=control.and(page.locator('[aria-busy="true"]'));
  await busy.waitFor({timeout:3000});
  assert.equal(await busy.isDisabled(),true);
  const spinner=busy.locator('[aria-hidden="true"]');
  await spinner.waitFor();
  assert.equal(await spinner.evaluate(el=>globalThis.getComputedStyle(el).animationName),"none");
 };
 await verify("C06 S03.03b / double consent tap keeps a single clearly pending action",async()=>{
  const pending=Promise.withResolvers();
  try {
   await prepareBoundQuote("normal",{pendingPost:pending.promise});
   const accept=byText("Ба пардохт","Перейти к оплате");
   const support=get("checkout-more");
   const before={accept:await actionGeometry(accept),support:await actionGeometry(support)};
   const post=agreementRequest("POST");
   // Dispatch both taps before the first request can resolve.
   await accept.evaluate(button=>{button.click();button.click();});
   await post;
   assert.equal(await get("bound-quote-accepted").count(),0);
   await assertBusyButton(accept);
   await assertStableAction(accept,before.accept,"Consent");
   await assertStableAction(support,before.support,"Support");
   assert.equal(boundQuote.posts.length,1);
   assert.equal(await byText("Муфассал","Подробнее").isEnabled(),true);
   pending.resolve();
   await get("bound-quote-accepted").waitFor();
   assert.equal(boundQuote.posts.length,1);
  } finally {pending.resolve();boundQuote=null;}
 });
 await verify("C06 S03.03b / slow status retry retains its label and never resubmits",async()=>{
  const pending=Promise.withResolvers();
  try {
   const panel=await reviewBoundQuote("interaction",{pendingReconcile:pending.promise});
   const retry=byText("Аз нав санҷидан","Проверить снова");
   const support=get("checkout-more");
   const warning=panel.getByRole("alert");
   const previousNotice=panel.getByText(await warning.innerText(),{exact:true});
   const before={retry:await actionGeometry(retry),support:await actionGeometry(support)};
   const reading=agreementRequest("GET");
   await retry.click();
   await reading;
   const accept=byText("Ба пардохт","Перейти к оплате");
   await retry.or(accept).and(page.locator("button:disabled")).waitFor({timeout:3000});
   assert.equal(await retry.count(),1,"running a read-only retry must keep the Retry label");
   assert.equal(await accept.count(),0);
   await assertBusyButton(retry);
   await assertStableAction(retry,before.retry,"Retry");
   await assertStableAction(support,before.support,"Support");
   assert.equal(await previousNotice.isVisible(),true);
   assert.equal(await warning.count(),0,"a running status check must not emit a new failure alert");
   assert.equal(await get("bound-quote-accepted").count(),0);
   assert.equal(await support.isEnabled(),true);
   assert.equal(boundQuote.posts.length,1);
   pending.resolve();
   await byText("Дубора фиристодан","Отправить повторно").waitFor();
   await previousNotice.waitFor({state:"hidden"});
   assert.deepEqual(boundQuote.events,["read","post","read"]);
   assert.equal(boundQuote.posts.length,1);
   assert.equal(await get("bound-quote-accepted").count(),0);
  } finally {pending.resolve();boundQuote=null;}
 });
 await verify("C06 ID-02 / expired session offers sign-in to the exact intended quote",async()=>{
  const path="/orders/"+REF+"/checkout", expected=(ru?"/ru":"")+path;
  const signIn=byText("Ворид шудан","Войти");
  try {
   checkoutAccess=401;
   watchCheckoutAuth=[];
   await goto(path);
   await page.locator('[data-quote-preview="unauthorized"]').waitFor();
   assert.deepEqual(watchCheckoutAuth,["session","checkout:"+REF]);
   assert.equal(await get("checkout-quote-costs").count(),0);
   const sessionResponse=()=>page.waitForResponse(r=>r.request().method()==="GET"&&new URL(r.url()).pathname==="/api/v1/auth/session");
   const returnedSession=sessionResponse();
   await signIn.click({timeout:3000});
   await page.waitForURL("**/auth");
   // Exercise the same exact fallback when auth's history entry no longer
   // carries the previous page. No mock provider button or second route.
   await page.evaluate(()=>globalThis.history.replaceState(null,"",globalThis.location.href));
   const returnedQuote=page.waitForResponse(r=>r.request().method()==="GET"&&new URL(r.url()).pathname===`/api/v1/customer/orders/custom-requests/${REF}/checkout`);
   await byText("Бозгашт ба мағоза","Вернуться в магазин").click();
   await page.waitForURL((url)=>url.pathname===expected,{timeout:3000});
   assert.equal((await (await returnedSession).json()).authenticated,true);
   assert.equal((await returnedQuote).status(),401);
   await page.locator('[data-quote-preview="unauthorized"]').waitFor();
   assert.deepEqual(watchCheckoutAuth,["session","checkout:"+REF,"session","checkout:"+REF]);

   // Finish the preceding signed-in read before changing the fixture cookie.
   guest=true;
   watchCheckoutAuth.length=0;
   const guestSession=sessionResponse();
   await goto(path);
   assert.deepEqual(await (await guestSession).json(),{authenticated:false});
   await signIn.waitFor();
   assert.deepEqual(watchCheckoutAuth,["session"],"a known guest must not fetch the private quote");
  } finally { checkoutAccess=null; guest=false; watchCheckoutAuth=null; }
 });
 await verify("C06 ID-02 / sign-in return revalidates changed quote and ownership without retaining draft",async()=>{
  const path="/orders/"+REF+"/checkout";
  const panel=get("bound-quote-agreement"), accept=byText("Ба пардохт","Перейти к оплате");
  const deadline=new Date(await page.evaluate(()=>Date.now())+10*60_000).toISOString();
  boundQuote={outcome:"normal",version:2,accepted:false,events:[],posts:[],deadline};
  try {
   await goto(path);
   await panel.getByRole("combobox").selectOption(address.id);
   await panel.getByRole("checkbox").check();
   assert.equal(await accept.isEnabled(),true);
   assert.equal(await panel.locator("time").last().getAttribute("datetime"),deadline);
   await page.clock.fastForward(2*60_000);
   boundQuote.version=3;
   watchCheckoutAuth=[];
   // Real Shop callback returns to this allowlisted route after issuer login.
   // Only the joined provider exchange is simulated; browser session/quote
   // startup uses the normal product path.
   await goto(path+"?auth=complete");
   await get("checkout-quote-costs").getByText("39 TJS",{exact:true}).waitFor();
   await panel.getByRole("combobox").waitFor();
   await byText("Муфассал","Подробнее").click();
   await get("bound-quote-terms").getByText(ru?"Проверочные условия 3":"Шартҳои санҷишӣ 3",{exact:true}).waitFor();
   await byText("Бозгашт","Назад").click();
   assert.deepEqual(watchCheckoutAuth,["session","checkout:"+REF]);
   assert.equal(await panel.locator("time").last().getAttribute("datetime"),deadline);
   assert.equal(await panel.getByRole("combobox").inputValue(),address.id);
   assert.equal(await panel.getByRole("checkbox").isChecked(),false);
   assert.equal(await accept.isDisabled(),true);
   assert.deepEqual(boundQuote.events,["read","read"]);
   assert.deepEqual(boundQuote.posts,[]);

   fixtureCustomer="fixture-different-owner";
   checkoutAccess=404;
   watchCheckoutAuth.length=0;
   await goto(path+"?auth=complete");
   await page.locator('[data-quote-preview="unavailable"]').waitFor();
   assert.deepEqual(watchCheckoutAuth,["session","checkout:"+REF]);
   assert.equal(await panel.count(),0);
   assert.equal(await get("checkout-quote-costs").count(),0);
   assert.equal(await get("bound-quote-accepted").count(),0);
   assert.equal(await byText("Ворид шудан","Войти").count(),0);
   assert.deepEqual(boundQuote.events,["read","read"],"the wrong owner must not reach private agreement or payment");
   assert.deepEqual(boundQuote.posts,[]);
  } finally { boundQuote=null; fixtureCustomer="fixture-owner"; checkoutAccess=null; watchCheckoutAuth=null; }
 });
 const clearPickupFixture=()=>page.evaluate(()=>{
  if(!globalThis.history.state?.shopPickupPreview) return;
  const other={...globalThis.history.state};
  delete other.shopPickupPreview;
  globalThis.history.replaceState(other,"");
 });
 const preferAlternatePickup=async()=>{
  await clearPickupFixture();
  await prepareBoundQuote("normal");
  const pickup=get("checkout-pickup-locality");
  // Everything beside the payment is behind one icon in the header.
  await get("checkout-more").click();
  await byText("Шаҳрро иваз кардан","Изменить город").click();
  await pickup.selectOption(secondAddress.locality.id);
  await get("checkout-pickup-preview").and(page.locator('[data-state="review_required"]')).waitFor();
  assert.equal(await get("checkout-pickup-preview-total").textContent(),"36 TJS");
  await get("checkout-pickup-preview-recipient").selectOption(secondAddress.id);
  assert.equal(await page.getByRole("checkbox").count(),0);
  assert.equal(await get("prepare-payment").count(),0);
  return get("bound-quote-agreement");
 };
 const verifyOnlyFreshBoundDraft=async(panel, label, issuedRecipient)=>{
  await panel.waitFor();
  assert.equal(await get("checkout-pickup-preview").count(),0,"an old city must not replace the freshly verified offer");
  await byText("Муфассал","Подробнее").click();
  await get("bound-quote-details").getByText(new RegExp(` · ${label}`)).waitFor({timeout:3500});
  await byText("Бозгашт","Назад").click();
  assert.equal(await get("checkout-pickup-selection").count(),0);
  assert.equal(await panel.getByRole("checkbox").isChecked(),false);
  assert.equal(await panel.getByRole("combobox").inputValue(),issuedRecipient);
  assert.equal(await panel.getByRole("combobox").locator(`option[value="${issuedRecipient}"]`).count(),1);
  assert.equal(await byText("Ба пардохт","Перейти к оплате").isDisabled(),true);
  assert.equal(await get("prepare-payment").count(),0);
  assert.deepEqual(boundQuote.posts,[]);
 };
 await verify("C06 S04.03a / keep deliberate city on reload only for the same issued quote",async()=>{
  try {
   const panel=await preferAlternatePickup();
   const city=secondAddress.locality.id;
   await page.reload();
   await get("checkout-pickup-preview").and(page.locator('[data-state="review_required"]')).waitFor();
   assert.equal(await get("checkout-pickup-preview-total").textContent(),"36 TJS");
   assert.equal(await get("checkout-pickup-selection").getAttribute("data-locality"),city);
   assert.equal(await get("checkout-pickup-preview-recipient").inputValue(),"");
   assert.deepEqual(boundQuote.previews,[{city,quote:2},{city,quote:2}]);
   const stored=await page.evaluate(()=>JSON.stringify(globalThis.history.state));
   for(const unwanted of [fixtureCustomer,secondAddress.id,secondAddress.recipient_name,secondAddress.masked_phone])assert.equal(stored.includes(unwanted),false);
   assert.deepEqual(boundQuote.posts,[]);

   // Same owned order gets a new issued quote and actual bound city. A page
   // reload must display the new reviewed terms, not rerun a past preview.
   boundQuote.version=3;
   boundQuote.currentCity="loc_fixture_c";
   await page.reload();
   await verifyOnlyFreshBoundDraft(panel,"Fixture new issued warehouse","fixture-issued-recipient");
   await get("checkout-quote-costs").getByText("39 TJS",{exact:true}).waitFor();
   assert.deepEqual(boundQuote.previews,[{city,quote:2},{city,quote:2}]);
  } finally {boundQuote=null;}
 });
 await verify("C06 S04.03a / discard the old city for an equal-expiry replacement session",async()=>{
  try {
   const panel=await preferAlternatePickup();
   const city=secondAddress.locality.id;
   fixtureCheckoutScope="b".repeat(64);
   await page.reload();
   await verifyOnlyFreshBoundDraft(panel,"Fixture warehouse",address.id);
   assert.deepEqual(boundQuote.previews,[{city,quote:2}]);
  } finally {boundQuote=null; fixtureCheckoutScope=initialCheckoutScope; await clearPickupFixture();}
 });
 await verify("C06 S04.03a / no saved pickup or payment without the current owner read",async()=>{
  try {
   const panel=await preferAlternatePickup();
   const city=secondAddress.locality.id;
   // An alternate city was genuinely saved for the previous verified owner.
   // A replacement account cannot use the path to open that private order.
   fixtureCustomer="fixture-wrong-owner"; checkoutAccess=404;
   await page.reload();
   await page.locator('[data-quote-preview="unavailable"]').waitFor();
   assert.equal(await panel.count(),0);
   assert.equal(await get("checkout-pickup-preview").count(),0);
   assert.equal(await get("prepare-payment").count(),0);
   assert.deepEqual(boundQuote.previews,[{city,quote:2}]);
   assert.deepEqual(boundQuote.posts,[]);
  } finally {boundQuote=null; fixtureCustomer="fixture-owner"; checkoutAccess=null; await clearPickupFixture();}
 });
 await verify("C06 S04.03a / absent session freshness marker keeps city only until reload",async()=>{
  try {
   fixtureCheckoutScope=undefined;
   const panel=await preferAlternatePickup();
   assert.equal(await page.evaluate(()=>globalThis.history.state?.shopPickupPreview??null),null);
   await page.reload();
   await verifyOnlyFreshBoundDraft(panel,"Fixture warehouse",address.id);
   assert.deepEqual(boundQuote.previews,[{city:secondAddress.locality.id,quote:2}]);
  } finally {boundQuote=null; fixtureCheckoutScope=initialCheckoutScope; await clearPickupFixture();}
 });
 await verify("C06 provider hold / existing support and unrelated refund remain reachable",async()=>{
  boundQuote={outcome:"normal",version:2,accepted:false,events:[],posts:[]};
  const support=byText("Тамос бо мо","Связаться с нами");
  const directSupport=get("checkout-more").and(page.getByRole("button",{name:ru?"Связаться с нами":"Тамос бо мо",exact:true}));
  const accept=byText("Ба пардохт","Перейти к оплате");
  const awaiting="Шартҳо ё масир дигар дастрас нестанд. Аз нав санҷед.";
  const held=page.getByText(ru?"Условия или маршрут больше недоступны. Проверьте снова.":awaiting,{exact:true});
  try{
   await goto("/orders/"+REF+"/checkout");
   await get("bound-quote-agreement").waitFor();
   await get("checkout-more").click();
   assert.equal(await support.isEnabled(),true);
   await page.keyboard.press("Escape");
   await support.waitFor({state:"hidden"});
   assert.equal(await accept.isDisabled(),true); // Normal ready checkout still requires recipient and explicit consent.
   boundQuote.outcome="carrier-hold";
   await page.reload(); await held.waitFor();
   assert.equal(await accept.count(),0);
   assert.equal(await get("checkout-quote-costs").count(),0);
   assert.equal(await get("bound-quote-accepted").count(),0);
   await directSupport.waitFor({timeout:4000});
   boundQuote.outcome="provider-error";
   const unavailable=page.waitForResponse(response=>response.url().endsWith("/agreement")&&response.status()===503);
   await byText("Аз нав санҷидан","Проверить снова").click(); await unavailable; await held.waitFor();
   assert.equal(await get("checkout-quote-costs").count(),0);
   assert.equal(await accept.count(),0);
   await directSupport.click();
   await page.locator('[data-shop-account-board="/support"]').waitFor();
   assert.equal(new URL(page.url()).search,"");
   await byText("Молро чӣ гуна баргардонам?","Как вернуть товар?").click();
   await byText("Кушодан","Открыть").click();
   const history=get("shop-return-history");
   await history.waitFor();
   await byText("Таърих","История").click();
   await history.getByText(OTH,{exact:false}).filter({visible:true}).waitFor();
   await history.getByText("+11 TJS",{exact:true}).waitFor();
   assert.equal(await history.getByText(REF,{exact:false}).count(),0);
   assert.deepEqual(boundQuote.posts,[]);
  }finally{boundQuote=null;}
 });
 await verify("C06.1 / C06.2 / C06.3",async()=>{
  await goto("/orders/"+REF+"/checkout");
  await byText("Шаҳр ва масир","Город и маршрут").click();
  await page.getByRole("searchbox").waitFor();
  await page.getByRole("searchbox").fill("хуДЖанд Согдийская");
  await get("shop-locality-directory").locator('[data-locality-id="loc_fixture_b"]').waitFor();
  assert.equal(await get("shop-locality-directory").locator('[data-locality-id="loc_fixture"]').count(),0);
  await page.getByRole("searchbox").fill("Душ");
  await get("shop-locality-directory").locator('[data-locality-id="loc_fixture"]').waitFor();
  await byText("Бозгашт","Назад").click();
  await byText("Маълумоти тамос","Контактные данные").click();
  await page.getByText("Fixture Name",{exact:true}).waitFor();
  await page.getByText("+992 **** 42",{exact:true}).waitFor();
  await byText("Бозгашт","Назад").click();
  assert.equal(await page.getByRole("checkbox").isDisabled(),true);
  await overflow();
 });
 await verify("C06.2 / directory error, bounded no-match and retry",async()=>{
  directoryOffline=true;
  try {
   await goto("/orders/"+REF+"/checkout");
   await byText("Шаҳр ва масир","Город и маршрут").click();
   const alert=page.getByRole("alert");
   await alert.getByText(/Рӯйхати шаҳрҳо|Не удалось загрузить список/).waitFor();
   const search=page.getByRole("searchbox"); await search.fill("unlisted locality");
   assert.equal(await page.getByText(/Шаҳр ё ноҳияи мувофиқ нест|Нет подходящего города/).count(),0);
   directoryOffline=false; directoryTruncated=true;
   await alert.getByRole("button",{name:/Аз нав санҷидан|Проверить снова/}).click();
   await page.getByText(/Дар қисми боршуда натиҷа ёфт нашуд|В загруженной части ничего не найдено/).waitFor();
   assert.equal(await search.inputValue(),"unlisted locality");
   await search.fill("Суғд");
   await get("shop-locality-directory").locator('[data-locality-id="loc_fixture_b"]').waitFor();
   assert.equal(await page.getByRole("button",{name:/^Пардохт|^Оплата/}).count(),0);
  } finally { directoryOffline=false; directoryTruncated=false; }
 });
 await verify("C06.2 / choose valid city, Back cancels, stale city removed",async()=>{
  const route=byText("Шаҳр ва масир","Город и маршрут"), back=byText("Бозгашт","Назад"), save=get("checkout-draft-select");
  const draft=get("checkout-draft-review"), target=/Хуҷанд|Худжанд/;
  await goto("/orders/"+REF+"/checkout");
  await route.click();
  await page.getByRole("radio",{name:target}).check();
  await save.click(); await draft.getByText(/(?:Пешнавис|Черновик): (?:Хуҷанд|Худжанд)/).waitFor();
  await route.click();
  const khujand=page.getByRole("radio",{name:target});
  await khujand.waitFor(); assert.equal(await khujand.isChecked(),true);
  await page.getByRole("radio",{name:/Бохтар/}).check();
  await back.click(); await draft.getByText(/(?:Пешнавис|Черновик): (?:Хуҷанд|Худжанд)/).waitFor();
  omitLocality=true;
  try {
   await route.click();
   await page.getByRole("radio",{name:/Бохтар/}).waitFor(); // Fresh directory response, not just saved account evidence.
   await khujand.waitFor();
   assert.equal(await khujand.isDisabled(),true);
   assert.equal(await save.isDisabled(),true);
   await back.click();
   assert.equal(await draft.getByText(/(?:Пешнавис|Черновик):/).count(),0);
  } finally {omitLocality=false;}
  assert.equal(await page.getByRole("checkbox").isDisabled(),true);
 });
 await verify("C06.3 / choose masked recipient, Back cancels, inactive recipient removed",async()=>{
  const contact=byText("Маълумоти тамос","Контактные данные"), back=byText("Бозгашт","Назад"), save=get("checkout-draft-select");
  const draft=get("checkout-draft-review"), other=page.getByRole("radio",{name:"Warehouse #2"});
  await goto("/orders/"+REF+"/checkout");
  await contact.click();
  await other.check();
  await page.getByText("+99290 **** 07",{exact:true}).waitFor();
  await save.click(); await draft.getByText(/(?:Пешнавис|Черновик): Other Recipient/).waitFor();
  assert.equal(await draft.getByText("+99290 **** 07",{exact:true}).count(),0);
  await contact.click();
  await other.waitFor(); assert.equal(await other.isChecked(),true);
  await page.getByRole("radio",{name:"Warehouse #1"}).check();
  await back.click(); await draft.getByText(/(?:Пешнавис|Черновик): Other Recipient/).waitFor();
  inactiveRecipient=true;
  try {
   await contact.click(); await other.waitFor();
   assert.equal(await other.isDisabled(),true);
   assert.equal(await save.isDisabled(),true);
   await back.click();
   assert.equal(await draft.getByText(/(?:Пешнавис|Черновик):/).count(),0);
  } finally {inactiveRecipient=false;}
  assert.equal(await page.getByRole("checkbox").isDisabled(),true);
 });
 await verify("C06 / leaving quote or expiry clears draft without writing",async()=>{
  const countBefore=postKeys.length, route=byText("Шаҳр ва масир","Город и маршрут"), draft=get("checkout-draft-review");
  const target=/Хуҷанд|Худжанд/, save=get("checkout-draft-select");
  await goto("/orders/"+REF+"/checkout");
  await route.click(); await page.getByRole("radio",{name:target}).check(); await save.click();
  await draft.getByText(/(?:Пешнавис|Черновик):/).waitFor();
  await goto("/orders/"+OTH+"/checkout");
  await draft.waitFor(); assert.equal(await draft.getByText(/(?:Пешнавис|Черновик):/).count(),0);
  shortQuote=true;
  try {
   await goto("/orders/"+REF+"/checkout");
   await route.click(); await page.getByRole("radio",{name:target}).check(); await save.click();
   await draft.getByText(/(?:Пешнавис|Черновик):/).waitFor();
   await route.click();
   await page.clock.fastForward(46*60_000);
   await page.getByRole("heading",{name:/Муҳлат гузашт|Срок истёк/}).waitFor();
   assert.equal(await save.count(),0);
   assert.equal(postKeys.length,countBefore);
  } finally {shortQuote=false;}
 });
 await verify("C05.4 / old quote remains isolated",async()=>{
  await goto("/orders/"+OLD+"/checkout");
  await page.getByRole("heading",{name:/Муҳлат гузашт|Срок истёк/}).waitFor();
  assert.equal(await page.getByRole("checkbox").count(),0);
 });
 await verify("C07.3 / C08.4",async()=>{
  await goto("/orders/"+REF);
  await get("shop-open-payment-result").click();
  await get("shop-payment-result").getByText("29 TJS",{exact:true}).waitFor();
  await get("shop-payment-result").getByText("Fixture method",{exact:true}).waitFor();
  await overflow();
  await capture("payment-result");
  await byText("Фармоишро дидан","Посмотреть заказ").click();
  await page.getByText("TRACK-FIXTURE",{exact:true}).waitFor();
  paid=false; await page.reload(); await page.getByText("TRACK-FIXTURE",{exact:true}).waitFor();
  assert.equal(await get("shop-open-payment-result").count(),0); paid=true;
 });
 await verify("C07.2 / authoritative pending, partial and exception remain non-settled",async()=>{
  // Read-only synthetic order snapshots, never a receipt submission or payment trigger.
  const mutations=postKeys.length, exact=get("shop-open-payment-result"), summary=get("order-tracking-facts");
  await goto("/orders/"+REF); await exact.waitFor();
  try {
   for(const [state,tj,rus] of [
    ["pending_verification","Дар санҷиш","На проверке"],
    ["partially_paid","Қисман тасдиқ шуд","Подтверждена частично"],
    ["exception","Дар баррасӣ","На рассмотрении"],
   ]){
    paymentStateForRead=state;
    await page.reload();
    await summary.getByText(ru?"Оплата: "+rus:"Пардохт: "+tj,{exact:true}).waitFor();
    assert.equal(await exact.count(),0);
    assert.equal(await get("shop-payment-result").count(),0);
    assert.equal(await page.getByRole("button",{name:/^(Пардохт|Оплатить|Я оплатил|Ман пардохт кардам)$/}).count(),0);
    assert.equal(await page.getByText(/Расид қабул шуд|Квитанция получена|receipt\.jpg/).count(),0);
    assert.equal(postKeys.length,mutations);
   }
   await overflow();
  } finally {paymentStateForRead=null;}
 });
 await verify("C08.3",async()=>{
  await goto("/orders");
  await byText("Таърих","История").click();
  await page.getByText(new RegExp(OTH)).waitFor();
  assert.equal(await page.getByText(new RegExp(REF)).count(),0);
 });
 await verify("S07.01h / C08 paid shipment exception preserves facts, not the old estimate",async()=>{
  const oldEstimate="2027-01-16T11:00:00.000Z";
  const estimate=ru?"Ориентировочный срок":"Муҳлати тахминӣ";
  const unknown=ru?"Пока не подтверждён":"Ҳоло тасдиқ нашуд";
  const route=ru?"Ход доставки":"Раванди расонидан";
  const remedy=ru?"Обращение на рассмотрении":"Муроҷиат дар баррасӣ";
  const shipmentException=ru?"Проблема с доставкой на рассмотрении":"Мушкили расонидан дар баррасӣ";
  const parcels=[{tracking_code:"TRACK-FIXTURE",accepted_at:DATE,dispatched_at:DATE,arrived_at:null,eta_at:oldEstimate},
    {tracking_code:"TRACK-SECOND",accepted_at:DATE,dispatched_at:null,arrived_at:null,eta_at:oldEstimate}];
  try {
   const before=postKeys.length;
   trackingForRead={case_open:false,logistics:"in_transit",parcels};
   await goto("/orders/"+REF);
   const current=page.getByRole("region",{name:route});
   await current.getByRole("heading",{name:ru?"В пути":"Дар роҳ",exact:true}).waitFor();
   const value=current.locator("dl div").filter({hasText:estimate}).locator("dd");
   const knownEstimate=await value.innerText();
   assert.ok(knownEstimate.length>0 && knownEstimate!==unknown);

   trackingForRead={case_open:true,logistics:"exception",parcels};
   await page.reload();
   assert.deepEqual({
    heading:await current.getByRole("heading").innerText(),
    currentEstimate:await value.innerText(),
   },{heading:shipmentException,currentEstimate:unknown});
   await current.getByText(remedy,{exact:true}).waitFor();
   await current.getByText("TRACK-FIXTURE",{exact:true}).waitFor();
   await page.locator("details").getByText(route,{exact:true}).click();
   const history=page.locator("details").filter({hasText:route});
   await history.getByText(/TRACK-SECOND/).waitFor();
   assert.equal(await history.getByText(knownEstimate,{exact:false}).count(),0);
   assert.ok(await history.getByText(ru?/^Отправлено · /:/^Фиристода шуд · /).isVisible());
   await get("order-tracking-facts").getByText(ru?"Оплата: Подтверждена":"Пардохт: Тасдиқ шуд",{exact:true}).waitFor();
   assert.equal(await page.getByRole("button",{name:/Информация о получении|Тафсилоти қабул/}).count(),0);
   await byText("Дидани муроҷиатҳои баргардонӣ","Посмотреть обращения о возврате").waitFor();
   await get("shop-open-payment-result").click();
   await get("shop-payment-result").getByText("29 TJS",{exact:true}).waitFor();
   assert.equal(postKeys.length,before); await overflow();
  } finally {trackingForRead=null;}
 });
 await verify("S07.01e / C09 carrier withdrawal is explicit without pickup or payment",async()=>{
  handoverForRead={pickup:{status:"delivery_outcome_unknown",warehouse_name:null,warehouse_address:null,warehouse_contact:null,
    recipient_name:null,recipient_phone:null,identification:null,seller_freight_paid:false},
    delivery:{state:"carrier_withdrawn_needs_resolution",quoted_fee:null,consented_fee:null},receipt:null};
  const withdraw=ru?"Перевозчик отказался от доставки. Способ получения пока не изменён.":"Карго аз расонидан даст кашид. Тарзи гирифтани бор ҳоло тағйир наёфтааст.";
  const assertWithdrawal=async()=>{
   await page.getByRole("alert").getByText(withdraw,{exact:true}).waitFor({timeout:3000});
   assert.equal(await page.getByText(/TJS|Посылку можно забрать|Борро гирифта метавонед/).count(),0);
   assert.equal(await page.getByText(/Доставка отменена|Расонидан бекор шуд/, {exact:false}).count(),0);
   assert.equal(await page.getByRole("button",{name:/Оплатить|Пардохт кардан|Перейти на самовывоз|Ба худгирӣ/}).count(),0);
  };
  try {
   const writes=postKeys.length;
   await goto("/orders/"+REF); await byText("Тафсилоти қабул","Информация о получении").click();
   await assertWithdrawal();
   await byText("Ҳолати расонидан","Статус доставки").click(); await assertWithdrawal();
   assert.equal(await byText("Тамос бо дастгирӣ","Связаться с поддержкой","link").getAttribute("href"),ru?"/ru/support":"/support");
   assert.equal(postKeys.length,writes); await overflow();
  } finally {handoverForRead=null;}
 });
 const unverifiedDispatch=ru?"Результат отправки пока не подтверждён":"Натиҷаи ирсол ҳанӯз тасдиқ нашудааст";
 const confirmedDispatch=ru?"Передано в доставку":"Ба расонидан супорида шуд";
 const noWarehouse={warehouse_name:null,warehouse_address:null,warehouse_contact:null,
   recipient_name:null,recipient_phone:null,identification:null,seller_freight_paid:false};
 const openHandover=async()=>{
  await goto("/orders/"+REF); await byText("Тафсилоти қабул","Информация о получении").click();
 };
 await verify("S07.01f / C09 current carrier fee is a proposal until consent",async()=>{
  handoverForRead={pickup:{status:"delivery_requested",...noWarehouse},
    delivery:{state:"delivery_quote_pending_consent",quoted_fee:2300,consented_fee:null},receipt:null};
  const awaiting=ru?"Ожидается согласие с условиями доставки":"Интизори розигӣ ба шартҳои расонидан";
  try {
   const before=postKeys.length;
   await openHandover(); await byText("Расонидан ба хона","Доставка домой").click();
   const notice=page.getByRole("status").filter({hasText:awaiting});
   await notice.getByText(awaiting,{exact:true}).waitFor({timeout:3000});
   assert.equal(await notice.evaluate(el=>el.classList.contains("bg-jade-soft")),false);
   assert.equal(await page.getByText(awaiting,{exact:true}).count(),1);
   await page.getByText("23.00 TJS",{exact:true}).waitFor();
   assert.equal(await page.getByText(/Оплатите доставку напрямую|Пардохти расониданро ҳангоми/).count(),0);
   assert.equal(await page.getByRole("button",{name:/Оплатить|Пардохт кардан|Подтвердить доставку|Тасдиқи расонидан/}).count(),0);
   assert.equal(postKeys.length,before); await overflow();
  } finally {handoverForRead=null;}
 });
 await verify("S07.01f / C09 unknown carrier fee is not ready for consent",async()=>{
  handoverForRead={pickup:{status:"delivery_requested",...noWarehouse},
    delivery:{state:"delivery_quote_pending_consent",quoted_fee:null,consented_fee:null},receipt:null};
  try {
   const before=postKeys.length;
   await openHandover(); await byText("Ҳолати расонидан","Статус доставки").click();
   const unknown=ru?"Стоимость доставки пока не подтверждена.":"Ҳаққи расонидан ҳанӯз тасдиқ нашудааст.";
   const notice=page.getByRole("status").filter({hasText:unknown});
   await notice.getByText(unknown,{exact:true}).waitFor({timeout:3000});
   assert.equal(await notice.evaluate(el=>el.classList.contains("bg-jade-soft")),false);
   assert.equal(await page.getByText(/Ожидается согласие|Интизори розигӣ|TJS/).count(),0);
   assert.equal(await page.getByRole("button",{name:/Оплатить|Пардохт кардан|Подтвердить доставку|Тасдиқи расонидан/}).count(),0);
   assert.equal(postKeys.length,before); await overflow();
  } finally {handoverForRead=null;}
 });
 await verify("S07.01f / C09 accepted current fee is direct to carrier only",async()=>{
  handoverForRead={pickup:{status:"delivery_requested",...noWarehouse},
    delivery:{state:"delivery_consented",quoted_fee:2300,consented_fee:2300},receipt:null};
  try {
   const before=postKeys.length;
   await openHandover(); await byText("Расонидан ба хона","Доставка домой").click();
   await page.getByText(ru?"Условия доставки приняты":"Шартҳои расонидан қабул шуданд",{exact:true}).waitFor();
   await page.getByText("23.00 TJS",{exact:true}).waitFor();
   await page.getByText(/Оплатите доставку напрямую|Пардохти расониданро ҳангоми/).waitFor();
   assert.equal(await page.getByRole("button",{name:/Оплатить|Пардохт кардан/}).count(),0);
   assert.equal(postKeys.length,before); await overflow();
  } finally {handoverForRead=null;}
 });
 await verify("S07.01f / C09 accepted zero fee is not a payment instruction",async()=>{
  handoverForRead={pickup:{status:"delivery_requested",...noWarehouse},
    delivery:{state:"delivery_consented",quoted_fee:0,consented_fee:0},receipt:null};
  try {
   await openHandover(); await byText("Расонидан ба хона","Доставка домой").click();
   await page.getByText(ru?"Условия доставки приняты":"Шартҳои расонидан қабул шуданд",{exact:true}).waitFor();
   await page.getByText("0.00 TJS",{exact:true}).waitFor();
   assert.equal(await page.getByText(/Оплатите доставку напрямую|Пардохти расониданро ҳангоми/).count(),0);
   assert.equal(await page.getByRole("button",{name:/Оплатить|Пардохт кардан/}).count(),0);
   await overflow();
  } finally {handoverForRead=null;}
 });
 await verify("S07.01g / C09 unknown dispatch is pending without pickup or repeat",async()=>{
  handoverForRead={pickup:{status:"delivery_outcome_unknown",...noWarehouse},
    delivery:{state:"dispatch_outcome_unknown",quoted_fee:null,consented_fee:null},receipt:null};
  const assertPending=async()=>{
   const notice=page.getByRole("status").filter({hasText:unverifiedDispatch});
   await notice.getByText(unverifiedDispatch,{exact:true}).waitFor({timeout:3000});
   assert.equal(await notice.evaluate(el=>el.classList.contains("bg-jade-soft")),false);
   assert.equal(await page.getByText(confirmedDispatch,{exact:true}).count(),0);
   assert.equal(await page.getByText(/TJS|Посылку можно забрать|Борро гирифта метавонед/).count(),0);
   assert.equal(await page.getByRole("button",{name:/Повторить|Аз нав кӯшиш кардан|Перейти на самовывоз|Ба худгирӣ|Оплатить|Пардохт кардан/}).count(),0);
  };
  try {
   const before=postKeys.length;
   await openHandover(); await assertPending();
   await byText("Ҳолати расонидан","Статус доставки").click(); await assertPending();
   assert.equal(await byText("Тамос бо дастгирӣ","Связаться с поддержкой","link").getAttribute("href"),ru?"/ru/support":"/support");
   assert.equal(postKeys.length,before); await overflow();
  } finally {handoverForRead=null;}
 });
 await verify("S07.01g / C09 verified dispatch remains explicitly confirmed",async()=>{
  handoverForRead={pickup:{status:"delivery_requested",...noWarehouse},
    delivery:{state:"delivery_dispatched",quoted_fee:2300,consented_fee:2300},receipt:null};
  try {
   await openHandover(); await byText("Расонидан ба хона","Доставка домой").click();
   await page.getByText(confirmedDispatch,{exact:true}).waitFor();
   await page.getByText("23.00 TJS",{exact:true}).waitFor();
   assert.equal(await page.getByText(unverifiedDispatch,{exact:true}).count(),0);
   await overflow();
  } finally {handoverForRead=null;}
 });
 await verify("S07.01g / C09 no carrier request is not uncertain dispatch",async()=>{
  handoverForRead={pickup:{status:"pending_readiness",...noWarehouse},delivery:null,receipt:null};
  try {
   await openHandover();
   await page.getByRole("status").getByText(ru?"Готовность посылки пока не подтверждена.":"Омодагии бор ҳанӯз тасдиқ нашудааст.",{exact:true}).waitFor();
   assert.equal(await page.getByText(unverifiedDispatch,{exact:true}).count(),0);
   assert.equal(await page.getByText(confirmedDispatch,{exact:true}).count(),0);
   assert.equal(await page.getByRole("button",{name:/Ҳолати расонидан|Статус доставки|Расонидан ба хона|Доставка домой/}).count(),0);
   await overflow();
  } finally {handoverForRead=null;}
 });
 await verify("S07.01f-g / C09 canonical carrier delivery pending, explicit retry and versioned consent", async()=>{
  const endpoint=page.getByTestId("reviewed-carrier-delivery");
  const posts=[];
  const open=async(pattern)=>{await openHandover();await page.getByRole("button",{name:pattern}).click();await endpoint.waitFor();};
  handoverForRead={pickup:{status:"ready_for_pickup",...noWarehouse,warehouse_name:"Fixture warehouse",warehouse_address:"Fixture warehouse address"},
    delivery:null,receipt:null,reviewed_delivery:{phase:"request_option",release_revision:2,order_revision:5,parcel_revision:3,
      carrier_name:"Fixture Cargo",addresses:[{id:"fixture-address",revision:7,label:"Fixture Dushanbe"}]}};
  const quote={revision:2,fee_minor:2300,terms_tj:"Шарти карго",terms_ru:"Условия карго",expires_at:UNTIL};
  const project=(reviewed_delivery,delivery)=>{handoverForRead={receipt:null,
      pickup:{status:"delivery_requested",...noWarehouse},reviewed_delivery,delivery};};
  reviewedDeliveryWrite=async(route,send)=>{
    const request=route.request(),body=request.postDataJSON();
    posts.push({key:request.headers()["idempotency-key"],body});
    if(posts.length===1)return route.fulfill({status:503,json:{error:{code:"unavailable"}}});
    if(body.action==="request"){
      project({phase:"carrier_pending"},{state:"delivery_quote_pending_consent",quoted_fee:null,consented_fee:null});
      return send({phase:"carrier_pending",revision:1});
    }
    project({phase:"delivery_consented",quote},{state:"delivery_consented",quoted_fee:2300,consented_fee:2300});
    return send({phase:"delivery_consented",revision:3});
  };
  try{
    await open(/Расонидан ба хона|Доставка домой/);
    const request=page.getByTestId("reviewed-delivery-request");
    assert.equal(await request.isDisabled(),true);
    await endpoint.getByRole("combobox").selectOption("fixture-address");await request.click();
    await endpoint.getByRole("alert").waitFor();
    assert.equal(posts.length,1);
    await endpoint.getByRole("combobox").selectOption("fixture-address");await request.click();
    await endpoint.getByRole("status").getByText(/Дархост сабт шуд|Запрос принят/).waitFor();
    assert.deepEqual(posts[0],posts[1]);assert.match(posts[0].key,/^[A-Za-z0-9_-]{8,128}$/);
    assert.deepEqual(posts[1].body,{action:"request",release_revision:2,order_revision:5,parcel_revision:3,
      address_id:"fixture-address",address_revision:7});
    assert.equal(await endpoint.getByText(/TJS/).count(),0);
    project({phase:"awaiting_consent",carrier_name:"Fixture Cargo",address_label:"Fixture Dushanbe",intent_revision:2,quote},
      {state:"delivery_quote_pending_consent",quoted_fee:2300,consented_fee:null});
    await open(/Расонидан ба хона|Доставка домой/);
    await endpoint.getByText(ru?"Условия карго":"Шарти карго",{exact:true}).waitFor();
    await endpoint.getByText("23.00 TJS",{exact:true}).waitFor();
    await page.getByTestId("reviewed-delivery-accept").click();
    await endpoint.getByRole("status").getByText(/Шартҳо қабул шуданд|Условия приняты/).waitFor();
    assert.equal(posts.length,3);assert.notEqual(posts[1].key,posts[2].key);
    assert.deepEqual(posts[2].body,{action:"accept",intent_revision:2,quote_revision:2,accept_direct_carrier_fee_and_terms:true});
    assert.equal(await endpoint.getByRole("button",{name:/Оплатить|Пардохт кардан/}).count(),0);await overflow();
  }finally{reviewedDeliveryWrite=null;handoverForRead=null;}
 });
 await verify("S07.01g / C09 canonical unknown and later confirmed carrier dispatch",async()=>{
  const panel=page.getByTestId("reviewed-carrier-delivery");
  handoverForRead={pickup:{status:"delivery_outcome_unknown",...noWarehouse},receipt:null,
    reviewed_delivery:{phase:"dispatch_outcome_unknown"},delivery:{state:"dispatch_outcome_unknown",quoted_fee:null,consented_fee:null}};
  try {
    const before=postKeys.length;
    await openHandover();await byText("Ҳолати расонидан","Статус доставки").click();
    await panel.getByRole("status").getByText(/Не повторяйте запрос|Дархостро такрор накунед/).waitFor();
    assert.equal(await panel.getByText(/TJS/).count(),0);assert.equal(await panel.getByRole("button").count(),0);
    handoverForRead={pickup:{status:"delivery_requested",...noWarehouse},receipt:null,
      reviewed_delivery:{phase:"delivery_dispatched",fee_minor:2300},delivery:{state:"delivery_dispatched",quoted_fee:2300,consented_fee:2300}};
    await openHandover();await byText("Расонидан ба хона","Доставка домой").click();
    await panel.getByRole("status").getByText(/Перевозчик подтвердил|Карго ирсоли/).waitFor();
    await panel.getByText("23.00 TJS",{exact:true}).waitFor();
    assert.equal(await panel.getByRole("button").count(),0);assert.equal(postKeys.length,before);await overflow();
  }finally{handoverForRead=null;}
 });
 await verify("S07.01g / C09 verified no dispatch preserves buyer pickup choice",async()=>{
  const panel=page.getByTestId("reviewed-carrier-delivery");
  const saved=[];
  handoverForRead={pickup:{status:"delivery_outcome_unknown",...noWarehouse},receipt:null,
    reviewed_delivery:{phase:"pickup_option",intent_revision:8},delivery:{state:"cancelled_verified",quoted_fee:null,consented_fee:null}};
  reviewedDeliveryWrite=async(route,send)=>{
    saved.push(route.request().postDataJSON());
    handoverForRead={delivery:{state:"cancelled_verified",quoted_fee:null,consented_fee:null},receipt:null,
      pickup:{status:"ready_for_pickup",...noWarehouse,warehouse_name:"Fixture verified pickup",warehouse_address:"Fixture pickup address"}};
    return send({phase:"pickup_selected",revision:9});
  };
  try{
    await openHandover();
    assert.equal(await page.getByText("Fixture verified pickup",{exact:true}).count(),0);
    await byText("Ҳолати расонидан","Статус доставки").click();
    await panel.getByRole("status").getByText(/бор барои расонидан ирсол нашудааст|посылка не отправлена на доставку/).waitFor();
    assert.equal(await panel.getByText(/TJS/).count(),0);
    assert.equal(saved.length,0);
    await panel.getByRole("button",{name:/Худгириро интихоб мекунам|Выбрать самовывоз/}).click();
    await page.getByText("Fixture verified pickup",{exact:true}).waitFor();
    assert.deepEqual(saved,[{action:"choose_pickup",intent_revision:8,confirmed_warehouse_pickup:true}]);await overflow();
  }finally{handoverForRead=null;reviewedDeliveryWrite=null;}
 });
 await verify("S07.01g / A04.3 canonical owner records same-parcel carrier evidence",async()=>{
  const saved=[];
  const panel=page.getByTestId("owner-reviewed-carrier");
  ownerReviewedRead={parcel:{code:parcel.code,tracking_code:null,arrived_at:DATE,quantity:2,has_evidence:true},
    release:{state:"delivery_requested",warehouse_name:"Fixture warehouse",mode:"carrier_delivery",handed_over_at:null,has_evidence:false,seller_freight_paid:false},
    delivery:{state:"delivery_quote_pending_consent",consent_confirmed:false,accepted_fee_minor:null},receipt:null,
    reviewed_delivery:{phase:"carrier_pending",intent_revision:1,recipient:{name:"Fixture recipient",phone:"00012345",street:"Fixture street",locality:"Fixture city"},
      request_proof:null,quote:null}};
  ownerReviewedWrite=async(route,send)=>{
    const request=route.request(),body=request.postDataJSON();
    saved.push({key:request.headers()["idempotency-key"],body});
    const previous=ownerReviewedRead.reviewed_delivery;
    if(body.action==="request_sent"){
      ownerReviewedRead.reviewed_delivery={...previous,phase:"carrier_pending",intent_revision:2,request_proof:body.request_proof};
      return send({phase:"carrier_pending",revision:2});
    }
    ownerReviewedRead.reviewed_delivery={...previous,phase:"awaiting_consent",intent_revision:3,request_proof:body.request_proof,
      quote:{revision:1,fee_minor:body.fee_minor,terms_tj:body.terms_tj,terms_ru:body.terms_ru,expires_at:body.expires_at}};
    return send({phase:"awaiting_consent",revision:3});
  };
  try{
    await goto("/admin/batches",true);await page.getByRole("button",{name:/BATCH-FIXTURE/}).click();
    await page.getByRole("button",{name:/PARCEL-FIXTURE/}).click();
    await page.getByRole("button",{name:"Етказиш",exact:true}).click();
    await panel.getByRole("status").getByText("Каргога сўров юборилгани ҳали қайд этилмаган",{exact:true}).waitFor();
    assert.equal(await panel.getByText("Fixture street",{exact:false}).isVisible(),false);
    await panel.locator("summary").click();await panel.getByText("Fixture street",{exact:false}).waitFor();
    const request="ev_"+"R".repeat(22),proof="ev_"+"Q".repeat(22);
    const button=panel.getByRole("button",{name:"Далилни қайд этиш"});
    assert.equal(await panel.getByLabel("Карго оладиган нарх (TJS)").count(),0);
    await panel.getByLabel("Каргога тегишли далил рақами").fill(request);
    assert.equal(await button.isDisabled(),true);await panel.getByRole("checkbox").check();await button.click();
    await panel.getByLabel("Карго оладиган нарх (TJS)").fill("23.00");
    await panel.getByLabel("Тожикча шартлар").fill("Шарти карго");
    await panel.getByLabel("Русча шартлар").fill("Условия карго");
    const expiry=new Date(Date.now()+86400000);
    const local=new Date(expiry.getTime()-expiry.getTimezoneOffset()*60000).toISOString().slice(0,16);
    await panel.getByLabel("Карго таклифи муддати (қурилма вақти)").fill(local);
    await panel.getByLabel("Каргога тегишли далил рақами").fill(proof);
    assert.equal(await button.isDisabled(),true);await panel.getByRole("checkbox").check();await button.click();
    await panel.getByRole("status").getByText("Мижоз розилиги кутилмоқда",{exact:true}).waitFor();
    assert.equal(saved.length,2);assert.match(saved[0].key,/^[A-Za-z0-9_-]{8,128}$/);
    assert.notEqual(saved[0].key,saved[1].key);
    assert.deepEqual(saved[0].body,{action:"request_sent",intent_revision:1,request_proof:request,confirmed_same_carrier_parcel_and_destination:true});
    assert.deepEqual(saved[1].body,{action:"quote",intent_revision:2,fee_minor:2300,terms_tj:"Шарти карго",terms_ru:"Условия карго",
      expires_at:new Date(local).toISOString(),request_proof:request,quote_proof:proof,confirmed_same_carrier_parcel_and_destination:true});
    await overflow();
  }finally{ownerReviewedRead=null;ownerReviewedWrite=null;}
 });
 await verify("S04.01g / C10.4",async()=>{
  await goto("/orders/"+REF);
  await byText("Дидани муроҷиатҳои баргардонӣ","Посмотреть обращения о возврате").click();
  await page.waitForURL(new RegExp("returns\\?order="+REF));
  await byText("Дидани дархост","Посмотреть запрос").click();
  const detail=get("shop-return-detail"); await detail.waitFor();
  await detail.getByText(ru?"Возврат денег пока не подтверждён.":"Баргардонии маблағ ҳанӯз тасдиқ нашудааст.").waitFor();
  assert.equal(await detail.getByText(/\+\d+ TJS/).count(),0);
 });
 await verify("C10.3 / pre-receipt draft, resume and no case submission",async()=>{
  const before=postKeys.length, launch=get("shop-open-remedy-draft"), draft=get("shop-remedy-draft");
  await goto("/orders/"+REF);
  await launch.click();
  await draft.getByRole("heading",{name:/Дархости баргардонӣ|Запрос на возврат/}).waitFor();
  assert.equal(await draft.getByRole("radio",{name:/Мол осеб дидааст|Товар повреждён/}).count(),0);
  await draft.getByRole("radio",{name:/Таъхир ё нарасидани мол|Задержка или недоставка/}).check();
  const note=draft.getByRole("textbox");
  await note.fill("Synthetic timing draft");
  assert.equal(await draft.locator('input[type="file"]').count(),0);
  assert.equal(await draft.getByRole("button",{name:/Фиристодани дархост|Отправить запрос/}).count(),0);
  assert.equal(await draft.getByTestId("shop-remedy-support").getAttribute("href"),ru?"/ru/support":"/support");
  await byText("Бозгашт","Назад").click();
  await launch.waitFor();
  await page.waitForFunction(()=>globalThis.document.activeElement?.getAttribute("data-testid")==="shop-open-remedy-draft");
  await launch.click(); await note.waitFor(); assert.equal(await note.inputValue(),"Synthetic timing draft");
  const other=draft.getByRole("radio",{name:/^Дигар$|^Другое$/});
  const delay=draft.getByRole("radio",{name:/Таъхир ё нарасидани мол|Задержка или недоставка/});
  await other.check();
  assert.equal(await note.inputValue(),"");
  await note.fill("Synthetic other draft");
  await delay.check();
  assert.equal(await note.inputValue(),"Synthetic timing draft");
  await other.check();
  assert.equal(await note.inputValue(),"Synthetic other draft");
  assert.equal(postKeys.length,before);
  await overflow();
 });
 await verify("C10.3 / received-only evidence question and no-photo support",async()=>{
  const before=postKeys.length, launch=get("shop-open-remedy-draft"), draft=get("shop-remedy-draft");
  receivedForRemedy=true;
  try {
   await goto("/orders/"+REF); await launch.click();
   assert.equal(await draft.getByRole("radio",{name:/Таъхир ё нарасидани мол|Задержка или недоставка/}).count(),0);
   const damaged=draft.getByRole("radio",{name:/Мол осеб дидааст|Товар повреждён/});
   const defective=draft.getByRole("radio",{name:/Мол нуқсон дорад|Товар с дефектом/});
   const noPhoto=draft.getByRole("checkbox",{name:/Акс гирифта наметавонам|Не могу сделать фото/});
   const note=draft.getByRole("textbox");
   await damaged.check();
   await note.fill("Synthetic damage draft");
   await noPhoto.check();
   await draft.getByText(/бе акс ҳам|и без фото/).waitFor();
   assert.equal(await draft.locator('input[type="file"]').count(),0);
   assert.equal(await draft.getByTestId("shop-remedy-support").getAttribute("href"),ru?"/ru/support":"/support");
   await draft.getByRole("radio",{name:/^Дигар$|^Другое$/}).check();
   assert.equal(await draft.getByRole("checkbox").count(),0);
   assert.equal(await note.inputValue(),"");
   await defective.check();
   assert.equal(await noPhoto.isChecked(),false);
   await damaged.check();
   assert.equal(await note.inputValue(),"Synthetic damage draft");
   assert.equal(await noPhoto.isChecked(),true);
   await draft.getByText(/бе акс ҳам|и без фото/).waitFor();
   assert.equal(postKeys.length,before);
   await overflow();
  } finally {receivedForRemedy=false;}
 });
 await verify("C10.3 / no-photo support returns to the same private draft",async()=>{
  const before=postKeys.length, launch=get("shop-open-remedy-draft"), draft=get("shop-remedy-draft");
  const support=draft.getByTestId("shop-remedy-support");
  const damaged=draft.getByRole("radio",{name:/Мол осеб дидааст|Товар повреждён/});
  const noPhoto=draft.getByRole("checkbox",{name:/Акс гирифта наметавонам|Не могу сделать фото/});
  const note=draft.getByRole("textbox"), marker="Synthetic private support draft";
  receivedForRemedy=true;
  try {
   await goto("/orders/"+REF);
   await launch.click(); await damaged.check(); await note.fill(marker); await noPhoto.check();
   await support.click();
   await page.locator('[data-shop-account-board="/support"]').waitFor();
   assert.equal(new URL(page.url()).search,"");
   assert.equal(await page.getByText(marker,{exact:true}).count(),0);
   await byText("Бозгашт","Назад").click();
   await page.waitForURL(new RegExp("/orders/"+REF+"$"),{timeout:4000});
   await draft.waitFor({timeout:4000});
   assert.equal(await damaged.isChecked(),true);
   assert.equal(await noPhoto.isChecked(),true);
   assert.equal(await note.inputValue(),marker);
   assert.equal(await page.evaluate(text=>[globalThis.localStorage,globalThis.sessionStorage].some(storage=>Object.values(storage).some(value=>value.includes(text))),marker),false);
   await support.click();
   await page.locator('[data-shop-account-board="/support"]').waitFor();
   await page.goBack();
   await draft.waitFor({timeout:4000});
   assert.equal(await note.inputValue(),marker);
   assert.equal(postKeys.length,before);
  } finally {receivedForRemedy=false;}
 });
 await verify("C10.3 / retry after a transient Support Back read keeps the same verified draft",async()=>{
  const before=postKeys.length, launch=get("shop-open-remedy-draft"), draft=get("shop-remedy-draft");
  const damaged=draft.getByRole("radio",{name:/Мол осеб дидааст|Товар повреждён/});
  const noPhoto=draft.getByRole("checkbox",{name:/Акс гирифта наметавонам|Не могу сделать фото/});
  const note=draft.getByRole("textbox"), marker="Synthetic note after retry";
  receivedForRemedy=true;
  try {
   await goto("/orders/"+REF); await launch.click();
   await damaged.check(); await note.fill(marker); await noPhoto.check();
   await draft.getByTestId("shop-remedy-support").click();
   await page.locator('[data-shop-account-board="/support"]').waitFor();
   assert.equal(await page.evaluate(text=>decodeURI(globalThis.location.href).includes(text)||JSON.stringify(globalThis.history.state).includes(text),marker),false);
   remedyOrderReadFailures=1;
   await byText("Бозгашт","Назад").click();
   await page.getByText(/Маълумоти фармоиш бор нашуд|Не удалось загрузить данные заказа/).waitFor();
   assert.equal(await draft.count(),0);
   assert.equal(await launch.count(),0);
   await byText("Аз нав кӯшиш кардан","Повторить").click();
   await draft.waitFor({timeout:4000});
   assert.equal(await damaged.isChecked(),true);
   assert.equal(await noPhoto.isChecked(),true);
   assert.equal(await note.inputValue(),marker);
   assert.equal(postKeys.length,before);
  } finally { receivedForRemedy=false; remedyOrderReadFailures=0; }
 });
 await verify("C10.3 / support return discards draft after order, account or session changes",async()=>{
  const before=postKeys.length, launch=get("shop-open-remedy-draft"), draft=get("shop-remedy-draft");
  const support=draft.getByTestId("shop-remedy-support"), note=draft.getByRole("textbox");
  const receivedReason=/Мол осеб дидааст|Товар повреждён/;
  const delayReason=/Таъхир ё нарасидани мол|Задержка или недоставка/;
  try {
   for(const change of ["order", "account", "session"]){
    fixtureCustomer="fixture-owner";
    receivedForRemedy=true;
    await goto("/orders/"+REF); await launch.click();
    await draft.getByRole("radio",{name:receivedReason}).check();
    await note.fill("Synthetic discarded support draft");
    await support.click();
    await page.locator('[data-shop-account-board="/support"]').waitFor();
    if(change==="order") receivedForRemedy=false;
    else {
     if(change==="account") fixtureCustomer="fixture-owner-replacement";
     const refreshed=page.waitForResponse(response=>response.url().endsWith("/api/v1/auth/session"));
     await page.evaluate(()=>globalThis.dispatchEvent(new globalThis.Event("online"))); await refreshed;
    }
    await byText("Бозгашт","Назад").click();
    await launch.waitFor();
    assert.equal(await draft.count(),0);
    await launch.click();
    assert.equal(await draft.getByRole("radio",{checked:true}).count(),0);
    if(change==="order"){
     assert.equal(await draft.getByRole("radio",{name:receivedReason}).count(),0);
     await draft.getByRole("radio",{name:delayReason}).check();
    }else await draft.getByRole("radio",{name:receivedReason}).check();
    assert.equal(await note.inputValue(),"");
   }
   assert.equal(postKeys.length,before);
  } finally {receivedForRemedy=false; fixtureCustomer="fixture-owner";}
 });
 await verify("C10.3 / support preserves ordinary navigation and never persists a draft across refresh",async()=>{
  const launch=get("shop-open-remedy-draft"), draft=get("shop-remedy-draft"), back=byText("Бозгашт","Назад");
  const support=draft.getByTestId("shop-remedy-support");
  const other=draft.getByRole("radio",{name:/^Дигар$|^Другое$/});
  const mark="Synthetic tab-only draft", note=draft.getByRole("textbox");
  await goto("/orders");
  await byText("Пайгирӣ","Отследить").click();
  await launch.click(); await other.check(); await note.fill(mark);
  await support.click();
  await page.locator('[data-shop-account-board="/support"]').waitFor();
  await back.click(); await note.waitFor();
  assert.equal(await note.inputValue(),mark);
  await back.click(); await launch.waitFor();
  await back.click(); await page.waitForURL(/\/orders$/);
  assert.equal(await draft.count(),0);
  await goto("/orders/"+REF); await launch.click(); await other.check(); await note.fill(mark);
  await support.click();
  await page.locator('[data-shop-account-board="/support"]').waitFor();
  await page.reload();
  await back.click(); await launch.waitFor();
  assert.equal(await draft.count(),0);
  await launch.click(); await other.check(); assert.equal(await note.inputValue(),"");
  await goto("/support");
  await page.locator('[data-shop-account-board="/support"]').waitFor();
  await back.click();
  await page.locator('[data-shop-account-board="/profile"]').waitFor();
  assert.equal(await draft.count(),0);
 });
 await verify("C10.3 / mismatched order and signed-out session hide draft",async()=>{
  const launch=get("shop-open-remedy-draft");
  mismatchedRemedyRef=true;
  try {
   await goto("/orders/"+REF);
   await page.getByText(/Маълумоти фармоиш бор нашуд|Не удалось загрузить данные заказа/).waitFor();
   assert.equal(await launch.count(),0);
  } finally {mismatchedRemedyRef=false;}
  guest=true;
  try {
   await goto("/orders/"+REF); await byText("Ворид шудан","Войти").waitFor();
   assert.equal(await launch.count(),0);
  } finally {guest=false;}
 });
 await verify("C14.2 / C14.3-L / storefront not navy",async()=>{
  await goto("/settings/account");
  await page.locator('[data-shop-account-settings="account"]').waitFor();
  assert.equal(await get("admin").count(),0);
  await goto("/settings/about");
  await get("shop-about-guide").waitFor(); await overflow();
 });
 await verify("C15.2 / C15.3 / C15.4 / C15.4-R",async()=>{
  await goto("/payments");
  const panel=page.locator("[data-payment-history=ready]"); await panel.waitFor();
  assert.equal(await panel.getByRole("button").filter({hasText:/^(Ҳама|Пардохт|Бозпас|Все|Платежи|Возвраты)$/}).count(),3);
  const payment=ru?"Платежи":"Пардохт";
  await panel.getByRole("button",{name:payment,exact:true}).click();
  await panel.getByRole("button",{name:/−29 TJS/}).click();
  await page.locator("[data-payment-history-detail=payment]").waitFor();
  await byText("Бозгашт","Назад").last().click();
  await panel.getByRole("button",{name:ru?"Возвраты":"Бозпас",exact:true}).click();
  await panel.getByRole("button",{name:/\+11 TJS/}).click();
  await page.locator("[data-payment-history-detail=refund]").waitFor(); await overflow();
 });
 await verify("guest cannot view C07.3 / no browser errors",async()=>{
  guest=true; await goto("/orders/"+REF);
  await byText("Ворид шудан","Войти").waitFor();
  assert.equal(await get("shop-open-payment-result").count(),0);
  guest=false; assert.equal(errs.length,0,errs.join(" | "));
 });
 await context.close();
}
(async()=>{
 const chrome = process.env.SHOP_FIXTURE_CHROME_CHANNEL ? { channel: process.env.SHOP_FIXTURE_CHROME_CHANNEL } : {};
 const webkitOptions = process.env.SHOP_FIXTURE_WEBKIT_BIN ? { executablePath: process.env.SHOP_FIXTURE_WEBKIT_BIN } : {};
 const c=await chromium.launch({ ...chrome, headless:true });
 try { await run(c,390,false); await run(c,1280,true); } finally { await c.close(); }
 const w=await webkit.launch({ ...webkitOptions, headless:true });
 try { await run(w,390,true); } finally { await w.close(); }
 assert.ok(all.length, "no fixture matched SHOP_FIXTURE_CASE");
 if (OUT) writeFileSync(join(OUT,"results.json"),JSON.stringify(all,null,2)+"\n");
 for(const x of all)console.log(x.join(" | "));
 process.exitCode=all.some(x=>x[4]==="FAIL")?1:0;
})().catch(e=>{console.error(e);process.exit(1)});

import { readFunnelSources } from "../src/analytics/funnel-sources";
import { DEFAULT_RESUBMISSION_GUIDANCE, rejectReceiptSubmission } from "../src/payments/reconcile";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { customerInboxSchema } from "@hsk-ai-shop/shared";
import { panelDoor } from "./panel-door";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { beginLogin,beginRegistration,createEnrollmentGrant,finishLogin,finishRegistration } from "../src/auth/operator";
import { updateFinanceSettings } from "../src/finance/capacity";
import { createReceivingMethod } from "../src/payments/instructions";
import { FakePasskey } from "./fake-authenticator";
import { CURRENT_LEGAL_DOCS } from "../src/auth/terms";
import { app } from "../src/index";
import { updateSavedAddress } from "../src/profile/addresses";
import { submitCustomInquiry } from "../src/inquiry";
import { stagePendingNotificationBinding, verifyAndSwitchNotificationDestination } from "../src/notifications/channels";
import { projectCommittedShopOrderNotices } from "../src/notifications/order-projector";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { updateBankRates } from "../src/pricing/bank-rates";

let db: D1Database;
let mf: Miniflare;
const owner = "quote-contract-owner";
const customer = "quote-contract-customer";
const stranger = "quote-contract-stranger";
const now = () => new Date(Date.now()).toISOString();
const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const evidence = (suffix: string) => `ev_${suffix.padEnd(22, "0")}`;
const fxEvidence = evidence("fx");
const givenRefundKey=("abcdef0123456789").repeat(4);
const terms = evidence("terms"), seller = evidence("seller"), carrier = evidence("carrier"), link = evidence("locality"), supplier = evidence("supplier");
const locality = "loc_synthetic-route";
const service = "csv_synthetic-service";
const coverage = "clc_synthetic-coverage";

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, [owner]);
  for (const id of [customer, stranger]) {
    const time = now();
    await db.prepare(`INSERT INTO customers (id,status,terms_version,privacy_version,acknowledged_at,created_at,updated_at)
      VALUES (?,'active',?,?,?,?,?)`).bind(id, CURRENT_LEGAL_DOCS.termsVersion, CURRENT_LEGAL_DOCS.privacyVersion, time, time, time).run();
  }
  const staged = await stagePendingNotificationBinding(db, {
    customerId: customer, channel: "telegram", destinationKey: "tg-quote-synthetic", evidenceRef: "ev-synthetic", evidenceProof: "fixture-proof",
  });
  if (!staged.staged) throw new Error("fixture channel not created");
  const active = await verifyAndSwitchNotificationDestination(db, {
    customerId: customer, pendingBindingId: staged.bindingId, expectedRevision: 0,
    verificationEvidenceRef: "ev-verification-synthetic", verificationProof: "fixture-verified-channel",
  });
  if (!active.switched) throw new Error("fixture channel not verified");
});
afterEach(async () => { await mf?.dispose(); });

async function seedEvidence() {
  for (const [id, kind] of [[terms, "supplier_document"], [seller, "supplier_document"], [carrier, "delivery_proof"],
    [link, "delivery_proof"], [supplier, "supplier_document"], [fxEvidence,"supplier_document"]] as const) {
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,?,'owner',?,'application/pdf',40,?,?,?)`).bind(id, kind, owner, "1".repeat(64), `evidence/${id}`, `fixture-${id}`).run();
  }
}
async function approveContracts(collect:boolean, carrierDelivery=false, termsRecorded=false) {
  if (!termsRecorded) await db.prepare(`INSERT INTO custom_checkout_policy_versions (version,seller_legal_name,terms_tj,terms_ru,reviewed_by_scholar_and_lawyer,terms_evidence_ref,seller_evidence_ref,approved_by,effective_at,valid_until,entrusted_freight_approved,payment_collection_approved)
    VALUES (1,'Isolated fixture seller','Шартҳои санҷишӣ','Условия изолированного теста',1,?,?,?,?,?,1,?)`).bind(terms, seller, owner, at(-2), at(100), collect?1:0).run();
  await db.prepare(`INSERT INTO localities (id, code, name_tj, name_ru, region_type, actor_ref, last_operation_key)
    VALUES (?,'fixture-city','Шаҳр','Город','city',?,'locality-fixture-001')`).bind(locality, owner).run();
  await db.prepare(`INSERT INTO carrier_services (id,provider_code,provider_name,service_mode,status,billing_basis,tariff_rate_minor,tariff_currency,
    eta_min_days,eta_max_days,pickup_warehouse_address,pickup_contact,evidence_ref,actor_ref,last_operation_key,supports_last_mile)
    VALUES (?,'fixture-provider','Private fixture carrier','ordinary','active','flat_parcel',100,'TJS',6,9,'Warehouse #1','Not a real contact',?,?,'carrier-fixture-001',?)`)
    .bind(service, carrier, owner,carrierDelivery?1:0).run();
  await db.prepare(`INSERT INTO carrier_service_versions (id,carrier_service_id,version,status,billing_basis,tariff_rate_minor,tariff_currency,
    min_charge_minor,eta_min_days,eta_max_days,pickup_warehouse_address,evidence_ref,actor_ref)
    VALUES ('cvr_synthetic-version',?,1,'active','flat_parcel',100,'TJS',0,6,9,'Warehouse #1',?,?)`).bind(service,carrier,owner).run();
  await db.prepare(`INSERT INTO carrier_locality_coverage (id,carrier_service_id,locality_id,pickup_point_name,pickup_point_address,actor_ref,last_operation_key,supports_last_mile)
    VALUES (?,?,?,'Test Pickup','Warehouse #1',?,'coverage-fixture-001',?)`).bind(coverage, service, locality, owner,carrierDelivery?1:0).run();
  await db.prepare(`INSERT INTO custom_checkout_locality_links (delivery_locality_id,carrier_locality_id,evidence_ref,approved_by,enabled,revision)
    VALUES ('loc_dushanbe',?,?,?,1,1)`).bind(locality, link, owner).run();
}

async function approveAlternativePickup() {
  const proofs = ["kh-carrier", "kh-link", "kh-route"].map(evidence);
  const [cargoDoc, linkDoc, routeDoc] = proofs;
  for (const id of proofs) {
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,'delivery_proof','owner',?,'application/pdf',40,?,?,?)`).bind(id, owner, "7".repeat(64), `evidence/${id}`, `pickup-fixture-${id}`).run();
  }
  await db.prepare(`INSERT INTO localities (id,code,name_tj,name_ru,region_type,actor_ref,last_operation_key)
    VALUES ('loc_fixture_kh','fixture-khujand','Хуҷанд','Худжанд','city',?,'fixture-kh-city')`).bind(owner).run();
  await db.prepare(`INSERT INTO carrier_services (id,provider_code,provider_name,service_mode,status,billing_basis,tariff_rate_minor,tariff_currency,
    eta_min_days,eta_max_days,pickup_warehouse_address,pickup_contact,evidence_ref,actor_ref,last_operation_key)
    VALUES ('csv_fixture_kh','kh-fixture','Fixture carrier Khujand','ordinary','active','flat_parcel',550,'TJS',8,12,
      'Fixture alternate warehouse','No real contact',?,?,'fixture-kh-service')`).bind(cargoDoc,owner).run();
  await db.prepare(`INSERT INTO carrier_service_versions (id,carrier_service_id,version,status,billing_basis,tariff_rate_minor,tariff_currency,
    min_charge_minor,eta_min_days,eta_max_days,pickup_warehouse_address,evidence_ref,actor_ref)
    VALUES ('cvr_fixture_kh','csv_fixture_kh',1,'active','flat_parcel',550,'TJS',0,8,12,'Fixture alternate warehouse',?,?)`).bind(cargoDoc,owner).run();
  await db.prepare(`INSERT INTO carrier_locality_coverage (id,carrier_service_id,locality_id,pickup_point_name,pickup_point_address,actor_ref,last_operation_key)
    VALUES ('clc_fixture_kh','csv_fixture_kh','loc_fixture_kh','Fixture Alternate Pickup','Fixture alternate warehouse',?,'fixture-kh-coverage')`).bind(owner).run();
  await db.prepare(`INSERT INTO custom_checkout_locality_links (delivery_locality_id,carrier_locality_id,evidence_ref,approved_by,enabled,revision)
    VALUES ('loc_khujand','loc_fixture_kh',?,?,1,1)`).bind(linkDoc,owner).run();
  await db.prepare(`INSERT INTO carrier_service_reviews (id,carrier_id,version,proof_ref,verified_by,effective_at)
    VALUES ('csr_fixture_kh','csv_fixture_kh',1,?,?,?)`).bind(cargoDoc,owner,at(-1)).run();
  await db.prepare(`INSERT INTO carrier_route_reviews (id,coverage_id,coverage_revision,carrier_service_id,carrier_version,delivery_locality_id,
    carrier_locality_revision,location_link_revision,location_link_proof,proof_ref,verified_by,effective_at)
    VALUES ('crr_fixture_kh','clc_fixture_kh',1,'csv_fixture_kh',1,'loc_khujand',1,1,?,?,?,?)`).bind(linkDoc,routeDoc,owner,at(-1)).run();
  await db.prepare(`INSERT INTO customer_addresses (id,customer_id,label,recipient_name,contact_phone,locality_id,street_details,delivery_note,is_default)
    VALUES ('fixture-kh-address',?,'Alternative','Fixture Khujand recipient','+992000000042','loc_khujand','PRIVATE ALTERNATE STREET',NULL,0),
      ('fixture-kh-foreign',?,'Other','Other Khujand recipient','+992000000043','loc_khujand',NULL,NULL,0)`).bind(customer,stranger).run();
}

it.each(["unconfigured","partial_excess","exact","refund","refund_parts","refund_during_new_orders_pause","exact_pickup_during_new_orders_pause","exact_carrier_delivery","exact_carrier_delivery_expiry","exact_carrier_delivery_pickup",
  "panel exact","panel refund","panel exact_carrier_delivery","panel unreviewed exact","panel unreviewed refund"])("binds documented exact quote, terms and warehouse recipient; synthetic payment mode %s", async (fixture) => {
  // "panel": the owner does the same work from the single admin panel.
  const throughPanel = fixture.startsWith("panel ");
  // "unreviewed": the owner's own decision of 2027-01-01. Nobody reviewed the terms, and
  // neither the seller nor the bank gave a paper; the record says so, and all the rest is checked as ever.
  const unreviewed = fixture.includes("unreviewed ");
  const fixtureMode = fixture.replace("panel ", "").replace("unreviewed ", "");
  const pauseDuringPickup = fixtureMode === "exact_pickup_during_new_orders_pause";
  const carrierDelivery = fixtureMode.startsWith("exact_carrier_delivery");
  const expiryCarrier = fixtureMode === "exact_carrier_delivery_expiry";
  const noDispatchCarrier = fixtureMode === "exact_carrier_delivery_pickup";
  const mode = pauseDuringPickup || carrierDelivery ? "exact" : fixtureMode;
  const collect = mode !== "unconfigured";
  const pauseDuringRefund = mode === "refund_during_new_orders_pause";
  // Two parts came, not the whole sum, and the buyer cancels.
  const parts = mode === "refund_parts";
  const refundMode = mode === "refund" || pauseDuringRefund || parts;
  const settles = mode === "exact" || (refundMode && !parts);
  const toReturn = parts ? 7000 : 8100;
  await seedEvidence();
  const inquiry = await submitCustomInquiry(db, { customerId: customer, intentKey: "inquiry-contract-checkout-fixture",
    originHost: "browser", description: "Isolated goods", quantity: 2 });
  if (!inquiry.ok) throw new Error(inquiry.errorCode);
  const panel = throughPanel ? await panelDoor(db, owner) : null;
  const ownerToken = panel ?? await issueCredential(db,{kind:"owner",ref:owner,ttlSeconds:3600});
  const customerToken = await issueCredential(db,{kind:"customer",ref:customer,ttlSeconds:3600});
  const strangerToken = await issueCredential(db,{kind:"customer",ref:stranger,ttlSeconds:3600});
  const ref = inquiry.order.orderRef, adminPath = `/api/v1/owner/custom-commerce/quotes/${ref}`;
  const buyerPath = `/api/v1/customer/orders/custom-requests/${ref}/agreement`;
  let bindingKey:string|undefined=givenRefundKey;
  async function call(path: string, token: string, body?: unknown, key?: string, isOwner = true,extra:Record<string,string>={}) {
    const headers: Record<string,string> = { ...(isOwner ? { Cookie: `__Host-hsk_shop_owner=${token}` } : { Authorization: `Bearer ${token}` }) };
    if (body) Object.assign(headers,{ Origin:"http://localhost:5173", "Content-Type":"application/json", "Idempotency-Key":key });
    if (panel && isOwner && token === panel.token) {
      delete headers.Cookie;
      Object.assign(headers, panel.headers);
      const approve = body === undefined ? undefined : path.endsWith("/issuance") ? ["order.issue_reviewed_quote", path.split("/").at(-2) ?? ""]
        : path.endsWith("/refund-destination-review") ? ["refunds.destination_review", path.split("/").at(-2) ?? ""] : undefined;
      if (approve && !extra["X-Step-Up-Receipt"]) {
        const refused = await call(path, token, body, key, true, { "X-Step-Up-Receipt": "not-a-receipt" });
        expect([refused.status, (await refused.json() as { error: { code: string } }).error.code]).toEqual([403, "step_up_required"]);
        extra = { ...extra, "X-Step-Up-Receipt": await panel.approval(approve[0] as string, approve[1] as string, key ?? "", body) };
      }
    }
    return app.request(path,{method:body ? "POST" : "GET",...(body ? {body:JSON.stringify(body)} : {}),headers:{...headers,...extra}},testEnvBindings({SHOP_DB:db, ...panel?.bindings, SHOP_REFUND_DESTINATION_HMAC_KEY: bindingKey,
      ...(carrierDelivery?{SHOP_TEST_REVIEWED_CARRIER_DELIVERY:"true"}:{})}));
  }
  const draft = await call(`${adminPath}/draft`,ownerToken.token,{ expected_order_revision:1,expected_draft_revision:0,
    shipping_estimate_minor:mode==="exact"?0:100,service_fee_minor:mode==="exact"?400:300,tentative_total_minor:8100,expiry_hours:24 },"fixture-draft-create");
  expect(draft.status).toBe(200);
  const sourceBody = {expected_order_revision:1,expected_draft_revision:1,evidence_ref:supplier,source_unit_cost_minor:3500,source_currency:"CNY",
    available_quantity:2,source_url:"https://detail.1688.com/offer/1234567890.html",exact_variant_spec:"Black, 0.5 mm, set of 2",
    observed_at:at(-1),valid_until:at(30),exact_non_discounted_source_reviewed:true,goods_and_shipment_terms_reviewed:true};
  expect((await call(`${adminPath}/issuance/source`,ownerToken.token,{ ...sourceBody,evidence_ref:carrier },"fixture-source-wrong-kind")).status).toBe(409);
  const doc = await call(`${adminPath}/issuance/source`,ownerToken.token,sourceBody,"fixture-source-approved");
  expect(doc.status).toBe(200);
  const prepared = async () => (await (await call("/api/v1/owner/orders",ownerToken.token)).json() as {items:{order_ref:string;quote_prepared:boolean}[]})
    .items.find((item)=>item.order_ref===ref)?.quote_prepared;
  expect(await prepared()).toBe(true);
  const sourceReview = (await doc.json() as {source_review:string}).source_review;
  expect((await (await call(`${adminPath}/issuance`,ownerToken.token)).json())).toMatchObject({issuance:{routes:[]}});
  const send = {expected_order_revision:1,expected_draft_revision:1,expected_quote_revision:0,source_review:sourceReview,
    policy_version:1,coverage_id:coverage,coverage_revision:1,carrier_version:1,delivery_locality_id:"loc_dushanbe",locality_link_revision:1};
  expect((await call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-missing-owner-policy")).status).toBe(409);
  if (unreviewed) {
    if (!panel) throw new Error("fixture panel missing");
    const body = { expected_version:0,seller_legal_name:"Isolated fixture seller",terms_tj:"Шартҳои санҷишӣ",terms_ru:"Условия изолированного теста",
      reviewed_by_scholar_and_lawyer:false,terms_evidence_ref:terms,seller_evidence_ref:null,payment_collection_approved:true,entrusted_freight_approved:true,valid_until:at(100) };
    const recorded = await call("/api/v1/owner/checkout-terms",ownerToken.token,body,"fixture-terms-not-reviewed",true,
      {"X-Step-Up-Receipt":await panel.receipt("checkout_terms.record","shop-checkout-terms",body)});
    expect(recorded.status).toBe(409);
    expect(await db.prepare("SELECT count(*) AS n FROM custom_checkout_policy_versions").first("n")).toBe(0);
    expect((await call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-held-owner-policy")).status).toBe(409);
    expect(await db.prepare("SELECT count(*) AS n FROM quote_versions WHERE order_id=?").bind(inquiry.order.id).first("n")).toBe(0);
    return;
  }
  await approveContracts(collect,carrierDelivery,unreviewed);
  if (mode==="exact"){
    const routeProof=evidence("reviewedroute");
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,'delivery_proof','owner',?,'application/pdf',40,?,?,?)`).bind(routeProof,owner,"5".repeat(64),`evidence/${routeProof}`,`fixture-${routeProof}`).run();
    await db.prepare(`INSERT INTO carrier_service_reviews (id,carrier_id,version,proof_ref,verified_by,effective_at)
      VALUES ('csr_fixture_full',?,1,?,?,?)`).bind(service,carrier,owner,at(-1)).run();
    await db.prepare(`INSERT INTO carrier_route_reviews (id,coverage_id,coverage_revision,carrier_service_id,carrier_version,delivery_locality_id,
      carrier_locality_revision,location_link_revision,location_link_proof,proof_ref,verified_by,effective_at)
      VALUES ('crr_fixture_full',?,1,?,1,'loc_dushanbe',1,1,?,?,?,?)`).bind(coverage,service,link,routeProof,owner,at(-1)).run();
  }
  expect((await (await call(`${adminPath}/issuance`,ownerToken.token)).json())).toMatchObject({issuance:{pricing_unconfirmed:true,routes:[]}});
  expect((await call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-missing-evidence-fx")).status).toBe(409);
  // Panel plan 3.4: the owner enters what one yuan costs, with a picture.
  const rate={currency:"CNY",rate_micros:1_100_000,evidence_ref:fxEvidence,observed_at:at(-1)}, rates="/api/v1/owner/finance/rates";
  expect((await call(rates,ownerToken.token,{...rate,evidence_ref:carrier},"fixture-rate-wrong-proof")).status).toBe(400);
  expect((await call(rates,ownerToken.token,{...rate,observed_at:at(1)},"fixture-rate-from-future")).status).toBe(400);
  const entered=await Promise.all([1,2].map(()=>call(rates,ownerToken.token,rate,"fixture-rate-entered")));
  expect(entered.map((r)=>r.status)).toEqual([200,200]);
  expect(await db.prepare("SELECT count(*) n FROM fx_rates").first("n")).toBe(1);
  expect(await (await call(rates,ownerToken.token)).json()).toMatchObject({rates:[{currency:"CNY",rate_micros:1_100_000}]});
  expect((await (await call(`${adminPath}/issuance`,ownerToken.token)).json())).toMatchObject({issuance:{routes:[{coverage_id:coverage,supplier_tjs_minor:7700,freight_tjs_minor:100}]}});
  // The banks move on during the day; this price, and every step after it, keeps the rate it was worked out with.
  const page = (value: string) => new Response(`<Valute><CharCode>CNY</CharCode><Nominal>1</Nominal><Value>${value}</Value></Valute><span class="info-code">CNY</span><span class="items-sell"> ${value} TJS </span>`);
  await new Promise((done) => setTimeout(done, 5));
  await updateBankRates(db, { fetch: (async () => page("1.1500")) as typeof fetch });
  expect(await (await call(rates,ownerToken.token)).json()).toMatchObject({rates:[{currency:"CNY",rate_micros:1_150_000,bank:"dc"}]});
  expect((await (await call(`${adminPath}/issuance`,ownerToken.token)).json())).toMatchObject({issuance:{routes:[{coverage_id:coverage,supplier_tjs_minor:7700,freight_tjs_minor:100}]}});
  await db.prepare("UPDATE quote_drafts SET quoted_total_tjs_minor = 8200 WHERE order_id = ?").bind(inquiry.order.id).run();
  expect((await call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-inconsistent-total")).status).toBe(409);
  await db.prepare("UPDATE quote_drafts SET quoted_total_tjs_minor = 8100 WHERE order_id = ?").bind(inquiry.order.id).run();
  expect((await call(`${adminPath}/issuance`,ownerToken.token,{...send,delivery_locality_id:"loc_khujand"},"fixture-wrong-route")).status).toBe(409);
  const issued = await Promise.all([call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-quote-send"),
    call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-quote-send")]);
  expect(issued.map((r)=>r.status)).toEqual([200,200]);
  expect(await prepared()).toBe(false);
  // The mounted owner-reviewed bound contract remains manual-only.
  expect((await db.prepare("SELECT quote_revision,auto_renew FROM quote_versions WHERE order_id = ?").bind(inquiry.order.id).all()).results)
    .toEqual([{quote_revision:1,auto_renew:0}]);
  await db.prepare(`INSERT INTO customer_addresses (id,customer_id,label,recipient_name,contact_phone,locality_id,street_details,delivery_note,is_default)
    VALUES ('fixture-address',?, 'Fixture', 'Fixture recipient', '+992123456789','loc_dushanbe','PRIVATE STREET','PRIVATE NOTE',1),
      ('fixture-foreign-address',?, 'Other', 'Other recipient', '+992123456780','loc_dushanbe',NULL,NULL,1)`).bind(customer,stranger).run();
  await db.prepare("UPDATE delivery_localities SET label_tj = 'A later city label', label_ru = 'A later RU label' WHERE id = 'loc_dushanbe'").run();
  const view = await call(buyerPath,customerToken.token,undefined,undefined,false);
  expect(view.status).toBe(200);
  const shown = await view.json();
  expect(shown).toMatchObject({state:"available",order_revision:2,quote_revision:1,policy_version:1,terms_tj:"Шартҳои санҷишӣ",
    terms_ru:"Условия изолированного теста",supplier_original_minor:7000,supplier_tjs_minor:7700,supplier_fx_micros:1100000,freight_tjs_minor:100,locality_tj:"Душанбе",locality_ru:"Душанбе",recipients:[{id:"fixture-address",revision:1}]});
  expect(JSON.stringify(shown)).not.toContain("PRIVATE STREET");
  expect(JSON.stringify(shown)).not.toContain(fxEvidence);
  expect(JSON.stringify(shown)).not.toContain(supplier);
  expect(JSON.stringify(shown)).not.toContain("+992123456789");
  const pickupPath = (locality: string, orderRevision = 2) =>
    `${buyerPath}?pickup_preview=${locality}&order_revision=${orderRevision}&quote_revision=1`;
  if (mode === "exact" || mode === "partial_excess") {
    await approveAlternativePickup();
    const readPickup = (to: string, token = customerToken.token, revision = 2) =>
      call(pickupPath(to, revision),token,undefined,undefined,false);
    const preview = await readPickup("loc_khujand");
    expect(preview.status).toBe(200);
    expect(preview.headers.get("cache-control")).toMatch(/\bno-store\b/);
    const calculated = await preview.json();
    expect(calculated).toMatchObject({state:"review_required",quote_revision:1,order_revision:2,policy_version:1,locality_id:"loc_khujand",
      pickup_point_name:"Fixture Alternate Pickup",earliest_delivery_days:8,latest_delivery_days:12,terms_tj:"Шартҳои санҷишӣ",
      terms_ru:"Условия изолированного теста",supplier_tjs_minor:7700,freight_tjs_minor:550,
      freight_deposit_minor:mode==="exact"?0:550,service_fee_minor:mode==="exact"?400:300,
      exact_total_minor:mode==="exact"?8100:8550,recipients:[{id:"fixture-kh-address",name:"Fixture Khujand recipient"}]});
    expect(JSON.stringify(calculated)).not.toMatch(/PRIVATE ALTERNATE STREET|Other Khujand recipient|\+992000000042|fx_[0-9a-f]{22}/);
    expect(await (await readPickup("loc_khorog")).json()).toEqual({state:"unavailable",locality_id:"loc_khorog"});
    expect(await (await readPickup("loc_khujand",customerToken.token,1)).json()).toEqual({state:"unavailable",locality_id:"loc_khujand"});
    expect(await (await readPickup("loc_khujand",strangerToken.token)).json()).toEqual({state:"unavailable",locality_id:"loc_khujand"});
    expect((await call(pickupPath("loc_khujand")+"&quote_revision=1",customerToken.token,undefined,undefined,false)).status).toBe(400);
    expect(await db.prepare("SELECT active_quote_revision,consent_revision,payment_state FROM orders WHERE order_ref = ?").bind(ref).first())
      .toEqual({active_quote_revision:1,consent_revision:0,payment_state:"not_started"});
    expect(await db.prepare("SELECT count(*) n FROM payment_instructions").first("n")).toBe(0);
    expect(await db.prepare("SELECT count(*) n FROM custom_quote_checkout_acceptances").first("n")).toBe(0);
    expect(await db.prepare("SELECT count(*) n FROM quote_versions WHERE order_id = ?").bind(inquiry.order.id).first("n")).toBe(1);
    await db.prepare("UPDATE custom_checkout_locality_links SET enabled=0 WHERE delivery_locality_id='loc_khujand'").run();
    expect(await (await readPickup("loc_khujand")).json()).toEqual({state:"unavailable",locality_id:"loc_khujand"});
  }
  const accept = { expected_order_revision:2,expected_quote_revision:1,policy_version:1,
    recipient_address_id:"fixture-address",recipient_address_revision:1,terms_accepted:true,displayed_locale:"tj" };
  if (mode === "exact" || mode === "partial_excess") {
    expect((await call(buyerPath,customerToken.token,{...accept,recipient_address_id:"fixture-kh-address"},
      "fixture-alt-without-issue",false)).status).toBe(404);
  }
  expect((await call(buyerPath,strangerToken.token,accept,"fixture-other-account",false)).status).toBe(404);
  expect((await call(buyerPath,customerToken.token,{...accept,terms_accepted:false},"fixture-no-checkbox",false)).status).toBe(400);
  expect((await call(buyerPath,customerToken.token,{...accept,recipient_address_id:"fixture-foreign-address"},"fixture-foreign-recipient",false)).status).toBe(404);
  expect((await call(buyerPath,customerToken.token,{...accept,policy_version:2},"fixture-terms-conflict",false)).status).toBe(404);
  await db.prepare("UPDATE customer_addresses SET revision = 2 WHERE id = 'fixture-address'").run();
  expect((await call(buyerPath,customerToken.token,accept,"fixture-stale-address",false)).status).toBe(404);
  const acceptedBody = {...accept,recipient_address_revision:2};
  const result = await Promise.all([call(buyerPath,customerToken.token,acceptedBody,"fixture-customer-accept",false),
    call(buyerPath,customerToken.token,acceptedBody,"fixture-customer-accept",false)]);
  expect(result.map((r)=>r.status)).toEqual([200,200]);
  expect((await (await call(buyerPath,customerToken.token,undefined,undefined,false)).json())).toEqual({state:"accepted"});
  expect(await (await call(pickupPath("loc_khujand",3),customerToken.token,undefined,undefined,false)).json())
    .toEqual({state:"unavailable",locality_id:"loc_khujand"});
  const paymentPath=`/api/v1/customer/orders/custom-requests/${ref}/payment`;
  expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toMatchObject({state:"unavailable"});
  if (collect) {
    // Actual software Passkey flow; no real device, bank statement or transfer.
    const passkey=await FakePasskey.create(), origin="http://localhost:5173", rp={origin,rpId:"localhost"};
    const grant=await createEnrollmentGrant(db,owner);
    const start=await beginRegistration(db,rp,grant.token);
    if(!start)throw new Error("fixture native options missing");
    expect(await finishRegistration(db,rp,grant.token,await passkey.register(start,origin))).toBe(true);
    const login=panel ?? await finishLogin(db,rp,await passkey.assert(await beginLogin(db,rp),origin));
    if(!login)throw new Error("fixture native session missing");
    const ownerP=await resolveCredential(db,login.token);
    if(!ownerP)throw new Error("fixture owner missing");
    async function proof(action:string,resource_id:string,body:object){
      if(panel)return {"X-Step-Up-Receipt":await panel.receipt(action,resource_id,body)};
      const options=await call("/api/v1/owner/step-up/options",login?.token??"",{action,resource_id,body});
      expect(options.status).toBe(200);
      const option=await options.json() as {public_key:Parameters<FakePasskey["assert"]>[0]};
      const verified=await call("/api/v1/owner/step-up/verify",login?.token??"",{response:await passkey.assert(option.public_key,origin)});
      expect(verified.status).toBe(200);
      return {"X-Step-Up-Receipt":(await verified.json() as {receipt_id:string}).receipt_id};
    }
    expect((await updateFinanceSettings(db,ownerP,{key:"fixture-fin-approval-1",expectedVersion:0,budgetTjsMinor:100000,
      protectedReserveTjsMinor:10000,minMarginBps:2000,targetMarginBps:3000,effectiveAt:now()})).outcome).toBe("applied");
    const method=await createReceivingMethod(db,ownerP,{key:"fixture-draft-merchant-1",bankName:"Fixture Bank",recipientName:"Isolated fixture seller",
      accountOrCard:"9999999999993141",active:false,verified:false});
    if(method.outcome!=="applied")throw new Error("fixture draft not applied");
    const bankApproval=evidence("bankauth"), screenshot=evidence("buyerscreen"), statement=evidence("bankstatement"),extraStatement=evidence("extrastatement");
    for(const [id,kind,actorKind,actorRef] of [[bankApproval,"supplier_document","owner",owner],
      [screenshot,"payment_receipt","customer",customer],[statement,"payment_receipt","owner",owner],[extraStatement,"payment_receipt","owner",owner]] as const){
      await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
        VALUES (?,?,?,?,'application/pdf',40,?,?,?)`).bind(id,kind,actorKind,actorRef,"8".repeat(64),`evidence/${id}`,`fixture-${id}`).run();
    }
    const updatePath=`/api/v1/owner/receiving-methods/${method.id}/state`;
    const activate={state:"active",expected_revision:1,policy_version:1,bank_authorization_ref:unreviewed?null:bankApproval,authorization_valid_until:at(48),
      checked_exact_bank_and_account:true,approved_for_commercial_receipts:!unreviewed};
    expect((await call(updatePath,login.token,activate,"fixture-no-bank-approval")).status).toBe(403);
    const noPaper={...activate,bank_authorization_ref:null,approved_for_commercial_receipts:false};
    const missingPaperReceipt=await proof("receiving.activate_method",method.id,noPaper);
    expect((await call(updatePath,login.token,noPaper,"fixture-bank-paper-hold",true,missingPaperReceipt)).status).toBe(409);
    expect(await db.prepare("SELECT count(*) n FROM receiving_method_approvals").first("n")).toBe(0);
    const native=await proof("receiving.activate_method",method.id,activate);
    expect((await call(updatePath,login.token,{...activate,bank_authorization_ref:terms,approved_for_commercial_receipts:true},"fixture-wrong-bank-approval",true,native)).status).toBe(403);
    // Without the paper nobody can say that the bank allowed it, and with it the owner has to.
    expect((await call(updatePath,login.token,{...activate,approved_for_commercial_receipts:unreviewed},"fixture-bank-untrue-claim",true,native)).status).toBe(400);
    const activated=await call(updatePath,login.token,activate,"fixture-bank-typed-approval",true,native);
    expect(await activated.json()).toEqual({version:2,revision:2,active:true});
    // The panel shows until when the bank allows it; the Shop's own page keeps its answer.
    const accounts=async(query="")=>(await (await call("/api/v1/owner/receiving-methods"+query,login.token)).json() as {methods:object[]}).methods[0];
    expect(await accounts("?include=permit")).toMatchObject({active:true,account_or_card:"•••• 3141",permit_until:activate.authorization_valid_until,permit_document:!unreviewed});
    expect(await accounts()).not.toHaveProperty("permit_until");
    expect(await db.prepare("SELECT bank_authorization_ref FROM receiving_method_approvals").first("bank_authorization_ref")).toBe(activate.bank_authorization_ref);
    expect(await (await call(updatePath,login.token,activate,"fixture-bank-typed-approval",true,native)).json()).toEqual({version:2,revision:2,active:true});
    expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toMatchObject({state:"ready"});
    expect(await (await call(paymentPath,strangerToken.token,{},"fixture-no-foreign-pay",false)).json()).toEqual({state:"unavailable"});
    if(mode==="exact"){
      await db.prepare(`INSERT INTO recovery_runs (id,fixture_sha256,fixture_version,backup_at,restored_at,restored_by,state,unlocked_by,unlocked_at)
        VALUES ('rcv_c07_fixture',?,1,'2026-12-20','2026-12-20',?,'UNLOCKED',?,'2026-12-20')`).bind("5".repeat(64),owner,owner).run();
      // Simulate the storage restore flag changing after all pre-reads but
      // before this exact D1 payment instruction is inserted. Local fixture.
      await db.prepare(`CREATE TRIGGER fixture_quarantine_at_insert BEFORE INSERT ON payment_instructions BEGIN
        INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at)
          SELECT 'rq_c07_fixture','rcv_c07_fixture','missing_media','evidence',proof_ref,'2026-12-20'
          FROM carrier_route_reviews WHERE id='crr_fixture_full';
      END`).run();
      const blocked=await call(paymentPath,customerToken.token,{},"fixture-late-route-quarantine",false);
      expect(await blocked.json()).toEqual({state:"unavailable"});
      expect(await db.prepare("SELECT count(*) n FROM payment_instructions").first("n")).toBe(0);
      await db.prepare("DROP TRIGGER fixture_quarantine_at_insert").run();
    }
    const issuedPay=await Promise.all([call(paymentPath,customerToken.token,{},"fixture-only-one-instruction",false),call(paymentPath,customerToken.token,{},"fixture-only-one-instruction",false)]);
    for(const response of issuedPay)expect(await response.json()).toMatchObject({state:"payable",orderRef:ref,exactAmountTjsMinor:8100,accountOrCard:"9999999999993141"});
    expect(await db.prepare("SELECT count(*) AS n FROM payment_instructions").first("n")).toBe(1);
    const receiptPath=`${paymentPath}/receipt`;
    expect((await call(receiptPath,customerToken.token,{evidence_ref:statement},"fixture-foreign-evidence",false)).status).toBe(404);
    expect(await (await call(receiptPath,customerToken.token,{evidence_ref:screenshot},"fixture-buyer-receipt",false)).json()).toEqual({state:"review"});
    expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toEqual({state:"review",can_submit_receipt:true});
    const checkReceipt = (token:string,key:string) => call(paymentPath,token,undefined,undefined,false,{"Idempotency-Key":key});
    expect(await (await checkReceipt(customerToken.token,"fixture-buyer-receipt")).json()).toEqual({state:"review",can_submit_receipt:true,receipt_operation_recorded:true});
    expect(await (await checkReceipt(customerToken.token,"fixture-other-receipt")).json()).toEqual({state:"review",can_submit_receipt:true,receipt_operation_recorded:false});
    expect(await (await checkReceipt(strangerToken.token,"fixture-buyer-receipt")).json()).toEqual({state:"unavailable"});
    expect(await db.prepare("SELECT count(*) AS n FROM bank_reconciliation_transactions").first("n")).toBe(0);
    const reviewPath=`/api/v1/owner/custom-commerce/payments/${ref}/bank-review`;
    const bank=await (await call(reviewPath,login.token)).json() as {instruction:{instruction_id:string;revision:number}};
    const readQueue=async()=>{
      const response=await call("/api/v1/owner/overview",login.token);
      expect(response.status).toBe(200);
      return await response.json() as {queue:{total:number;items:Array<{action_id:string;reason:string}>}};
    };
    const queueId=`payment:${bank.instruction.instruction_id}`;
    if(mode==="exact"){
      await db.prepare(`INSERT INTO agent_jobs(id,kind,target_kind,target_ref,business_key,runner,agent_scope,priority,state,
        blocker_code,created_by,created_at,updated_at,last_operation_key)
        VALUES ('job_queue_payment_exception','source_evidence_review','order',?,'checkout-queue-exception','agent','catalog.prepare',
        0,'BLOCKED','needs_owner_evidence',?,?,?,'checkout-queue-exception-key')`).bind(ref,owner,now(),now()).run();
      const projected=await readQueue();
      expect(projected.queue).toMatchObject({total:2,items:[
        {action_id:"job:job_queue_payment_exception",target_ref:ref,order_ref:ref,reason:"blocked"},
        {action_id:queueId,job_id:null,kind:"payment_receipt_review",order_ref:ref,target_ref:ref,reason:"receipt_pending"},
      ]});
      expect(JSON.stringify(projected.queue)).not.toMatch(/9999999999993141|SYNTHETIC-FIRST-01|receipt_fingerprint/);
      expect(JSON.stringify(projected.queue)).not.toContain(screenshot);
    }
    const partial={expected_revision:bank.instruction.revision,statement_evidence:statement,bank_reference:"SYNTHETIC-FIRST-01",amount_minor:settles?8100:5000,received_at:now(),
      receiving_version:2,account_suffix:"3141",actual_bank_entry_verified:true};
    expect((await call(reviewPath,login.token,partial,"fixture-no-match-native")).status).toBe(403);
    if(mode==="exact")expect((await readQueue()).queue.items.map((i)=>i.action_id)).toContain(queueId);
    // An approval for another amount is not an approval for this one.
    expect((await call(reviewPath,login.token,partial,"fixture-other-amount",true,
      await proof("payment.reconcile_bank",bank.instruction.instruction_id,{...partial,amount_minor:partial.amount_minor+1}))).status).toBe(403);
    const bankApprovalHeader=await proof("payment.reconcile_bank",bank.instruction.instruction_id,partial);
    if(mode==="exact"){
      // Synthetic infrastructure fault at the last receipt-posting insert:
      // there must be no verified funds, audit/journal/step-up consumption,
      // cash entry or transaction left behind after the failing batch.
      await db.prepare(`CREATE TRIGGER fixture_reject_ledger BEFORE INSERT ON ledger_entries
        BEGIN SELECT RAISE(ABORT,'fixture rollback'); END`).run();
      const fault=await call(reviewPath,login.token,partial,"fixture-actual-bank-first",true,bankApprovalHeader);
      expect(fault.status).toBe(500);
      expect(await db.prepare("SELECT count(*) n FROM bank_reconciliation_transactions").first("n")).toBe(0);
      expect(await db.prepare("SELECT count(*) n FROM ledger_entries").first("n")).toBe(0);
      expect(await db.prepare("SELECT count(*) n FROM operation_journal WHERE operation_key = 'fixture-actual-bank-first'").first("n")).toBe(0);
      expect(await db.prepare("SELECT funds_certainty FROM payable_intentions").first("funds_certainty")).toBe("uncertain");
      expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toEqual({state:"review",can_submit_receipt:true});
      expect((await readQueue()).queue.items.map((i)=>i.action_id)).toEqual(["job:job_queue_payment_exception",queueId]);
      await db.prepare("DROP TRIGGER fixture_reject_ledger").run();
    }
    const paid=await call(reviewPath,login.token,partial,"fixture-actual-bank-first",true,bankApprovalHeader);
    const outcome={status:settles?"exact":"partial_shortfall",total_received_minor:partial.amount_minor,
      shortfall_minor:settles?0:3100,paid_amount_verified:settles,ledger_recorded:true,purchase_or_transfer_authorized:false};
    expect(await paid.json()).toMatchObject(outcome);
    expect(await (await call(reviewPath,login.token,partial,"fixture-actual-bank-first",true,bankApprovalHeader)).json()).toMatchObject(outcome);
    // S08.02b: the buyer sees what came, what is left and where the rest may go.
    const payTo={bank_name:"Fixture Bank",recipient_name:"Isolated fixture seller",account_or_card:"9999999999993141",receiving_version:2,expires_at:expect.any(String) as string};
    expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json())
      .toEqual(settles?{state:"verified",can_submit_receipt:false}:{state:"review",can_submit_receipt:true,partial:{received_minor:5000,remaining_minor:3100,receipt_waits:false,pay_to:payTo}});
    const ownerView=async()=>(await call(`/api/v1/owner/custom-commerce/payments/${ref}`,login.token)).json() as Promise<{payment:Record<string,unknown>;receipts:{id:string;status:string}[];entries:unknown[]}>;
    const moneyBack=async()=>(await call("/api/v1/owner/custom-commerce/money-back",login.token)).json() as Promise<{owed:{id:string;kind:string;amount_minor:number}[];cancelled:{step:string;amount_minor:number}[];accounts_ready:boolean}>;
    if(!settles)expect(await ownerView()).toMatchObject({payment:{order_ref:ref,due_minor:8100,received_minor:5000,extra_minor:0,remaining_minor:3100,refund_approved:false,account_suffix:"3141"},
      receipts:[{status:"pending_owner_verification",evidence_id:screenshot}],entries:[{amount_minor:5000,status:"partial_shortfall"}]});
    if(parts){
      const second={...partial,expected_revision:bank.instruction.revision+1,statement_evidence:extraStatement,bank_reference:"SYNTHETIC-PART-02",amount_minor:2000,received_at:now(),
        receipt_id:(await ownerView()).receipts[0]?.id};
      expect(await (await call(reviewPath,login.token,second,"fixture-second-part",true,await proof("payment.reconcile_bank",bank.instruction.instruction_id,second))).json())
        .toMatchObject({status:"partial_shortfall",total_received_minor:7000,shortfall_minor:1100,paid_amount_verified:false});
      // The answered picture no longer waits for the owner.
      expect((await ownerView()).receipts).toMatchObject([{status:"verified_credited"}]);
      expect((await readQueue()).queue.items).toEqual([]);
      // A newer picture waits: the account is hidden until the owner answers it, and a refusal says why.
      const another=evidence("buyerscreen2");
      await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
        VALUES (?,'payment_receipt','customer',?,'application/pdf',40,?,'evidence/buyerscreen2','fixture-buyerscreen2')`).bind(another,customer,"a".repeat(64)).run();
      expect((await call(`${paymentPath}/receipt`,customerToken.token,{evidence_ref:another},"fixture-buyer-receipt-2",false)).status).toBe(200);
      const buyerSees=async()=>(await call(paymentPath,customerToken.token,undefined,undefined,false)).json();
      expect(await buyerSees()).toEqual({state:"review",can_submit_receipt:true,partial:{received_minor:7000,remaining_minor:1100,receipt_waits:true,pay_to:null}});
      const waiting=(await ownerView()).receipts[0];
      expect((await rejectReceiptSubmission(db,ownerP,{receiptSubmissionId:waiting?.id??"",expectedRevision:1,reasonCode:"wrong_account",operationKey:"fixture-refuse-second"})).outcome).toBe("applied");
      expect(await buyerSees()).toMatchObject({state:"review",refused:{tj:DEFAULT_RESUBMISSION_GUIDANCE.wrong_account.tj,ru:DEFAULT_RESUBMISSION_GUIDANCE.wrong_account.ru},partial:{receipt_waits:false,pay_to:payTo}});
      bank.instruction.revision+=1;
    }
    if(mode==="exact"){
      expect((await readQueue()).queue.items.map((i)=>i.action_id)).toEqual(["job:job_queue_payment_exception"]);
      const arrived=evidence("warehouse-arrived"),ready=evidence("warehouse-ready");
      const handover=evidence("warehouse-handover"),invoice=evidence("supplier-invoice");
      for(const id of [ready,handover,invoice]){
        await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
          VALUES (?,'delivery_proof','owner',?,'application/pdf',40,?,?,?)`).bind(id,owner,"2".repeat(64),`evidence/${id}`,`fixture-${id}`).run();
      }
      // The confirmed payment itself opened the purchase: the exact link, and at most what the buyer agreed to.
      const purchasePath=`/api/v1/owner/custom-commerce/purchases/${ref}`;
      const toBuy=async()=>(await (await call(`/api/v1/owner/custom-commerce/purchases?record=${ref}`,login.token)).json() as {items:Record<string,unknown>[]}).items[0];
      const waiting=await toBuy();
      expect(waiting).toMatchObject({task_status:"ready_to_purchase",supplier_platform:"1688",source_url:sourceBody.source_url,exact_variant_spec:sourceBody.exact_variant_spec,
        quantity:2,agreed_minor:7000,agreed_currency:"CNY",can_record:1,cancel_asked:0,attempt_status:null});
      const overview=await (await call("/api/v1/owner/overview",login.token)).json() as {sections:{section:string;counts:Record<string,number>}[]};
      expect(overview.sections.find((x)=>x.section==="orders")?.counts).toMatchObject({to_purchase:1,in_transit:0});
      // The buyer can still cancel: nothing is bought yet.
      const cancellation=`/api/v1/customer/returns/orders/${ref}/cancellation`;
      expect(await (await call(cancellation,customerToken.token,undefined,undefined,false)).json()).toEqual({available:true});
      let revision=waiting?.order_revision as number;
      const agentScopes=["catalog.prepare","jobs.run","routine.work"], agentRef="fixture-order-agent";
      const agentToken=(await issueCredential(db,{kind:"agent",ref:agentRef,ttlSeconds:3600,scopes:agentScopes})).token;
      const plainAgent=(await issueCredential(db,{kind:"agent",ref:"fixture-catalog-agent",ttlSeconds:3600,scopes:agentScopes.slice(0,2)})).token;
      async function tool(name:string,args:object,token=agentToken){
        const answer=await app.request("/api/v1/agent/mcp",{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
          body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})},testEnvBindings({SHOP_DB:db}));
        return (await answer.json() as {result:{isError:boolean;structuredContent:Record<string,unknown>}}).result;
      }
      for(const id of [arrived,"cargo-1","cargo-2","cargo-3"].map((name)=>name.startsWith("ev_")?name:evidence(name))){
        await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
          VALUES (?,'delivery_proof','agent',?,'image/png',40,?,?,?)`).bind(id,agentRef,"6".repeat(64),`evidence/${id}`,`fixture-${id}`).run();
      }
      const move=(stage:string,proofName:string,key:string,extra:object={})=>tool("order_save",{operation_key:key,order_ref:ref,
        cargo:{stage,at:now(),evidence_id:proofName.startsWith("ev_")?proofName:evidence(proofName),...extra}});
      // Nothing travels before it is bought, and nothing is bought by an agent.
      expect((await move("accepted","cargo-1","fixture-cargo-too-early")).structuredContent).toMatchObject({error:{code:"not_found"}});
      expect((await app.request(purchasePath,{method:"POST",headers:{Authorization:`Bearer ${agentToken}`,"Content-Type":"application/json","Idempotency-Key":"fixture-agent-buys"},
        body:"{}"},testEnvBindings({SHOP_DB:db}))).status).toBeGreaterThanOrEqual(401);
      // The supplier's page hung: buying again is closed until the owner knows.
      expect((await call(purchasePath,login.token,{result:"not_purchased",expected_order_revision:revision},"fixture-nothing-open")).status).toBe(409);
      const hung=await call(purchasePath,login.token,{result:"unknown",expected_order_revision:revision},"fixture-purchase-unknown");
      expect(await hung.json()).toEqual({state:"unknown",order_revision:revision+1});
      expect(await toBuy()).toMatchObject({source_url:null,attempt_status:"outcome_unknown",can_record:1});
      expect(await (await call(cancellation,customerToken.token,undefined,undefined,false)).json()).toEqual({available:false});
      const notBought=await call(purchasePath,login.token,{result:"not_purchased",expected_order_revision:revision+1},"fixture-purchase-not-done");
      expect(await notBought.json()).toEqual({state:"ready_to_purchase",order_revision:revision+2});
      expect(await toBuy()).toMatchObject({source_url:sourceBody.source_url,can_record:1});
      expect(await (await call(cancellation,customerToken.token,undefined,undefined,false)).json()).toEqual({available:true});
      revision+=2;
      const bought={result:"purchased",expected_order_revision:revision,supplier_order:"1688-FIXTURE-1",paid_minor:6500,purchased_at:now(),evidence_ref:invoice};
      expect((await call(purchasePath,login.token,bought,"fixture-purchase-no-passkey")).status).toBe(403);
      expect((await call(purchasePath,login.token,bought,"fixture-purchase-other-sum",true,await proof("order.record_purchase",ref,{...bought,paid_minor:6400}))).status).toBe(403);
      expect((await call(purchasePath,login.token,{...bought,evidence_ref:arrived},"fixture-purchase-foreign-proof",true,
        await proof("order.record_purchase",ref,{...bought,evidence_ref:arrived}))).status).toBe(409);
      const purchaseKey=await proof("order.record_purchase",ref,bought);
      const recorded=await Promise.all([1,2].map(()=>call(purchasePath,login.token,bought,"fixture-purchase-recorded",true,purchaseKey)));
      for(const r of recorded)expect(await r.json()).toEqual({state:"purchased",order_revision:revision+1,over_minor:0,unused_tjs_minor:550});
      expect((await call(purchasePath,login.token,{...bought,expected_order_revision:revision+1},"fixture-purchase-twice",true,
        await proof("order.record_purchase",ref,{...bought,expected_order_revision:revision+1}))).status).toBe(409);
      expect(await db.prepare("SELECT order_status,payment_state,procurement_state,logistics_state FROM orders WHERE id=?").bind(inquiry.order.id).first())
        .toEqual({order_status:"active",payment_state:"verified_paid",procurement_state:"purchased",logistics_state:"not_started"});
      expect(await db.prepare("SELECT status,actual_cost_minor,actual_currency,fee_earned_minor,unused_principal_owed_minor FROM procurement_purchase_attempts WHERE status='confirmed_purchased'").first())
        .toEqual({status:"confirmed_purchased",actual_cost_minor:6500,actual_currency:"CNY",fee_earned_minor:400,unused_principal_owed_minor:550});
      expect(await db.prepare("SELECT state FROM payable_intentions").first("state")).toBe("committed");
      // 81.00 came in; 71.50 bought the goods, 4.00 is the fee, 5.50 is still the buyer's.
      expect((await db.prepare(`SELECT category, sum(signed_amount_minor) AS minor FROM ledger_entries GROUP BY category ORDER BY category`).all()).results)
        .toEqual([{category:"agency_fee_revenue",minor:400},{category:"agency_principal_liability",minor:550},{category:"cash",minor:950}]);
      expect(await toBuy()).toMatchObject({source_url:null,can_record:0,attempt_status:"confirmed_purchased",actual_cost_minor:6500});
      expect(await (await call(cancellation,customerToken.token,undefined,undefined,false)).json()).toEqual({available:false});

      // The shipment is the agent's: it sees the goods, never the buyer.
      expect((await tool("order_list",{},plainAgent)).structuredContent).toMatchObject({error:{code:"forbidden"}});
      expect((await tool("order_list",{})).structuredContent).toMatchObject({orders:[{order_ref:ref,todo:"cargo",wanted:"Isolated goods",quantity:2}]});
      expect((await tool("order_get",{order_ref:ref})).structuredContent).toMatchObject({order:{order_ref:ref,todo:"cargo",cargo:null,
        purchase:{source_url:sourceBody.source_url,exact_variant:sourceBody.exact_variant_spec,quantity:2,supplier_order:"1688-FIXTURE-1"}}});
      expect((await move("accepted",invoice,"fixture-cargo-owner-proof")).structuredContent).toMatchObject({error:{code:"invalid_request"}});
      expect((await tool("order_save",{operation_key:"fixture-cargo-no-scope",order_ref:ref,cargo:{stage:"accepted",at:now(),evidence_id:evidence("cargo-1")}},plainAgent)).structuredContent)
        .toMatchObject({error:{code:"forbidden"}});
      const step={operation_key:"fixture-cargo-accepted",order_ref:ref,cargo:{stage:"accepted",at:at(-0.5),evidence_id:evidence("cargo-1"),batch_code:"KARGO-7"}};
      expect((await tool("order_save",step)).structuredContent).toEqual({order_ref:ref,stage:"accepted"});
      expect((await tool("order_save",step)).structuredContent).toEqual({order_ref:ref,stage:"accepted"});
      const parcelRow=()=>db.prepare("SELECT id,batch_id,custody_state,tracking_code,revision FROM cargo_parcels").first<{id:string;batch_id:string;custody_state:string;tracking_code:string|null;revision:number}>();
      expect(await parcelRow()).toMatchObject({custody_state:"carrier_accepted",tracking_code:null,revision:1});
      expect((await move("dispatched","cargo-2","fixture-cargo-dispatched",{tracking_code:"TRACK 77",eta_at:at(240)})).isError).toBe(false);
      expect(await db.prepare("SELECT logistics_state FROM orders WHERE id=?").bind(inquiry.order.id).first("logistics_state")).toBe("in_transit");
      expect((await move("accepted","cargo-1","fixture-cargo-backwards")).structuredContent).toMatchObject({error:{code:"state_conflict"}});
      expect((await move("arrived","cargo-3","fixture-cargo-arrived")).isError).toBe(false);
      expect((await tool("order_list",{})).structuredContent).toMatchObject({orders:[{order_ref:ref,todo:"cargo"}]});
      expect((await move("warehouse",arrived,"fixture-cargo-warehouse")).structuredContent).toEqual({order_ref:ref,stage:"warehouse",waits_for_owner:["hand_over"]});
      expect((await tool("order_list",{})).structuredContent).toEqual({orders:[]});
      const work=JSON.stringify((await tool("order_get",{order_ref:ref})).structuredContent);
      expect(work).toContain("TRACK 77");
      expect(work).not.toMatch(/Fixture recipient|992123456789|PRIVATE|quote-contract-customer|SYNTHETIC-FIRST-01|9999999999993141/);
      expect((await db.prepare(`SELECT json_extract(payload,'$.kind') AS kind FROM outbox_events WHERE event_type=? AND operation_key LIKE 'fixture-%' ORDER BY id`)
        .bind(SHOP_CUSTOMER_NOTICE_SOURCE).all()).results.map((r)=>r.kind)).toEqual(["funds_confirmed","purchased","parcel_dispatched"]);
      const moved=await parcelRow();
      if(!moved)throw new Error("fixture parcel missing");
      const batch=moved.batch_id,parcel=moved.id,parcelRevision=moved.revision;
      expect(await db.prepare("SELECT batch_code,status,transport_mode,carrier_id FROM cargo_batches").first())
        .toEqual({batch_code:"KARGO-7",status:"released",transport_mode:"land",carrier_id:service});
      const details=`/api/v1/owner/logistics/batches/${batch}/parcels/${parcel}`;
      const buyerPickup=`/api/v1/customer/orders/records/${ref}/handover`;
      const deliveryPause="/api/v1/owner/pauses/new_orders";
      const blockedIntent="fixture-paid-pickup-no-new-inquiry";
      const ledgerSnapshot=()=>db.prepare("SELECT id,signed_amount_minor,source_kind FROM ledger_entries ORDER BY id").all();
      const beforePickup=pauseDuringPickup ? (await ledgerSnapshot()).results : [];
      if (pauseDuringPickup) {
        // S11.06a: exact owner pause blocks new commitments, not obligations
        // already paid and on the original active carrier's route.
        const activate={active:true,expected_revision:1,reason:"Synthetic paid pickup scope"};
        const paused=await call(deliveryPause,login.token,activate,"fixture-paid-pickup-owner-pause");
        expect(paused.status,await paused.clone().text()).toBe(200);
        const result=await paused.json();
        expect(result).toMatchObject({scope:"new_orders",active:true,revision:2});
        expect(await (await call(deliveryPause,login.token,activate,"fixture-paid-pickup-owner-pause")).json()).toEqual(result);
        const blocked=await call("/api/v1/customer/orders/custom-requests",customerToken.token,{
          intent_key:blockedIntent,request_text:"Separate synthetic fresh inquiry",
        },blockedIntent,false);
        expect(blocked.status).toBe(423);
        expect(await blocked.json()).toMatchObject({error:{code:"paused"}});
        expect(await db.prepare("SELECT count(*) n FROM orders WHERE intent_key=?").bind(blockedIntent).first("n")).toBe(0);
        expect(await db.prepare("SELECT status FROM carrier_services WHERE id=?").bind(service).first("status")).toBe("active");
      }
      const pickupDetails=await call(details,login.token);
      expect(pickupDetails.status,await pickupDetails.clone().text()).toBe(200);
      const projection=await pickupDetails.json<{pickup_edits:{order_revision:number;parcel_revision:number}}>();
      expect(projection.pickup_edits).toMatchObject({parcel_revision:parcelRevision});
      expect(JSON.stringify(projection)).not.toMatch(/Fixture recipient|992123456789/);
      const body={expected_order_revision:projection.pickup_edits.order_revision,expected_parcel_revision:parcelRevision,evidence_ref:ready,
        id_mode:"phone_only",confirmed_carrier_warehouse_ready_and_identification_reviewed:true};
      expect((await call(details+"/pickup-ready",login.token,{...body,evidence_ref:arrived},"fixture-same-arrival-proof")).status).toBe(409);
      expect((await call(details+"/pickup-ready",login.token,{...body,id_mode:"carrier_qr"},"fixture-no-fake-qr")).status).toBe(400);
      await db.prepare(`CREATE TRIGGER fixture_quarantine_at_readiness BEFORE INSERT ON reviewed_warehouse_pickup BEGIN
        INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at)
          VALUES ('rq_pickup_race','rcv_c07_fixture','missing_media','evidence',NEW.evidence_ref,'2026-12-20');
        END`).run();
      expect((await call(details+"/pickup-ready",login.token,body,"fixture-pickup-conflict")).status).toBe(409);
      expect(await db.prepare("SELECT count(*) n FROM warehouse_releases").first("n")).toBe(0);
      expect(await db.prepare("SELECT logistics_state FROM orders WHERE id=?").bind(inquiry.order.id).first("logistics_state")).toBe("arrived_tj");
      await db.prepare("DROP TRIGGER fixture_quarantine_at_readiness").run();
      // S05.03a: failed readiness cannot generate a notice, and a real
      // reviewed commit must materialize the exact private buyer Inbox path.
      const pickupTitle="Заказ готов к получению";
      const inboxPath="/api/v1/customer/inbox";
      const getPickupNotices=async (token: string)=>{
        const reply=await call(inboxPath+"?filter=orders",token,undefined,undefined,false);
        expect(reply.status).toBe(200);
        return customerInboxSchema.parse(await reply.json()).items.filter(item=>item.title_ru===pickupTitle);
      };
      expect(await db.prepare(`SELECT count(*) n FROM outbox_events WHERE event_type=? AND json_extract(payload,'$.kind')='ready_for_pickup'`)
        .bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(0);
      expect(await getPickupNotices(customerToken.token)).toEqual([]);
      // Fixture opt-out suppresses external pings, not the authoritative Inbox.
      await db.prepare("INSERT INTO customer_settings(customer_id,order_notifications_enabled) VALUES (?,0)").bind(customer).run();
      const created=await call(details+"/pickup-ready",login.token,body,"fixture-pickup-positive");
      expect(created.status,await created.clone().text()).toBe(200);
      expect(await created.json()).toEqual({status:"ready_for_pickup",revision:1});
      expect(await (await call(details+"/pickup-ready",login.token,body,"fixture-pickup-positive")).json()).toEqual({status:"ready_for_pickup",revision:1});
      expect(await (await call(buyerPickup,customerToken.token,undefined,undefined,false)).json()).toMatchObject({pickup:{
        status:"ready_for_pickup",warehouse_name:"Test Pickup",warehouse_address:"Warehouse #1",identification:"phone_only",
        recipient_name:null,recipient_phone:"+992123456789"},delivery:null,receipt:null});
      expect((await call(buyerPickup,strangerToken.token,undefined,undefined,false)).status).toBe(404);
      const source=await db.prepare(`SELECT id,resource_id,created_at FROM outbox_events
        WHERE operation_key='fixture-pickup-positive' AND event_type=? AND json_extract(payload,'$.kind')='ready_for_pickup'`)
        .bind(SHOP_CUSTOMER_NOTICE_SOURCE).first<{id:number;resource_id:string;created_at:string}>();
      expect(source?.resource_id).toBe(await db.prepare("SELECT id FROM warehouse_releases WHERE order_ref=?").bind(ref).first("id"));
      if(!source) throw new Error("reviewed pickup did not commit an outbox source");
      expect(await projectCommittedShopOrderNotices(db,new Date(),source.created_at)).toEqual({projected:1,withheld:0});
      expect(await projectCommittedShopOrderNotices(db,new Date(),source.created_at)).toEqual({projected:0,withheld:0});
      const notices=await getPickupNotices(customerToken.token);
      expect(notices).toEqual([expect.objectContaining({title_tj:"Фармоиш барои гирифтан омода аст",title_ru:pickupTitle,
        body_ru:`Заказ ${ref} готов к выдаче в пункте получения.`,category:"orders",destination:"/orders",unread:true})]);
      expect(JSON.stringify(notices)).not.toMatch(/Warehouse #1|992123456789|Fixture recipient/);
      expect(await getPickupNotices(strangerToken.token)).toEqual([]);
      const destination=`${inboxPath}/${notices[0]?.id}/destination`;
      expect(await (await call(destination,customerToken.token,undefined,undefined,false)).json()).toEqual({destination:`/orders/${ref}`});
      expect((await call(destination,strangerToken.token,undefined,undefined,false)).status).toBe(404);
      expect(await db.prepare("SELECT count(*) n FROM verified_warehouse_handovers").first("n")).toBe(0);
      const handoverRequest={expected_release_revision:1,expected_parcel_revision:parcelRevision,evidence_ref:handover,
        occurred_at:now(),confirmed_physical_handover_to_authorized_recipient:true};
      expect((await call(details+"/handover",login.token,{...handoverRequest,evidence_ref:ready},"fixture-not-handover-evidence")).status).toBe(409);
      if (carrierDelivery) {
        const before=(await ledgerSnapshot()).results;
        const buyer=currentBuyer;
        async function currentBuyer(token=customerToken.token){
          const result=await call(buyerPickup,token,undefined,undefined,false);
          expect(result.status,await result.clone().text()).toBe(200);
          return result.json<{reviewed_delivery:{phase:string;release_revision:number;order_revision:number;parcel_revision:number;
            addresses:{id:string;revision:number;label:string}[];quote?:{fee_minor:number;revision:number}}}>();
        }
        const available=await buyer();
        expect(available.reviewed_delivery).toMatchObject({phase:"request_option",addresses:[{id:"fixture-address",revision:2,label:"Fixture"}]});
        expect(JSON.stringify(available.reviewed_delivery)).not.toMatch(/PRIVATE STREET|992123456789/);
        const choice={action:"request",address_id:"fixture-address",address_revision:2,
          release_revision:available.reviewed_delivery.release_revision,order_revision:available.reviewed_delivery.order_revision,
          parcel_revision:available.reviewed_delivery.parcel_revision};
        const buyerWrite=(v:unknown,key:string,token=customerToken.token)=>call(buyerPickup+"/delivery",token,v,key,false);
        const ownerWrite=(v:unknown,key:string)=>call(details+"/delivery",login.token,v,key);
        const success=async (r:Response,phase:string,revision:number)=>{
          expect(r.status,await r.clone().text()).toBe(200);
          expect(await r.json()).toEqual({phase,revision});
        };
        expect((await buyerWrite(choice,"fixture-foreign-carrier-request",strangerToken.token)).status).toBe(404);
        expect((await buyerWrite({...choice,address_id:"fixture-foreign-address"},"fixture-wrong-carrier-address")).status).toBe(409);
        await success(await buyerWrite(choice,"fixture-carrier-request"),"carrier_pending",1);
        await success(await buyerWrite(choice,"fixture-carrier-request"),"carrier_pending",1);
        expect((await buyerWrite(choice,"fixture-other-request")).status).toBe(409);
        expect((await buyer()).reviewed_delivery).toEqual({phase:"carrier_pending"});
        const owned=(await (await call(details,login.token)).json()) as Record<string,unknown>;
        expect(owned.reviewed_delivery).toMatchObject({phase:"carrier_pending",intent_revision:1,recipient:{street:"PRIVATE STREET"}});
        const [requestProof,quoteProofA,quoteProofB,unknownProof,dispatchProof,negativeProof] =
          ["carrier-request","carrier-quote-1","carrier-quote-2","carrier-unknown","carrier-dispatch","carrier-not-sent"].map(evidence);
        for(const id of [requestProof,quoteProofA,quoteProofB,unknownProof,dispatchProof,negativeProof]){
          await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
            VALUES (?,'delivery_proof','owner',?,'application/pdf',40,?,?,?)`).bind(id,owner,"3".repeat(64),`evidence/${id}`,`fixture-${id}`).run();
        }
        const terms={action:"quote",intent_revision:2,fee_minor:2300,terms_tj:"Шарти озмоишӣ",terms_ru:"Условия теста",
          expires_at:at(24),request_proof:requestProof,quote_proof:quoteProofA,confirmed_same_carrier_parcel_and_destination:true};
        expect((await ownerWrite({...terms,intent_revision:1},"fixture-carrier-quote-before-request")).status).toBe(409);
        const sent={action:"request_sent",intent_revision:1,request_proof:requestProof,confirmed_same_carrier_parcel_and_destination:true};
        await success(await ownerWrite(sent,"fixture-owner-carrier-request"),"carrier_pending",2);
        await success(await ownerWrite(sent,"fixture-owner-carrier-request"),"carrier_pending",2);
        expect((await ownerWrite({...sent,intent_revision:2},"fixture-duplicate-carrier-send")).status).toBe(409);
        expect((await buyer()).reviewed_delivery).toEqual({phase:"carrier_pending"});
        await success(await ownerWrite(terms,"fixture-carrier-quote-1"),"awaiting_consent",3);
        expect((await buyer()).reviewed_delivery).toMatchObject({phase:"awaiting_consent",quote:{fee_minor:2300,revision:1}});
        const accept=(intent_revision:number,quote_revision:number)=>({action:"accept",intent_revision,quote_revision,
          accept_direct_carrier_fee_and_terms:true});
        await success(await buyerWrite(accept(3,1),"fixture-carrier-consent-1"),"delivery_consented",4);
        await success(await ownerWrite({...terms,intent_revision:4,fee_minor:3100,terms_ru:"Новые условия теста",
          quote_proof:quoteProofB,expires_at:expiryCarrier?at(2/60):at(24)},"fixture-carrier-quote-2"),"awaiting_consent",5);
        expect((await buyer()).reviewed_delivery).toMatchObject({phase:"awaiting_consent",quote:{fee_minor:3100,revision:2}});
        const dispatched=(intent_revision:number,attemptProof?:string)=>({action:"dispatch_confirmed",intent_revision,
          dispatch_proof:dispatchProof,expected_attempt_proof:attemptProof,confirmed_same_carrier_dispatched:true});
        expect((await ownerWrite(dispatched(5),"fixture-no-carrier-consent")).status).toBe(409);
        expect((await buyerWrite(accept(5,1),"fixture-old-carrier-fee")).status).toBe(409);
        await success(await buyerWrite(accept(5,2),"fixture-carrier-consent-2"),"delivery_consented",6);
        const uncertain={action:"dispatch_unknown",intent_revision:6,attempt_proof:unknownProof};
        await success(await ownerWrite(uncertain,"fixture-carrier-dispatch-unknown"),"dispatch_outcome_unknown",7);
        expect((await buyer()).reviewed_delivery).toEqual({phase:"dispatch_outcome_unknown"});
        expect((await ownerWrite({...uncertain,intent_revision:7},"fixture-no-carrier-repeat")).status).toBe(409);
        expect((await call(details+"/handover",login.token,{...handoverRequest,expected_release_revision:3},"fixture-no-handover-while-unknown")).status).toBe(409);
        const pick={action:"choose_pickup",intent_revision:7,confirmed_warehouse_pickup:true};
        expect((await buyerWrite(pick,"fixture-no-competing-pickup")).status).toBe(409);
        expect((await ownerWrite(dispatched(7),"fixture-unknown-needs-matching-attempt")).status).toBe(409);
        expect((await ownerWrite(dispatched(7,requestProof),"fixture-carrier-wrong-attempt")).status).toBe(409);
        if(!expiryCarrier){
          const amended=await updateSavedAddress(db,customer,"fixture-address",{streetDetails:"NEW PROFILE STREET"});
          expect(amended?.revision).toBe(3);
        }
        const frozen=await (await call(details,login.token)).json() as Record<string,unknown>;
        expect(frozen.reviewed_delivery).toMatchObject({phase:"dispatch_outcome_unknown",intent_revision:7,
          attempt_proof:unknownProof,recipient:{street:"PRIVATE STREET"}});
        expect(JSON.stringify((await buyer()).reviewed_delivery)).not.toMatch(/PRIVATE STREET|NEW PROFILE STREET/);
        if(noDispatchCarrier){
          const negative={action:"dispatch_not_sent",intent_revision:7,expected_attempt_proof:unknownProof,
            cancellation_proof:negativeProof,confirmed_no_competing_delivery:true};
          expect((await ownerWrite({...negative,cancellation_proof:unknownProof},"fixture-same-unknown-not-negative")).status).toBe(409);
          await success(await ownerWrite(negative,"fixture-carrier-verified-no-dispatch"),"delivery_unavailable",8);
          await success(await ownerWrite(negative,"fixture-carrier-verified-no-dispatch"),"delivery_unavailable",8);
          expect((await buyer()).reviewed_delivery).toEqual({phase:"pickup_option",intent_revision:8});
          const stillPending=await db.prepare("SELECT status FROM warehouse_releases WHERE order_ref=?").bind(ref).first("status");
          expect(stillPending).toBe("delivery_outcome_unknown");
          expect((await buyerWrite({...pick,intent_revision:8},"fixture-stranger-pickup",strangerToken.token)).status).toBe(404);
          await success(await buyerWrite({...pick,intent_revision:8},"fixture-buyer-chooses-pickup"),"pickup_selected",9);
          expect(await (await call(buyerPickup,customerToken.token,undefined,undefined,false)).json()).toMatchObject({pickup:{status:"ready_for_pickup",warehouse_name:"Test Pickup"}});
          expect(await db.prepare("SELECT logistics_state FROM orders WHERE id=?").bind(inquiry.order.id).first("logistics_state")).toBe("ready_for_collection");
          expect(await db.prepare("SELECT state FROM handover_intents").first("state")).toBe("cancelled_verified");
          expect((await ownerWrite(dispatched(9,unknownProof),"fixture-no-new-dispatch-after-cancel")).status).toBe(409);
          expect((await call(details+"/handover",login.token,{...handoverRequest,expected_release_revision:4,
            evidence_ref:negativeProof,occurred_at:now()},"fixture-negative-proof-not-handover")).status).toBe(409);
          expect(await db.prepare("SELECT count(*) n FROM verified_warehouse_handovers").first("n")).toBe(0);
          await db.prepare(`INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at)
            VALUES ('rq_carrier_negative_custody','rcv_c07_fixture','missing_media','evidence',?,'2026-12-20')`).bind(negativeProof).run();
          expect(await (await call(buyerPickup,customerToken.token,undefined,undefined,false)).json()).toMatchObject({
            pickup:{status:"delivery_outcome_unknown",warehouse_name:null,warehouse_address:null,recipient_phone:null}});
          expect((await call(details+"/handover",login.token,{...handoverRequest,expected_release_revision:4},
            "fixture-negative-proof-now-quarantined")).status).toBe(409);
          expect((await ledgerSnapshot()).results).toEqual(before);
          return;
        }
        if(expiryCarrier){
          vi.useFakeTimers({toFake:["Date"]});
          try{
            vi.setSystemTime(new Date(at(3/60)));
            await success(await ownerWrite(dispatched(7,unknownProof),"fixture-carrier-dispatch-confirmed-after-expiry"),"delivery_dispatched",8);
            expect((await buyer()).reviewed_delivery).toEqual({phase:"delivery_dispatched",fee_minor:3100});
            expect((await ledgerSnapshot()).results).toEqual(before);
          }finally{vi.useRealTimers();}
          return;
        }
        await success(await ownerWrite(dispatched(7,unknownProof),"fixture-carrier-dispatch-confirmed"),"delivery_dispatched",8);
        expect((await buyer()).reviewed_delivery).toEqual({phase:"delivery_dispatched",fee_minor:3100});
        expect(await db.prepare("SELECT logistics_state FROM orders WHERE id=?").bind(inquiry.order.id).first("logistics_state")).toBe("out_for_delivery");
        expect(await db.prepare("SELECT optional_last_mile_fee_minor FROM warehouse_releases WHERE order_ref=?").bind(ref).first("optional_last_mile_fee_minor")).toBe(3100);
        expect(await db.prepare("SELECT count(*) n FROM handover_intents").first("n")).toBe(1);
        expect(await db.prepare("SELECT count(*) n FROM reviewed_carrier_delivery_quotes").first("n")).toBe(2);
        expect((await call(details+"/handover",login.token,{...handoverRequest,evidence_ref:unknownProof,
          occurred_at:now(),expected_release_revision:4},"fixture-attempt-proof-not-handover")).status).toBe(409);
        expect(await db.prepare("SELECT count(*) n FROM verified_warehouse_handovers").first("n")).toBe(0);
        const done=await call(details+"/handover",login.token,{...handoverRequest,occurred_at:now(),expected_release_revision:4},"fixture-carrier-final-handover");
        expect(done.status,await done.clone().text()).toBe(200);
        expect(await done.json()).toEqual({status:"handed_over",revision:5});
        expect(await db.prepare("SELECT logistics_state FROM orders WHERE id=?").bind(inquiry.order.id).first("logistics_state")).toBe("received");
        expect(await db.prepare("SELECT state FROM handover_intents").first("state")).toBe("completed");
        expect((await ledgerSnapshot()).results).toEqual(before);
        expect(await db.prepare("SELECT count(*) n FROM payment_instructions").first("n")).toBe(1);
        return;
      }
      if (pauseDuringPickup) {
        const handoverKey="fixture-paid-pickup-confirm-handover";
        const completed=await call(details+"/handover",login.token,handoverRequest,handoverKey);
        expect(completed.status,await completed.clone().text()).toBe(200);
        expect(await completed.json()).toEqual({status:"handed_over",revision:2});
        expect(await (await call(details+"/handover",login.token,handoverRequest,handoverKey)).json()).toEqual({status:"handed_over",revision:2});
        expect((await db.prepare(`SELECT parcel_id,batch_id,release_revision,evidence_ref
          FROM verified_warehouse_handovers WHERE release_id=?`).bind(source.resource_id).all()).results)
          .toEqual([{parcel_id:parcel,batch_id:batch,release_revision:2,evidence_ref:handover}]);
        expect(await (await call(buyerPickup,customerToken.token,undefined,undefined,false)).json())
          .toMatchObject({pickup:{status:"handed_over",warehouse_contact:null,recipient_phone:null}});
        // The owner's totals know it too, from the handover itself.
        expect((await readFunnelSources(db,"2020-01-01T00:00:00Z","2100-01-01T00:00:00Z")).counts).toMatchObject({requests:1,fulfilled:1});
        expect((await call(buyerPickup,strangerToken.token,undefined,undefined,false)).status).toBe(404);
        expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json())
          .toEqual({state:"verified",can_submit_receipt:false});
        expect((await ledgerSnapshot()).results).toEqual(beforePickup);
        expect(await db.prepare("SELECT status FROM carrier_services WHERE id=?").bind(service).first("status")).toBe("active");
        expect(await db.prepare("SELECT carrier_id FROM cargo_batches WHERE id=?").bind(batch).first("carrier_id")).toBe(service);
        expect(await db.prepare("SELECT active,revision FROM shop_pauses WHERE id='new_orders'").first()).toEqual({active:1,revision:2});
        expect(await db.prepare("SELECT active FROM shop_pauses WHERE id='automation'").first("active")).toBe(0);
        const reopen={active:false,expected_revision:2};
        expect(await (await call(deliveryPause,login.token,reopen,"fixture-paid-pickup-unsigned-resume")).json())
          .toEqual({error:{code:"step_up_required"}});
        const native=await proof("shop.set_pause","new_orders",reopen);
        const reopened=await call(deliveryPause,login.token,reopen,"fixture-paid-pickup-owner-resume",true,native);
        expect(reopened.status,await reopened.clone().text()).toBe(200);
        expect(await reopened.json()).toMatchObject({scope:"new_orders",active:false,revision:3});
        expect(await db.prepare("SELECT count(*) n FROM orders WHERE intent_key=?").bind(blockedIntent).first("n")).toBe(0);
        expect((await ledgerSnapshot()).results).toEqual(beforePickup);
      } else {
        await db.prepare(`CREATE TRIGGER fixture_quarantine_at_actual_handover BEFORE UPDATE OF status ON warehouse_releases
          WHEN NEW.status='handed_over' BEGIN
          INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at)
            VALUES ('rq_pickup_handover_race','rcv_c07_fixture','missing_media','evidence','${ready}','2026-12-20');
          END`).run();
        expect((await call(details+"/handover",login.token,handoverRequest,"fixture-handover-raced-proof")).status).toBe(409);
        await db.prepare("DROP TRIGGER fixture_quarantine_at_actual_handover").run();
        await db.prepare(`INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at)
          VALUES ('rq_pickup_proof','rcv_c07_fixture','missing_media','evidence',?,'2026-12-20')`).bind(ready).run();
        expect(await (await call(buyerPickup,customerToken.token,undefined,undefined,false)).json()).toMatchObject({pickup:{
          status:"pending_readiness",warehouse_name:null,warehouse_address:null,warehouse_contact:null,recipient_name:null,recipient_phone:null}});
        // Fixture replay of the real committed source after its proof is held:
        // no new ready notice or external delivery, even if its original record
        // is re-presented. The one prior historically correct Inbox item stays.
        await db.prepare("UPDATE outbox_events SET planned_at=NULL WHERE id=?").bind(source.id).run();
        expect(await projectCommittedShopOrderNotices(db,new Date(),source.created_at)).toEqual({projected:0,withheld:1});
        expect(await getPickupNotices(customerToken.token)).toEqual(notices);
        expect((await call(details+"/handover",login.token,handoverRequest,"fixture-handover-revoked-proof")).status).toBe(409);
        expect(await db.prepare("SELECT status FROM warehouse_releases").first("status")).toBe("ready_for_pickup");
        expect(await db.prepare("SELECT count(*) n FROM verified_warehouse_handovers").first("n")).toBe(0);
      }
    }
    if(!refundMode){
    const excess={...partial,expected_revision:bank.instruction.revision+1,statement_evidence:extraStatement,bank_reference:"SYNTHETIC-EXCESS-02",
      amount_minor:mode==="exact"?500:3600,received_at:now()};
    const excessNative=await proof("payment.reconcile_bank",bank.instruction.instruction_id,excess);
    // 50.00 and 36.00 for 81.00: the parts complete the order and 5.00 is the buyer's.
    const completes=mode==="partial_excess";
    expect(await (await call(reviewPath,login.token,excess,"fixture-actual-bank-excess",true,excessNative)).json())
      .toMatchObject({status:"excess_overpaid",total_received_minor:8600,excess_minor:500,paid_amount_verified:completes});
    expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toEqual({state:"verified",can_submit_receipt:false});
    if(completes){
      expect((await (await call(`/api/v1/owner/custom-commerce/purchases?record=${ref}`,login.token)).json() as {items:object[]}).items).toMatchObject([{task_status:"ready_to_purchase",can_record:1}]);
      expect(await ownerView()).toMatchObject({payment:{payment_state:"verified_paid",received_minor:8100,extra_minor:500,remaining_minor:0}});
    }
    // Both debts wait for the owner: what came above the sum, and what the purchase left.
    const debts=(await moneyBack()).owed;
    expect(debts.map((x)=>[x.kind,x.amount_minor]).sort()).toEqual(completes?[["extra_payment",500]]:[["extra_payment",500],["unused_principal",550]]);
    expect((await readQueue()).queue.items.filter((i)=>i.action_id.startsWith("payback:"))).toHaveLength(debts.length);
    const payout=evidence("payback-proof");
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,'payment_receipt','owner',?,'application/pdf',40,?,'evidence/payback','fixture-payback')`).bind(payout,owner,"9".repeat(64)).run();
    const guarded=(key:string,body:object)=>({purpose:"guarded_create",operation_key:key,body});
    for(const debt of debts){
      const path=`/api/v1/owner/custom-commerce/money-back/${debt.id}`,key=`fixture-payback-${debt.kind}`;
      const body={amount_minor:debt.amount_minor,account_suffix:"1141",bank_reference:"SYNTHETIC-PAYBACK-01",paid_at:now(),evidence_ref:payout,confirmed_actual_outgoing_bank_transfer:true};
      expect((await call(path,login.token,body,`${key}-none`)).status).toBe(403);
      const wrong={...body,amount_minor:debt.amount_minor+1};
      expect((await call(path,login.token,wrong,`${key}-sum`,true,await proof("refund.record_payback",debt.id,guarded(`${key}-sum`,wrong)))).status).toBe(409);
      // The bank proof of the incoming money proves no payment back.
      const reused={...body,evidence_ref:extraStatement};
      expect((await call(path,login.token,reused,`${key}-reused`,true,await proof("refund.record_payback",debt.id,guarded(`${key}-reused`,reused)))).status).toBe(409);
      const approval=await proof("refund.record_payback",debt.id,guarded(key,body));
      const both=await Promise.all([1,2].map(()=>call(path,login.token,body,key,true,approval)));
      for(const r of both)expect(await r.json()).toMatchObject({order_ref:ref,amount_minor:debt.amount_minor});
      const again=await proof("refund.record_payback",debt.id,guarded(`${key}-again`,body));
      expect((await call(path,login.token,body,`${key}-again`,true,again)).status).toBe(404);
    }
    expect((await moneyBack()).owed).toEqual([]);
    expect((await readQueue()).queue.items.filter((i)=>i.action_id.startsWith("payback:"))).toEqual([]);
    expect(await db.prepare("SELECT count(*) n FROM buyer_paybacks").first("n")).toBe(debts.length);
    expect(await db.prepare("SELECT status FROM excess_refund_liabilities").first("status")).toBe("refunded_manually");
    // The buyer hears that the money was sent back.
    const told=await db.prepare(`SELECT created_at FROM outbox_events WHERE event_type='shop.customer_notice_candidate' AND resource_id LIKE 'bpb_%' ORDER BY id LIMIT 1`).first<string>("created_at");
    await projectCommittedShopOrderNotices(db,new Date(),told??"");
    expect(await db.prepare(`SELECT count(*) n FROM outbox_events WHERE event_type='shop.customer_notice_candidate' AND resource_id LIKE 'bpb_%' AND planned_at IS NOT NULL`).first("n")).toBe(debts.length);
    // The ledger owes the buyer nothing more than the order itself.
    expect((await db.prepare(`SELECT category, sum(signed_amount_minor) AS minor FROM ledger_entries GROUP BY category ORDER BY category`).all()).results)
      .toEqual(completes?[{category:"agency_principal_liability",minor:8100},{category:"cash",minor:8100},{category:"refund_liability",minor:0}]
        :[{category:"agency_fee_revenue",minor:400},{category:"agency_principal_liability",minor:0},{category:"cash",minor:400},{category:"refund_liability",minor:0}]);
    expect(((await (await call("/api/v1/customer/payment-history?filter=refunds",customerToken.token,undefined,undefined,false)).json()) as {items:{amount_minor:number}[]}).items
      .map((x)=>x.amount_minor).sort()).toEqual(debts.map((x)=>x.amount_minor).sort());
    }else{
      const request=`/api/v1/customer/returns/orders/${ref}/cancellation`;
      expect((await call(request,strangerToken.token,{confirmed_request:true},"fixture-foreign-case-blocked",false)).status).toBe(404);
      expect(await (await call(request,customerToken.token,undefined,undefined,false)).json()).toEqual({available:true});
      const newCase=await call(request,customerToken.token,{confirmed_request:true},"fixture-own-return-request",false);
      expect(newCase.status,await newCase.clone().text()).toBe(200);
      const resultCase=await newCase.json() as {case_ref:string;state:string};
      expect(resultCase.state).toBe("active");
      expect(await (await call(request,customerToken.token,{confirmed_request:true},"fixture-own-return-request",false)).json()).toEqual(resultCase);
      const caseId=resultCase.case_ref,prefix=`/api/v1/owner/return-cases/${caseId}`;
      const customerDestination=`/api/v1/customer/returns/${caseId}/refund-destination`;
      const account="0000000000001141",bankName="Fixture Bank";
      const parameters={bank:bankName,account,recipient:"Fixture Buyer",confirmed_own_refund_account:true};
      expect((await call(customerDestination,strangerToken.token,parameters,"fixture-foreign-refund-account",false)).status).toBe(404);
      expect(await (await call(customerDestination,customerToken.token,parameters,"fixture-private-refund-account",false)).json())
        .toEqual({version:1,state:"pending_review"});
      expect(await (await call(customerDestination,customerToken.token,parameters,"fixture-private-refund-account",false)).json())
        .toEqual({version:1,state:"pending_review"});
      expect(await db.prepare("SELECT count(*) n FROM exact_customer_refund_destinations").first("n")).toBe(1);
      const documents={destination:evidence("refund-dest"),payout:evidence("refund-pay"),review:evidence("case-review")};
      for(const [kind,ref] of [["payment_receipt",documents.destination],["payment_receipt",documents.payout],["delivery_proof",documents.review]]){
        await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
          VALUES (?,?,'owner',?,'application/pdf',40,?,?,?)`).bind(ref,kind,owner,"7".repeat(64),`evidence/${ref}`,`fixture-${ref}`).run();
      }
      expect(await (await call(prefix+"/review",login.token,undefined)).json()).toMatchObject({case_review:{revision:1},eligible:null,destination:{version:1,revision:1,account_suffix:"1141"}});
      expect(await moneyBack()).toMatchObject({owed:[],cancelled:[{case_ref:caseId,order_ref:ref,step:"check",amount_minor:toReturn}],accounts_ready:true});
      expect((await readQueue()).queue.items).toMatchObject([{action_id:`refund:${caseId}`,kind:"refund_review",case_ref:caseId,reason:"refund_pending"}]);
      if(parts)expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toMatchObject({state:"review",partial:{received_minor:7000,pay_to:null}});
      expect((await call(prefix+"/review",customerToken.token,{expected_revision:1,decision:"needs_evidence"},"fixture-not-owner")).status).not.toBe(200);
      const hold={expected_revision:1,decision:"needs_evidence"};
      expect(await (await call(prefix+"/review",login.token,hold,"fixture-return-hold-doc")).json()).toEqual({revision:2,decision:"needs_evidence"});
      expect(await (await call(prefix+"/review",login.token,hold,"fixture-return-hold-doc")).json()).toEqual({revision:2,decision:"needs_evidence"});
      const caseProof={expected_revision:2,decision:"remedy_reviewed",evidence_ref:documents.review,confirmed_case_evidence:true};
      expect(await (await call(prefix+"/review",login.token,caseProof,"fixture-return-remedy-review")).json()).toEqual({revision:3,decision:"remedy_reviewed"});
      const match={expected_revision:1,destination_version:1,bank_statement_proof:documents.destination,confirmed_customer_requested_destination:true,bank_name:bankName,bank_account:account};
      expect((await call(prefix+"/refund-destination-review",login.token,{...match,bank_statement_proof:statement},"fixture-destination-reuses-incoming")).status).toBe(409);
      expect((await call(prefix+"/refund-destination-review",login.token,{...match,bank_account:"1111111111111141"},"fixture-wrong-same-suffix-dest")).status).toBe(409);
      expect(await (await call(prefix+"/refund-destination-review",login.token,match,"fixture-reviewed-destination")).json()).toEqual({revision:2});
      expect(await (await call(prefix+"/review",login.token,undefined)).json()).toMatchObject({eligible:{amount_minor:toReturn,case_revision:3,destination_revision:2,account_suffix:"1141"}});
      const approve={expected_revision:3,destination_version:1,destination_revision:2,confirmed_customer_destination_and_whole_unused_deposit:true};
      expect((await call(prefix+"/refund-approval",login.token,approve,"fixture-approve-no-native")).status).toBe(403);
      expect((await call(prefix+"/refund-approval",login.token,approve,"fixture-approve-other-target",true,
        await proof("refund.approve_reviewed_return",caseId+"x",approve))).status).toBe(403);
      const refundApproval=await proof("refund.approve_reviewed_return",caseId,approve);
      for(const unavailable of [undefined,("abcdef0123456788").repeat(4)]){
        bindingKey=unavailable;
        expect((await call(prefix+"/refund-approval",login.token,approve,"fixture-absent-or-rotated-key",true,refundApproval)).status).toBe(409);
        expect(await db.prepare("SELECT count(*) n FROM refund_intents").first("n")).toBe(0);
      }
      bindingKey=givenRefundKey;
      const auth=await call(prefix+"/refund-approval",login.token,approve,"fixture-approve-refund",true,refundApproval);
      expect(auth.status,await auth.clone().text()).toBe(200);
      const draft=await auth.json() as {id:string;state:string;paid:boolean};
      expect(draft).toMatchObject({state:"approved_pending",paid:false});
      const refundQueueId=`refund:${draft.id}`;
      expect((await readQueue()).queue.items).toMatchObject([{action_id:refundQueueId,job_id:null,kind:"refund_review",
        order_ref:ref,case_ref:caseId,target_ref:draft.id,reason:"refund_pending"}]);
      expect(await db.prepare("SELECT status,refunded_minor FROM return_cases WHERE id=?").bind(caseId).first()).toEqual({status:"active",refunded_minor:0});
      expect(await db.prepare("SELECT count(*) n FROM ledger_entries WHERE source_kind='refund_transfer'").first("n")).toBe(0);
      // S13.02a and S11.06a: the independent next commitment may be held
      // by an unavailable carrier OR by a scoped emergency pause. The already
      // approved refund must continue in each separate isolated test.
      const next = await submitCustomInquiry(db, { customerId:customer, intentKey:"fixture-provider-hold-inquiry",
        originHost:"browser",description:"Separate synthetic goods",quantity:2 });
      if(!next.ok)throw Error(next.errorCode);
      const nextAdmin = `/api/v1/owner/custom-commerce/quotes/${next.order.orderRef}`;
      const nextBuyer = `/api/v1/customer/orders/custom-requests/${next.order.orderRef}`;
      expect((await call(nextAdmin+"/draft",login.token,{expected_order_revision:1,expected_draft_revision:0,
        shipping_estimate_minor:100,service_fee_minor:300,tentative_total_minor:8450,expiry_hours:24},"fixture-provider-hold-draft")).status).toBe(200);
      const nextProof=evidence("nextsupplier");
      await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
        VALUES (?,'supplier_document','owner',?,'application/pdf',40,?,?,?)`).bind(nextProof,owner,"6".repeat(64),`evidence/${nextProof}`,"fixture-provider-hold-evidence").run();
      const nextSource = await call(nextAdmin+"/issuance/source",login.token,{...sourceBody,evidence_ref:nextProof},"fixture-provider-hold-source");
      expect(nextSource.status,await nextSource.clone().text()).toBe(200);
      const {source_review} = await nextSource.json() as {source_review:string};
      expect((await call(nextAdmin+"/issuance",login.token,{...send,source_review},"fixture-provider-hold-issue")).status).toBe(200);
      expect(await (await call(nextBuyer+"/agreement",customerToken.token,undefined,undefined,false)).json())
        .toMatchObject({state:"available",order_revision:2,quote_revision:1,policy_version:1});
      const pausePath="/api/v1/owner/pauses/new_orders";
      if (pauseDuringRefund) {
        const agent=await issueCredential(db,{kind:"agent",ref:"fixture-agent",ttlSeconds:900,scopes:["jobs.run","catalog.prepare"]});
        const activatePause={active:true,expected_revision:1,reason:"Synthetic new commitments only"};
        const denied=await call(pausePath,agent.token,activatePause,"fixture-pause-agent-denied");
        expect(denied.status).toBe(403);
        expect(await denied.json()).toMatchObject({error:{code:"forbidden"}});
        expect((await call("/api/v1/owner/finance/settings",agent.token)).status).toBe(403);
        expect(await db.prepare("SELECT active,revision FROM shop_pauses WHERE id='new_orders'").first()).toEqual({active:0,revision:1});
        const paused=await call(pausePath,login.token,activatePause,"fixture-owner-new-orders-pause");
        expect(paused.status,await paused.clone().text()).toBe(200);
        const effective=await paused.json();
        expect(effective).toMatchObject({scope:"new_orders",active:true,revision:2});
        expect(await (await call(pausePath,login.token,activatePause,"fixture-owner-new-orders-pause")).json()).toEqual(effective);
        const newIntent="fixture-no-new-inquiry-when-paused";
        const blocked=await call("/api/v1/customer/orders/custom-requests",customerToken.token,{
          intent_key:newIntent,request_text:"Synthetic fresh inquiry",
        },newIntent,false);
        expect(blocked.status).toBe(423);
        expect(await blocked.json()).toMatchObject({error:{code:"paused"}});
        expect(await db.prepare("SELECT count(*) n FROM orders WHERE intent_key=?").bind(newIntent).first("n")).toBe(0);
        expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json())
          .toEqual({state:"verified",can_submit_receipt:false});
        expect((await readQueue()).queue.items.map((i)=>i.action_id)).toContain(refundQueueId);
        expect(await db.prepare("SELECT active FROM shop_pauses WHERE id='automation'").first("active")).toBe(0);
      } else {
        await db.prepare("UPDATE custom_checkout_locality_links SET enabled=0 WHERE delivery_locality_id='loc_dushanbe'").run();
      }
      const held = await call(nextBuyer+"/agreement",customerToken.token,undefined,undefined,false);
      expect(held.status).toBe(200);
      expect(held.headers.get("Cache-Control")).toMatch(/\bno-store\b/);
      expect(await held.json()).toEqual({state:"unavailable"});
      expect((await call(nextBuyer+"/agreement",customerToken.token,acceptedBody,"fixture-provider-hold-no-consent",false)).status).toBe(404);
      expect(await (await call(nextBuyer+"/payment",customerToken.token,{},"fixture-provider-hold-no-payment",false)).json())
        .toEqual({state:"unavailable"});
      expect(await db.prepare("SELECT consent_revision,payment_state FROM orders WHERE id=?").bind(next.order.id).first())
        .toEqual({consent_revision:0,payment_state:"not_started"});
      expect(await db.prepare("SELECT count(*) n FROM payment_instructions WHERE order_ref=?").bind(next.order.orderRef).first("n")).toBe(0);
      expect(await (await call(`/api/v1/customer/returns?tab=active&order_ref=${ref}`,customerToken.token,undefined,undefined,false)).json())
        .toMatchObject({cases:[{case_ref:caseId,order_ref:ref,status:"active",verified_refund_tjs_minor:null}]});
      const transfer={expected_revision:1,receiving_destination_version:1,statement_evidence:documents.payout,
        bank_reference:"SYNTHETIC-REFUND-FAKE-ONLY",bank_amount_minor:toReturn,account_suffix:"1141",occurred_at:now(),
        confirmed_actual_outgoing_bank_transfer:true};
      const secondNative=await proof("refund.record_reviewed_transfer",draft.id,transfer);
      const bankProofBody={...transfer,bank_name:bankName,bank_account:account};
      const refundPath=`${prefix}/refunds/${draft.id}/transfer`;
      expect((await call(refundPath,login.token,{...bankProofBody,bank_amount_minor:toReturn-1},"fixture-invalid-refund-amount",true,secondNative)).status).toBe(409);
      expect((await call(refundPath,login.token,{...bankProofBody,bank_account:"2222222222221141"},"fixture-outgoing-same-suffix-invalid",true,secondNative)).status).toBe(409);
      await db.prepare(`CREATE TRIGGER fixture_outgoing_ledger_failure BEFORE INSERT ON ledger_entries
        WHEN NEW.source_kind='refund_transfer' BEGIN SELECT RAISE(ABORT,'fixture refund rollback'); END`).run();
      expect((await call(refundPath,login.token,bankProofBody,"fixture-record-refund",true,secondNative)).status).toBe(500);
      expect(await db.prepare("SELECT status FROM refund_intents WHERE id=?").bind(draft.id).first("status")).toBe("approved_pending");
      expect(await db.prepare("SELECT count(*) n FROM owner_actual_refund_transfers").first("n")).toBe(0);
      expect((await readQueue()).queue.items.map((i)=>i.action_id)).toEqual([refundQueueId]);
      await db.prepare("DROP TRIGGER fixture_outgoing_ledger_failure").run();
      const finished=await call(refundPath,login.token,bankProofBody,"fixture-record-refund",true,secondNative);
      expect(finished.status,await finished.clone().text()).toBe(200);
      const refundOutcome={id:draft.id,state:"verified_refund",paid:true};
      expect(await finished.json()).toEqual(refundOutcome);
      expect(await (await call(`/api/v1/customer/returns?tab=history&order_ref=${ref}`,customerToken.token,undefined,undefined,false)).json())
        .toMatchObject({cases:[{case_ref:caseId,order_ref:ref,status:"refunded",verified_refund_tjs_minor:toReturn}]});
      expect(await (await call("/api/v1/customer/payment-history?filter=refunds",customerToken.token,undefined,undefined,false)).json())
        .toMatchObject({items:[{id:draft.id,kind:"refund",status:"verified_refund",amount_minor:toReturn,order_ref:ref}],scope:"verified_shop_only"});
      expect((await readQueue()).queue.items.map((i)=>i.action_id)).not.toContain(refundQueueId);
      expect(await (await call(refundPath,login.token,bankProofBody,"fixture-record-refund",true,secondNative)).json()).toEqual(refundOutcome);
      expect(await db.prepare("SELECT status,refunded_minor FROM return_cases WHERE id=?").bind(caseId).first()).toEqual({status:"refunded",refunded_minor:toReturn});
      const wrongBankRef={...partial,expected_revision:bank.instruction.revision+1,statement_evidence:extraStatement,
        bank_reference:transfer.bank_reference,amount_minor:500,received_at:now()};
      const incomingDuplicate=await proof("payment.reconcile_bank",bank.instruction.instruction_id,wrongBankRef);
      expect((await call(reviewPath,login.token,wrongBankRef,"fixture-bidirectional-bank-reference",true,incomingDuplicate)).status).toBe(409);
      expect(await db.prepare("SELECT order_status,payment_state FROM orders WHERE id=?").bind(inquiry.order.id).first()).toEqual({order_status:"cancelled",payment_state:"refunded"});
      expect(await db.prepare("SELECT state FROM payable_intentions").first("state")).toBe("released");
      expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toEqual({state:"refunded",can_submit_receipt:false});
      expect(await db.prepare("SELECT count(*) n FROM ledger_entries WHERE source_kind='refund_transfer' AND accounting_effect='decrease' AND signed_amount_minor=?").bind(-toReturn).first("n")).toBe(2);
      if(parts){
        // Money that still arrives after the refund belongs to the buyer as a whole.
        const late={...partial,expected_revision:bank.instruction.revision+2,statement_evidence:evidence("late-money"),bank_reference:"SYNTHETIC-AFTER-REFUND",amount_minor:1100,received_at:now()};
        await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
          VALUES (?,'payment_receipt','owner',?,'application/pdf',40,?,'evidence/late-money','fixture-late-money')`).bind(late.statement_evidence,owner,"7".repeat(64)).run();
        expect(await (await call(reviewPath,login.token,late,"fixture-money-after-refund",true,await proof("payment.reconcile_bank",bank.instruction.instruction_id,late))).json())
          .toMatchObject({status:"excess_overpaid",excess_minor:1100,paid_amount_verified:false});
        expect(await moneyBack()).toMatchObject({owed:[{kind:"extra_payment",amount_minor:1100}],cancelled:[]});
        expect(await db.prepare("SELECT count(*) AS n FROM procurement_preparation_tasks").first("n")).toBe(0);
      }
      if (pauseDuringRefund) {
        expect(await db.prepare("SELECT count(*) n FROM owner_actual_refund_transfers WHERE intent_id=?").bind(draft.id).first("n")).toBe(1);
        expect(await db.prepare(`SELECT count(*) n FROM outbox_events WHERE resource_id=? AND event_type='shop.customer_notice_candidate'
          AND json_extract(payload,'$.kind')='refund_completed'`).bind(draft.id).first("n")).toBe(1);
        expect(await db.prepare("SELECT active,revision FROM shop_pauses WHERE id='new_orders'").first()).toEqual({active:1,revision:2});
        const reopen={active:false,expected_revision:2};
        const denied=await call(pausePath,login.token,reopen,"fixture-no-unsigned-resume");
        expect(await denied.json()).toMatchObject({error:{code:"step_up_required"}});
        expect(await db.prepare("SELECT active,revision FROM shop_pauses WHERE id='new_orders'").first()).toEqual({active:1,revision:2});
        const native=await proof("shop.set_pause","new_orders",reopen);
        const reopened=await call(pausePath,login.token,reopen,"fixture-authorized-new-orders-resume",true,native);
        expect(reopened.status,await reopened.clone().text()).toBe(200);
        expect(await reopened.json()).toMatchObject({scope:"new_orders",active:false,revision:3});
        expect(await (await call(nextBuyer+"/agreement",customerToken.token,undefined,undefined,false)).json())
          .toMatchObject({state:"available",order_revision:2,quote_revision:1,policy_version:1});
        expect(await db.prepare("SELECT consent_revision,payment_state FROM orders WHERE id=?").bind(next.order.id).first())
          .toEqual({consent_revision:0,payment_state:"not_started"});
        expect(await db.prepare("SELECT count(*) n FROM payment_instructions WHERE order_ref=?").bind(next.order.orderRef).first("n")).toBe(0);
        expect(await (await call(paymentPath,customerToken.token,undefined,undefined,false)).json()).toEqual({state:"refunded",can_submit_receipt:false});
      }
    }
    expect(await db.prepare("SELECT procurement_authorized, salam_formed FROM payment_instructions").first()).toEqual({procurement_authorized:0,salam_formed:0});
    // The whole sum in time opened one purchase; money that is short, late or extra opens none.
    expect(await db.prepare("SELECT count(*) AS n FROM payment_receipt_commits WHERE procurement_task_id IS NULL AND formation_or_authority_valid = 0").first("n")).toBe(parts?3:refundMode?0:1);
    expect(await db.prepare("SELECT count(*) AS n FROM procurement_preparation_tasks").first("n")).toBe(parts?0:1);
  }
  await db.prepare("UPDATE quote_versions SET expires_at = ? WHERE order_id = ?").bind(at(-1), inquiry.order.id).run();
  const checkout = `/api/v1/customer/orders/custom-requests/${ref}/checkout`;
  expect(await (await call(`${checkout}?decisions=1`,customerToken.token,undefined,undefined,false)).json())
    .toEqual({status:"accepted",public_ref:ref,item_label:"Isolated goods",quantity:2});
  expect(await (await call(checkout,customerToken.token,undefined,undefined,false)).json())
    .toMatchObject((refundMode||mode==="exact")?{error:{code:"state_conflict"}}:{status:"expired"});
  expect((await call(`${checkout}?decisions=1`,strangerToken.token,undefined,undefined,false)).status).toBe(404);
  await db.prepare("UPDATE customer_addresses SET recipient_name = 'A later change', revision = 3 WHERE id = 'fixture-address'").run();
  expect(await db.prepare("SELECT recipient_name, street_details, delivery_note, locality_label_tj, locality_label_ru FROM accepted_order_address_snapshots WHERE order_id = ?")
    .bind(inquiry.order.id).first()).toEqual({recipient_name:"Fixture recipient",street_details:null,delivery_note:null,locality_label_tj:"Душанбе",locality_label_ru:"Душанбе"});
  expect(await db.prepare("SELECT count(*) n FROM custom_quote_checkout_acceptances").first("n")).toBe(1);
  expect(await db.prepare("SELECT count(*) n FROM payment_instructions").first("n")).toBe(collect?1:0);
  expect(await db.prepare("SELECT count(*) n FROM ledger_entries").first("n")).toBe(mode==="exact"?12:parts?8:settles?4:collect?7:0);
  expect(await db.prepare("SELECT count(*) n FROM dispatch_deliveries").first("n")).toBe(mode==="partial_excess"?1:0);
}, 60_000);

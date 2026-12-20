import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import { CURRENT_LEGAL_DOCS } from "../src/auth/terms";
import { app } from "../src/index";
import { submitCustomInquiry } from "../src/inquiry";
import { stagePendingNotificationBinding, verifyAndSwitchNotificationDestination } from "../src/notifications/channels";

let db: D1Database;
let mf: Miniflare;
const owner = "quote-contract-owner";
const customer = "quote-contract-customer";
const stranger = "quote-contract-stranger";
const now = () => new Date(Date.now()).toISOString();
const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const evidence = (suffix: string) => `ev_${suffix.padEnd(22, "0")}`;
const fxEvidence = evidence("fx");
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
async function approveContracts() {
  await db.prepare(`INSERT INTO custom_checkout_policy_versions (version,seller_legal_name,terms_tj,terms_ru,terms_evidence_ref,seller_evidence_ref,approved_by,effective_at,valid_until,entrusted_freight_approved)
    VALUES (1,'Isolated fixture seller','Шартҳои санҷишӣ','Условия изолированного теста',?,?,?,?,?,1)`).bind(terms, seller, owner, at(-2), at(100)).run();
  await db.prepare(`INSERT INTO localities (id, code, name_tj, name_ru, region_type, actor_ref, last_operation_key)
    VALUES (?,'fixture-city','Шаҳр','Город','city',?,'locality-fixture-001')`).bind(locality, owner).run();
  await db.prepare(`INSERT INTO carrier_services (id,provider_code,provider_name,service_mode,status,billing_basis,tariff_rate_minor,tariff_currency,
    eta_min_days,eta_max_days,pickup_warehouse_address,pickup_contact,evidence_ref,actor_ref,last_operation_key)
    VALUES (?,'fixture-provider','Private fixture carrier','ordinary','active','flat_parcel',100,'TJS',6,9,'Warehouse #1','Not a real contact',?,?,'carrier-fixture-001')`)
    .bind(service, carrier, owner).run();
  await db.prepare(`INSERT INTO carrier_service_versions (id,carrier_service_id,version,status,billing_basis,tariff_rate_minor,tariff_currency,
    min_charge_minor,eta_min_days,eta_max_days,pickup_warehouse_address,evidence_ref,actor_ref)
    VALUES ('cvr_synthetic-version',?,1,'active','flat_parcel',100,'TJS',0,6,9,'Warehouse #1',?,?)`).bind(service,carrier,owner).run();
  await db.prepare(`INSERT INTO carrier_locality_coverage (id,carrier_service_id,locality_id,pickup_point_name,pickup_point_address,actor_ref,last_operation_key)
    VALUES (?,?,?,'Test Pickup','Warehouse #1',?,'coverage-fixture-001')`).bind(coverage, service, locality, owner).run();
  await db.prepare(`INSERT INTO custom_checkout_locality_links (delivery_locality_id,carrier_locality_id,evidence_ref,approved_by,enabled,revision)
    VALUES ('loc_dushanbe',?,?,?,1,1)`).bind(locality, link, owner).run();
}

it("issues only a documented exact quote and accepts its bilingual terms and warehouse recipient without a payment or sending a message", async () => {
  await seedEvidence();
  const inquiry = await submitCustomInquiry(db, { customerId: customer, intentKey: "inquiry-contract-checkout-fixture",
    originHost: "browser", description: "Isolated goods", quantity: 2 });
  if (!inquiry.ok) throw new Error(inquiry.errorCode);
  const ownerToken = await issueCredential(db,{kind:"owner",ref:owner,ttlSeconds:3600});
  const customerToken = await issueCredential(db,{kind:"customer",ref:customer,ttlSeconds:3600});
  const strangerToken = await issueCredential(db,{kind:"customer",ref:stranger,ttlSeconds:3600});
  const ref = inquiry.order.orderRef, adminPath = `/api/v1/owner/custom-commerce/quotes/${ref}`;
  const buyerPath = `/api/v1/customer/orders/custom-requests/${ref}/agreement`;
  async function call(path: string, token: string, body?: unknown, key?: string, isOwner = true) {
    const headers: Record<string,string> = { ...(isOwner ? { Cookie: `__Host-hsk_shop_owner=${token}` } : { Authorization: `Bearer ${token}` }) };
    if (body) Object.assign(headers,{ Origin:"http://localhost:5173", "Content-Type":"application/json", "Idempotency-Key":key });
    return app.request(path,{method:body ? "POST" : "GET",headers,...(body ? {body:JSON.stringify(body)} : {})},testEnvBindings({SHOP_DB:db}));
  }
  const draft = await call(`${adminPath}/draft`,ownerToken.token,{ expected_order_revision:1,expected_draft_revision:0,
    shipping_estimate_minor:100,service_fee_minor:300,tentative_total_minor:8100,expiry_hours:24 },"fixture-draft-create");
  expect(draft.status).toBe(200);
  const sourceBody = {expected_order_revision:1,expected_draft_revision:1,evidence_ref:supplier,source_unit_cost_minor:3500,source_currency:"CNY",
    available_quantity:2,observed_at:at(-1),valid_until:at(30),exact_non_discounted_source_reviewed:true,goods_and_shipment_terms_reviewed:true};
  expect((await call(`${adminPath}/issuance/source`,ownerToken.token,{ ...sourceBody,evidence_ref:carrier },"fixture-source-wrong-kind")).status).toBe(409);
  const doc = await call(`${adminPath}/issuance/source`,ownerToken.token,sourceBody,"fixture-source-approved");
  expect(doc.status).toBe(200);
  const sourceReview = (await doc.json() as {source_review:string}).source_review;
  expect((await (await call(`${adminPath}/issuance`,ownerToken.token)).json())).toMatchObject({issuance:{routes:[]}});
  const send = {expected_order_revision:1,expected_draft_revision:1,expected_quote_revision:0,source_review:sourceReview,
    policy_version:1,coverage_id:coverage,coverage_revision:1,carrier_version:1,delivery_locality_id:"loc_dushanbe",locality_link_revision:1};
  expect((await call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-missing-owner-policy")).status).toBe(409);
  await approveContracts();
  expect((await (await call(`${adminPath}/issuance`,ownerToken.token)).json())).toMatchObject({issuance:{pricing_unconfirmed:true,routes:[]}});
  expect((await call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-missing-evidence-fx")).status).toBe(409);
  await db.prepare(`INSERT INTO fx_rates (id,base_currency,rate_micros,source_name,evidence_ref,observed_at,expires_at,recorded_by,last_operation_key)
    VALUES ('fx_fixture_cny','CNY',1100000,'Synthetic actual-rate evidence',?,?,?,?, 'fx-fixture-cny-01')`).bind(fxEvidence,at(-1),at(30),owner).run();
  expect((await (await call(`${adminPath}/issuance`,ownerToken.token)).json())).toMatchObject({issuance:{routes:[{coverage_id:coverage,supplier_tjs_minor:7700,freight_tjs_minor:100}]}});
  await db.prepare("UPDATE quote_drafts SET quoted_total_tjs_minor = 8200 WHERE order_id = ?").bind(inquiry.order.id).run();
  expect((await call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-inconsistent-total")).status).toBe(409);
  await db.prepare("UPDATE quote_drafts SET quoted_total_tjs_minor = 8100 WHERE order_id = ?").bind(inquiry.order.id).run();
  expect((await call(`${adminPath}/issuance`,ownerToken.token,{...send,delivery_locality_id:"loc_khujand"},"fixture-wrong-route")).status).toBe(409);
  const issued = await Promise.all([call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-quote-send"),
    call(`${adminPath}/issuance`,ownerToken.token,send,"fixture-quote-send")]);
  expect(issued.map((r)=>r.status)).toEqual([200,200]);
  expect(await db.prepare("SELECT count(*) n FROM quote_versions WHERE order_id = ?").bind(inquiry.order.id).first("n")).toBe(1);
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
  const accept = { expected_order_revision:2,expected_quote_revision:1,policy_version:1,
    recipient_address_id:"fixture-address",recipient_address_revision:1,terms_accepted:true,displayed_locale:"tj" };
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
  await db.prepare("UPDATE quote_versions SET expires_at = ? WHERE order_id = ?").bind(at(-1), inquiry.order.id).run();
  const checkout = `/api/v1/customer/orders/custom-requests/${ref}/checkout`;
  expect(await (await call(`${checkout}?decisions=1`,customerToken.token,undefined,undefined,false)).json())
    .toEqual({status:"accepted",public_ref:ref,item_label:"Isolated goods",quantity:2});
  expect(await (await call(checkout,customerToken.token,undefined,undefined,false)).json()).toMatchObject({status:"expired"});
  expect((await call(`${checkout}?decisions=1`,strangerToken.token,undefined,undefined,false)).status).toBe(404);
  await db.prepare("UPDATE customer_addresses SET recipient_name = 'A later change', revision = 3 WHERE id = 'fixture-address'").run();
  expect(await db.prepare("SELECT recipient_name, street_details, delivery_note, locality_label_tj, locality_label_ru FROM accepted_order_address_snapshots WHERE order_id = ?")
    .bind(inquiry.order.id).first()).toEqual({recipient_name:"Fixture recipient",street_details:null,delivery_note:null,locality_label_tj:"Душанбе",locality_label_ru:"Душанбе"});
  expect(await db.prepare("SELECT count(*) n FROM custom_quote_checkout_acceptances").first("n")).toBe(1);
  expect(await db.prepare("SELECT count(*) n FROM payment_instructions").first("n")).toBe(0);
  expect(await db.prepare("SELECT count(*) n FROM ledger_entries").first("n")).toBe(0);
  expect(await db.prepare("SELECT count(*) n FROM dispatch_deliveries").first("n")).toBe(0);
});

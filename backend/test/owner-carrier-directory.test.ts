import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { carrierDirectoryPageSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { projectEligibleRoutes } from "../src/carriers";
import { issueCredential } from "../src/auth/credentials";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let token: string;

beforeAll(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["qa-owner"]);
  token = (await issueCredential(db, { kind: "owner", ref: "qa-owner", ttlSeconds: 900 })).token;
});

afterAll(async () => { await mf?.dispose(); });

function route(path = "", bearer?: string, method = "GET") {
  return app.request("http://localhost/api/v1/owner/carrier-directory" + path, {
    method, ...(bearer ? { headers: { Cookie: "__Host-hsk_shop_owner=" + bearer } } : {}),
  }, testEnvBindings({ SHOP_DB: db }));
}

async function carrier(id: string, name: string, status: "draft" | "disabled" | "archived" = "draft") {
  await db.prepare(`INSERT INTO carrier_services
    (id,provider_code,provider_name,service_mode,status,billing_basis,tariff_rate_minor,tariff_currency,
     eta_min_days,eta_max_days,pickup_warehouse_address,pickup_contact,free_storage_days,paid_storage_days,actor_ref,last_operation_key)
    VALUES (?, ?, ?, 'ordinary', ?, 'weight_kg', 1200, 'TJS', 7, 13, 'Warehouse A', 'internal-contact', 0, NULL, 'qa-actor', 'fixture-key')`)
    .bind(id, id, name, status).run();
}

describe("A04.1 owner carrier directory", () => {
  it("requires an owner and only exposes a no-store read", async () => {
    expect((await route()).status).toBe(401);
    const agent = await issueCredential(db, { kind: "agent", ref: "qa-agent", ttlSeconds: 900, scopes: ["jobs.run"] });
    expect((await route("", agent.token)).status).toBe(403);
    const result = await route("", token);
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(carrierDirectoryPageSchema.parse(await result.json())).toEqual({ items: [], next_offset: null });
    expect((await route("", token, "POST")).ok).toBe(false);
    expect((await route("?offset=4", token)).status).toBe(400);
  });

  it("returns bounded, paginatable projections; distinguishes locality/coverage status and null storage from zero", async () => {
    await carrier("csv_draft1", "Fixture cargo");
    await carrier("csv_archive", "Archived fixture", "archived");
    await db.prepare(`INSERT INTO localities (id,code,name_tj,name_ru,region_type,active,actor_ref,last_operation_key)
      VALUES ('loc_city1','city','Шаҳр','Город','city',1,'qa-actor','fixture-key'),
             ('loc_city2','old','Кӯҳна','Старый','district',0,'qa-actor','fixture-key')`).run();
    await db.prepare(`INSERT INTO carrier_locality_coverage
      (id,carrier_service_id,locality_id,pickup_point_name,pickup_point_address,supports_last_mile,actor_ref,last_operation_key)
      VALUES ('clc_point1','csv_draft1','loc_city1','Pickup A','Address A',1,'qa-actor','fixture-key'),
             ('clc_point2','csv_draft1','loc_city2','Pickup B','Address B',0,'qa-actor','fixture-key')`).run();
    await Promise.all(Array.from({ length: 20 }, (_, i) => carrier("csv_page" + String(i), "Later " + String(i), "disabled")));
    const page = carrierDirectoryPageSchema.parse(await (await route("", token)).json());
    expect(page.items).toHaveLength(20);
    expect(page.next_offset).toBe(20);
    expect(page.items[0]).toMatchObject({
      id: "csv_draft1", status: "draft", free_storage_days: 0, paid_storage_days: null, has_evidence: false,
      coverage: [{ name_tj: "Кӯҳна", active: false, supports_last_mile: false }, { name_tj: "Шаҳр", active: false, supports_last_mile: true }],
    });
    expect(JSON.stringify(page)).not.toMatch(/internal-contact|qa-actor|evidence_ref/);
    const next = carrierDirectoryPageSchema.parse(await (await route("?offset=20", token)).json());
    expect(next.next_offset).toBeNull();
    expect(next.items).toHaveLength(1);
    expect(page.items.some((record) => record.id === next.items[0]?.id)).toBe(false);
    const archive = carrierDirectoryPageSchema.parse(await (await route("?archive=1", token)).json());
    expect(archive.items.map((record) => record.id)).toEqual(["csv_archive"]);
  });
});

it("creates an owner-only, versioned cargo draft without opening a buyer route", async () => {
  const carrier = { provider_code: "fixture_cargo_admin", provider_name: "Fixture Cargo",
    service_mode: "ordinary", billing_basis: "weight_kg", tariff_rate_minor: 950, tariff_currency: "TJS",
    eta_min_days: 5, eta_max_days: 8, pickup_warehouse_address: "Fixture Depot", pickup_contact: "Fixture contact" };
  const env = testEnvBindings({ SHOP_DB: db });
  const ownerHeaders = { Origin: "http://localhost:5173", Cookie: `__Host-hsk_shop_owner=${token}`,
    "Content-Type": "application/json", "Idempotency-Key": "owner_cargo_draft_fixture_123" };
  const save = (body: unknown, headers = ownerHeaders) => app.request("/api/v1/owner/carrier-directory/drafts", {
    method: "POST", headers, body: JSON.stringify(body),
  }, env);
  expect((await save({ ...carrier, status: "active" })).status).toBe(400);
  expect((await save({ ...carrier, eta_max_days: 2 })).status).toBe(400);
  expect((await save(carrier, { ...ownerHeaders, Cookie: "" })).status).toBe(401);
  const [first, replay] = await Promise.all([save(carrier), save(carrier)]);
  expect(first.status).toBe(200);
  expect(replay.status).toBe(200);
  const saved = await first.json() as { carrier_id: string; version: number };
  expect(await replay.json()).toEqual(saved);
  expect((await save({ ...carrier, tariff_rate_minor: 960 })).status).toBe(409);
  expect(await db.prepare("SELECT status, evidence_ref, revision FROM carrier_services WHERE id = ?").bind(saved.carrier_id).first())
    .toEqual({ status: "draft", evidence_ref: null, revision: 1 });
  expect(await db.prepare("SELECT status, count(*) n FROM carrier_service_versions WHERE carrier_service_id = ?").bind(saved.carrier_id).first())
    .toEqual({ status: "draft", n: 1 });
  expect(await db.prepare("SELECT count(*) n FROM carrier_locality_coverage WHERE carrier_service_id = ?").bind(saved.carrier_id).first()).toEqual({ n: 0 });
  const visible = carrierDirectoryPageSchema.parse(await (await route("", token)).json());
  expect(visible.items.some(x => x.id === saved.carrier_id && x.status === "draft" && x.coverage.length === 0)).toBe(true);
  expect(JSON.stringify(visible)).not.toContain("Fixture contact");
});

it("S09.03a: carrier disable stops new routing while an existing parcel and its buyer tracking stay unchanged",async()=>{
  const env=testEnvBindings({SHOP_DB:db}), prefix="/api/v1/owner/carrier-directory";
  const post=(path:string,body:unknown,key:string,cookie=token)=>app.request(prefix+path,{method:"POST",body:JSON.stringify(body),
    headers:{Cookie:`__Host-hsk_shop_owner=${cookie}`,Origin:"http://localhost:5173","Content-Type":"application/json","Idempotency-Key":key}},env);
  const locality=await post("/route-localities",{code:"route-test",name_tj:"Шаҳри санҷишӣ",name_ru:"Тестовый город",region_type:"city"},"fixture-create-locality");
  expect(locality.status).toBe(200);
  const loc=(await locality.json() as {id:string}).id;
  const carrier=await post("/drafts",{provider_code:"reviewed_test_carrier",provider_name:"Verified Fixture",service_mode:"air",
    billing_basis:"flat_parcel",tariff_rate_minor:100,tariff_currency:"TJS",pickup_warehouse_address:"Fixture Warehouse",
    pickup_contact:"Fixture contact",eta_min_days:3,eta_max_days:5},"fixture-reviewed-carrier-draft");
  expect(carrier.status).toBe(200);
  const id=(await carrier.json() as {carrier_id:string}).carrier_id;
  const serviceProof="ev_"+"S".repeat(22),routeProof="ev_"+"R".repeat(22),wrong="ev_"+"W".repeat(22);
  for (const [ref,kind] of [[serviceProof,"delivery_proof"],[routeProof,"delivery_proof"],[wrong,"payment_receipt"]]) {
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,?,'owner','qa-owner','application/pdf',1,?,?,?)`).bind(ref,kind,"b".repeat(64),`evidence/${ref}`,`fixture-${ref}`).run();
  }
  const applicability={effective_at:new Date(Date.now()-60_000).toISOString(),valid_until:null};
  const active={applicability,status:"active",expected_revision:1,evidence_ref:serviceProof,confirmed_documented_tariff:true,verified_last_mile:false};
  expect((await post(`/${id}/state`,{...active,evidence_ref:wrong},"fixture-wrong-proof")).status).toBe(409);
  expect((await post(`/${id}/state`,active,"fixture-carrier-activation","")).status).toBe(401);
  expect(await (await post(`/${id}/state`,active,"fixture-carrier-activation")).json()).toEqual({version:2,revision:2});
  expect(await (await post(`/${id}/state`,active,"fixture-carrier-activation")).json()).toEqual({version:2,revision:2});
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"unavailable"});
  const config={applicability,expected_revision:0,carrier_version:2,locality_id:loc,delivery_locality_id:"loc_dushanbe",evidence_ref:routeProof,
    pickup_name:"Fixture Point",pickup_address:"Fixture Pickup",verified_last_mile:false,confirmed_exact_pickup_and_locality:true};
  expect((await post(`/${id}/coverage`,{...config,verified_last_mile:true},"fixture-invented-lastmile")).status).toBe(409);
  expect(await db.prepare("SELECT count(*) n FROM custom_checkout_locality_links").first("n")).toBe(0);
  expect((await post(`/${id}/coverage`,{...config,evidence_ref:serviceProof},"fixture-not-route-proof")).status).toBe(409);
  const created=await post(`/${id}/coverage`,config,"fixture-reviewed-locality");
  expect(created.status,await created.clone().text()).toBe(200);
  const first=await created.json();
  expect(await (await post(`/${id}/coverage`,config,"fixture-reviewed-locality")).json()).toEqual(first);
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"available",routes:[{carrier_service_id:id,carrier_version:2,supports_last_mile:false}]});
  expect(await db.prepare("SELECT count(*) n FROM carrier_route_reviews").first("n")).toBe(1);

  // An already dispatched obligation belongs to its actual carrier and order,
  // not to whatever service currently qualifies for a new quote.
  const orderRef="HSK-CARRIER-IN-TRANSIT", customer="cust_cargo_transit_fixture";
  const batchId=`cb_${"T".repeat(22)}`, parcelId=`cp_${"T".repeat(22)}`;
  const dispatchedAt=new Date(Date.now()-30_000).toISOString();
  const eta=new Date(Date.now()+24*60*60*1000).toISOString();
  await db.batch([
    db.prepare(`INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?,'active',0,?,?)`)
      .bind(customer,dispatchedAt,dispatchedAt),
    db.prepare(`INSERT INTO customer_notification_bindings
      (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash,status)
      VALUES ('nb_cargo_transit',?,'telegram','fixture-cargo-transit','telegram_private_chat','synthetic-fixture','synthetic-fixture-hash','revoked')`).bind(customer),
    db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,origin_host,
      notification_binding_id,notification_binding_revision,order_status,logistics_state,payment_state,procurement_state,created_at,updated_at,last_operation_key)
      VALUES ('ord_cargo_transit',?,?, 'intent-cargo-transit',?,'custom_inquiry','wakalah_agency','browser',
        'nb_cargo_transit',1,'active','in_transit','verified_paid','purchased',?,?,'transit-fixture-ord')`)
      .bind(orderRef,customer,"a".repeat(64),dispatchedAt,dispatchedAt),
    db.prepare(`INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,quantity,inquiry_description,created_at)
      VALUES ('oi_cargo_transit','ord_cargo_transit',?,1,'custom_inquiry',1,'Transit fixture',?)`).bind(customer,dispatchedAt),
    db.prepare(`INSERT INTO cargo_batches (id,carrier_id,batch_code,destination_locality_id,transport_mode,status,booked_at,accepted_at,dispatched_at,eta_at,evidence_ref,actor_ref,last_operation_key)
      VALUES (?,?,'TRANSIT-BATCH',?,'air','dispatched',?,?,?,?,?,'qa-owner','transit-fixture-batch')`)
      .bind(batchId,id,loc,dispatchedAt,dispatchedAt,dispatchedAt,eta,serviceProof),
    db.prepare(`INSERT INTO cargo_parcels (id,batch_id,order_ref,item_ref,required_qty,affected_qty,parcel_code,tracking_code,custody_state,
      booked_at,accepted_at,dispatched_at,eta_at,evidence_ref,actor_ref,last_operation_key)
      VALUES (?,?,?,'oi_cargo_transit',1,1,'TRANSIT-PARCEL','TRANSIT-TRACK-123','in_transit',?,?,?,?,?,'qa-owner','transit-fixture-parcel')`)
      .bind(parcelId,batchId,orderRef,dispatchedAt,dispatchedAt,dispatchedAt,eta,routeProof),
  ]);
  const buyer=(await issueCredential(db,{kind:"customer",ref:customer,ttlSeconds:900})).token;
  async function readTransit() {
    const buyerView=await app.request(`/api/v1/customer/orders/records/${orderRef}`,
      {headers:{Authorization:`Bearer ${buyer}`}},env);
    expect(buyerView.status).toBe(200);
    const operatorView=await app.request(`/api/v1/owner/logistics/batches/${batchId}`,
      {headers:{Cookie:`__Host-hsk_shop_owner=${token}`}},env);
    expect(operatorView.status).toBe(200);
    return {buyer:await buyerView.json(),operator:await operatorView.json(),
      batch:await db.prepare(`SELECT * FROM cargo_batches WHERE id=?`).bind(batchId).first(),
      parcel:await db.prepare(`SELECT * FROM cargo_parcels WHERE id=?`).bind(parcelId).first(),
      order:await db.prepare(`SELECT * FROM orders WHERE order_ref=?`).bind(orderRef).first()};
  }
  const transit=await readTransit();
  expect(transit.buyer).toMatchObject({status:"active",logistics:"in_transit",
    parcels:[{tracking_code:"TRANSIT-TRACK-123",dispatched_at:dispatchedAt,arrived_at:null,eta_at:eta}]});
  expect(transit.batch).toMatchObject({carrier_id:id,status:"dispatched"});
  expect(transit.parcel).toMatchObject({batch_id:batchId,custody_state:"in_transit"});
  const disable=await post(`/${id}/state`,{status:"disabled",expected_revision:2},"fixture-disable-carrier");
  expect(await disable.json()).toEqual({version:3,revision:3});
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"unavailable",reason:"no_eligible_route",routes:[]});
  expect(await readTransit()).toEqual(transit);
  expect(await db.prepare("SELECT status FROM carrier_service_versions WHERE carrier_service_id = ? AND version = 2").bind(id).first()).toEqual({status:"active"});
  expect(await (await post(`/${id}/state`,{...active,expected_revision:3},"fixture-reactivate-carrier")).json()).toEqual({version:4,revision:4});
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"unavailable"});
  expect((await post(`/${id}/coverage`,{...config,expected_revision:1,carrier_version:4},"fixture-recheck-carrier-pickup")).status).toBe(200);
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"available",routes:[{carrier_version:4}]});
  await db.prepare("UPDATE custom_checkout_locality_links SET enabled=0 WHERE delivery_locality_id='loc_dushanbe'").run();
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"unavailable"});
  await db.prepare("UPDATE custom_checkout_locality_links SET enabled=1 WHERE delivery_locality_id='loc_dushanbe'").run();
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"available"});
  const mapProof="ev_"+"M".repeat(22);
  await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
    VALUES (?,'delivery_proof','owner','qa-owner','application/pdf',1,?,?,?)`).bind(mapProof,"e".repeat(64),"evidence/map-qa-private","fixture-map-proof").run();
  await db.prepare("UPDATE custom_checkout_locality_links SET evidence_ref=?,revision=revision+1 WHERE delivery_locality_id='loc_dushanbe'").bind(mapProof).run();
  expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"unavailable"});
  expect((await post(`/${id}/coverage`,{...config,expected_revision:2,carrier_version:4},"fixture-recheck-changed-pickup-map")).status).toBe(200);

  await db.prepare(`INSERT INTO recovery_runs (id,fixture_sha256,fixture_version,backup_at,restored_at,restored_by,state,unlocked_by,unlocked_at)
    VALUES ('rcv_fixture12',?,1,'2026-12-20','2026-12-20','qa-owner','UNLOCKED','qa-owner','2026-12-20')`).bind("a".repeat(64)).run();
  for(const [i,proof] of [serviceProof,mapProof,routeProof].entries()){
    const quarantine=`rq_fixture_${i}`;
    await db.prepare(`INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at)
      VALUES (?,'rcv_fixture12','missing_media','evidence',?,'2026-12-20')`).bind(quarantine,proof).run();
    expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"unavailable"});
    const list=carrierDirectoryPageSchema.parse(await (await route("",token)).json());
    expect(list.items.find((row)=>row.id===id)?.coverage[0]?.active).toBe(false);
    await db.prepare(`UPDATE recovery_quarantine SET state='RESOLVED',resolution='verified',resolved_by='qa-owner',resolved_at='2026-12-21'
      WHERE id=?`).bind(quarantine).run();
    expect(await projectEligibleRoutes(db,{localityId:loc})).toMatchObject({status:"available"});
  }

});

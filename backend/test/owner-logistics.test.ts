import { expect, it } from "vitest";
import { ownerLogisticsBatchDetailSchema, ownerLogisticsBatchesSchema, ownerLogisticsHandoverSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

const now = "2026-12-20T00:00:00.000Z";
const batch = `cb_${"A".repeat(22)}`;
const parcel = `cp_${"B".repeat(22)}`;
const alternateBatch = `cb_${"C".repeat(22)}`;

it("reads verified owner-only logistics without exposing evidence, pickup credentials or inferred payment", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    await seedOperators(db, ["qa-owner"]);
    const token = (await issueCredential(db, { kind: "owner", ref: "qa-owner", ttlSeconds: 900 })).token;
    const customer = (await issueCredential(db, { kind: "customer", ref: "customer-fixture", ttlSeconds: 900 })).token;
    const env = testEnvBindings({ SHOP_DB: db });
    const read = (path: string, cookie = "__Host-hsk_shop_owner=" + token, method = "GET") =>
      app.request("http://localhost/api/v1/owner/logistics/batches" + path, { headers: { Cookie: cookie }, method }, env);

    expect((await read("", "")).status).toBe(401);
    expect((await read("", "__Host-hsk_shop_customer=" + customer)).ok).toBe(false);
    expect((await read("?offset=7")).status).toBe(400);
    expect((await read("", undefined, "POST")).ok).toBe(false);
    expect(await (await read("")).json()).toEqual({ items: [], next_offset: null });
    await db.batch([
      db.prepare(`INSERT INTO carrier_services
        (id,provider_code,provider_name,service_mode,billing_basis,tariff_rate_minor,tariff_currency,eta_min_days,eta_max_days,pickup_warehouse_address,pickup_contact,actor_ref,last_operation_key)
        VALUES ('csv_fixture','carrier','Fixture carrier','ordinary','weight_kg',1200,'TJS',5,10,'Warehouse','private-carrier-contact','internal-actor','fixture-key')`),
      db.prepare("INSERT INTO localities (id,code,name_tj,name_ru,region_type,actor_ref,last_operation_key) VALUES ('loc_fixture','city','Шаҳр','Город','city','actor','fixture-key')"),
      db.prepare(`INSERT INTO cargo_batches
        (id,carrier_id,batch_code,destination_locality_id,transport_mode,status,booked_at,accepted_at,billable_cost_minor,evidence_ref,actor_ref,last_operation_key)
        VALUES (?,'csv_fixture','BATCH-A','loc_fixture','land','accepted',?,?,0,'private-batch-proof','internal-actor','fixture-key'),
               (?,'csv_fixture','BATCH-C','loc_fixture','land','booked',?,NULL,0,NULL,'internal-actor','fixture-key')`)
        .bind(batch, now, now, alternateBatch, now),
      db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES ('customer-fixture','active',0,?,?)").bind(now, now),
      db.prepare(`INSERT INTO customer_notification_bindings (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash,status,binding_revision)
        VALUES ('nb_fixture_binding','customer-fixture','telegram','private-dest','telegram_private_chat','private-proof','synthetic-fixture-hash','revoked',1)`),
      db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,
        origin_host,notification_binding_id,notification_binding_revision,order_status,logistics_state,created_at,updated_at,last_operation_key)
        VALUES ('ord_fixture_order','HSK-FIXTURE-123','customer-fixture','fixture-intent',?,'custom_inquiry','wakalah_agency','browser','nb_fixture_binding',1,'active','ready_for_collection',?,?,'fixture-key')`)
        .bind("a".repeat(64), now, now),
      db.prepare(`INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,quantity,inquiry_description,created_at)
        VALUES ('oi_fixture_item','ord_fixture_order','customer-fixture',1,'custom_inquiry',3,'Fixture',?)`).bind(now),
      db.prepare(`INSERT INTO cargo_parcels (id,batch_id,order_ref,item_ref,required_qty,affected_qty,parcel_code,custody_state,booked_at,arrived_at,attributable_cost_minor,evidence_ref,actor_ref,last_operation_key)
        VALUES (?,?,'HSK-FIXTURE-123','oi_fixture_item',3,2,'PARCEL-B','arrived_unreleased',?,?,1400,'private-parcel-proof','internal-actor','fixture-key')`)
        .bind(parcel, batch, now, now),
    ]);
    const empty = await read(`/${batch}`);
    expect(empty.status).toBe(200);
    expect(empty.headers.get("Cache-Control")).toContain("no-store");
    const detail = ownerLogisticsBatchDetailSchema.parse(await empty.json());
    expect(detail).toMatchObject({ tracking_code: null, cost: null, accepted_at: now, arrived_at: null, has_carrier_evidence: true,
      parcels: [{ code: "PARCEL-B", quantity: 2, custody: "arrived_unreleased", cost: { minor: 1400, currency: "TJS" } }] });
    const index = ownerLogisticsBatchesSchema.parse(await (await read("")).json());
    expect(index.items).toHaveLength(2);

    const detailPath = `/${batch}/parcels/${parcel}`;
    expect((await read(`/${alternateBatch}/parcels/${parcel}`)).status).toBe(404);
    expect(ownerLogisticsHandoverSchema.parse(await (await read(detailPath)).json())).toMatchObject({
      parcel: { arrived_at: now, tracking_code: null }, release: null, delivery: null, receipt: null,
    });
    await db.batch([
      db.prepare(`INSERT INTO warehouse_releases (id,order_ref,item_ref,contract_kind,authorized_customer_ref,warehouse_name,warehouse_address,warehouse_contact,
        required_id_mode,recipient_name,recipient_phone,carrier_qr_ref,status,handover_mode,actor_ref,last_operation_key)
        VALUES ('release-fixture','HSK-FIXTURE-123','oi_fixture_item','custom_agency','customer-fixture','Fixture warehouse','private-address','private-contact',
          'carrier_qr','private-name','private-phone','private-qr','delivery_requested','carrier_delivery','internal-actor','fixture-key')`),
      db.prepare(`INSERT INTO handover_intents (id,release_id,carrier_id,mode,state,carrier_covers_destination,quoted_fee_tjs_minor,consented_fee_tjs_minor,fee_consented_at,actor_ref,last_operation_key)
        VALUES ('intent-fixture','release-fixture','csv_fixture','carrier_delivery','delivery_consented',1,2300,2300,?,'actor','op')`).bind(now),
      db.prepare(`INSERT INTO handover_receipts (id,release_id,authorized_customer_ref,total_units,received_units,disputed_units,status,milestone_at,actor_ref,last_operation_key)
        VALUES ('receipt-fixture','release-fixture','customer-fixture',3,1,1,'partially_received',?,'actor','op')`).bind(now),
    ]);
    const raw: unknown = await (await read(detailPath)).json();
    expect(JSON.stringify(raw)).not.toMatch(/private-|internal-actor|customer-fixture|release-fixture|receipt-fixture/);
    expect(ownerLogisticsHandoverSchema.parse(raw)).toMatchObject({
      release: { state: "delivery_requested", handed_over_at: null, has_evidence: false, seller_freight_paid: false },
      delivery: { state: "delivery_consented", consent_confirmed: true, accepted_fee_minor: 2300 },
      receipt: { status: "partially_received", received: 1, total: 3, disputed: 1 },
    });
    await db.prepare("UPDATE handover_intents SET state = 'dispatch_outcome_unknown' WHERE id = 'intent-fixture'").run();
    expect(ownerLogisticsHandoverSchema.parse(await (await read(detailPath)).json())).toMatchObject({
      delivery: { state: "dispatch_outcome_unknown", consent_confirmed: false, accepted_fee_minor: null },
    });
    const tpath = `/api/v1/owner/logistics/batches${detailPath}/tracking`;
    const same = { expected_revision: 1, tracking_code: "CARGO-QA-123", observed_at: new Date(Date.now() - 1000).toISOString() };
    const updateTracking = (body: unknown, key = "fixture_tracking_exact_0001", path = tpath) => app.request(path, {
      method: "POST", headers: { Cookie: "__Host-hsk_shop_owner=" + token, Origin: "http://localhost:5173",
        "Content-Type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(body),
    }, env);
    expect((await updateTracking(same)).status).toBe(409);
    const proof = "ev_aaaaaaaaaaaaaaaaaaaaaa";
    await db.batch([
      db.prepare(`INSERT INTO evidence_objects
        (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
        VALUES (?,'delivery_proof','owner','qa-owner','application/pdf',1,?,?,?)`)
        .bind(proof, "a".repeat(64), "evidence/private-proof", "fixture-tracking-proof"),
      db.prepare("UPDATE cargo_parcels SET evidence_ref = ? WHERE id = ?").bind(proof, parcel),
    ]);
    expect((await updateTracking(same, "fixture_tracking_wrong_batch", tpath.replace(batch, alternateBatch))).status).toBe(404);
    expect((await updateTracking({ ...same, evidence_ref: proof })).status).toBe(400);
    expect(ownerLogisticsHandoverSchema.parse(await (await read(detailPath)).json())).toMatchObject({ tracking_edit_revision: 1 });
    const writes = await Promise.all([updateTracking(same), updateTracking(same)]);
    for (const receipt of writes) {
      expect(receipt.status, await receipt.clone().text()).toBe(200);
      expect(await receipt.json()).toEqual({ revision: 2 });
    }
    expect((await updateTracking({ ...same, tracking_code: "WRONG-REVISION" }, "fixture_tracking_stale_01")).status).toBe(409);
    expect(await db.prepare(`SELECT tracking_code, custody_state, released_at from cargo_parcels WHERE id = ?`).bind(parcel).first())
      .toEqual({ tracking_code: same.tracking_code, custody_state: "arrived_unreleased", released_at: null });
    const afterFirst = await db.prepare("SELECT tracking_updated_at FROM cargo_parcels WHERE id = ?")
      .bind(parcel).first<{ tracking_updated_at: string }>();
    expect(afterFirst?.tracking_updated_at).toBe(same.observed_at);
    const staleProvider = { expected_revision: 2, tracking_code: "STALE-CARRIER-REF",
      observed_at: new Date(Date.parse(same.observed_at) - 1).toISOString() };
    expect((await updateTracking(staleProvider, "fixture_tracking_old_observation")).status).toBe(409);
    expect((await updateTracking({ ...staleProvider, observed_at: new Date(Date.now() + 60_000).toISOString() },
      "fixture_tracking_future_report")).status).toBe(400);
    // The actual UI never supplies its device clock; the server records a fresh
    // time and a same-key retry retains the first timestamp, not the retry's.
    const operatorUpdate = { expected_revision: 2, tracking_code: "SERVER-CARRIER-REF" };
    const manualKey = "fixture_tracking_server_clock_01";
    const start = Date.now();
    expect(await (await updateTracking(operatorUpdate, manualKey)).json()).toEqual({ revision: 3 });
    const readTracking = () => db.prepare(`SELECT tracking_code, tracking_updated_at, updated_at, revision,
      custody_state, released_at FROM cargo_parcels WHERE id = ?`).bind(parcel).first<{ tracking_updated_at: string; updated_at: string }>();
    const committed = await readTracking();
    expect(committed).toMatchObject({ tracking_code: "SERVER-CARRIER-REF", revision: 3, custody_state: "arrived_unreleased", released_at: null });
    expect(Date.parse(committed?.tracking_updated_at ?? "")).toBeGreaterThanOrEqual(start);
    expect(Date.parse(committed?.updated_at ?? "")).toBeGreaterThanOrEqual(Date.parse(committed?.tracking_updated_at ?? ""));
    expect(await (await updateTracking(operatorUpdate, manualKey)).json()).toEqual({ revision: 3 });
    expect(await (await updateTracking(same)).json()).toEqual({ revision: 2 });
    expect(await readTracking()).toEqual(committed);
    expect(await db.prepare("SELECT count(*) AS n FROM outbox_events").first()).toEqual({ n: 0 });
    const handoverPath=tpath.replace(/tracking$/,"handover");
    const evidence="ev_"+"H".repeat(22);
    await db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,'delivery_proof','owner','qa-owner','application/pdf',1,?,?,?)`).bind(evidence,"c".repeat(64),"evidence/fixture_handover","fixture-handover-pdf").run();
    const handover={expected_release_revision:1,expected_parcel_revision:3,evidence_ref:evidence,occurred_at:same.observed_at,
      confirmed_physical_handover_to_authorized_recipient:true};
    expect((await updateTracking(handover,"fixture-handover-before-ready",handoverPath)).status).toBe(409);
    expect(await db.prepare("SELECT status FROM warehouse_releases WHERE id='release-fixture'").first("status")).toBe("delivery_requested");
    await db.batch([
      db.prepare("UPDATE cargo_batches SET status='released', released_at=? WHERE id=?").bind(now,batch),
      db.prepare("UPDATE cargo_parcels SET custody_state='released_to_warehouse', released_at=?, affected_qty=3 WHERE id=?").bind(now,parcel),
      db.prepare("UPDATE orders SET payment_state='verified_paid',procurement_state='purchased' WHERE id='ord_fixture_order'"),
      db.prepare("UPDATE warehouse_releases SET status='ready_for_pickup',handover_mode='self_pickup' WHERE id='release-fixture'"),
      db.prepare("UPDATE handover_intents SET state='pickup_active',mode='self_pickup' WHERE id='intent-fixture'"),
    ]);
    expect((await updateTracking(handover,"fixture-handover-open-dispute",handoverPath)).status).toBe(409);
    await db.prepare("UPDATE handover_receipts SET received_units=0,disputed_units=0,status='open' WHERE id='receipt-fixture'").run();
    expect(ownerLogisticsHandoverSchema.parse(await (await read(detailPath)).json())).toMatchObject({handover_edits:{release_revision:1,parcel_revision:3}});
    expect((await updateTracking({...handover,evidence_ref:proof},"fixture-not-distinct-proof",handoverPath)).status).toBe(409);
    const accepted=await updateTracking(handover,"fixture-handover-verified-1",handoverPath);
    expect(accepted.status,await accepted.clone().text()).toBe(200);
    expect(await accepted.json()).toEqual({status:"handed_over",revision:2});
    expect(await (await updateTracking(handover,"fixture-handover-verified-1",handoverPath)).json()).toEqual({status:"handed_over",revision:2});
    expect(await db.prepare("SELECT count(*) n FROM verified_warehouse_handovers").first("n")).toBe(1);
    expect(await db.prepare("SELECT status,received_units FROM handover_receipts WHERE id='receipt-fixture'").first()).toEqual({status:"open",received_units:0});
    expect(await db.prepare("SELECT logistics_state FROM orders WHERE id='ord_fixture_order'").first("logistics_state")).toBe("ready_for_collection");
    expect(await db.prepare("SELECT count(*) n FROM outbox_events").first("n")).toBe(0);
    const lmParcel=`cp_${"L".repeat(22)}`, lmProof="ev_"+"L".repeat(22),dispatch="ev_"+"D".repeat(22);
    const dispatchAt=new Date(Date.parse(same.observed_at)-5000).toISOString();
    const beforeDispatch=new Date(Date.parse(dispatchAt)-1000).toISOString();
    for(const ev of [lmProof,dispatch])await db.prepare(`INSERT INTO evidence_objects
      (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
      VALUES (?,'delivery_proof','owner','qa-owner','application/pdf',1,?,?,?)`).bind(ev,"c".repeat(64),`evidence/${ev}`,`fixture-${ev}`).run();
    await db.batch([
      db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,
        origin_host,notification_binding_id,notification_binding_revision,order_status,logistics_state,payment_state,procurement_state,created_at,updated_at,last_operation_key)
        VALUES ('ord_fixture_last_mile','HSK-TEST-LAST-MILE','customer-fixture','fixture-intent-last-mile',?,'custom_inquiry','wakalah_agency','browser',
          'nb_fixture_binding',1,'active','out_for_delivery','verified_paid','purchased',?,?,'fixture-key')`).bind("b".repeat(64),now,now),
      db.prepare(`INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,quantity,inquiry_description,created_at)
        VALUES ('oi_fixture_last_mile','ord_fixture_last_mile','customer-fixture',1,'custom_inquiry',1,'Fixture',?)`).bind(now),
      db.prepare(`INSERT INTO cargo_parcels (id,batch_id,order_ref,item_ref,required_qty,affected_qty,parcel_code,custody_state,booked_at,released_at,evidence_ref,actor_ref,last_operation_key)
        VALUES (?,?,'HSK-TEST-LAST-MILE','oi_fixture_last_mile',1,1,'PARCEL-LM','released_to_warehouse',?,?,?,'actor','fixture-op')`).bind(lmParcel,batch,now,now,proof),
      db.prepare(`INSERT INTO warehouse_releases (id,order_ref,item_ref,contract_kind,authorized_customer_ref,warehouse_name,warehouse_address,
        warehouse_contact,required_id_mode,recipient_phone,status,handover_mode,actor_ref,last_operation_key)
        VALUES ('release-last-mile','HSK-TEST-LAST-MILE','oi_fixture_last_mile','custom_agency','customer-fixture','Fixture WH','Address',
          'Contact','phone_only','00001','delivery_requested','carrier_delivery','actor','fixture-op')`),
      db.prepare(`INSERT INTO handover_intents (id,release_id,carrier_id,mode,state,carrier_covers_destination,quoted_fee_tjs_minor,
        consented_fee_tjs_minor,fee_consented_at,dispatch_evidence_ref,actor_ref,last_operation_key,updated_at)
        VALUES ('intent-last-mile','release-last-mile','csv_fixture','carrier_delivery','delivery_dispatched',1,2300,2300,?,?,'actor','fixture-op',?)`)
        .bind(now,dispatch,dispatchAt),
    ]);
    const lmPath=handoverPath.replace(parcel,lmParcel);
    const lastMile={...handover,expected_parcel_revision:1,evidence_ref:lmProof};
    expect((await updateTracking({...lastMile,occurred_at:beforeDispatch},"fixture-handover-predates-dispatch",lmPath)).status).toBe(409);
    await db.prepare("UPDATE warehouse_releases SET status='ready_for_pickup',handover_mode='self_pickup' WHERE id='release-last-mile'").run();
    await db.prepare("UPDATE orders SET logistics_state='ready_for_collection' WHERE id='ord_fixture_last_mile'").run();
    expect((await updateTracking(lastMile,"fixture-competing-delivery-blocks-pickup",lmPath)).status).toBe(409);
    await db.prepare("UPDATE warehouse_releases SET status='delivery_requested',handover_mode='carrier_delivery' WHERE id='release-last-mile'").run();
    await db.prepare("UPDATE orders SET logistics_state='out_for_delivery' WHERE id='ord_fixture_last_mile'").run();
    expect((await updateTracking(lastMile,"fixture-handover-exact-last-mile",lmPath)).status).toBe(200);
    expect(await db.prepare("SELECT count(*) n FROM verified_warehouse_handovers").first("n")).toBe(2);
    await db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<21)
      INSERT INTO cargo_batches (id,carrier_id,batch_code,destination_locality_id,transport_mode,booked_at,actor_ref,last_operation_key)
      SELECT 'cb_'||printf('%022d',i),'csv_fixture','fixture-batch-'||i,'loc_fixture','land',?,'fixture-actor','fixture-op' FROM n`).bind(now).run();
    const first = ownerLogisticsBatchesSchema.parse(await (await read("")).json());
    const next = ownerLogisticsBatchesSchema.parse(await (await read(`?offset=${first.next_offset}`)).json());
    expect(first.items).toHaveLength(20);
    expect(first.next_offset).toBe(20);
    expect(next.items).toHaveLength(3);
    expect(next.next_offset).toBeNull();
    expect(new Set([...first.items, ...next.items].map((item) => item.id)).size).toBe(23);
  } finally { await mf.dispose(); }
}, 15_000);

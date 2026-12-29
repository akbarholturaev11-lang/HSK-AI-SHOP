import { describe, expect, it } from "vitest";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { app } from "../src/index";
import { openReceiptTracker, recordHandoverReceipt } from "../src/logistics/receipt";
import { customerHandoverSchema, customerOrderRecordsSchema, customerOrderTrackingSchema, customerReturnsSchema } from "@hsk-ai-shop/shared";

const BASE = "http://localhost:5173/api/v1/customer/orders";
const NOW = "2026-12-20T00:00:00.000Z";

async function seedCustomer(db: D1Database, key: string) {
  const customer = `cust_records_${key}`;
  await db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?, 'active', 0, ?, ?)").bind(customer, NOW, NOW).run();
  const binding = `nb_records_${key}`;
  // An old revoked destination must not block existing order reads.
  await db.prepare(`
    INSERT INTO customer_notification_bindings
      (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash,status,binding_revision)
    VALUES (?, ?, 'telegram', ?, 'telegram_private_chat', 'synthetic', 'synthetic-fixture-hash', 'revoked', 1)
  `).bind(binding, customer, key).run();
  const token = await issueCredential(db, { kind: "customer", ref: customer, ttlSeconds: 3600 });
  return { customer, binding, options: { headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token.token}` } } };
}

async function seedOrder(db: D1Database, by: Awaited<ReturnType<typeof seedCustomer>>, i: number, status: string, logistics: string) {
  const id = `ord_records_${i}`;
  const ref = `HSK-20261220-${String(i).padStart(6, "0")}`;
  await db.prepare(`
    INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,
      origin_host,notification_binding_id,notification_binding_revision,order_status,logistics_state,created_at,updated_at,last_operation_key)
    VALUES (?, ?, ?, ?, ?, 'custom_inquiry', 'wakalah_agency', 'browser', ?, 1, ?, ?, ?, ?, ?)
  `).bind(id, ref, by.customer, `intent_${i}`, "x".repeat(64), by.binding, status, logistics, NOW, NOW, `operation-${i}`).run();
  await db.prepare(`
    INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,title_tj_snapshot,title_ru_snapshot,quantity,inquiry_description,created_at)
    VALUES (?, ?, ?, 1, 'custom_inquiry', 'Дафтар', 'Тетрадь', 2, 'Fixture inquiry', ?)
  `).bind(`oi_records_${i}`, id, by.customer, NOW).run();
  return ref;
}

describe("My Orders active, history and tracking boundary", () => {
  it("projects only owned confirmed handover facts without private evidence or manufactured delivery", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      const owner = await seedCustomer(db, "handover");
      const other = await seedCustomer(db, "other");
      const ref = await seedOrder(db, owner, 9, "active", "ready_for_collection");
      const url = BASE + "/records/" + ref + "/handover";
      const env = testEnvBindings({ SHOP_DB: db });
      async function read() {
        const response = await app.request(url, owner.options, env);
        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toContain("no-store");
        return response.json();
      }
      expect(await read()).toEqual({ pickup: null, delivery: null, receipt: null });
      await db.prepare(`INSERT INTO warehouse_releases
        (id,order_ref,item_ref,authorized_customer_ref,contract_kind,warehouse_name,warehouse_address,warehouse_contact,
        required_id_mode,recipient_name,recipient_phone,carrier_qr_ref,handover_evidence_ref,actor_ref,last_operation_key)
        VALUES ('synthetic-release',?,'oi_records_9',?,'custom_agency','Fixture warehouse','Fixture address','Fixture contact',
          'carrier_qr','Fixture Recipient','+992000000000','private-qr','private-proof','internal-actor','internal-key')`)
        .bind(ref, owner.customer).run();
      const pending = await read();
      expect(pending).toMatchObject({ pickup: { status: "pending_readiness", warehouse_name: null, recipient_phone: null } });
      await db.prepare("UPDATE warehouse_releases SET status = 'ready_for_pickup' WHERE id = 'synthetic-release'").run();
      const qr = await read();
      expect(qr).toMatchObject({ pickup: { identification: "carrier_qr", warehouse_name: "Fixture warehouse", recipient_name: null, recipient_phone: null } });
      expect(JSON.stringify(qr)).not.toMatch(/private-qr|private-proof|internal-actor|synthetic-release/);
      await db.prepare("UPDATE warehouse_releases SET required_id_mode = 'phone_only' WHERE id = 'synthetic-release'").run();
      expect(await read()).toMatchObject({ pickup: { recipient_name: null, recipient_phone: "+992000000000" } });
      await db.prepare(`INSERT INTO handover_intents
        (id, release_id, carrier_id, mode, state, carrier_covers_destination, quoted_fee_tjs_minor, consented_fee_tjs_minor, fee_consented_at, actor_ref, last_operation_key)
        VALUES ('synthetic-intent','synthetic-release','synthetic-carrier','carrier_delivery','delivery_consented',1,2300,2300,?,'actor','op')`).bind(NOW).run();
      await db.prepare(`INSERT INTO handover_receipts
        (id, release_id, authorized_customer_ref, total_units, received_units, disputed_units, status, milestone_at, actor_ref, last_operation_key)
        VALUES ('synthetic-receipt','synthetic-release',?,2,1,1,'partially_received',?,'actor','op')`).bind(owner.customer, NOW).run();
      await db.prepare(`INSERT INTO handover_receipt_events
        (id,receipt_id,source,quantity_received,quantity_disputed,evidence_ref,actor_ref,occurred_at)
        VALUES ('synthetic-receipt-event','synthetic-receipt','carrier_handover',1,1,'private-receipt-proof','actor',?)`).bind(NOW).run();
      expect(await read()).toMatchObject({ pickup: { warehouse_name: null, recipient_phone: null },
        delivery: { state: "delivery_consented", quoted_fee: 2300, consented_fee: 2300 },
        receipt: { state: "partially_received", total: 2, received: 1, disputed: 1 } });
      await db.prepare("UPDATE handover_intents SET state = 'dispatch_outcome_unknown' WHERE id = 'synthetic-intent'").run();
      expect(await read()).toMatchObject({ pickup: { warehouse_name: null }, delivery: { state: "dispatch_outcome_unknown", quoted_fee: null, consented_fee: null } });
      await db.prepare("UPDATE handover_intents SET state = 'carrier_withdrawn_needs_resolution' WHERE id = 'synthetic-intent'").run();
      expect(await read()).toMatchObject({ pickup: { status: "delivery_outcome_unknown", warehouse_name: null, recipient_phone: null },
        delivery: { state: "carrier_withdrawn_needs_resolution", quoted_fee: null, consented_fee: null },
        receipt: { state: "partially_received", total: 2, received: 1, disputed: 1 } });
      await db.prepare("UPDATE handover_intents SET mode='self_pickup',state='pickup_active',dispatch_evidence_ref='private-prior-dispatch' WHERE id='synthetic-intent'").run();
      expect(await read()).toMatchObject({ pickup: { warehouse_name: null }, delivery: { state: "dispatch_outcome_unknown", quoted_fee: null, consented_fee: null } });
      await db.prepare("UPDATE handover_intents SET cancellation_verified_at=? WHERE id='synthetic-intent'").bind(NOW).run();
      expect(await read()).toMatchObject({ pickup: { warehouse_name: "Fixture warehouse" }, delivery: { state: "pickup_active", quoted_fee: null, consented_fee: null } });
      expect((await app.request(url, other.options, env)).status).toBe(404);
      expect((await app.request(url, {}, env)).status).toBe(401);
      await db.prepare("UPDATE warehouse_releases SET authorized_customer_ref = ? WHERE id = 'synthetic-release'").bind(other.customer).run();
      expect(await read()).toEqual({ pickup: null, delivery: null, receipt: null });
    } finally { await mf.dispose(); }
  }, 15_000);


  it("C09 keeps incomplete draft evidence non-actionable and shows only corroborated receipt facts", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      const owner = await seedCustomer(db, "handover_c09");
      const other = await seedCustomer(db, "handover_fixture_other");
      const ref = await seedOrder(db, owner, 91, "active", "ready_for_collection");
      const url = BASE + "/records/" + ref + "/handover";
      const env = testEnvBindings({ SHOP_DB: db });
      async function read() {
        const response = await app.request(url, owner.options, env);
        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toContain("no-store");
        const data = await response.json();
        expect(JSON.stringify(data)).not.toMatch(/carrier-fixture-proof|handover-fixture-proof|private-dispatch-proof|private-receipt-proof/);
        return data;
      }
      await db.prepare(`INSERT INTO warehouse_releases
        (id,order_ref,item_ref,authorized_customer_ref,contract_kind,warehouse_name,warehouse_address,warehouse_contact,
          required_id_mode,status,actor_ref,last_operation_key)
        VALUES ('c09-fixture-release',?,'oi_records_91',?,'custom_agency','Fixture warehouse','Fixture address','Fixture contact',
          'carrier_qr','ready_for_pickup','fixture','fixture-release')`).bind(ref, owner.customer).run();
      expect(await read()).toMatchObject({ pickup: { status: "held_missing_carrier_id", warehouse_name: null, identification: null }, receipt: null });
      await db.prepare("UPDATE warehouse_releases SET carrier_qr_ref='shop-fixture-placeholder' WHERE id='c09-fixture-release'").run();
      expect(await read()).toMatchObject({ pickup: { status: "held_missing_carrier_id", warehouse_name: null } });
      await db.prepare("UPDATE warehouse_releases SET carrier_qr_ref='carrier-fixture-proof' WHERE id='c09-fixture-release'").run();
      expect(await read()).toMatchObject({ pickup: { status: "ready_for_pickup", warehouse_name: "Fixture warehouse", identification: "carrier_qr" } });
      await db.prepare("UPDATE warehouse_releases SET status='handed_over' WHERE id='c09-fixture-release'").run();
      expect(await read()).toEqual({ pickup: null, delivery: null, receipt: null });
      await db.prepare("UPDATE warehouse_releases SET handover_evidence_ref='handover-fixture-proof',handed_over_at=? WHERE id='c09-fixture-release'").bind(NOW).run();
      expect(await read()).toMatchObject({ pickup: { status: "handed_over", warehouse_name: null }, receipt: null });
      await db.prepare("UPDATE warehouse_releases SET status='delivery_requested',handover_evidence_ref=NULL,handed_over_at=NULL WHERE id='c09-fixture-release'").run();

      await db.prepare(`INSERT INTO handover_intents
        (id,release_id,carrier_id,mode,state,carrier_covers_destination,quoted_fee_tjs_minor,consented_fee_tjs_minor,
          fee_consented_at,actor_ref,last_operation_key)
        VALUES ('c09-fixture-intent','c09-fixture-release','fixture-carrier','carrier_delivery','delivery_consented',1,2300,2300,
          'not-a-time','fixture','fixture-intent')`).run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_quote_pending_consent", quoted_fee: 2300, consented_fee: null } });
      await db.prepare("UPDATE handover_intents SET fee_consented_at=?,consented_fee_tjs_minor=2000 WHERE id='c09-fixture-intent'").bind(NOW).run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_quote_pending_consent", quoted_fee: 2300, consented_fee: null } });
      await db.prepare("UPDATE handover_intents SET quoted_fee_tjs_minor=NULL WHERE id='c09-fixture-intent'").run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_quote_pending_consent", quoted_fee: null, consented_fee: null } });
      await db.prepare("UPDATE handover_intents SET quoted_fee_tjs_minor=0,consented_fee_tjs_minor=0 WHERE id='c09-fixture-intent'").run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_consented", quoted_fee: 0, consented_fee: 0 } });
      await db.prepare("UPDATE handover_intents SET quoted_fee_tjs_minor=2300,consented_fee_tjs_minor=2300 WHERE id='c09-fixture-intent'").run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_consented", quoted_fee: 2300, consented_fee: 2300 } });
      await db.prepare("UPDATE handover_intents SET state='delivery_dispatched' WHERE id='c09-fixture-intent'").run();
      expect(await read()).toMatchObject({ delivery: { state: "dispatch_outcome_unknown", quoted_fee: null, consented_fee: null } });
      await db.prepare("UPDATE handover_intents SET state='completed',dispatch_evidence_ref='private-dispatch-proof' WHERE id='c09-fixture-intent'").run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_dispatched", quoted_fee: 2300, consented_fee: 2300 }, receipt: null });

      await db.prepare(`INSERT INTO handover_receipts
        (id,release_id,authorized_customer_ref,total_units,received_units,disputed_units,status,milestone_at,actor_ref,last_operation_key)
        VALUES ('c09-fixture-receipt','c09-fixture-release',?,2,2,0,'received',?,'fixture','fixture-receipt')`).bind(other.customer, NOW).run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_dispatched" }, receipt: null });
      await db.prepare("UPDATE handover_receipts SET authorized_customer_ref=? WHERE id='c09-fixture-receipt'").bind(owner.customer).run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_dispatched" }, receipt: null });
      await db.prepare(`INSERT INTO handover_receipt_events
        (id,receipt_id,source,quantity_received,quantity_disputed,evidence_ref,actor_ref,occurred_at)
        VALUES ('c09-fixture-event-1','c09-fixture-receipt','carrier_handover',1,0,'private-receipt-proof-1','fixture',?)`).bind(NOW).run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_dispatched" }, receipt: null });
      await db.prepare("UPDATE handover_receipts SET status='partially_received',received_units=1 WHERE id='c09-fixture-receipt'").run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_dispatched" }, receipt: { state: "partially_received", total: 2, received: 1 } });
      await db.prepare(`INSERT INTO handover_receipt_events
        (id,receipt_id,source,quantity_received,quantity_disputed,evidence_ref,actor_ref,occurred_at)
        VALUES ('c09-fixture-event-2','c09-fixture-receipt','customer_receipt',1,0,'private-receipt-proof-2',?,?)`).bind(other.customer, NOW).run();
      await db.prepare("UPDATE handover_receipts SET status='received',received_units=2 WHERE id='c09-fixture-receipt'").run();
      expect(await read()).toMatchObject({ delivery: { state: "delivery_dispatched" }, receipt: null });
      await db.prepare("UPDATE handover_receipt_events SET actor_ref=? WHERE id='c09-fixture-event-2'").bind(owner.customer).run();
      expect(await read()).toMatchObject({ delivery: { state: "completed" }, receipt: { state: "received", total: 2, received: 2 } });
      expect(await db.prepare("SELECT revision FROM handover_intents WHERE id='c09-fixture-intent'").first("revision")).toBe(1);
      expect((await app.request(url, other.options, env)).status).toBe(404);
    } finally { await mf.dispose(); }
  }, 30_000);

  it("C09 keeps verified receipt evidence and quantity atomic when the event insert fails", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      const buyer = await seedCustomer(db, "receipt_atomic");
      const other = await seedCustomer(db, "receipt_atomic_other");
      const ref = await seedOrder(db, buyer, 93, "active", "ready_for_collection");
      await db.prepare("UPDATE orders SET payment_state = 'verified_paid' WHERE order_ref = ?").bind(ref).run();
      await seedOperators(db, ["fixture_atomic_owner"]);
      const ownerCredential = await issueCredential(db, { kind: "owner", ref: "fixture_atomic_owner", ttlSeconds: 3600 });
      const owner = await resolveCredential(db, ownerCredential.token);
      const buyerCredential = await issueCredential(db, { kind: "customer", ref: buyer.customer, ttlSeconds: 3600 });
      const customer = await resolveCredential(db, buyerCredential.token);
      if (!owner || !customer) throw new Error("fixture principal missing");
      const releaseId = "atomic-fixture-release";
      await db.prepare(`INSERT INTO warehouse_releases
        (id,order_ref,item_ref,authorized_customer_ref,contract_kind,warehouse_name,warehouse_address,warehouse_contact,
         required_id_mode,status,recipient_phone,actor_ref,last_operation_key)
        VALUES (?,?,'oi_records_93',?,'custom_agency','Fixture warehouse','Fixture address','Fixture contact',
         'phone_only','ready_for_pickup','+992000000001','fixture','fixture-release')`).bind(releaseId, ref, buyer.customer).run();
      const opened = await openReceiptTracker(db, owner, {
        key: "atomic_fixture_open", releaseId, totalUnits: 2, milestoneAt: NOW,
      });
      if (opened.outcome !== "applied") throw new Error("open fixture receipt failed");
      const input = {
        key: "atomic_fixture_record_first", receiptId: opened.receiptId, expectedRevision: opened.revision,
        source: "carrier_handover" as const, quantityReceived: 1, evidenceRef: "synthetic-atomic-event-first", occurredAt: NOW,
      };
      const env = testEnvBindings({ SHOP_DB: db });
      const path = BASE + "/records/" + ref;
      const readHandover = async () => {
        const response = await app.request(path + "/handover", buyer.options, env);
        expect(response.status).toBe(200);
        const parsed = customerHandoverSchema.parse(await response.json());
        expect(JSON.stringify(parsed)).not.toContain(input.evidenceRef);
        return parsed.receipt;
      };
      const readPayment = async () => {
        const response = await app.request(path, buyer.options, env);
        expect(response.status).toBe(200);
        const record = customerOrderTrackingSchema.parse(await response.json());
        return [record.payment, record.payment_result];
      };
      const snapshot = async () => ({
        receipt: await db.prepare("SELECT received_units,disputed_units,status,revision,last_operation_key FROM handover_receipts WHERE id=?")
          .bind(opened.receiptId).first(),
        journal: await db.prepare("SELECT COUNT(*) n FROM operation_journal WHERE operation_key=?").bind(input.key).first("n"),
        audit: await db.prepare("SELECT COUNT(*) n FROM audit_events WHERE resource_id=? AND action='logistics.receipt_confirm'")
          .bind(opened.receiptId).first("n"),
        events: await db.prepare("SELECT COUNT(*) n FROM handover_receipt_events WHERE receipt_id=?").bind(opened.receiptId).first("n"),
        ledger: await db.prepare("SELECT COUNT(*) n FROM ledger_entries").first("n"),
      });
      const before = { db: await snapshot(), handover: await readHandover(), payment: await readPayment() };
      expect(before.handover).toEqual({ state: "open", total: 2, received: 0, disputed: 0 });
      expect(before.payment).toEqual(["verified_paid", null]);

      // Native SQLite failure, on this specific evidence write in the isolated D1 only.
      await db.prepare(`CREATE TRIGGER atomic_fixture_fail_evidence BEFORE INSERT ON handover_receipt_events
        WHEN NEW.evidence_ref = 'synthetic-atomic-event-first' BEGIN
          SELECT RAISE(ABORT, 'synthetic atomic evidence failure');
        END`).run();
      await expect(recordHandoverReceipt(db, owner, input)).rejects.toThrow(/synthetic atomic evidence failure/);
      expect({ db: await snapshot(), handover: await readHandover(), payment: await readPayment() }).toEqual(before);
      await db.prepare("DROP TRIGGER atomic_fixture_fail_evidence").run();

      const retry = await recordHandoverReceipt(db, owner, input);
      expect(retry).toMatchObject({
        outcome: "applied", receivedUnits: 1, remainingUnits: 1, status: "partially_received", inferredCarrierFeePaid: false,
      });
      if (retry.outcome !== "applied") throw new Error("same operation retry did not commit");
      expect(await readHandover()).toEqual({ state: "partially_received", total: 2, received: 1, disputed: 0 });
      expect(await recordHandoverReceipt(db, owner, { ...input, key: "atomic_fixture_duplicate", expectedRevision: retry.revision }))
        .toMatchObject({ outcome: "duplicate_evidence", receivedUnits: 1, remainingUnits: 1 });
      expect(await snapshot()).toMatchObject({ journal: 1, audit: 1, events: 1, ledger: before.db.ledger });

      expect(await recordHandoverReceipt(db, customer, {
        ...input, key: "atomic_fixture_confirm_last", expectedRevision: retry.revision,
        source: "customer_receipt", evidenceRef: "synthetic-atomic-event-last",
      })).toMatchObject({ outcome: "applied", status: "received", receivedUnits: 2, inferredCarrierFeePaid: false });
      expect(await readHandover()).toEqual({ state: "received", total: 2, received: 2, disputed: 0 });
      expect(await readPayment()).toEqual(before.payment);
      expect(await snapshot()).toMatchObject({ journal: 1, audit: 2, events: 2, ledger: before.db.ledger });
      expect((await app.request(path + "/handover", other.options, env)).status).toBe(404);
    } finally { await mf.dispose(); }
  }, 20_000);

  it("C07.3 exposes only a payment that reached the whole sum, never private fields or an invented result", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      const owner = await seedCustomer(db, "result");
      const other = await seedCustomer(db, "result_other");
      const ref = await seedOrder(db, owner, 29, "active", "in_transit");
      const env = testEnvBindings({ SHOP_DB: db });
      const url = BASE + "/records/" + ref;

      await db.batch([
        db.prepare(`INSERT INTO payable_intentions (id,intention_kind,reference_id,total_exposure_tjs_minor,expires_at,actor_ref,last_operation_key)
          VALUES ('int_synthetic','salam_order_instruction',?,2900,?,'fixture','fixture_intent')`).bind(ref, NOW),
        db.prepare(`INSERT INTO receiving_methods (id,bank_name,recipient_name,account_or_card,actor_ref,last_operation_key)
          VALUES ('rm_synthetic','Example method','Fixture name','PRIVATE-ACCOUNT','fixture','fixture_method')`),
        db.prepare(`INSERT INTO payment_instructions (id,screen_code,order_ref,intention_id,receiving_method_id,
          receiving_method_version,snap_bank_name,snap_recipient_name,snap_account_or_card,exact_amount_tjs_minor,
          destination_locality_id,delivery_deadline_at,expires_at,actor_ref,last_operation_key)
          VALUES ('pin_synthetic','C06',?,'int_synthetic','rm_synthetic',1,'Example method','Fixture name','PRIVATE-ACCOUNT',2900,
          'fixture_city',?,?,'fixture','fixture_instruction')`).bind(ref, NOW, NOW),
      ]);
      const appendTxn = async (id: string, status: string, amount: number, applied: number, shortfall: number, late: number) => {
        await db.prepare(`INSERT INTO bank_reconciliation_transactions (id,bank_reference,instruction_id,currency,amount_minor,
          applied_to_intent_minor,shortfall_minor,excess_minor,is_late,reconciliation_status,received_at,verified_by,last_operation_key)
          VALUES (?,?,'pin_synthetic','TJS',?,?,?,0,?,?,?,'fixture','fixture_transaction')`)
          .bind(`brt_fixture_${id}`, `PRIVATE-BANK-REFERENCE-${id}`, amount, applied, shortfall, late, status, NOW).run();
      };
      const readRecord = async () => {
        const res = await app.request(url, owner.options, env);
        expect(res.status).toBe(200);
        expect(res.headers.get("Cache-Control")).toMatch(/no-store/);
        const payload = customerOrderTrackingSchema.parse(await res.json());
        expect(JSON.stringify(payload)).not.toMatch(/PRIVATE-|fixture_transaction|Fixture name/);
        return payload;
      };
      const read = async () => (await readRecord()).payment_result;
      expect(await read()).toBeNull();
      await appendTxn("partial", "partial_shortfall", 1000, 1000, 1900, 0);
      expect(await read()).toBeNull();
      await appendTxn("late", "late_preserved", 2900, 0, 0, 1);
      expect(await read()).toBeNull();
      // The rest of the sum came in time: the parts together are the payment.
      await appendTxn("exact", "exact", 1900, 1900, 0, 0);
      // A bank record before the instruction is settled cannot report C07.3.
      expect(await read()).toBeNull();
      await db.prepare("UPDATE payment_instructions SET payment_state = 'verified_paid' WHERE id = 'pin_synthetic'").run();
      expect(await read()).toEqual({ amount_tjs_minor: 2900, method: "Example method", received_at: NOW });

      // S07.01h: preserve the paid/order and real shipment facts when a
      // separate logistics exception opens a remedy, without promising the old ETA.
      const priorEta = "2027-01-16T11:00:00.000Z";
      await db.batch([
        db.prepare(`INSERT INTO carrier_services
          (id,provider_code,provider_name,service_mode,billing_basis,tariff_rate_minor,tariff_currency,
          eta_min_days,eta_max_days,pickup_warehouse_address,pickup_contact,actor_ref,last_operation_key)
          VALUES ('csv_exception_fixture','fixture-exception','Fixture carrier','ordinary','weight_kg',100,'TJS',
          1,2,'Fixture warehouse','Fixture contact','fixture','fixture-carrier')`),
        db.prepare(`INSERT INTO cargo_batches
          (id,carrier_id,batch_code,destination_locality_id,transport_mode,status,booked_at,accepted_at,dispatched_at,actor_ref,last_operation_key)
          VALUES ('cb_exception_fixture','csv_exception_fixture','FIXTURE-EXCEPTION','fixture_city','land','dispatched',?,?,?,
          'fixture','fixture-cargo-batch')`).bind(NOW,NOW,NOW),
        db.prepare(`INSERT INTO cargo_parcels
          (id,batch_id,order_ref,item_ref,required_qty,affected_qty,parcel_code,tracking_code,custody_state,booked_at,
          accepted_at,dispatched_at,eta_at,actor_ref,last_operation_key)
          VALUES ('cp_exception_fixture','cb_exception_fixture',?,'oi_records_29',2,2,'FIXTURE-PARCEL','TRACK-EXCEPTION','in_transit',
          ?,?,?,?,'fixture','fixture-cargo-parcel')`).bind(ref,NOW,NOW,NOW,priorEta),
        db.prepare("UPDATE orders SET payment_state='verified_paid',procurement_state='purchased' WHERE order_ref=?").bind(ref),
      ]);
      expect(await readRecord()).toMatchObject({
        status:"active",logistics:"in_transit",payment:"verified_paid",case_open:false,
        parcels:[{tracking_code:"TRACK-EXCEPTION",accepted_at:NOW,dispatched_at:NOW,arrived_at:null,eta_at:priorEta}],
      });
      await db.batch([
        db.prepare("UPDATE orders SET order_status='exception',logistics_state='exception' WHERE order_ref=?").bind(ref),
        db.prepare("UPDATE cargo_parcels SET custody_state='held_disputed' WHERE id='cp_exception_fixture'"),
        db.prepare(`INSERT INTO return_cases
          (id,order_ref,item_ref,issue_key,authorized_customer_ref,contract_kind,formed,purchased,custody_state,route,
          reason_code,quantity,eligible_amount_minor,evidence_status,status,actor_ref,last_operation_key)
          VALUES ('rc_exception_fixture',?,'oi_records_29','issue_exception_fixture',?,'custom_agency',1,1,'in_transit',
          'in_flight_remedy_review','delay_or_non_delivery',2,0,'unavailable_support_fallback','active','fixture','fixture-exception-case')`)
          .bind(ref,owner.customer),
      ]);
      expect(await readRecord()).toMatchObject({
        ref,status:"active",logistics:"exception",payment:"verified_paid",case_open:true,
        payment_result:{amount_tjs_minor:2900,method:"Example method",received_at:NOW},
        parcels:[{tracking_code:"TRACK-EXCEPTION",accepted_at:NOW,dispatched_at:NOW,arrived_at:null,eta_at:null}],
      });
      const history = await app.request(BASE + "/records?tab=history", owner.options, env);
      expect(customerOrderRecordsSchema.parse(await history.json()).orders).toEqual([]);
      expect(await db.prepare("SELECT eta_at FROM cargo_parcels WHERE id='cp_exception_fixture'").first("eta_at")).toBe(priorEta);
      expect(await db.prepare("SELECT procurement_state FROM orders WHERE order_ref=?").bind(ref).first("procurement_state")).toBe("purchased");
      expect((await app.request(url, other.options, env)).status).toBe(404);
      expect((await app.request(url, {}, env)).status).toBe(401);
      await appendTxn("conflict", "exact", 2900, 2900, 0, 0);
      expect(await read()).toBeNull();
    } finally { await mf.dispose(); }
  }, 20_000);

  it("lists only owned records and does not call an incomplete delivery finished or infer a payment/ETA", async () => {
    const { mf, db } = await localD1();
    try {
      await applyMigrations(db);
      const owner = await seedCustomer(db, "owner");
      const other = await seedCustomer(db, "other");
      const ownActive = await seedOrder(db, owner, 1, "active", "in_transit");
      const ownCompleted = await seedOrder(db, owner, 2, "completed", "received");
      const unverifiedCompleted = await seedOrder(db, owner, 3, "completed", "ready_for_collection");
      await seedOrder(db, owner, 4, "inquiry_submitted", "not_started");
      await seedOrder(db, other, 5, "active", "in_transit");

      const env = testEnvBindings({ SHOP_DB: db });
      const res = await app.request(BASE + "/records?tab=active", owner.options, env);
      expect(res.status).toBe(200);
      const active = customerOrderRecordsSchema.parse(await res.json());
      expect(active.orders.map((x) => x.ref)).toEqual([unverifiedCompleted, ownActive]);
      expect(active.orders[0]).toMatchObject({ status: "active", logistics: "ready_for_collection", title_tj: "Дафтар", title_ru: "Тетрадь" });

      const history = await app.request(BASE + "/records?tab=history", owner.options, env);
      expect(history.status).toBe(200);
      expect(customerOrderRecordsSchema.parse(await history.json()).orders.map((x) => x.ref)).toEqual([ownCompleted]);

      const detail = await app.request(BASE + "/records/" + ownActive, owner.options, env);
      expect(detail.status).toBe(200);
      const record = customerOrderTrackingSchema.parse(await detail.json());
      expect(record).toMatchObject({ ref: ownActive, logistics: "in_transit", payment: "not_started", parcels: [] });
      expect(JSON.stringify(record)).not.toMatch(/private_destination|evidence_ref|customer_id|verifiedPaid|ledger/);

      expect((await app.request(BASE + "/records/" + ownActive, other.options, env)).status).toBe(404);
      expect((await app.request(BASE + "/records", {}, env)).status).toBe(401);
      expect((await app.request(BASE + "/records?tab=unknown", owner.options, env)).status).toBe(400);
      async function seedReturn(ref: string, num: number, customer: string, approved: boolean) {
        await db.prepare(`
          INSERT INTO return_cases (id,order_ref,item_ref,issue_key,authorized_customer_ref,contract_kind,formed,purchased,custody_state,route,
            reason_code,quantity,eligible_amount_minor,refunded_minor,evidence_status,status,refund_transfer_evidence_ref,refunded_at,actor_ref,last_operation_key)
          VALUES (?, ?, ?, ?, ?, 'custom_agency',1,1,'received','post_receipt_return_review',
            'defect_or_damaged',1,1000,500,'provided','refunded',?,?,'synthetic-owner','synthetic-case')
        `).bind(`rc_records_${num}`, ref, `oi_records_${num}`, `issue_records_${num}`, customer,
          approved ? "synthetic-proof" : null, approved ? NOW : null).run();
      }
      await seedReturn(ownActive, 1, owner.customer, false);
      await seedReturn(ownCompleted, 2, owner.customer, true);
      const returnBase = BASE.replace(/orders$/, "returns");
      const activeReturn = await app.request(returnBase + "?tab=active", owner.options, env);
      const activeCases = customerReturnsSchema.parse(await activeReturn.json());
      expect(activeCases.cases).toHaveLength(1);
      expect(activeCases.cases[0]).toMatchObject({ status: "verification_pending", verified_refund_tjs_minor: null });
      const returnHistory = await app.request(returnBase + "?tab=history", owner.options, env);
      const historyCases = customerReturnsSchema.parse(await returnHistory.json());
      expect(historyCases.cases).toHaveLength(1);
      expect(historyCases.cases[0]).toMatchObject({ status: "refunded", verified_refund_tjs_minor: 500 });
      const otherCases = await app.request(returnBase + "?tab=history", other.options, env);
      expect(customerReturnsSchema.parse(await otherCases.json()).cases).toEqual([]);
      const onOrder = await app.request(returnBase + "?tab=active&order_ref=" + ownActive, owner.options, env);
      expect(customerReturnsSchema.parse(await onOrder.json()).cases.map((row) => row.order_ref)).toEqual([ownActive]);
      const otherOnOrder = await app.request(returnBase + "?tab=active&order_ref=" + ownActive, other.options, env);
      expect(customerReturnsSchema.parse(await otherOnOrder.json()).cases).toEqual([]);
      expect((await app.request(returnBase + "?tab=active&order_ref=bad", owner.options, env)).status).toBe(400);
      // A supposedly complete order with an unverified return transfer belongs
      // in Active and links back to the filtered return list until money moves.
      await seedReturn(unverifiedCompleted, 3, owner.customer, false);
      await db.prepare("UPDATE orders SET logistics_state = 'received' WHERE order_ref = ?").bind(unverifiedCompleted).run();
      const held = await app.request(BASE + "/records/" + unverifiedCompleted, owner.options, env);
      expect(customerOrderTrackingSchema.parse(await held.json())).toMatchObject({ case_open: true, status: "active" });


    } finally { await mf.dispose(); }
  }, 15_000);
});

import { describe, expect, it } from "vitest";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { app } from "../src/index";
import { customerOrderRecordsSchema, customerOrderTrackingSchema, customerReturnsSchema } from "@hsk-ai-shop/shared";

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
      expect(await read()).toMatchObject({ pickup: { warehouse_name: null, recipient_phone: null },
        delivery: { state: "delivery_consented", quoted_fee: 2300, consented_fee: 2300 },
        receipt: { state: "partially_received", total: 2, received: 1, disputed: 1 } });
      await db.prepare("UPDATE handover_intents SET state = 'dispatch_outcome_unknown' WHERE id = 'synthetic-intent'").run();
      expect(await read()).toMatchObject({ pickup: { warehouse_name: null }, delivery: { state: "dispatch_outcome_unknown", quoted_fee: null, consented_fee: null } });
      expect((await app.request(url, other.options, env)).status).toBe(404);
      expect((await app.request(url, {}, env)).status).toBe(401);
      await db.prepare("UPDATE warehouse_releases SET authorized_customer_ref = ? WHERE id = 'synthetic-release'").bind(other.customer).run();
      expect(await read()).toEqual({ pickup: null, delivery: null, receipt: null });
    } finally { await mf.dispose(); }
  }, 15_000);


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

    } finally { await mf.dispose(); }
  });
});

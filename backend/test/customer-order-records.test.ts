import { describe, expect, it } from "vitest";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { app } from "../src/index";
import { customerOrderRecordsSchema, customerOrderTrackingSchema } from "@hsk-ai-shop/shared";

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
    } finally { await mf.dispose(); }
  });
});

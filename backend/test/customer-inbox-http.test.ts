import { expect, it } from "vitest";
import { customerInboxSchema } from "@hsk-ai-shop/shared";
import app from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE, resolveOrCreateLocalOwner } from "../src/auth/exchange";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

const origin = "http://localhost:5173";
const path = origin + "/api/v1/customer/inbox";

it("returns bounded, localized owner Inbox only, preserves obligations and never changes read state", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const now = new Date();
    const owner = async (suffix: string) => {
      const customer = await resolveOrCreateLocalOwner(db, {
        issuerSub: "synthetic_inbox_fixture_" + suffix, verifiedTelegramSub: null, revocationEpoch: 1,
        accountStatus: "active", activeShopCustomerId: null, explicitSwitchConfirmed: false, acknowledgementsAccepted: true,
        termsVersion: "2026-12-17", privacyVersion: "2026-12-17",
      }, now);
      if (!customer.customerId) throw new Error("fixture owner absent");
      const credential = await issueCredential(db, { kind: "customer", ref: customer.customerId, ttlSeconds: 3600, now });
      return { id: customer.customerId, token: credential.token };
    };
    const a = await owner("a");
    const b = await owner("b");
    const seed = (ownerRef: string, index: number, category: "orders" | "offers") => db.prepare(
      `INSERT INTO customer_inbox_notifications
      (id,customer_id,event_key,event_type,category,title_tj,body_tj,title_ru,body_ru,
       target_route,target_resource_type,target_resource_id,read_at,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(`inb_fixture_${index}`, ownerRef, `fixture_event_${index}`, category === "offers" ? "offer.available" : "quote.ready",
      category, `Паём ${index}`, "Маълумот", `Сообщение ${index}`, "Информация",
      category === "offers" ? "/products/stale" : "/orders/stale", "internal_reference", "internal_resource_id",
      index === 50 ? now.toISOString() : null, new Date(now.getTime() + index * 1000).toISOString());
    await db.batch([...Array.from({ length: 52 }, (_, index) => seed(a.id, index, index === 51 ? "offers" : "orders")), seed(b.id, 99, "orders")]);

    const env = testEnvBindings({ SHOP_DB: db });
    const request = (target: string, token = a.token, method = "GET") => app.request(path + target, {
      method, headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}`, Origin: origin },
    }, env);
    expect((await app.request(path, {}, env)).status).toBe(401);
    const list = await request("");
    expect(list.status).toBe(200);
    expect(list.headers.get("Cache-Control")).toBe("no-store");
    const result = customerInboxSchema.parse(await list.json());
    expect(result.scope).toBe("complete");
    expect(result.items).toHaveLength(50);
    expect(result.has_more).toBe(true);
    expect(result.unread_count).toBe(51);
    expect(result.items[0]).toMatchObject({ title_ru: "Сообщение 51", category: "offers", destination: "/", unread: true });
    expect(result.items[1]).toMatchObject({ title_tj: "Паём 50", destination: "/orders", unread: false });
    expect(JSON.stringify(result)).not.toMatch(/customer_id|delivery_state|internal_reference|stale|fixture_99/);
    expect(customerInboxSchema.parse(await (await request("", b.token)).json()).items).toHaveLength(1);
    const offer = customerInboxSchema.parse(await (await request("?filter=offers")).json());
    expect(offer.items).toHaveLength(1);
    expect(offer.unread_count).toBe(51);
    expect((await request("?filter=wrong")).status).toBe(400);
    expect((await request("?filter=all&filter=orders")).status).toBe(400);
    expect((await request("", a.token, "POST")).status).toBe(405);

    await db.prepare("UPDATE customers SET status = 'restricted' WHERE id = ?").bind(a.id).run();
    const restricted = customerInboxSchema.parse(await (await request("")).json());
    expect(restricted.scope).toBe("orders_only");
    expect(restricted.items.every((item) => item.category === "orders")).toBe(true);
    expect(restricted.unread_count).toBe(50);
    expect((await request("?filter=offers")).status).toBe(403);
    const tally = await db.prepare("SELECT COUNT(*) AS n FROM customer_inbox_notifications WHERE read_at IS NOT NULL").first<{ n: number }>();
    expect(tally?.n).toBe(1);
  } finally {
    await mf.dispose();
  }
}, 25_000);

it("opens only a current owned canonical order or quote from the Inbox and never mutates receipt or dispatch state", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const now = new Date();
    const iso = now.toISOString();
    const owner = async (label: string) => {
      const id = `cust_dest_${label}`;
      const binding = `nb_dest_${label}`;
      await db.batch([
        db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?,'active',0,?,?)").bind(id,iso,iso),
        db.prepare(`INSERT INTO customer_notification_bindings (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash,status)
          VALUES (?,?,'web',?,'web_push_device','fixture','fixture_hash_123456789','revoked')`).bind(binding,id,label),
      ]);
      const issued = await issueCredential(db, { kind: "customer", ref: id, ttlSeconds: 3600, now });
      return { id, binding, token: issued.token };
    };
    const a = await owner("0001");
    const b = await owner("0002");
    const seedOrder = async (label: string, customer: typeof a, status: string, expires?: string) => {
      const id = `ord_dest_${label}`;
      const ref = `HSK-OPEN-${label}`;
      await db.batch([
        db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,origin_host,
          notification_binding_id,notification_binding_revision,order_status,active_quote_revision,created_at,updated_at,last_operation_key)
          VALUES (?,?,?,?,?,'custom_inquiry','wakalah_agency','browser',?,1,?,?,?,?,'fixture_inbox_dest')`)
          .bind(id,ref,customer.id,`fixture_open_${label}`,"x".repeat(64),customer.binding,status,expires ? 1 : 0,iso,iso),
        db.prepare(`INSERT INTO order_items (id,order_id,customer_id,line_no,item_kind,quantity,inquiry_description,created_at)
          VALUES (?,?,?,1,'custom_inquiry',2,'Fixture order',?)`).bind(`oi_dest_${label}`,id,customer.id,iso),
      ]);
      if (expires) await db.prepare(`INSERT INTO quote_versions (id,order_id,quote_revision,channel,contract_model,quantity,
        source_evidence_ref,source_unit_cost_minor,source_currency,quoted_total_tjs_minor,issued_at,expires_at,issued_by_actor_type,issued_by_actor_id,operation_key)
        VALUES (?,?,1,'custom_inquiry','wakalah_agency',2,'internal_supplier_evidence',700,'CNY',1400,?,?,'owner','fixture_owner','fixture_quote')`)
        .bind(`qtv_dest_${label}`,id,iso,expires).run();
      return ref;
    };
    const active = await seedOrder("ACTIVE",a,"active");
    const foreign = await seedOrder("FOREIGN",b,"active");
    const quote = await seedOrder("CURRENT",a,"quote_ready",new Date(now.getTime() + 60_000).toISOString());
    const expired = await seedOrder("EXPIRED",a,"quote_ready",new Date(now.getTime() - 60_000).toISOString());
    const row = (label: string, customer: typeof a, eventType: string, ref: string, destination = `/orders/${ref}`, category = "orders") => db.prepare(`INSERT INTO customer_inbox_notifications
      (id,customer_id,event_key,event_type,category,title_tj,body_tj,title_ru,body_ru,target_route,target_resource_type,target_resource_id,created_at)
      VALUES (?,?,?,?,?,'Паём','Маълумот','Сообщение','Информация',?,'order',?,?)`)
      .bind(`inb_dest_${label}`,customer.id,`inbox_event_${label}`,eventType,category,destination,ref,iso);
    await db.batch([
      row("tracking",a,"order.dispatched",active), row("quote",a,"quote.ready",quote),
      row("expired",a,"quote.ready",expired), row("missing",a,"order.dispatched","HSK-OPEN-MISSING"),
      row("foreign_order",a,"order.dispatched",foreign), row("foreign_notice",b,"order.dispatched",foreign),
      row("legacy_path",a,"order.dispatched",active,"/support/history"), row("offer",a,"offer.available",active,"/catalog","offers"),
    ]);
    const env = testEnvBindings({ SHOP_DB: db });
    const open = (label: string, token: string | null = a.token, method = "GET") => app.request(`${path}/inb_dest_${label}/destination`,
      { method, headers: token ? { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}`, Origin: origin } : {} },env);
    const tally = async () => db.prepare(`SELECT
      (SELECT COUNT(*) FROM customer_inbox_notifications WHERE read_at IS NOT NULL) AS read_count,
      (SELECT COUNT(*) FROM outbox_events) AS outbox_count,
      (SELECT COUNT(*) FROM dispatch_deliveries) AS delivery_count`).first();
    const before = await tally();
    expect((await open("tracking",null)).status).toBe(401);
    const exact = await open("tracking");
    expect(exact.status).toBe(200);
    expect(exact.headers.get("Cache-Control")).toBe("no-store");
    expect(await exact.json()).toEqual({ destination: `/orders/${active}` });
    expect(await (await open("quote")).json()).toEqual({ destination: `/orders/${quote}/checkout` });
    for (const label of ["expired", "missing", "foreign_order", "legacy_path"]) {
      expect(await (await open(label)).json()).toEqual({ destination: "/orders" });
    }
    expect(await (await open("offer")).json()).toEqual({ destination: "/" });
    expect((await open("foreign_notice")).status).toBe(404);
    expect((await open("absent")).status).toBe(404);
    expect((await open("tracking",a.token,"POST")).status).toBe(405);
    await db.prepare("UPDATE customers SET status='restricted' WHERE id=?").bind(a.id).run();
    expect(await (await open("tracking")).json()).toEqual({ destination: "/orders" });
    expect(await (await open("quote")).json()).toEqual({ destination: "/orders" });
    expect((await open("offer")).status).toBe(404);
    expect(await tally()).toEqual(before);
  } finally {
    await mf.dispose();
  }
}, 25_000);

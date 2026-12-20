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

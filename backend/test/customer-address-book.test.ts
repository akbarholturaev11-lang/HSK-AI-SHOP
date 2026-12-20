import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { expect, it } from "vitest";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import type { Env } from "../src/env";
import { type AppEnv } from "../src/http";
import { createSavedAddress, setDefaultAddress, setDefaultLocality } from "../src/profile";
import { customerAddressBook } from "../src/routes/customer-address-book";
import { applyMigrations, localD1 } from "./helpers";

it("reads only the active authenticated account's masked C13 addresses and verified locality without changing stored rows", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const now = new Date().toISOString();
    for (const [id, status] of [["cus_first", "active"], ["cus_second", "active"], ["cus_restricted", "restricted"]]) {
      await db.prepare("INSERT INTO customers (id,status,created_at,updated_at) VALUES (?,?,?,?)").bind(id, status, now, now).run();
    }
    const first = await createSavedAddress(db, "cus_first", {
      label: "Home fixture", recipientName: "First fixture", contactPhone: "+992901234542",
      localityId: "loc_dushanbe", streetDetails: "Fixture Street", deliveryNote: "Not in list projection",
    });
    await setDefaultAddress(db, "cus_first", first.id, 0);
    await setDefaultLocality(db, "cus_second", "loc_khujand", 0);

    // Compose with a fixture session middleware using the real credential lookup;
    // the production index likewise mounts after the customer route guard.
    const harness = new Hono<AppEnv>();
    harness.use("*", async (c, next) => {
      c.set("requestId", "address-test-1");
      const token = getCookie(c, CUSTOMER_SESSION_COOKIE);
      const principal = token ? await resolveCredential(c.env.SHOP_DB, token) : null;
      if (principal) c.set("principal", principal);
      return next();
    });
    harness.route("/api/v1/customer/addresses", customerAddressBook);
    const env: Env = { SHOP_DB: db, SHOP_MEDIA: {} as R2Bucket, SHOP_ENV: "test", RELEASE_FLAGS: "{}", SHOP_ORIGIN: "http://localhost:5173" };
    const url = "/api/v1/customer/addresses";
    const withSession = async (id: string) => {
      const { token } = await issueCredential(db, { kind: "customer", ref: id, ttlSeconds: 900 });
      return { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}` };
    };
    const session = await withSession("cus_first");
    expect((await harness.request(url, {}, env)).status).toBe(401);
    const owned = await harness.request(url, { headers: session }, env);
    expect(owned.status).toBe(200);
    expect(owned.headers.get("cache-control")).toBe("private, no-store");
    const body = await owned.text();
    expect(body).toContain("Home fixture");
    expect(body).toContain("+99290 **** 42");
    expect(body).not.toContain("+992901234542");
    expect(body).not.toContain("Not in list projection");
    expect(body).not.toContain("cus_first");
    expect(JSON.parse(body).addresses[0]).toMatchObject({ is_default: true, locality: { available: true } });

    const second = await harness.request(url, { headers: await withSession("cus_second") }, env);
    expect(await second.json()).toEqual({
      addresses: [], has_more: false, default_locality: { id: "loc_khujand", label_tj: "Хуҷанд", label_ru: "Худжанд" }, default_locality_unavailable: false,
    });
    expect((await harness.request(url, { headers: await withSession("cus_restricted") }, env)).status).toBe(404);
    await db.prepare("UPDATE delivery_localities SET status='INACTIVE' WHERE id='loc_dushanbe'").run();
    const archived = await harness.request(url, { headers: session }, env);
    expect(await archived.json()).toMatchObject({
      addresses: [{ is_default: true, locality: { available: false } }], default_locality: null, default_locality_unavailable: true,
    });
    expect((await harness.request(url, { method: "POST", headers: session }, env)).status).toBe(404);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM customer_addresses").first("n")).toBe(1);
  } finally {
    await mf.dispose();
  }
}, 30000);

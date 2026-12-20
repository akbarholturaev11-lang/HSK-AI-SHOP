import { customerLocalityDirectorySchema } from "@hsk-ai-shop/shared";
import { expect, it } from "vitest";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import app from "../src/index";
import { createSavedAddress, setDefaultAddress, setDefaultLocality } from "../src/profile";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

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

    // Exercise the deployed API mount and customer credential boundary, not
    // a second authentication middleware created for this test.
    const origin = "http://localhost:5173";
    const env = testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN: origin });
    const url = origin + "/api/v1/customer/addresses";
    const withSession = async (id: string) => {
      const { token } = await issueCredential(db, { kind: "customer", ref: id, ttlSeconds: 900 });
      return { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}`, Origin: origin };
    };
    const session = await withSession("cus_first");
    expect((await app.request(url, {}, env)).status).toBe(401);
    const owned = await app.request(url, { headers: session }, env);
    expect(owned.status).toBe(200);
    expect(owned.headers.get("cache-control")).toBe("no-store");
    const body = await owned.text();
    expect(body).toContain("Home fixture");
    expect(body).toContain("+99290 **** 42");
    expect(body).not.toContain("+992901234542");
    expect(body).not.toContain("Not in list projection");
    expect(body).not.toContain("cus_first");
    expect(JSON.parse(body).addresses[0]).toMatchObject({ is_default: true, locality: { available: true } });

    const second = await app.request(url, { headers: await withSession("cus_second") }, env);
    expect(await second.json()).toEqual({
      addresses: [], has_more: false, default_locality: { id: "loc_khujand", label_tj: "Хуҷанд", label_ru: "Худжанд" }, default_locality_unavailable: false,
    });
    expect((await app.request(url, { headers: await withSession("cus_restricted") }, env)).status).toBe(404);
    await db.prepare("UPDATE delivery_localities SET status='INACTIVE' WHERE id='loc_dushanbe'").run();
    const archived = await app.request(url, { headers: session }, env);
    expect(await archived.json()).toMatchObject({
      addresses: [{ is_default: true, locality: { available: false } }], default_locality: null, default_locality_unavailable: true,
    });
    const directoryPath = url + "/localities";
    expect((await app.request(directoryPath, {}, env)).status).toBe(401);
    const service = await issueCredential(db, { kind: "service", ref: "service_fixture", ttlSeconds: 900 });
    expect((await app.request(directoryPath, { headers: { Authorization: `Bearer ${service.token}` } }, env)).status).toBe(403);
    expect((await app.request(directoryPath, { headers: await withSession("cus_restricted") }, env)).status).toBe(404);
    expect((await app.request(directoryPath, { method: "POST", headers: session }, env)).status).toBe(404);
    const official = await app.request(directoryPath, { headers: session }, env);
    expect(official.headers.get("Cache-Control")).toBe("no-store");
    const data = customerLocalityDirectorySchema.parse(await official.json());
    expect(data.localities).toContainEqual({
      id: "loc_khujand", label_tj: "Хуҷанд", label_ru: "Худжанд", region_tj: "Суғд", region_ru: "Согдийская область",
    });
    expect(data.localities.some((row) => row.id === "loc_dushanbe")).toBe(false);
    expect(data.has_more).toBe(false);
    expect(JSON.stringify(data)).not.toMatch(/Home fixture|Fixture Street|cus_first|price|carrier/);
    await db.prepare(`WITH RECURSIVE seq(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM seq WHERE x<505)
      INSERT INTO delivery_localities (id,label_tj,label_ru,region_tj,region_ru,sort_order)
      SELECT 'loc_fixture_'||x,'Шаҳр','Город','Минтақа','Область',900 FROM seq`).run();
    const bounded = customerLocalityDirectorySchema.parse(await (await app.request(directoryPath, { headers: session }, env)).json());
    expect(bounded.localities).toHaveLength(500);
    expect(bounded.has_more).toBe(true);
    expect((await app.request(url, { method: "POST", headers: session }, env)).status).toBe(404);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM customer_addresses").first("n")).toBe(1);
  } finally {
    await mf.dispose();
  }
}, 30000);

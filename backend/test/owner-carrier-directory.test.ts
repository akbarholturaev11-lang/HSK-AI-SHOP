import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { carrierDirectoryPageSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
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
      coverage: [{ name_tj: "Шаҳр", active: true, supports_last_mile: true }, { name_tj: "Кӯҳна", active: false, supports_last_mile: false }],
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

import { expect, it } from "vitest";
import app from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

it("keeps explicit Shop favorites idempotent, visible and scoped to the active owning account", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const origin = "http://localhost:5173";
    const env = testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN: origin });
    const now = new Date().toISOString();
    const owner = async (id: string, status: "active" | "restricted") => {
      await db.prepare("INSERT INTO customers(id,status,created_at,updated_at) VALUES (?,?,?,?)").bind(id, status, now, now).run();
      const credential = await issueCredential(db, { kind: "customer", ref: id, ttlSeconds: 900 });
      return { Cookie: `${CUSTOMER_SESSION_COOKIE}=${credential.token}`, Origin: origin };
    };
    const a = await owner("cus_favorite_owner_a", "active");
    const b = await owner("cus_favorite_owner_b", "active");
    const restricted = await owner("cus_favorite_restricted", "restricted");
    for (const [slug, status] of [["public-book", "PUBLISHED"], ["unpublished-book", "UNPUBLISHED"]]) {
      await db.prepare(`INSERT INTO products(id,slug,title_tj,title_ru,scope,category_ids,status,created_by,created_at,updated_at,last_operation_key)
        VALUES (?,?,?,?,'educational','[]',?,'fixture',?,?,?)`)
        .bind(`prd_${slug}`, slug, 'Test product TJ', 'Test product RU', status, now, now, `op_${slug}`).run();
    }
    const request = async (path: string, method = "GET", headers?: Record<string,string>) => app.request(
      origin + "/api/v1/customer/favorites" + (path === "/" ? "" : path), { method, ...(headers ? { headers } : {}) }, env,
    );
    expect((await request("/marks?slug=public-book")).status).toBe(401);
    const publicBook = "/products/public-book";
    expect((await request(publicBook, "PUT", { Cookie: a.Cookie })).status).toBe(403);
    expect((await request(publicBook, "PUT", restricted)).status).toBe(404);
    expect((await request("/products/unpublished-book", "PUT", a)).status).toBe(404);

    const [first, repeat] = await Promise.all([request(publicBook,"PUT",a), request(publicBook,"PUT",a)]);
    const both = [first, repeat];
    expect(both.map((entry) => entry.status)).toEqual([200,200]);
    for (const response of both) expect(response.headers.get("Cache-Control")).toContain("no-store");
    const saved = await first.json() as { saved: boolean; id: string };
    expect(saved).toEqual({ saved: true, id: expect.stringMatching(/^fav_/) });
    expect(await repeat.json()).toEqual(saved);
    expect(await request("/marks?slug=public-book&slug=public-book&slug=unpublished-book","GET",a).then((entry) => entry.json()))
      .toEqual({ saved: [{ slug:"public-book",id:saved.id }] });
    expect(await request("/marks?slug=public-book","GET",b).then((entry) => entry.json())).toEqual({ saved: [] });
    expect((await request("/marks?"+new URLSearchParams(Array.from({length:49},() => ["slug","public-book"])).toString(),"GET",a)).status).toBe(400);
    expect(await request("/"+saved.id,"DELETE",b).then((entry) => entry.json())).toEqual({ removed:false });
    expect(await request(publicBook,"DELETE",b).then((entry) => entry.json())).toEqual({ removed:false });
    expect(await request(publicBook,"DELETE",a).then((entry) => entry.json())).toEqual({ removed:true });
    expect(await request(publicBook,"DELETE",a).then((entry) => entry.json())).toEqual({ removed:false });
    const newer = await request(publicBook,"PUT",a).then((entry) => entry.json()) as { saved: boolean; id: string };
    expect(newer.id).not.toBe(saved.id);
    expect(await request("/"+saved.id,"DELETE",a).then((entry) => entry.json())).toEqual({ removed:false });

    await db.prepare("UPDATE products SET status='UNPUBLISHED' WHERE slug='public-book'").run();
    expect(await request("/marks?slug=public-book","GET",a).then((entry) => entry.json())).toEqual({ saved:[] });
    expect(await request("/","GET",a).then((entry) => entry.json())).toMatchObject({ total:1,items:[{ id:newer.id,product:null }] });
    expect(await request("/"+newer.id,"DELETE",a).then((entry) => entry.json())).toEqual({ removed:true });
    expect(await request("/","GET",a).then((entry) => entry.json())).toMatchObject({ total:0 });
  } finally {
    await mf.dispose();
  }
}, 30_000);

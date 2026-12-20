import { expect, it } from "vitest";
import app from "../src/index";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { issueCredential } from "../src/auth/credentials";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

it("shows only the verified owned recorded deletion status without creating a request", async () => {
  const { db, mf } = await localD1();
  try {
    await applyMigrations(db);
    const stamp = "2026-12-20T00:00:00.000Z";
    const env = testEnvBindings({ SHOP_DB: db });
    const path = "/api/v1/customer/settings/deletion-status";
    const account = async (id: string, status: string) => {
      await db.prepare("INSERT INTO customers(id,status,created_at,updated_at) VALUES (?,?,?,?)").bind(id,status,stamp,stamp).run();
      const { token } = await issueCredential(db, { kind:"customer",ref:id,ttlSeconds:900 });
      return { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}`, Origin:"http://localhost:5173" };
    };
    const restricted = await account("cus_deletion_restricted","restricted");
    const active = await account("cus_deletion_active","active");
    const closed = await account("cus_deletion_closed","deleted");
    await db.prepare(`INSERT INTO account_deletion_requests(id,customer_id,status,requested_at,last_checked_at,reason_summary)
      VALUES ('adr_fixture','cus_deletion_restricted','pending_obligations',?,?,'private fixture reason')`).bind(stamp,stamp).run();
    await db.prepare(`INSERT INTO account_obligations(id,customer_id,kind,ref_id,status,created_at)
      VALUES ('ao_fixture','cus_deletion_restricted','active_order','secret_fixture_ref','open',?)`).bind(stamp).run();
    expect((await app.request(path,{},env)).status).toBe(401);
    expect((await app.request(path,{ headers:closed },env)).status).toBe(404);
    expect(await (await app.request(path,{ headers:active },env)).json()).toEqual({ status:"none" });
    const receipt = await app.request(path,{ headers:restricted },env);
    expect(receipt.status).toBe(200);
    expect(receipt.headers.get("cache-control")).toContain("no-store");
    expect(await receipt.json()).toEqual({ status:"pending", requested_at:stamp, open_obligations:true });
    expect((await app.request(path,{ method:"POST", headers:active },env)).status).toBe(405);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM account_deletion_requests").first("n")).toBe(1);
  } finally { await mf.dispose(); }
}, 30_000);

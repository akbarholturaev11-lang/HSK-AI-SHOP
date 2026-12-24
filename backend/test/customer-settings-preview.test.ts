import { expect, it } from "vitest";
import app from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";
import { stagePendingNotificationBinding, verifyAndSwitchNotificationDestination } from "../src/notifications/channels";

it("shows defaults or guarded owner state without provider IDs, activation, preferences writes, or restricted access", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const now = new Date();
    const date = now.toISOString();
    const seed = async (suffix: string) => {
      const ref = `cust_fixture_settings_${suffix}`;
      await db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?, 'active', 0, ?, ?)")
        .bind(ref,date,date).run();
      const credential = await issueCredential(db,{kind:"customer",ref,ttlSeconds:3600,now});
      return {ref,headers:{Cookie: `${CUSTOMER_SESSION_COOKIE}=${credential.token}`}};
    };
    const a = await seed("a");
    const b = await seed("b");
    const origin = "http://localhost:5173";
    const path = origin + "/api/v1/customer/settings";
    const env = testEnvBindings({SHOP_DB:db});
    const read = (headers: Record<string,string>, query = "") => app.request(path+query,{headers},env);
    expect((await read({})).status).toBe(401);
    expect((await read(a.headers,"?other=1")).status).toBe(400);

    const initial = await read(a.headers);
    expect(initial.status).toBe(200);
    expect(initial.headers.get("Cache-Control")).toContain("no-store");
    expect(await initial.json()).toEqual({
      preferences:{source:"defaults",revision:1,locale:"tj",order_notifications_enabled:true,promotional_notifications_enabled:false},
      destination:{status:"not_verified"},
    });
    await db.prepare(`INSERT INTO customer_settings
      (customer_id,locale,promotional_notifications_enabled,order_notifications_enabled,updated_at)
      VALUES (?,'ru',1,0,?)`).bind(a.ref,date).run();

    const stage = await stagePendingNotificationBinding(db,{customerId:a.ref,channel:"telegram",destinationKey:"PRIVATE-FAKE-TG",
      evidenceRef:"PRIVATE-FAKE-STAGE",evidenceProof:"PRIVATE-TEST-PROOF"},now);
    if (!stage.staged) throw new Error("test stage failed");
    expect((await (await read(a.headers)).json() as {destination:unknown}).destination).toEqual({status:"not_verified"});
    const verified = await verifyAndSwitchNotificationDestination(db,{customerId:a.ref,pendingBindingId:stage.bindingId,expectedRevision:0,
      verificationEvidenceRef:"PRIVATE-TEST-VERIFIED",verificationProof:"PRIVATE-TEST-VERIFIED-PROOF"},now);
    if (!verified.switched) throw new Error("test verification failed");
    const snapshot = await (await read(a.headers)).json();
    expect(snapshot).toEqual({
      preferences:{source:"saved",revision:1,locale:"ru",order_notifications_enabled:false,promotional_notifications_enabled:true},
      destination:{status:"verified_destination",channel:"telegram",verified_at:date},
    });
    expect(JSON.stringify(snapshot)).not.toMatch(/PRIVATE|customer_id|binding_/);
    const bRead = await (await read(b.headers)).json() as {destination:unknown};
    expect(bRead.destination).toEqual({status:"not_verified"});
    expect((await app.request(path,{method:"POST",headers:{...a.headers,Origin:origin}},env)).status).toBe(405);

    await db.prepare("UPDATE customer_notification_guard SET binding_revision = binding_revision + 1 WHERE customer_id = ?").bind(a.ref).run();
    expect((await (await read(a.headers)).json() as {destination:unknown}).destination).toEqual({status:"not_verified"});
    await db.prepare("UPDATE customers SET status = 'restricted' WHERE id = ?").bind(a.ref).run();
    expect((await read(a.headers)).status).toBe(404);
    const writes = await db.prepare("SELECT COUNT(*) AS n FROM customer_settings").first<{n:number}>();
    expect(writes?.n).toBe(1);
  } finally { await mf.dispose(); }
},25_000);

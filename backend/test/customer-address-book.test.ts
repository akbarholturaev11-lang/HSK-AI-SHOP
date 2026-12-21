import { customerAddressEditRecordSchema, customerLocalityDirectorySchema } from "@hsk-ai-shop/shared";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import app from "../src/index";
import { captureAcceptedOrderAddressSnapshot, createSavedAddress, setDefaultAddress, setDefaultLocality } from "../src/profile";
import { applyMigrations, localD1, MIGRATIONS_DIR, splitStatements, testEnvBindings } from "./helpers";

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

it("upgrades the reviewed address journal prefix and atomically edits only one owned profile record",async()=>{
  const {mf,db}=await localD1();
  try{
    const files=(await readdir(MIGRATIONS_DIR)).filter((file)=>/^\d{4}_.+\.sql$/.test(file)&&Number(file.slice(0,4))<=91).sort();
    expect(files).toHaveLength(67);
    expect(files.at(-1)).toBe("0091_private_owner_weekly_time.sql");
    await db.prepare("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    for(const file of files){
      const sql=(await readFile(join(MIGRATIONS_DIR,file),"utf8")).split("\n").filter((line)=>!line.trimStart().startsWith("--")).join("\n");
      const prior=splitStatements(sql);
      await db.batch([...prior.map((statement)=>db.prepare(statement)),db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(file)]);
    }
    const owner="profile-fixture-owner", other="profile-fixture-other";
    const now=new Date().toISOString();
    for(const id of [owner,other])await db.prepare("INSERT INTO customers (id,status,created_at,updated_at) VALUES (?,'active',?,?)").bind(id,now,now).run();
    const address=await createSavedAddress(db,owner,{label:"Old label",recipientName:"Old buyer",contactPhone:"+992901234542",
      localityId:"loc_dushanbe",streetDetails:"Old private lane",deliveryNote:"Old private note"});
    await setDefaultAddress(db,owner,address.id,0);
    await captureAcceptedOrderAddressSnapshot(db,owner,"synthetic-previous-order",address.id);
    const snapshot=()=>db.prepare("SELECT * FROM accepted_order_address_snapshots WHERE order_id='synthetic-previous-order'").first();
    const before=await snapshot();
    const previousRow=await db.prepare("SELECT label, recipient_name, contact_phone, revision FROM customer_addresses WHERE id=?").bind(address.id).first();
    expect(await applyMigrations(db)).toContain("0092_saved_address_edit_guard.sql");
    expect(await db.prepare("SELECT count(*) n FROM d1_migrations").first("n")).toBe(68);
    expect(await db.prepare("SELECT label, recipient_name, contact_phone, revision FROM customer_addresses WHERE id=?").bind(address.id).first()).toEqual(previousRow);
    expect(await db.prepare("SELECT last_operation_key FROM customer_addresses WHERE id=?").bind(address.id).first()).toEqual({last_operation_key:null});
    expect(await snapshot()).toEqual(before);

    const origin="http://localhost:5173",env=testEnvBindings({SHOP_DB:db,SHOP_ORIGIN:origin});
    const path=`${origin}/api/v1/customer/addresses/${address.id}`;
    const session=async(ref:string)=>({Cookie:`${CUSTOMER_SESSION_COOKIE}=${(await issueCredential(db,{kind:"customer",ref,ttlSeconds:900})).token}`,Origin:origin});
    const owned=await session(owner),stranger=await session(other);
    const face=await app.request(path,{headers:owned},env);
    expect(face.status).toBe(200);
    expect(face.headers.get("Cache-Control")).toBe("no-store");
    const initial=customerAddressEditRecordSchema.parse(await face.json());
    expect(initial).toMatchObject({masked_phone:"+99290 **** 42",revision:1,locality:{id:"loc_dushanbe",available:true}});
    expect(JSON.stringify(initial)).not.toMatch(/992901234542|profile-fixture-owner/);
    expect((await app.request(path,{},env)).status).toBe(401);
    expect((await app.request(path,{headers:stranger},env)).status).toBe(404);
    const send=(headers:Record<string,string>,key:string,patch:unknown)=>app.request(path,{method:"PATCH",headers:{...headers,"Idempotency-Key":key,
      "Content-Type":"application/json"},body:JSON.stringify(patch)},env);
    const update={expected_revision:1,label:"New label",recipient_name:"New buyer",contact_phone:"+992 93 555-66-11",locality_id:"loc_khujand",street:null,delivery_note:null};
    expect((await send(stranger,"address-cross-account-01",update)).status).toBe(404);
    expect((await send(owned,"address-invalid-locality-01",{expected_revision:1,locality_id:"loc_unknown"})).status).toBe(400);
    expect((await send(owned,"address-invalid-phone-01",{expected_revision:1,contact_phone:"not a phone"})).status).toBe(400);
    const first=await Promise.all([send(owned,"address-winning-update-01",update),send(owned,"address-winning-update-01",update)]);
    for(const result of first){expect(result.status).toBe(200);expect(await result.json()).toEqual({revision:2,changed:true});}
    expect((await send(owned,"address-winning-update-01",{...update,label:"Not the same"})).status).toBe(409);
    expect((await send(owned,"address-stale-revision-01",{expected_revision:1,label:"A stale update"})).status).toBe(409);
    const noChange=await send(owned,"address-identical-no-op-01",{expected_revision:2,label:"New label"});
    expect(await noChange.json()).toEqual({revision:2,changed:false});
    const fresh=customerAddressEditRecordSchema.parse(await (await app.request(path,{headers:owned},env)).json());
    expect(fresh).toMatchObject({recipient_name:"New buyer",masked_phone:"+99293 **** 11",revision:2,street:null,delivery_note:null,locality:{id:"loc_khujand"}});
    expect(JSON.stringify(fresh)).not.toMatch(/992935556611|992901234542|Old private lane|profile-fixture-owner/);
    expect(await db.prepare("SELECT default_address_id,default_locality_id,default_revision FROM customer_profile_preferences WHERE customer_id=?").bind(owner).first())
      .toEqual({default_address_id:address.id,default_locality_id:"loc_khujand",default_revision:2});
    expect(await snapshot()).toEqual(before);
    const audit=(await db.prepare("SELECT action,resource_id,detail FROM audit_events WHERE action='customer.address_edit'").all()).results;
    expect(audit).toEqual([{action:"customer.address_edit",resource_id:address.id,detail:JSON.stringify({fields_changed:6,revision:2})}]);
    expect(await db.prepare("SELECT count(*) n FROM operation_journal WHERE action='customer.address_edit'").first("n")).toBe(1);
    await db.prepare("UPDATE customers SET status='restricted' WHERE id=?").bind(owner).run();
    expect((await send(owned,"address-restricted-update-01",{expected_revision:2,label:"Must not save"})).status).toBe(404);
    expect((await app.request(path,{headers:owned},env)).status).toBe(404);
    expect((await db.prepare("PRAGMA quick_check").all()).results).toEqual([{quick_check:"ok"}]);
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  }finally{await mf.dispose();}
},45000);

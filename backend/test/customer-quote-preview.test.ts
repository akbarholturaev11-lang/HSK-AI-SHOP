import { expect, it } from "vitest";
import { customerCustomCheckoutSchema } from "@hsk-ai-shop/shared";
import app from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

it("returns published quantity and funds for only live owned Custom offers, hides private price/evidence otherwise", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const now = new Date();
    const iso = now.toISOString();
    const expired = new Date(now.getTime() - 60_000).toISOString();
    const live = new Date(now.getTime() + 60_000).toISOString();
    const customer = async (suffix: string) => {
      const owner = "cust_preview_" + suffix;
      const binding = "nb_preview_" + suffix;
      await db.batch([
        db.prepare("INSERT INTO customers (id,status,min_revocation_epoch,created_at,updated_at) VALUES (?, 'active', 0, ?, ?)").bind(owner,iso,iso),
        db.prepare(`INSERT INTO customer_notification_bindings
          (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash,status)
          VALUES (?,?,'web',?,'web_push_device','isolated_fixture','private_test_hash','revoked')`).bind(binding,owner,suffix),
      ]);
      const credential = await issueCredential(db, { kind: "customer", ref: owner, ttlSeconds: 3600 });
      return { owner,binding,headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${credential.token}` } };
    };
    const a = await customer("aaaa");
    const b = await customer("bbbb");
    const order = async (suffix: string, status: string, expiresAt: string | null, fee = 445, shipping = 725) => {
      const ref = "HSK-QUOTE-" + suffix;
      const id = "ord_preview_" + suffix;
      await db.batch([
        db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,origin_host,
          notification_binding_id,notification_binding_revision,order_status,active_quote_revision,created_at,updated_at,last_operation_key)
          VALUES (?,?,?,?,?,'custom_inquiry','wakalah_agency','browser',?,1,?,?,?,?,'fixture_order')`)
          .bind(id,ref,a.owner,"fixture_"+suffix,"x".repeat(64),a.binding,status,expiresAt ? 1 : 0,iso,iso),
        db.prepare(`INSERT INTO order_items
           (id,order_id,customer_id,line_no,item_kind,quantity,inquiry_description,created_at)
           VALUES (?,?,?,1,'custom_inquiry',2,'Fixture request',?)`).bind("oi_preview_" + suffix,id,a.owner,iso),
      ]);
      if (expiresAt) await db.prepare(`INSERT INTO quote_versions
        (id,order_id,quote_revision,channel,contract_model,quantity,source_evidence_ref,source_unit_cost_minor,source_currency,
        quoted_total_tjs_minor,service_fee_tjs_minor,shipping_estimate_tjs_minor,issued_at,expires_at,
        issued_by_actor_type,issued_by_actor_id,operation_key)
        VALUES (?,?,1,'custom_inquiry','wakalah_agency',5,'private_supplier_evidence',700,'CNY',2888,?,?,?,?,
          'owner','private_actor','quote_fixture')`)
        .bind("qtv_preview_" + suffix,id,fee,shipping,iso,expiresAt).run();
      return ref;
    };
    const current = await order("CURRENT","quote_ready",live);
    const old = await order("EXPIRED","quote_ready",expired);
    const pending = await order("PENDING","inquiry_submitted",null);
    const hidden = await order("HIDDEN","quote_pending",live);
    const feeOnly = await order("FEE-ONLY","quote_ready",live,445,0);
    const shippingOnly = await order("SHIPPING-ONLY","quote_ready",live,0,725);
    const unknown = await order("UNKNOWN","quote_ready",live,0,0);
    const env = testEnvBindings({ SHOP_DB: db });
    const read = (ref: string, headers = a.headers, query = "?breakdown=1") => app.request(
      `http://localhost:5173/api/v1/customer/orders/custom-requests/${ref}/checkout${query}`, { headers }, env,
    );
    const visible = await read(current);
    expect(visible.status).toBe(200);
    expect(visible.headers.get("Cache-Control")).toBe("no-store");
    const exposed = customerCustomCheckoutSchema.parse(await visible.json());
    const legacyOutput = { status: "review", public_ref: current, item_label: "Fixture request", quantity: 5,
      currency: "TJS", quote_revision: 1, exact_total_minor: 2888, deadline: live };
    expect(exposed).toEqual({ ...legacyOutput, service_fee_minor: 445, shipping_estimate_minor: 725 });
    expect(JSON.stringify(exposed)).not.toMatch(/supplier|actor|CNY/);
    expect(await (await read(current,a.headers,"")).json()).toEqual(legacyOutput);
    expect(await (await read(current,a.headers,"?breakdown=0")).json()).toEqual(legacyOutput);
    const fee = await (await read(feeOnly)).json();
    expect(fee).toMatchObject({ status: "review", service_fee_minor: 445, exact_total_minor: 2888 });
    expect(fee).not.toHaveProperty("shipping_estimate_minor");
    const shipping = await (await read(shippingOnly)).json();
    expect(shipping).toMatchObject({ status: "review", shipping_estimate_minor: 725, exact_total_minor: 2888 });
    expect(shipping).not.toHaveProperty("service_fee_minor");
    expect(await (await read(unknown)).json()).toEqual({ ...legacyOutput, public_ref: unknown });
    expect(await (await read(old)).json()).toEqual({ status: "expired", quantity: 2, public_ref: old, item_label: "Fixture request" });
    for (const ref of [hidden,pending]) {
      const result = await (await read(ref)).json();
      expect(result).toMatchObject({ status: "pending" });
      expect(result).not.toHaveProperty("exact_total_minor");
      expect(result).not.toHaveProperty("service_fee_minor");
      expect(result).not.toHaveProperty("shipping_estimate_minor");
    }
    expect((await read(current,b.headers)).status).toBe(404);
  } finally {
    await mf.dispose();
  }
},25_000);

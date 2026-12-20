import { expect, it } from "vitest";
import app from "../src/index";
import { customerPaymentHistory } from "../src/routes/customer-payment-history";
import { issueCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE, resolveOrCreateLocalOwner } from "../src/auth/exchange";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";

const origin = "http://localhost:5173";
const route = "/api/v1/customer/payment-history";
app.route(route, customerPaymentHistory); // Root integration deliberately staged in a separate lane.

it("lists only owner-scoped verified bank and refund movements and pages without duplicates", async () => {
  const { mf, db } = await localD1();
  try {
    await applyMigrations(db);
    const now = new Date();
    const at = now.toISOString();
    const seedOwner = async (s: string) => {
      const account = await resolveOrCreateLocalOwner(db, {
        issuerSub: "synthetic_payment_history_" + s, verifiedTelegramSub: null, revocationEpoch: 1,
        accountStatus: "active", activeShopCustomerId: null, explicitSwitchConfirmed: false, acknowledgementsAccepted: true,
        termsVersion: "2026-12-17", privacyVersion: "2026-12-17",
      }, now);
      if (!account.customerId) throw new Error("missing synthetic account");
      const customerId = account.customerId;
      const ref = "HSK-FIXTURE-" + s;
      const id = "ord_fixture_" + s;
      const binding = "nb_fixture_" + s;
      const intention = "int_fixture_" + s;
      const instruction = "pin_fixture_" + s;
      await db.batch([
        db.prepare(`INSERT INTO customer_notification_bindings
          (id,customer_id,channel,destination_key,evidence_kind,evidence_ref,evidence_hash)
          VALUES (?,?,'web',?,'web_push_device','isolated_fixture','synthetic_valid_hash')`).bind(binding, customerId, s),
        db.prepare(`INSERT INTO orders (id,order_ref,customer_id,intent_key,intent_payload_hash,order_kind,contract_model,origin_host,
          notification_binding_id,notification_binding_revision,created_at,updated_at,last_operation_key)
          VALUES (?,?,?,'fixtureOrder',?,'china_catalog','salam_forward','browser',?,1,?,?,'fixtureOrder')`)
          .bind(id,ref,customerId,"a".repeat(64),binding,at,at),
        db.prepare(`INSERT INTO payable_intentions (id,intention_kind,reference_id,total_exposure_tjs_minor,expires_at,actor_ref,last_operation_key)
          VALUES (?,'salam_order_instruction',?,3000,?,'fixture','fixture_intent')`).bind(intention,ref,at),
        db.prepare(`INSERT OR IGNORE INTO receiving_methods (id,bank_name,recipient_name,account_or_card,actor_ref,last_operation_key)
          VALUES ('rm_fixture01','Fake bank','Fake account owner','SENSITIVE-ACCOUNT','fixture','fixture_receiving')`),
        db.prepare(`INSERT INTO payment_instructions (id,screen_code,order_ref,intention_id,receiving_method_id,
          receiving_method_version,snap_bank_name,snap_recipient_name,snap_account_or_card,exact_amount_tjs_minor,
          destination_locality_id,delivery_deadline_at,expires_at,actor_ref,last_operation_key)
          VALUES (?,'C06',?,?,'rm_fixture01',1,'Fake bank','Fake account owner','SENSITIVE-ACCOUNT',3000,
          'fixture_city',?,?,'fixture','fixture_instruction')`).bind(instruction,ref,intention,at,at),
        db.prepare(`INSERT INTO return_cases (id,order_ref,item_ref,issue_key,authorized_customer_ref,contract_kind,
          formed,purchased,custody_state,route,reason_code,quantity,eligible_amount_minor,evidence_status,actor_ref,last_operation_key)
          VALUES (?,?,?,'casefixture',?,'salam',0,0,'pre_purchase','pre_purchase_cancellation',
          'cancel_before_purchase',1,2000,'unavailable_support_fallback','fixture','fixture_case')`).bind("case_" + s,ref,"item_" + s,customerId),
      ]);
      const credential = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600, now });
      return { customerId, ref, instruction, token: credential.token };
    };

    const a = await seedOwner("AAAA");
    const b = await seedOwner("BBBB");
    const txn = (i: number, instruction: string, state = "exact") => db.prepare(
      `INSERT INTO bank_reconciliation_transactions (id,bank_reference,instruction_id,currency,amount_minor,
        applied_to_intent_minor,shortfall_minor,excess_minor,reconciliation_status,received_at,verified_by,last_operation_key)
       VALUES (?, ?, ?, 'TJS',1000,1000,0,0,?,?,'fixture','fixture_transaction')`,
    ).bind(`brt_fixture_${i}`,`SECRET-BANK-REF-${i}`,instruction,state,at);
    await db.batch([
      ...Array.from({ length: 22 }, (_, i) => txn(i,a.instruction,i === 21 ? "partial_shortfall" : "exact")),
      txn(99,b.instruction),
      db.prepare(`INSERT INTO payment_instruction_receipts (id,instruction_id,evidence_ref,receipt_fingerprint,submitted_by,last_operation_key)
        VALUES ('prs_fixture1',?,'UNVERIFIED-RECEIPT','receipt_fixture',?,'fixture_receipt')`).bind(a.instruction,a.customerId),
      db.prepare(`INSERT INTO refund_intents (id,case_id,customer_id,contract_kind,entitlement_source,amount_minor,destination_version,
        status,transfer_evidence_ref,verified_at,actor_ref,last_operation_key)
        VALUES ('rfnd_verified','case_AAAA',?,'salam','salam_12_2',201,1,
         'verified_refund','PRIVATE-TRANSFER',?,'fixture','fixture_refund'),
         ('rfnd_open','case_AAAA',?,'salam','salam_12_2',301,1,
         'approved_pending',NULL,NULL,'fixture','fixture_refund_b'),
         ('rfnd_unowned_case','case_BBBB',?,'salam','salam_12_2',401,1,
         'verified_refund','PRIVATE-BAD-LINK',?,'fixture','fixture_refund_c')`).bind(a.customerId,at,a.customerId,a.customerId,at),
      db.prepare(`INSERT INTO excess_refund_liabilities (id,bank_tx_id,instruction_id,excess_minor,status,refund_evidence_ref,settled_at,last_operation_key)
         VALUES ('erl_fixture_0','brt_fixture_0',?,55,'refunded_manually','PRIVATE-EXCESS',?,'fixture_refund_d'),
         ('erl_fixture_1','brt_fixture_1',?,65,'refunded_manually','PRIVATE-TRANSFER',?,'fixture_refund_dupe'),
         ('erl_fixture_2','brt_fixture_2',?,75,'pending_manual_refund',NULL,NULL,'fixture_refund_wait')`).bind(a.instruction,at,a.instruction,at,a.instruction),
    ]);
    const env = testEnvBindings({ SHOP_DB: db });
    const get = (query: string, token = a.token) => app.request(origin + route + query, {
      headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}` },
    }, env);
    expect((await app.request(origin + route, {}, env)).status).toBe(401);
    const response = await get("");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const first = await response.json() as { scope: string; items: { id: string; order_ref: string }[]; next: Record<string, string> };
    expect(first.scope).toBe("verified_shop_only");
    expect(first.items).toHaveLength(20);
    const second = await (await get("?" + new URLSearchParams(first.next).toString())).json() as { items: { id: string; order_ref: string }[] };
    expect(second.items).toHaveLength(4);
    const all = [...first.items, ...second.items];
    expect(new Set(all.map((row) => row.id)).size).toBe(24);
    expect(all.every((row) => row.order_ref === a.ref)).toBe(true);
    expect(JSON.stringify(all)).not.toMatch(/SECRET-BANK|PRIVATE-|UNVERIFIED|SENSITIVE|rfnd_open|unowned|erl_fixture_[12]/);

    const refunds = await (await get("?filter=refunds")).json() as { items: { amount_minor: number }[] };
    expect(refunds.items.map((row) => row.amount_minor).sort((x,y) => x-y)).toEqual([55,201]);
    const bList = await (await get("?filter=payments", b.token)).json() as { items: { order_ref: string }[] };
    expect(bList.items).toEqual([expect.objectContaining({ order_ref: b.ref })]);
    expect((await get("?filter=bad")).status).toBe(400);
    expect((await get("?before_id=brt_fixture_0")).status).toBe(400);
    expect((await get("?filter=all&filter=refunds")).status).toBe(400);
    await db.prepare("UPDATE customers SET status = 'restricted' WHERE id = ?").bind(a.customerId).run();
    expect((await get("?filter=refunds")).status).toBe(200);
  } finally {
    await mf.dispose();
  }
}, 25_000);

// Step 9.4: Quote expiry deadline, ON/OFF renewal, concurrent worker race,
// and unresolved-funds hold D1 tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1, testEnvBindings } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import { app } from "../src/index";
import {
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { submitCustomInquiry } from "../src/inquiry";
import {
  acceptQuoteVersion,
  issueQuoteVersion,
  listQuoteVersionsForOrder,
  processExpiredQuote,
  setQuoteAutoRenew,
} from "../src/quotes";

let mf: Miniflare;
let db: D1Database;

const BASE_NOW = new Date("2026-12-19T08:00:00.000Z");
const SOURCE_PROOF="ev_q94_verified_supplier";

async function seedEvidence(id:string, kind="supplier_document", owner="owner_1") {
  await db.prepare("INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key) VALUES (?,?,'owner',?,'application/pdf',50,?,?,?)")
    .bind(id,kind,owner,"a".repeat(64),"evidence/"+id,"fixture-proof-"+id).run();
}

async function seedCustomerAndQuote(
  customerId: string,
  intentKey: string,
  autoRenew = true,
  evidenceRef = SOURCE_PROOF,
  baseTime = BASE_NOW,
) {
  const nowIso = baseTime.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (
         id, status, terms_version, privacy_version, acknowledged_at,
         min_revocation_epoch, created_at, updated_at
       ) VALUES (?, 'active', 'terms-v1', 'privacy-v1', ?, 0, ?, ?)`,
    )
    .bind(customerId, nowIso, nowIso, nowIso)
    .run();

  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "telegram",
      destinationKey: `tg_${customerId}`,
      evidenceRef: `ev_${customerId}`,
      evidenceProof: `proof_${customerId}`,
    },
    baseTime,
  );
  if (!staged.staged) throw new Error(`stage failed: ${staged.errorCode}`);
  const verified = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `ver_${customerId}`,
      verificationProof: `vproof_${customerId}`,
    },
    baseTime,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);

  const inquiry = await submitCustomInquiry(
    db,
    {
      customerId,
      intentKey,
      originHost: "browser",
      description: "Китоби HSK 5",
      quantity: 1,
    },
    new Date(baseTime.getTime() + 3_600_000),
  );
  if (!inquiry.ok) throw new Error(`inquiry failed: ${inquiry.errorCode}`);

  const issued = await issueQuoteVersion(db, {
    orderId: inquiry.order.id,
    actorType: "owner",
    actorId: "owner_1",
    operationKey: `op_issue_${intentKey}`,
    sourceEvidenceRef: evidenceRef,
    sourceUnitCostMinor: 3000,
    sourceCurrency: "CNY",
    costVerified: true,
    quotedTotalTjsMinor: 15000,
    expiryHours: 24,
    autoRenew,
    now: new Date(baseTime.getTime() + 2 * 3_600_000),
  });
  if (!issued.ok) throw new Error(`issue failed: ${issued.outcome}`);
  return { orderId: inquiry.order.id, ref: inquiry.order.orderRef, quote: issued.quote };
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedEvidence(SOURCE_PROOF);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.4 Quote expiry, ON/OFF renewal and unresolved-funds hold", () => {
  it("keeps the original 24h deadline after acceptance and creates at most one revision when two renewal workers race", async () => {
    const { orderId, quote } = await seedCustomerAndQuote("cust_q94_01", "iq_q94_race_01", true);
    expect(quote.issuedAt).toBe("2026-12-19T10:00:00.000Z");
    expect(quote.expiresAt).toBe("2026-12-20T10:00:00.000Z");

    // Accept at 22:00 UTC -> deadline MUST stay 2026-12-20T10:00:00.000Z.
    const accepted = await acceptQuoteVersion(db, {
      orderId,
      quoteId: quote.id,
      customerId: "cust_q94_01",
      operationKey: "op_accept_q94_01",
      now: new Date("2026-12-19T22:00:00.000Z"),
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.quote.status).toBe("accepted");
    expect(accepted.quote.acceptedAt).toBe("2026-12-19T22:00:00.000Z");
    expect(accepted.quote.expiresAt).toBe("2026-12-20T10:00:00.000Z");

    // Race two renewal workers after 10:00 UTC next day.
    const dbA = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const dbB = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const expiryNow = new Date("2026-12-20T10:05:00.000Z");

    const [resA, resB] = await Promise.all([
      processExpiredQuote(dbA, { orderId, quoteId: quote.id, workerId: "worker_a", now: expiryNow }),
      processExpiredQuote(dbB, { orderId, quoteId: quote.id, workerId: "worker_b", now: expiryNow }),
    ]);

    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    if (resA.ok && resB.ok) {
      expect([resA.outcome, resB.outcome].sort()).toEqual(["already_renewed", "renewed"]);
    }

    const versions = await listQuoteVersionsForOrder(db, orderId);
    expect(versions).toHaveLength(2);
    expect(versions[0]?.quoteRevision).toBe(2);
    expect(versions[0]?.status).toBe("issued");
    expect(versions[0]?.supersedesQuoteId).toBe(quote.id);
    expect(versions[1]?.quoteRevision).toBe(1);
    expect(versions[1]?.status).toBe("expired");
  });

  it("keeps owner renewal OFF when a committed older ON operation is replayed", async () => {
    const { orderId, quote } = await seedCustomerAndQuote("cust_q94_toggle_replay", "iq_q94_toggle_replay", false);
    const firstOn = {
      orderId, quoteId: quote.id, autoRenew: true, actorId: "owner_1", operationKey: "op_q94_replay_first_on",
      now: new Date("2026-12-19T12:00:00.000Z"),
    };
    const firstOff = {
      ...firstOn, autoRenew: false, operationKey: "op_q94_replay_first_off",
      now: new Date("2026-12-19T12:01:00.000Z"),
    };
    const events = async () => (await db.prepare(
      `SELECT event_type,actor_id,operation_key,after_json FROM order_material_events
       WHERE order_id = ? AND event_type = 'quote_auto_renew_updated' ORDER BY created_at`,
    ).bind(orderId).all()).results;

    expect(await setQuoteAutoRenew(db, firstOn)).toMatchObject({ ok: true, quote: { autoRenew: true } });
    expect(await setQuoteAutoRenew(db, firstOff)).toMatchObject({ ok: true, quote: { autoRenew: false } });
    const originalEvents = await events();
    expect(originalEvents.map(({ operation_key }) => operation_key)).toEqual([firstOn.operationKey, firstOff.operationKey]);

    const replay = await setQuoteAutoRenew(db, firstOn);
    const [afterReplay] = await listQuoteVersionsForOrder(db, orderId);
    expect(await events()).toEqual(originalEvents);
    expect({ reply: replay.ok && replay.quote.autoRenew, persisted: afterReplay?.autoRenew })
      .toEqual({ reply: false, persisted: false });

    const conflict = await setQuoteAutoRenew(db, { ...firstOff, autoRenew: true });
    expect(conflict).toMatchObject({ ok: false, outcome: "invalid_state" });
    expect(await events()).toEqual(originalEvents);
    expect((await listQuoteVersionsForOrder(db, orderId))[0]?.autoRenew).toBe(false);

    const nextOn = { ...firstOn, operationKey: "op_q94_replay_new_on", now: new Date("2026-12-19T12:02:00.000Z") };
    const nextOff = { ...firstOff, operationKey: "op_q94_replay_new_off", now: new Date("2026-12-19T12:03:00.000Z") };
    expect(await setQuoteAutoRenew(db, nextOn)).toMatchObject({ ok: true, quote: { autoRenew: true } });
    expect(await setQuoteAutoRenew(db, nextOff)).toMatchObject({ ok: true, quote: { autoRenew: false } });
    expect((await events()).map(({ operation_key }) => operation_key))
      .toEqual([firstOn.operationKey, firstOff.operationKey, nextOn.operationKey, nextOff.operationKey]);
    const expiry = await processExpiredQuote(db, {
      orderId, quoteId: quote.id, workerId: "synthetic_wait_after_off", now: new Date("2026-12-20T10:01:00.000Z"),
    });
    expect(expiry).toMatchObject({ ok: true, outcome: "expired_awaiting_manual", quote: { id: quote.id, autoRenew: false } });
    expect(await listQuoteVersionsForOrder(db, orderId)).toHaveLength(1);
  });

  it("does not toggle renewal when the order closes before the write batch", async () => {
    const { orderId, quote } = await seedCustomerAndQuote("cust_q94_toggle_closure", "iq_q94_toggle_closure", false);
    const operationKey = "op_q94_toggle_at_closure";
    const closingDb = new Proxy(db, {
      get(target, key) {
        if (key === "batch") return async (statements: D1PreparedStatement[]) => {
          await target.prepare("UPDATE orders SET order_status = 'cancelled', revision = revision + 1 WHERE id = ?")
            .bind(orderId).run();
          return target.batch(statements);
        };
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const attempt = await setQuoteAutoRenew(closingDb, {
      orderId, quoteId: quote.id, autoRenew: true, actorId: "owner_1", operationKey,
      now: new Date("2026-12-19T12:00:00.000Z"),
    });
    const [after] = await listQuoteVersionsForOrder(db, orderId);
    const event = await db.prepare("SELECT operation_key FROM order_material_events WHERE order_id = ? AND operation_key = ?")
      .bind(orderId, operationKey).first();
    expect({ reply: attempt.ok, persisted: after?.autoRenew, event })
      .toEqual({ reply: false, persisted: false, event: null });
  });

  it("waits for manual continuation under OFF policy and stops renewal when late actual funds exist", async () => {
    // Case A: auto_renew toggled OFF -> expires without creating v2.
    const offCase = await seedCustomerAndQuote("cust_q94_02", "iq_q94_off_02", true);
    const toggled = await setQuoteAutoRenew(db, {
      orderId: offCase.orderId,
      quoteId: offCase.quote.id,
      autoRenew: false,
      actorId: "owner_1",
      operationKey: "op_toggle_off_94",
      now: new Date("2026-12-19T12:00:00.000Z"),
    });
    expect(toggled.ok).toBe(true);
    if (toggled.ok) expect(toggled.quote.autoRenew).toBe(false);

    const expiredOff = await processExpiredQuote(db, {
      orderId: offCase.orderId,
      quoteId: offCase.quote.id,
      workerId: "worker_off",
      now: new Date("2026-12-20T10:01:00.000Z"),
    });
    expect(expiredOff.ok).toBe(true);
    if (expiredOff.ok) {
      expect(expiredOff.outcome).toBe("expired_awaiting_manual");
    }
    expect(await listQuoteVersionsForOrder(db, offCase.orderId)).toHaveLength(1);

    // Case B: auto_renew is ON, but late unresolved funds arrive -> renewal MUST stop.
    const fundsCase = await seedCustomerAndQuote("cust_q94_03", "iq_q94_funds_03", true);
    const held = await processExpiredQuote(db, {
      orderId: fundsCase.orderId,
      quoteId: fundsCase.quote.id,
      workerId: "worker_funds",
      hasUnresolvedFunds: true,
      now: new Date("2026-12-20T10:01:00.000Z"),
    });
    expect(held.ok).toBe(true);
    if (held.ok) {
      expect(held.outcome).toBe("held_unresolved_funds");
    }
    const versions = await listQuoteVersionsForOrder(db, fundsCase.orderId);
    expect(versions).toHaveLength(1);
    expect(versions[0]?.status).toBe("held_unresolved_funds");
  });
  it("keeps a cancelled or completed order closed and cannot present an old renewal as available", async () => {
    const expiry = new Date("2026-12-20T10:01:00.000Z");
    const countNotices = () => db.prepare(
      "SELECT count(*) n FROM outbox_events WHERE event_type = 'shop.customer_notice_candidate'",
    ).first<number>("n");

    const cancelled = await seedCustomerAndQuote("cust_q94_04", "iq_q94_cancel_04");
    await db.prepare("UPDATE orders SET order_status = 'cancelled' WHERE id = ?").bind(cancelled.orderId).run();
    const before = await countNotices();
    const denied = await processExpiredQuote(db, {
      orderId: cancelled.orderId, quoteId: cancelled.quote.id, workerId: "worker_closed", now: expiry,
    });
    expect(denied).toMatchObject({ ok: false, outcome: "invalid_state" });
    expect((await listQuoteVersionsForOrder(db, cancelled.orderId)).map((q) => q.status)).toEqual(["issued"]);
    expect(await countNotices()).toBe(before);

    const completed = await seedCustomerAndQuote("cust_q94_05", "iq_q94_complete_05");
    const request = { orderId: completed.orderId, quoteId: completed.quote.id, workerId: "worker_close", now: expiry };
    expect(await processExpiredQuote(db, request)).toMatchObject({ ok: true, outcome: "renewed" });
    await db.prepare("UPDATE orders SET order_status = 'completed' WHERE id = ?").bind(completed.orderId).run();
    const after = await countNotices();
    expect(await processExpiredQuote(db, request)).toMatchObject({ ok: false, outcome: "invalid_state" });
    expect(await db.prepare("SELECT order_status FROM orders WHERE id = ?").bind(completed.orderId)
      .first("order_status")).toBe("completed");
    expect(await listQuoteVersionsForOrder(db, completed.orderId)).toHaveLength(2);
    expect(await countNotices()).toBe(after);
  });

  it("orders-and-quotes:149 — reads the same eligible reissued order without creating payment", async () => {
    const now = new Date();
    const base = new Date(now.getTime() - 27 * 3_600_000);
    const seed = async (kind: "eligible" | "closed" | "uncertain") => {
      const customerId = `cust_q94_mounted_${kind}`;
      // The existing quote issuance path controls renewal. Do not change an
      // owner-reviewed bound checkout's separate manual-only policy.
      const fixture = await seedCustomerAndQuote(customerId, `iq_q94_mounted_${kind}`, true, SOURCE_PROOF, base);
      const { token } = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 900 });
      return { ...fixture, token };
    };
    const eligible = await seed("eligible"), closed = await seed("closed"), uncertain = await seed("uncertain");
    const env = testEnvBindings({ SHOP_DB: db });
    const get = (ref: string, token: string, page: "checkout?decisions=1" | "agreement" | "payment") =>
      app.request(`/api/v1/customer/orders/custom-requests/${ref}/${page}`, { headers: { Authorization: `Bearer ${token}` } }, env);
    async function assertNotPayable(fixture: typeof eligible) {
      expect(await (await get(fixture.ref, fixture.token, "agreement")).json()).toEqual({ state: "unavailable" });
      expect(await (await get(fixture.ref, fixture.token, "payment")).json()).toEqual({ state: "unavailable" });
    }
    expect(eligible.quote.autoRenew).toBe(true);
    expect(await (await get(eligible.ref, eligible.token, "checkout?decisions=1")).json())
      .toMatchObject({ public_ref: eligible.ref, status: "expired" });
    await db.prepare("UPDATE orders SET order_status='cancelled' WHERE id=?").bind(closed.orderId).run();
    // Persist the canonical uncertainty state, rather than passing the
    // service an explicit flag. No transfer or bank/provider is involved.
    await db.prepare("UPDATE orders SET payment_state='pending_verification' WHERE id=?").bind(uncertain.orderId).run();
    const process = (f: typeof eligible) => processExpiredQuote(db, {
      orderId: f.orderId, quoteId: f.quote.id, workerId: "fixture-mounted-renewal", now,
    });
    const renewal = await process(eligible);
    expect(renewal).toMatchObject({ ok: true, outcome: "renewed", expiredQuoteId: eligible.quote.id,
      renewedQuote: { orderId: eligible.orderId, quoteRevision: 2, supersedesQuoteId: eligible.quote.id, acceptedAt: null } });
    expect(await process(eligible)).toMatchObject({ ok: true, outcome: "already_renewed", renewedQuote: { quoteRevision: 2 } });
    expect(await process(closed)).toMatchObject({ ok: false, outcome: "invalid_state" });
    expect(await process(uncertain)).toMatchObject({ ok: true, outcome: "held_unresolved_funds" });

    const buyer = await get(eligible.ref, eligible.token, "checkout?decisions=1");
    expect(buyer.status).toBe(200);
    expect(await buyer.json()).toEqual({ public_ref: eligible.ref, status: "review", item_label: "Китоби HSK 5", quantity: 1,
      currency: "TJS", quote_revision: 2, exact_total_minor: 15000, deadline: new Date(now.getTime() + 24 * 3_600_000).toISOString() });
    expect((await get(eligible.ref, closed.token, "checkout?decisions=1")).status).toBe(404);
    expect((await get(closed.ref, closed.token, "checkout?decisions=1")).status).toBe(409);
    expect((await get(uncertain.ref, uncertain.token, "checkout?decisions=1")).status).toBe(409);
    for (const f of [eligible, closed, uncertain]) await assertNotPayable(f);

    expect((await listQuoteVersionsForOrder(db, eligible.orderId)).map(q=>q.status)).toEqual(["issued", "expired"]);
    expect((await listQuoteVersionsForOrder(db, closed.orderId)).map(q=>q.status)).toEqual(["issued"]);
    expect((await listQuoteVersionsForOrder(db, uncertain.orderId)).map(q=>q.status)).toEqual(["held_unresolved_funds"]);
    expect(await db.prepare("SELECT order_status,payment_state FROM orders WHERE id=?").bind(uncertain.orderId).first())
      .toEqual({ order_status: "exception", payment_state: "pending_verification" });
    expect(await db.prepare("SELECT count(*) n FROM order_material_events WHERE event_type='quote_auto_renewed' AND order_id=?")
      .bind(eligible.orderId).first("n")).toBe(1);
    expect(await db.prepare(`SELECT (SELECT count(*) FROM agent_jobs) jobs,
      (SELECT count(*) FROM custom_quote_checkout_acceptances) acceptances,
      (SELECT count(*) FROM payment_instructions) instructions,
      (SELECT count(*) FROM procurement_purchase_attempts) purchases`).first())
      .toEqual({ jobs: 0, acceptances: 0, instructions: 0, purchases: 0 });
  }, 15_000);

  it("respects a legitimate order closure between the eligibility read and the D1 write", async () => {
    const variants = [
      { autoRenew: true, hasUnresolvedFunds: false, status: "cancelled" },
      { autoRenew: false, hasUnresolvedFunds: false, status: "cancelled" },
      { autoRenew: true, hasUnresolvedFunds: true, status: "completed" },
    ] as const;
    for (const [i, variant] of variants.entries()) {
      const fixture = await seedCustomerAndQuote(`cust_q94_race_${i}`, `iq_q94_close_race_${i}`, variant.autoRenew);
      const count = (table: "order_material_events" | "operation_journal" | "outbox_events") => db.prepare(
        `SELECT count(*) n FROM ${table}`,
      ).first<number>("n");
      const baseline = await Promise.all([count("order_material_events"), count("operation_journal"), count("outbox_events")]);
      let completedClosure = false;
      const submit = new Proxy(db, {
        get(target, key) {
          if (key === "batch") return async (stmts: D1PreparedStatement[]) => {
            await target.prepare("UPDATE orders SET order_status = ?, revision = revision + 1 WHERE id = ?")
              .bind(variant.status, fixture.orderId).run();
            completedClosure = true;
            return target.batch(stmts);
          };
          const prop: unknown = Reflect.get(target, key, target);
          return typeof prop === "function" ? prop.bind(target) : prop;
        },
      });
      const result = await processExpiredQuote(submit, {
        orderId: fixture.orderId, quoteId: fixture.quote.id, workerId: "worker_closed_at_commit",
        now: new Date("2026-12-20T10:01:00.000Z"), hasUnresolvedFunds: variant.hasUnresolvedFunds,
      });
      expect(completedClosure).toBe(true);
      expect(result).toMatchObject({ ok: false, outcome: "invalid_state" });
      expect(await db.prepare("SELECT order_status, active_quote_revision FROM orders WHERE id = ?")
        .bind(fixture.orderId).first()).toEqual({ order_status: variant.status, active_quote_revision: 1 });
      expect((await listQuoteVersionsForOrder(db, fixture.orderId)).map((q) => q.status)).toEqual(["issued"]);
      expect(await Promise.all([count("order_material_events"), count("operation_journal"), count("outbox_events")]))
        .toEqual(baseline);
    }
  });

  it("does not renew with missing, wrong-kind, foreign or quarantined supplier evidence",async()=>{
    const missing="ev_q94_missing_supplier", wrong="ev_q94_customer_receipt", foreign="ev_q94_unrelated_owner", quarantined="ev_q94_quarantined_supplier";
    await seedEvidence(wrong,"payment_receipt");
    await seedEvidence(foreign,"supplier_document","unrelated-owner");
    await seedEvidence(quarantined);
    await db.prepare("INSERT INTO recovery_runs (id,fixture_sha256,fixture_version,backup_at,restored_at,restored_by,state,unlocked_by,unlocked_at) VALUES ('rcv_q94_fixture',?,1,'2026-12-20','2026-12-20','owner_1','UNLOCKED','owner_1','2026-12-20')").bind("5".repeat(64)).run();
    await db.prepare("INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at) VALUES ('rq_q94_fixture','rcv_q94_fixture','missing_media','evidence',?,'2026-12-20')").bind(quarantined).run();
    const changes=()=>db.prepare("SELECT (SELECT count(*) FROM order_material_events WHERE event_type='quote_auto_renewed') renewals,(SELECT count(*) FROM outbox_events) outbox,(SELECT count(*) FROM payment_instructions) instructions,(SELECT count(*) FROM custom_quote_checkout_acceptances) approvals,(SELECT count(*) FROM procurement_purchase_attempts) purchases").first();
    for(const [i,evidence] of [missing,wrong,foreign,quarantined].entries()){
      const {orderId,quote}=await seedCustomerAndQuote("cust_q94_proof_"+i,"iq_q94_proof_"+i,true,evidence);
      const before=await changes();
      const versions=await listQuoteVersionsForOrder(db,orderId);
      expect(await processExpiredQuote(db,{orderId,quoteId:quote.id,workerId:"fixture-proof-check",now:new Date("2026-12-20T10:01:00Z")}))
        .toEqual({ok:false,outcome:"invalid_state",error:"Verified source evidence unavailable for renewal"});
      expect(await listQuoteVersionsForOrder(db,orderId)).toEqual(versions);
      expect(await changes()).toEqual(before);
    }
  });

  it("rechecks proof at the winning write and never returns a now-unproved successor as usable",async()=>{
    const replacement="ev_q94_lost_at_commit";
    await seedEvidence(replacement);
    const trial=await seedCustomerAndQuote("cust_q94_deleted","iq_q94_deleted",true,replacement);
    const args={orderId:trial.orderId,quoteId:trial.quote.id,workerId:"fixture-renewal-proof-race",now:new Date("2026-12-20T10:01:00Z")};
    let removed=false;
    const interleaved=new Proxy(db,{
      get(target,key){
        if(key==="batch")return async(statements:D1PreparedStatement[])=>{
          await target.prepare("DELETE FROM evidence_objects WHERE id=?").bind(replacement).run();
          removed=true;
          return target.batch(statements);
        };
        const value:unknown=Reflect.get(target,key,target);
        return typeof value==="function"?value.bind(target):value;
      },
    });
    expect(await processExpiredQuote(interleaved,args)).toMatchObject({ok:false,outcome:"invalid_state"});
    expect(removed).toBe(true);
    expect((await listQuoteVersionsForOrder(db,trial.orderId)).map((q)=>q.status)).toEqual(["issued"]);
    const eligible=await seedCustomerAndQuote("cust_q94_replay_valid","iq_q94_replay_valid");
    const valid={...args,orderId:eligible.orderId,quoteId:eligible.quote.id};
    expect(await processExpiredQuote(db,valid)).toMatchObject({ok:true,outcome:"renewed"});
    expect(await processExpiredQuote(db,valid)).toMatchObject({ok:true,outcome:"already_renewed"});
    const history=await listQuoteVersionsForOrder(db,eligible.orderId);
    await db.prepare("DELETE FROM evidence_objects WHERE id=?").bind(SOURCE_PROOF).run();
    expect(await processExpiredQuote(db,valid)).toMatchObject({ok:true,outcome:"expired_awaiting_manual"});
    expect(await listQuoteVersionsForOrder(db,eligible.orderId)).toEqual(history);
  });

});

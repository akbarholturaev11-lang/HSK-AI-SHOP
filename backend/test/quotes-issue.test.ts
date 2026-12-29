// Step 9.3: A03.2 verified quote draft & issuance D1 tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import {
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { projectCommittedShopOrderNotices } from "../src/notifications/order-projector";
import { getUnreadBellCount } from "../src/notifications/events";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { app } from "../src/index";
import { issueCredential } from "../src/auth/credentials";
import { submitCustomInquiry } from "../src/inquiry";
import {
  getQuoteDraftForOrder,
  issueQuoteVersion,
  listQuoteVersionsForOrder,
  saveQuoteDraft,
} from "../src/quotes";
import { getOrderIntentForCustomer, listOrderMaterialEventsForCustomer } from "../src/orders";

let mf: Miniflare;
let db: D1Database;

const BASE_NOW = new Date("2026-12-19T08:00:00.000Z");

async function seedReachableCustomer(customerId: string, destinationKey: string): Promise<void> {
  const nowIso = BASE_NOW.toISOString();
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
      destinationKey,
      evidenceRef: `ev_${destinationKey}`,
      evidenceProof: `proof_${destinationKey}`,
    },
    BASE_NOW,
  );
  if (!staged.staged) throw new Error(`stage failed: ${staged.errorCode}`);
  const verified = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `ver_${destinationKey}`,
      verificationProof: `vproof_${destinationKey}`,
    },
    BASE_NOW,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.3 A03.2 Verified quote draft and issuance", () => {
  it("blocks issue on unverified cost and denies agent issuance, leaving zero quote versions", async () => {
    await seedReachableCustomer("cust_q93_01", "tg_q93_01");
    const inquiry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_q93_01",
        intentKey: "iq_q93_unverified_01",
        originHost: "browser",
        description: "Китоби HSK 4",
        quantity: 2,
      },
      new Date("2026-12-19T09:00:00.000Z"),
    );
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;

    // Agent cannot issue a quote directly.
    const agentAttempt = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "agent",
      actorId: "agent_runner_1",
      operationKey: "op_q93_agent_issue",
      sourceEvidenceRef: "ev_sup_01",
      sourceUnitCostMinor: 4500,
      sourceCurrency: "CNY",
      costVerified: true,
      quotedTotalTjsMinor: 25000,
    });
    expect(agentAttempt.ok).toBe(false);
    if (!agentAttempt.ok) {
      expect(agentAttempt.outcome).toBe("forbidden_actor");
    }

    // Owner attempting to issue with unverified cost stays pending_evidence.
    const pendingRes = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_unverified_try",
      sourceEvidenceRef: "ev_sup_01",
      sourceUnitCostMinor: 4500,
      sourceCurrency: "CNY",
      costVerified: false,
      quotedTotalTjsMinor: 25000,
      now: new Date("2026-12-19T09:30:00.000Z"),
    });
    expect(pendingRes.ok).toBe(false);
    if (!pendingRes.ok && pendingRes.outcome === "pending_evidence") {
      expect(pendingRes.pendingReasons).toContain("unverified_cost");
      expect(pendingRes.draft.status).toBe("pending_evidence");
    }

    const versions = await listQuoteVersionsForOrder(db, inquiry.order.id);
    expect(versions).toHaveLength(0);
    const loaded = await getOrderIntentForCustomer(db, "cust_q93_01", inquiry.order.id);
    expect(loaded?.order.activeQuoteRevision).toBe(0);
    expect(loaded?.order.paymentState).toBe("not_started");
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ?").bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(0);
  });

  it("lets owner resume a partial draft after runner loss and creates a new version on material change without spending", async () => {
    await seedReachableCustomer("cust_q93_02", "tg_q93_02");
    const inquiry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_q93_02",
        intentKey: "iq_q93_partial_02",
        originHost: "miniapp",
        description: "Дафтари хушнависӣ",
        quantity: 3,
      },
      new Date("2026-12-19T09:00:00.000Z"),
    );
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;

    // 1. Agent runner saves partial draft before losing lease.
    const partial = await saveQuoteDraft(db, {
      orderId: inquiry.order.id,
      jobId: "job_quote_runner_1",
      actorType: "agent",
      actorId: "agent_runner_1",
      operationKey: "op_q93_partial_draft",
      sourceEvidenceRef: "ev_pdd_screenshot_01",
      sourceUnitCostMinor: 1200,
      sourceCurrency: "CNY",
      costVerified: false,
      now: new Date("2026-12-19T09:15:00.000Z"),
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.draft.status).toBe("pending_evidence");
    expect(partial.draft.channel).toBe("custom_inquiry");
    expect(partial.draft.contractModel).toBe("wakalah_agency");
    expect(partial.draft.quantity).toBe(3);

    // 2. Owner loads the exact same partial draft and issues v1.
    const loadedDraft = await getQuoteDraftForOrder(db, inquiry.order.id);
    expect(loadedDraft?.id).toBe(partial.draft.id);

    const v1 = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      draftId: partial.draft.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_issue_v1",
      costVerified: true,
      shippingEstimateTjsMinor: 4000,
      serviceFeeTjsMinor: 2500,
      quotedTotalTjsMinor: 18500,
      expiryHours: 24,
      autoRenew: true,
      now: new Date("2026-12-19T10:00:00.000Z"),
    });
    expect(v1.ok).toBe(true);
    if (!v1.ok) return;
    expect(v1.outcome).toBe("issued");
    expect(v1.quote.quoteRevision).toBe(1);
    expect(v1.quote.sourceEvidenceRef).toBe("ev_pdd_screenshot_01");
    expect(v1.quote.quotedTotalTjsMinor).toBe(18500);
    expect(v1.quote.expiresAt).toBe("2026-12-20T10:00:00.000Z");

    // 3. Idempotent retry replays v1 cleanly.
    const replayV1 = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_issue_v1",
      now: new Date("2026-12-19T10:01:00.000Z"),
    });
    expect(replayV1.ok).toBe(true);
    if (replayV1.ok) {
      expect(replayV1.outcome).toBe("replayed");
      expect(replayV1.quote.id).toBe(v1.quote.id);
    }

    const checkAt = new Date("2026-12-19T10:02:00.000Z");
    expect(await projectCommittedShopOrderNotices(db, checkAt, BASE_NOW.toISOString())).toEqual({ projected: 1, withheld: 0 });
    expect(await projectCommittedShopOrderNotices(db, checkAt, BASE_NOW.toISOString())).toEqual({ projected: 0, withheld: 0 });
    expect(await getUnreadBellCount(db, "cust_q93_02")).toBe(1);
    expect(await getUnreadBellCount(db, "cust_other")).toBe(0);
    expect(await db.prepare(
      "SELECT count(*) n FROM dispatch_deliveries d JOIN outbox_events e ON e.id = d.event_id WHERE e.event_type = 'quote.ready'",
    ).first("n")).toBe(1);

    // 4. Material change issues v2 without spending or mutating payment_state.
    const v2 = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "owner",
      actorId: "owner_1",
      operationKey: "op_q93_issue_v2",
      sourceEvidenceRef: "ev_pdd_screenshot_02",
      sourceUnitCostMinor: 1350,
      sourceCurrency: "CNY",
      costVerified: true,
      shippingEstimateTjsMinor: 4000,
      serviceFeeTjsMinor: 2500,
      quotedTotalTjsMinor: 19900,
      materialChangeReason: "Supplier updated unit cost",
      now: new Date("2026-12-19T11:00:00.000Z"),
    });
    expect(v2.ok).toBe(true);
    if (!v2.ok) return;
    expect(v2.quote.quoteRevision).toBe(2);
    expect(v2.quote.supersedesQuoteId).toBe(v1.quote.id);

    const versions = await listQuoteVersionsForOrder(db, inquiry.order.id);
    expect(versions).toHaveLength(2);
    expect(versions[0]?.quoteRevision).toBe(2);
    expect(versions[0]?.status).toBe("issued");
    expect(versions[1]?.quoteRevision).toBe(1);
    expect(versions[1]?.status).toBe("superseded");

    const updatedOrder = await getOrderIntentForCustomer(db, "cust_q93_02", inquiry.order.id);
    expect(updatedOrder?.order.activeQuoteRevision).toBe(2);
    expect(updatedOrder?.order.quotedTotalTjsMinor).toBe(19900);
    expect(updatedOrder?.order.paymentState).toBe("not_started");

    const events = await listOrderMaterialEventsForCustomer(db, "cust_q93_02", inquiry.order.id);
    expect(events.map((e) => e.eventType)).toEqual([
      "order_intent_created",
      "quote_issued",
      "quote_reissued",
    ]);
  });
});

it("saves only an exact owner draft across concurrent, lost, stale and paused requests without any authority to issue or pay", async () => {
  const customer = "cust_owner_q_draft";
  await seedReachableCustomer(customer, "tg_owner_q_draft");
  const input = { customerId: customer, originHost: "browser" as const, description: "Шартлари аниқланадиган буюртма", quantity: 2 };
  const order = await submitCustomInquiry(db, { ...input, intentKey: "own_quote_draft_case_a" }, BASE_NOW);
  const other = await submitCustomInquiry(db, { ...input, intentKey: "own_quote_draft_case_b" }, new Date(BASE_NOW.getTime() + 100));
  if (!order.ok || !other.ok) throw Error("fixture");
  await seedOperators(db, ["quote_owner"]);
  const operator = await issueCredential(db, { kind: "owner", ref: "quote_owner", ttlSeconds: 600 });
  const agent = await issueCredential(db, { kind: "agent", ref: "quote_draft_runner", ttlSeconds: 600, scopes: ["catalog.prepare"] });
  const path = "/api/v1/owner/custom-commerce/quotes";
  const env = testEnvBindings({ SHOP_DB: db });
  const cookie = `__Host-hsk_shop_owner=${operator.token}`;
  const origin = "http://localhost:5173";
  const draftPath = `${path}/${order.order.orderRef}/draft`;
  const initial = { expected_order_revision: order.order.revision, expected_draft_revision: 0,
    shipping_estimate_minor: 700, service_fee_minor: 300, tentative_total_minor: 4200, expiry_hours: 23 };
  const go = (body: unknown, key: string, where = draftPath, token = cookie, requestOrigin = origin) =>
    app.request(where, { method: "POST", headers: { Origin: requestOrigin, Cookie: token, "Content-Type": "application/json",
      "Idempotency-Key": key }, body: JSON.stringify(body) }, env);
  const keyed = "owner_quote_draft_idem_1234";
  const get = (where: string) => app.request(where, { headers: { Cookie: cookie } }, env);
  expect((await go(initial, keyed, draftPath, `__Host-hsk_shop_owner=${agent.token}`)).status).toBe(403);
  expect((await go(initial, keyed, draftPath, cookie, "https://other.invalid")).status).toBe(403);
  expect((await go({ ...initial, cost_verified: true }, keyed)).status).toBe(400);
  const response = await get(draftPath);
  expect(response.status, await response.clone().text()).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toMatchObject({ draft: { order_revision: order.order.revision, draft_revision: 0, tentative_total_minor: null } });

  const before = await db.prepare("SELECT COUNT(*) n FROM outbox_events").first();
  const simultaneous = await Promise.all([go(initial, keyed), go(initial, keyed)]);
  for (const won of simultaneous) {
    expect(won.status).toBe(200);
    expect(await won.json()).toEqual({ draft_revision: 1 });
  }
  expect((await go({ ...initial, tentative_total_minor: 7300 }, keyed)).status).toBe(409);
  expect((await go(initial, keyed, `${path}/${other.order.orderRef}/draft`)).status).toBe(409);
  expect((await go(initial, "owner_quote_draft_replaced")).status).toBe(409);
  const settled = await get(`${path}?record=${encodeURIComponent(order.order.orderRef)}`);
  expect(await settled.json()).toMatchObject({ items: [{ order_ref: order.order.orderRef, quote_revision: 0, draft_status: "pending_evidence" }] });
  expect((await get(`${path}?record=${order.order.orderRef}&record=${other.order.orderRef}`)).status).toBe(400);
  const update = { ...initial, expected_draft_revision: 1, shipping_estimate_minor: 800 };
  const refreshed = await go(update, "owner_quote_draft_update_123");
  expect(refreshed.status).toBe(200);
  expect(await refreshed.json()).toEqual({ draft_revision: 2 });
  const record = await getQuoteDraftForOrder(db, order.order.id);
  expect(record).toMatchObject({ revision: 2, shippingEstimateTjsMinor: 800, quotedTotalTjsMinor: 4200,
    costVerified: false, halalEligible: false, autoRenew: false, status: "pending_evidence" });
  expect((await db.prepare("SELECT COUNT(*) n FROM quote_drafts").first())?.n).toBe(1);
  expect((await db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action = 'order.save_quote_draft'").first())?.n).toBe(2);
  expect((await db.prepare("SELECT COUNT(*) n FROM quote_versions").first())?.n).toBe(0);
  expect((await db.prepare("SELECT COUNT(*) n FROM payment_instructions").first())?.n).toBe(0);
  expect(await db.prepare("SELECT COUNT(*) n FROM outbox_events").first()).toEqual(before);
  expect(await db.prepare("SELECT revision, order_status, active_quote_revision, payment_state FROM orders WHERE id = ?").bind(order.order.id).first()).toEqual({
    revision: order.order.revision, order_status: "inquiry_submitted", active_quote_revision: 0, payment_state: "not_started",
  });
  await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'new_orders'").run();
  const blocked = await go({ ...update, expected_draft_revision: 2 }, "owner_quote_draft_paused");
  expect(blocked.status).toBe(409);
  await db.prepare("UPDATE orders SET order_status = 'cancelled' WHERE id = ?").bind(order.order.id).run();
  expect(await (await get(draftPath)).json()).toEqual({ draft: null });
  expect((await go(initial, keyed)).status).toBe(404);
});

it.each([["source_unavailable", "not_found"], ["unsupported_item", "unsupported"]] as const)(
  "holds/rejects the exact unformed quote and projects owned Requests outcome %s without posting funds", async (reason, outcome) => {
  await seedOperators(db, ["quote-owner"]);
  const owner = await issueCredential(db, { kind: "owner", ref: "quote-owner", ttlSeconds: 3600 });
  await seedReachableCustomer("cust_q_decision", "tg_q_decision");
  await seedReachableCustomer("cust_q_foreign", "tg_q_foreign");
  const customer = await issueCredential(db, { kind: "customer", ref: "cust_q_decision", ttlSeconds: 3600 });
  const foreign = await issueCredential(db, { kind: "customer", ref: "cust_q_foreign", ttlSeconds: 3600 });
  const inquiry = await submitCustomInquiry(db, {
    customerId: "cust_q_decision", originHost: "browser", intentKey: "iq_q_decision_0001", description: "Synthetic quote",
  }, BASE_NOW);
  if (!inquiry.ok) throw new Error("missing quote inquiry fixture");
  const issued = await issueQuoteVersion(db, { orderId: inquiry.order.id, actorType: "owner", actorId: "quote-owner", operationKey: "op_q_decision_initial",
    sourceEvidenceRef: "fixture_supplier_doc", sourceUnitCostMinor: 1000, sourceCurrency: "CNY", costVerified: true, halalEligible: true,
    quotedTotalTjsMinor: 12000, now: new Date() });
  if (!issued.ok) throw new Error("missing issued quote fixture");
  const ref = inquiry.order.orderRef;
  const base = `/api/v1/owner/custom-commerce/quotes/${ref}`;
  const holder = `__Host-hsk_shop_owner=${owner.token}`;
  const env = testEnvBindings({ SHOP_DB: db });
  const readOwner = async () => app.request(`${base}/decision`, { headers: { Cookie: holder } }, env);
  const buyer = async (token: string, flag = "?decisions=1") => app.request(`/api/v1/customer/orders/custom-requests/${ref}/checkout${flag}`,
    { headers: { Authorization: `Bearer ${token}` } }, env);
  const command = async (body: object, key: string, cookie = holder) => app.request(`${base}/decision`, {
    method: "POST", headers: { Cookie: cookie, Origin: "http://localhost:5173", "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(body),
  }, env);
  const v = (await (await readOwner()).json() as { decision: { order_revision: number; quote_revision: number; can_hold: boolean } }).decision;
  expect(v).toMatchObject({ quote_revision: 1, can_hold: true });
  const hold = { expected_order_revision: v.order_revision, expected_quote_revision: 1, decision: "hold", reason_code: "terms_unverified" };
  expect((await command({ ...hold, expected_order_revision: v.order_revision - 1 }, "quote-decision-oldrev")).status).toBe(409);
  expect((await command(hold, "quote-decision-anon", "")).status).toBe(401);
  const answers = await Promise.all([command(hold, "quote-decision-hold"), command(hold, "quote-decision-hold")]);
  expect(answers.map((response) => response.status)).toEqual([200, 200]);
  const held = { order_revision: v.order_revision + 1, state: "held" };
  for (const answer of answers) expect(await answer.json()).toEqual(held);
  expect((await command({ ...hold, reason_code: "source_unavailable" }, "quote-decision-hold")).status).toBe(409);
  expect(await db.prepare("SELECT status, auto_renew, accepted_at FROM quote_versions WHERE id = ?").bind(issued.quote.id).first())
    .toEqual({ status: "superseded", auto_renew: 0, accepted_at: null });
  expect((await (await buyer(customer.token)).json())).toMatchObject({ status: "held" });
  expect((await (await buyer(customer.token, "")).json())).toMatchObject({ status: "pending" });
  expect((await buyer(foreign.token)).status).toBe(404);
  const draftRead = await app.request(`${base}/draft`, { headers: { Cookie: holder } }, env);
  expect(await draftRead.json()).toMatchObject({ draft: { order_revision: held.order_revision, draft_revision: 0 } });
  const reject = { decision: "reject", expected_order_revision: held.order_revision, expected_quote_revision: 1, reason_code: reason };
  expect((await command(reject, "quote-decision-reject")).status).toBe(200);
  expect((await command(reject, "quote-decision-reject")).status).toBe(200);
  expect((await (await buyer(customer.token)).json())).toMatchObject({ status: "rejected" });
  expect((await buyer(customer.token, "")).status).toBe(409);
  const list = (token: string, suffix = "") => app.request(`/api/v1/customer/orders/custom-requests${suffix}`,
    { headers: { Authorization: `Bearer ${token}` } }, env);
  const legacyItem = {
    public_ref: ref, order_status: "cancelled", revision: held.order_revision + 1,
    request_text: "Synthetic quote", request_quantity: 1,
  };
  expect(await (await list(customer.token)).json()).toEqual({ requests: [legacyItem], has_more: false });
  expect(await (await list(customer.token, "?outcomes=1")).json()).toEqual({
    requests: [{ ...legacyItem, quote_unavailable_reason: outcome }], has_more: false, reachable: true,
  });
  expect(await (await list(foreign.token, "?outcomes=1")).json()).toEqual({ requests: [], has_more: false, reachable: false });
  // An ordinary historical cancellation is not evidence of an unavailable quote.
  const cancelled = await submitCustomInquiry(db, {
    customerId: "cust_q_decision", originHost: "browser", intentKey: "iq_q_cancelled_0001", description: "Synthetic cancellation",
  }, BASE_NOW);
  if (!cancelled.ok) throw new Error("missing cancelled inquiry fixture");
  await db.prepare("UPDATE orders SET order_status = 'cancelled' WHERE id = ?").bind(cancelled.order.id).run();
  expect(await (await list(customer.token, "?outcomes=1")).json()).toMatchObject({
    requests: expect.arrayContaining([expect.objectContaining({ public_ref: cancelled.order.orderRef, order_status: "cancelled", quote_unavailable_reason: null })]),
  });
  expect(await db.prepare("SELECT order_status, consent_revision, payment_state FROM orders WHERE id = ?").bind(inquiry.order.id).first())
    .toEqual({ order_status: "cancelled", consent_revision: 0, payment_state: "not_started" });
  expect(await db.prepare("SELECT count(*) n FROM order_material_events WHERE event_type IN ('quote_held_by_owner','quote_rejected_by_owner')").first("n")).toBe(2);
  expect(await db.prepare("SELECT count(*) n FROM payment_instructions").first("n")).toBe(0);
  expect(await db.prepare("SELECT count(*) n FROM ledger_entries").first("n")).toBe(0);
  },
);

it("never applies a competing owner decision to accepted or payment-bearing orders", async () => {
  await seedOperators(db, ["quote-owner"]);
  await seedReachableCustomer("cust_q_protected", "tg_q_protected");
  const owner = await issueCredential(db, { kind: "owner", ref: "quote-owner", ttlSeconds: 3600 });
  const inquiry = await submitCustomInquiry(db, {
    customerId: "cust_q_protected", originHost: "browser", intentKey: "iq_q_protected_0001", description: "Unpaid inquiry fixture",
  }, BASE_NOW);
  if (!inquiry.ok) throw new Error("missing order");
  const issued = await issueQuoteVersion(db, { orderId: inquiry.order.id, actorType: "owner", actorId: "quote-owner", operationKey: "op_q_protected_initial",
    sourceEvidenceRef: "fixture_supplier_doc", sourceUnitCostMinor: 1000, sourceCurrency: "CNY", costVerified: true, halalEligible: true,
    quotedTotalTjsMinor: 12000, now: new Date() });
  if (!issued.ok) throw new Error("missing quote");
  const headers = { Cookie: `__Host-hsk_shop_owner=${owner.token}`, Origin: "http://localhost:5173", "Content-Type": "application/json" };
  const endpoint = `/api/v1/owner/custom-commerce/quotes/${inquiry.order.orderRef}/decision`;
  const env = testEnvBindings({ SHOP_DB: db });
  const current = async () => (await (await app.request(endpoint, { headers }, env)).json() as
    { decision: { order_revision: number; quote_revision: number; can_hold: boolean; can_reject: boolean } }).decision;
  const post = (body: object, key: string) => app.request(endpoint, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) }, env);
  const v = await current();
  const exact = { expected_order_revision: v.order_revision, expected_quote_revision: 1, reason_code: "source_unavailable" };
  await db.prepare("UPDATE orders SET payment_state = 'pending_verification' WHERE id = ?").bind(inquiry.order.id).run();
  expect(await current()).toMatchObject({ can_hold: false, can_reject: false });
  expect((await post({ ...exact, decision: "reject" }, "quote-protected-funds")).status).toBe(409);
  await db.prepare("UPDATE orders SET payment_state = 'not_started', consent_revision = 1 WHERE id = ?").bind(inquiry.order.id).run();
  await db.prepare("UPDATE quote_versions SET status = 'accepted', accepted_at = ? WHERE id = ?").bind(new Date().toISOString(), issued.quote.id).run();
  expect((await post({ ...exact, decision: "hold" }, "quote-protected-consent")).status).toBe(409);
  expect(await db.prepare("SELECT status FROM quote_versions WHERE id = ?").bind(issued.quote.id).first("status")).toBe("accepted");
  expect(await db.prepare("SELECT count(*) n FROM order_material_events WHERE event_type IN ('quote_held_by_owner','quote_rejected_by_owner')").first("n")).toBe(0);
});

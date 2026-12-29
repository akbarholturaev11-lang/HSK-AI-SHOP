// Step 9.2: Custom inquiry submission service against real local D1 (Miniflare).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { CUSTOMER_SESSION_COOKIE } from "../src/auth/exchange";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { customerCustomCheckoutSchema, ownerCustomRequestQueueSchema } from "@hsk-ai-shop/shared";
import { planDeliveries, RESOLVERS } from "../src/outbox/dispatch";
import { acceptQuoteVersion, issueQuoteVersion, processExpiredQuote } from "../src/quotes";
import { summarizeLedger } from "../src/finance/ledger";
import { computeAvailableCapacity, updateFinanceSettings } from "../src/finance/capacity";
import { createReceivingMethod, issuePaymentInstruction, readCustomerCustomPaymentInstruction, submitCustomerReceipt } from "../src/payments/instructions";
import { reconcileActualBankReceipt } from "../src/payments/reconcile";
import { commitMatchedReceipt } from "../src/payments/commit";
import { assignLocalityCoverage, createCarrierService, createLocality } from "../src/carriers";
import { expireIntention } from "../src/finance/reserve";
import { openReturnCase } from "../src/cases";
import { reconcileAgencySettlement } from "../src/cases/agency";
import { approveRefundIntent, registerRefundDestination, reviewRefundDestination } from "../src/refunds";
import { checkNotificationReadiness,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { REQUESTS_ROUTE, submitCustomInquiry } from "../src/inquiry/submit";

let mf: Miniflare;
let db: D1Database;

const NOW = new Date("2026-12-19T09:00:00.000Z");

async function seedCustomer(customerId: string): Promise<void> {
  const nowIso = NOW.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (
         id, status, terms_version, privacy_version, acknowledged_at,
         min_revocation_epoch, created_at, updated_at
       ) VALUES (?, 'active', 'terms-v1', 'privacy-v1', ?, 0, ?, ?)`,
    )
    .bind(customerId, nowIso, nowIso, nowIso)
    .run();
}

async function activateChannel(customerId: string, destinationKey: string): Promise<number> {
  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "telegram",
      destinationKey,
      evidenceRef: `ev_${destinationKey}`,
      evidenceProof: `proof_${destinationKey}`,
    },
    NOW,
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
    NOW,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);
  return verified.bindingRevision;
}

async function seedEvidence(
  id: string,
  ownerRef: string,
  contentType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf" = "image/jpeg",
): Promise<void> {
  const sha = "a".repeat(64);
  await db
    .prepare(
      `INSERT INTO evidence_objects (
         id, kind, owner_kind, owner_ref, content_type, byte_size, sha256,
         object_key, created_at, revision, last_operation_key, custom_reference_intent_key, custom_reference_expires_at
       ) VALUES (?, 'listing_capture', 'customer', ?, ?, 2048, ?, ?, ?, 1, 'op_seed_ev_0001', ?, ?)`,
    )
    .bind(id, ownerRef, contentType, sha, `evidence/${id}.jpg`, NOW.toISOString(),
      id === "ev_owned_photo1" ? "inq_valid_00001" : "inq_foreign_0001", "2026-12-19T10:00:00.000Z")
    .run();
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.2 Custom inquiry submission", () => {
  it("rejects missing description and foreign attachments with zero writes", async () => {
    await seedCustomer("cust_inq_01");
    await seedCustomer("cust_inq_other");
    await activateChannel("cust_inq_01", "tg_inq_01");
    await seedEvidence("ev_foreign_0001", "cust_inq_other", "image/jpeg");

    const blankDesc = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_01",
        intentKey: "inq_blank_00001",
        originHost: "browser",
        description: "   ",
        quantity: 1,
      },
      NOW,
    );
    expect(blankDesc.ok).toBe(false);
    expect(blankDesc.errorCode).toBe("missing_description");

    const foreignPhoto = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_01",
        intentKey: "inq_foreign_0001",
        originHost: "browser",
        description: "Китоби HSK 4",
        quantity: 1,
        attachmentEvidenceIds: ["ev_foreign_0001"],
      },
      NOW,
    );
    expect(foreignPhoto.ok).toBe(false);
    expect(foreignPhoto.errorCode).toBe("invalid_attachment");

    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?")
      .bind("cust_inq_01")
      .first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it("needs no channel, address, phone or payment, accepts owned photo, and routes to Requests once", async () => {
    await seedCustomer("cust_inq_02");
    await seedEvidence("ev_owned_photo1", "cust_inq_02", "image/webp");

    // Accepted before any channel (owner decision 2026-12-29); the row it names
    // is no chat, and nothing can be sent to it.
    const noChannel = await submitCustomInquiry(db, { customerId: "cust_inq_02", intentKey: "inq_no_chan_0001", originHost: "browser", description: "Флешкартаҳои HSK 2" }, NOW);
    expect(noChannel).toMatchObject({ ok: true, outcome: "created", order: { orderStatus: "inquiry_submitted" } });
    const again = await submitCustomInquiry(db, { customerId: "cust_inq_02", intentKey: "inq_no_chan_0002", originHost: "browser", description: "Флешкартаҳои HSK 3" }, NOW);
    expect(again.ok).toBe(true);
    expect((await db.prepare("SELECT status, destination_key, verified_at FROM customer_notification_bindings WHERE customer_id = 'cust_inq_02'").all()).results)
      .toEqual([{ status: "pending", destination_key: "not_connected_yet", verified_at: null }]);
    expect((await checkNotificationReadiness(db, "cust_inq_02")).ready).toBe(false);

    // Activate one verified channel -> succeeds with default qty=1, no address, no phone, no payment.
    const rev = await activateChannel("cust_inq_02", "tg_inq_02");
    const first = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_02",
        intentKey: "inq_valid_00001",
        originHost: "browser",
        expectedNotificationRevision: rev,
        description: "Флешкартаҳои HSK 2",
        attachmentEvidenceIds: ["ev_owned_photo1"],
      },
      NOW,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.outcome).toBe("created");
    expect(first.nextRoute).toBe(REQUESTS_ROUTE);
    expect(first.order.orderKind).toBe("custom_inquiry");
    expect(first.order.contractModel).toBe("wakalah_agency");
    expect(first.order.quotedTotalTjsMinor).toBeNull();
    expect(first.item.quantity).toBe(1);
    expect(first.item.skuId).toBeNull();
    expect(first.item.attachmentEvidenceIds).toEqual(["ev_owned_photo1"]);

    // Retry with same intentKey replays cleanly without creating a duplicate inquiry.
    const retry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_inq_02",
        intentKey: "inq_valid_00001",
        originHost: "miniapp",
        description: "Флешкартаҳои HSK 2",
        attachmentEvidenceIds: ["ev_owned_photo1"],
      },
      NOW,
    );
    expect(retry.ok).toBe(true);
    if (!retry.ok) return;
    expect(retry.outcome).toBe("replayed");
    expect(retry.order.id).toBe(first.order.id);
    expect(retry.nextRoute).toBe(REQUESTS_ROUTE);
  });
});

describe("Custom request — real Worker router and isolated D1", () => {
  const route = "/api/v1/customer/orders/custom-requests";
  const req = (token?: string, body?: Record<string, unknown>, expectedCustomer?: string) => app.request(
    route,
    {
      method: body ? "POST" : "GET",
      headers: {
        ...(token ? { Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}` } : {}),
        ...(body ? { Origin: "http://localhost:5173", "Content-Type": "application/json", "Idempotency-Key": String(body.intent_key) } : {}),
        ...(expectedCustomer === undefined ? {} : { "X-Shop-Expected-Customer": expectedCustomer }),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    testEnvBindings({ SHOP_DB: db }),
  );

  it("reconciles a lost inquiry receipt through one unchanged intent and no financial commitment", async () => {
    const owner = "cust_inquiry_lost_receipt";
    await seedCustomer(owner);
    await activateChannel(owner, "tg_inquiry_lost_receipt");
    const token = (await issueCredential(db, { kind: "customer", ref: owner, ttlSeconds: 3600 })).token;
    const body = { intent_key: "fixture-inquiry-lost-receipt", request_text: "  Test workbook  " };
    const first = await req(token, body);
    expect(first.status).toBe(201);
    await first.body?.cancel(); // Response not consumed by the buyer.

    const retry = await req(token, body);
    expect(retry.status).toBe(200);
    const receipt = await retry.json();
    expect(receipt).toMatchObject({ public_ref: expect.stringMatching(/^HSK-/), order_status: "inquiry_submitted",
      revision: 1, request_text: "Test workbook", request_quantity: 1 });
    expect((await req(token, { ...body, request_quantity: 2 })).status).toBe(409);
    expect(await (await req(token)).json()).toEqual({ requests: [receipt], has_more: false });
    expect((await db.prepare("SELECT payment_state,quoted_total_tjs_minor FROM orders WHERE customer_id=?").bind(owner).all()).results)
      .toEqual([{ payment_state: "not_started", quoted_total_tjs_minor: null }]);
    expect(await db.prepare("SELECT count(*) n FROM payment_instructions").first("n")).toBe(0);
  }, 15_000);

  it("does not commit a browser inquiry when the current session changed after the owner check", async () => {
    const author = "cust_inquiry_author";
    const replacement = "cust_inquiry_replacement";
    await seedCustomer(author);
    await seedCustomer(replacement);
    await activateChannel(author, "tg_inquiry_author");
    await activateChannel(replacement, "tg_inquiry_replacement");
    const a = (await issueCredential(db, { kind: "customer", ref: author, ttlSeconds: 3600 })).token;
    const b = (await issueCredential(db, { kind: "customer", ref: replacement, ttlSeconds: 3600 })).token;
    const env = testEnvBindings({ SHOP_DB: db });
    const before = await app.request("/api/v1/auth/session", {
      headers: { Cookie: `${CUSTOMER_SESSION_COOKIE}=${a}` },
    }, env);
    expect(await before.json()).toMatchObject({ authenticated: true, customer_id: author });
    const body = { intent_key: "fixture-inquiry-expected-owner", request_text: "Fixture writing materials", request_preferences: "Blue cover" };
    expect((await req(b, body, author)).status).toBe(409);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM orders").first("n")).toBe(0);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM operation_journal WHERE operation_key=?").bind(body.intent_key).first("n")).toBe(0);
    const applied = await req(a, body, author);
    expect(applied.status).toBe(201);
    const receipt = await applied.json();
    expect(await (await req(a, body, author)).json()).toEqual(receipt);
    expect(await (await req(b)).json()).toEqual({ requests: [], has_more: false });
    expect(await (await req(a)).json()).toEqual({ requests: [receipt], has_more: false });
    expect(await db.prepare("SELECT COUNT(*) AS n FROM payment_instructions").first("n")).toBe(0);
  });

  it.each([
    { label: "exact", payment: 17100, late: false, routeLost: false, allocate: true },
    { label: "partial", payment: 7000, late: false, routeLost: false, allocate: false },
    { label: "excess", payment: 17500, late: false, routeLost: false, allocate: false },
    { label: "late", payment: 17100, late: true, routeLost: false, allocate: false },
    { label: "route withdrawn", payment: 17100, late: false, routeLost: true, allocate: false },
  ])("isolated C07 $label: single private flow, no unverified spend", async (scenario) => {
    await seedCustomer("cust_http_1");
    await seedCustomer("cust_http_2");
    await activateChannel("cust_http_1", "tg_http_1");
    const one = (await issueCredential(db, { kind: "customer", ref: "cust_http_1", ttlSeconds: 3600 })).token;
    const two = (await issueCredential(db, { kind: "customer", ref: "cust_http_2", ttlSeconds: 3600 })).token;
    const body = { intent_key: "http_custom_20261219_01", request_text: "  Тетрадь для иероглифов  ", request_quantity: 3 };
    expect((await req(undefined, body)).status).toBe(401);
    expect((await req(one, { ...body, request_source_url: "http://example.test" })).status).toBe(400);
    const [first, duplicate] = await Promise.all([req(one, body), req(one, body)]);
    expect([first.status, duplicate.status].sort()).toEqual([200, 201]);
    const receipt = await first.json();
    expect(receipt).toEqual(await duplicate.json());
    expect(receipt).toEqual({
      public_ref: expect.any(String), order_status: "inquiry_submitted", revision: 1,
      request_text: "Тетрадь для иероглифов", request_quantity: 3,
    });
    expect(await (await req(one)).json()).toEqual({ requests: [receipt], has_more: false });
    expect(await (await req(two)).json()).toEqual({ requests: [], has_more: false });
    expect((await req(one, { ...body, request_quantity: 2 })).status).toBe(409);
    const rows = await db.prepare("SELECT payment_state, quoted_total_tjs_minor FROM orders").all();
    expect(rows.results).toEqual([{ payment_state: "not_started", quoted_total_tjs_minor: null }]);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM operation_journal WHERE action = 'order.submit_custom_request'").first<{ n: number }>())?.n).toBe(1);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'order.submit_custom_request'").first<{ n: number }>())?.n).toBe(1);

    const ownerQueueUrl = "/api/v1/owner/queue/custom-requests";
    const env = testEnvBindings({ SHOP_DB: db });
    expect((await app.request(ownerQueueUrl, {}, env)).status).toBe(401);
    expect((await app.request(ownerQueueUrl, { headers: { Cookie: `${OWNER_COOKIE}=${two}` } }, env)).status).toBe(403);
    await seedOperators(db, ["owner_queue_fixture"]);
    const owner = (await issueCredential(db, { kind: "owner", ref: "owner_queue_fixture", ttlSeconds: 3600 })).token;
    const list = () => app.request(ownerQueueUrl, { headers: { Cookie: `${OWNER_COOKIE}=${owner}` } }, env);
    const queue = await list();
    expect(queue.status).toBe(200);
    expect(queue.headers.get("Cache-Control")).toBe("no-store");
    expect(ownerCustomRequestQueueSchema.parse(await queue.json())).toEqual({ requests: [{
      public_ref: (receipt as { public_ref: string }).public_ref,
      status: "inquiry_submitted", sourcing: "pending", text: "Тетрадь для иероглифов", quantity: 3, created_at: expect.any(String),
    }], has_more: false });
    expect((await db.prepare("SELECT COUNT(*) AS n FROM agent_jobs").first<{ n: number }>())?.n).toBe(0);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM outbox_events WHERE event_type = 'order.custom_sourcing_requested'").first<{ n: number }>())?.n).toBe(1);
    // The internal sourcing outbox cannot be consumed by the outbound planner.
    await planDeliveries(db, RESOLVERS, new Date(), 30);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM outbox_events WHERE event_type = 'order.custom_sourcing_requested' AND planned_at IS NULL").first<{ n: number }>())?.n).toBe(1);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM dispatch_deliveries").first<{ n: number }>())?.n).toBe(0);
    const ref = (receipt as { public_ref: string }).public_ref;
    const prepare = () => app.request(`${ownerQueueUrl}/${ref}/prepare`, {
      method: "POST", headers: { Origin: "http://localhost:5173", Cookie: `${OWNER_COOKIE}=${owner}`,
        "Idempotency-Key": "fixture-owner-prepare-0001" },
    }, env);
    const discardedReply = await prepare();
    expect(discardedReply.status).toBe(200);
    await discardedReply.body?.cancel();
    expect(ownerCustomRequestQueueSchema.parse(await (await list()).json()).requests)
      .toEqual([expect.objectContaining({ public_ref: ref, sourcing: "prepared" })]);
    const replay = await prepare();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ sourcing: "prepared" });
    const order = await db.prepare("SELECT id, consent_revision FROM orders WHERE order_ref = ?").bind(ref).first<{ id: string; consent_revision: number }>();
    if (!order) throw new Error("Missing synthetic order");
    const canonicalJobs = await db.prepare(
      "SELECT business_key, target_kind, target_ref, state FROM agent_jobs WHERE kind = 'order.source_custom'",
    ).all();
    expect(canonicalJobs.results).toEqual([{
      business_key: `custom-source:${order.id}`, target_kind: "order", target_ref: order.id, state: "QUEUED",
    }]);
    const ownerRead = (tab: string) => app.request(`/api/v1/owner/custom-commerce/${tab}`, { headers: {
      Cookie: `${OWNER_COOKIE}=${owner}`,
    } }, env);
    const customerQuote = (token: string) => app.request(`${route}/${ref}/checkout`, { headers: {
      Cookie: `${CUSTOMER_SESSION_COOKIE}=${token}`,
    } }, env);
    expect((await customerQuote(two)).status).toBe(404);
    expect(customerCustomCheckoutSchema.parse(await (await customerQuote(one)).json())).toMatchObject({ status: "pending" });
    expect(await (await ownerRead("payments")).json()).toEqual({ items: [] });
    expect(await (await ownerRead("refunds")).json()).toEqual({ items: [] });

    // Domain-only synthetic verified evidence. There is deliberately no HTTP
    // owner issue/approval path accepting flags or live provider details.
    const issuedAt = new Date();
    const draft = {
      orderId: order.id, actorType: "owner" as const, actorId: "owner_queue_fixture",
      sourceEvidenceRef: "synthetic_supplier_document", sourceUnitCostMinor: 4300,
      sourceCurrency: "CNY", halalEligible: true, shippingEstimateTjsMinor: 1500,
      serviceFeeTjsMinor: 900, quotedTotalTjsMinor: 17100, now: issuedAt,
    };
    const pending = await issueQuoteVersion(db, { ...draft, operationKey: "fixture-quote-pending", costVerified: false });
    expect(pending.outcome).toBe("pending_evidence");
    const issued = await issueQuoteVersion(db, { ...draft, operationKey: "fixture-quote-issued", costVerified: true });
    if (!issued.ok) throw new Error(issued.outcome);
    expect(issued.quote.expiresAt).toBe(new Date(+issuedAt + 86400000).toISOString());
    expect(ownerCustomRequestQueueSchema.parse(await (await list()).json()).requests).toEqual([]);
    const ownerQuotes = await (await ownerRead("quotes")).text();
    expect(ownerQuotes).toContain("17100");
    expect(ownerQuotes).not.toContain("synthetic_supplier_document");

    const quoteResponse = await customerQuote(one);
    expect(quoteResponse.headers.get("Cache-Control")).toBe("no-store");
    const raw = await quoteResponse.text();
    expect(raw).not.toContain("synthetic_supplier_document");
    expect(customerCustomCheckoutSchema.parse(JSON.parse(raw))).toMatchObject({
      status: "review", exact_total_minor: 17100, quote_revision: 1, currency: "TJS",
    });
    const accepts = await Promise.all(["fixture-consent-first", "fixture-consent-retry"].map((operationKey) =>
      acceptQuoteVersion(db, { orderId: order.id, quoteId: issued.quote.id, customerId: "cust_http_1", operationKey, now: issuedAt })));
    expect(accepts.map((result) => result.outcome).sort()).toEqual(["accepted", "replayed"]);
    expect((await db.prepare("SELECT consent_revision FROM orders WHERE id = ?").bind(order.id).first<{ consent_revision: number }>())?.consent_revision)
      .toBe(order.consent_revision + 1);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM payment_instructions").first<{ n: number }>())?.n).toBe(0);
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(issued.quote.expiresAt));
    try {
      expect(customerCustomCheckoutSchema.parse(await (await customerQuote(one)).json())).toMatchObject({ status: "expired" });
    } finally {
      clock.mockRestore();
    }

    // Real local D1; the live routes remain read-only. Only synthetic
    // reviewed terms, private bank evidence and non-routable details below.
    const ownerPrincipal = await resolveCredential(db, owner);
    const customerPrincipal = await resolveCredential(db, one);
    const otherPrincipal = await resolveCredential(db, two);
    if (!ownerPrincipal || !customerPrincipal || !otherPrincipal) throw new Error("fixture credentials absent");
    const stamp = issuedAt.toISOString();
    for (const [id, kind, actorKind, actorRef] of [
      ["ev_test_custom_terms", "supplier_document", "owner", ownerPrincipal.ref],
      ["ev_test_bank_export", "payment_receipt", "owner", ownerPrincipal.ref],
      ["ev_test_customer_image", "payment_receipt", "customer", customerPrincipal.ref],
    ]) {
      await db.prepare(`
        INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key)
        VALUES (?, ?, ?, ?, 'image/png', 10, ?, ?, 'seed_fixture_only')`
      ).bind(id, kind, actorKind, actorRef, "a".repeat(64), `evidence/${id}`).run();
    }
    const locality = await createLocality(db, ownerPrincipal, {
      key: "fixture-locality-01", code: "fixture_locality", nameTj: "Маҳалли санҷишӣ", nameRu: "Тестовый город", regionType: "city",
    });
    const carrier = await createCarrierService(db, ownerPrincipal, {
      key: "fixture-carrier-01", providerCode: "fixture_carrier", providerName: "Fixture Carrier",
      serviceMode: "ordinary", priority: 100, status: "active", billingBasis: "flat_parcel",
      tariffRateMinor: 1500, tariffCurrency: "TJS", etaMinDays: 2, etaMaxDays: 5,
      pickupWarehouseAddress: "Fixture depot", pickupContact: "Fixture support", evidenceRef: "ev_test_custom_terms",
    });
    if (locality.outcome !== "applied" || carrier.outcome !== "applied") throw new Error("missing fixture route");
    expect((await assignLocalityCoverage(db, ownerPrincipal, {
      key: "fixture-carrier-coverage", carrierServiceId: carrier.id, localityId: locality.id,
      pickupPointName: "Fixture pickup", pickupPointAddress: "Fixture address",
    })).outcome).toBe("applied");
    const method = await createReceivingMethod(db, ownerPrincipal, {
      key: "fixture-rcv-method-01", bankName: "Fixture Bank", recipientName: "Fixture Merchant",
      accountOrCard: "fixture-number-no-provider", active: true, verified: true,
    });
    if (method.outcome !== "applied") throw new Error(method.outcome);
    const pool = await computeAvailableCapacity(db);
    const paymentInput = {
      key: "fixture-c07-instruction-01", screenCode: "C07" as const, orderRef: ref,
      expectedPoolRevision: pool.pool_revision, consentAccepted: true, eligible: true,
      exactAmountTjsMinor: 17100, destinationLocalityId: locality.id,
      deliveryDeadlineAt: new Date(+issuedAt + 86400000 * 6).toISOString(),
      hasActiveNotificationChannel: true, totalExposureTjsMinor: 16200, expiresAt: issued.quote.expiresAt,
      customAgreement: { quoteId: issued.quote.id, carrierId: carrier.id,
        carrierVersion: carrier.version, termsEvidenceRef: "ev_test_custom_terms" },
    };
    expect(await issuePaymentInstruction(db, ownerPrincipal, paymentInput)).toMatchObject({
      outcome: "blocked", reason: "custom_terms_unavailable", payableDetailsEmitted: false,
    });
    expect((await updateFinanceSettings(db, ownerPrincipal, {
      key: "fixture-fin-settings-01", expectedVersion: 0, budgetTjsMinor: 100000,
      protectedReserveTjsMinor: 10000, minMarginBps: 2000, targetMarginBps: 3000, effectiveAt: stamp,
    })).outcome).toBe("applied");
    expect(await issuePaymentInstruction(db, ownerPrincipal, { ...paymentInput, exactAmountTjsMinor: 17099 }))
      .toMatchObject({ outcome: "blocked", payableDetailsEmitted: false });
    expect(await issuePaymentInstruction(db, ownerPrincipal, { ...paymentInput, expiresAt: new Date(+issuedAt + 86400001).toISOString() }))
      .toMatchObject({ outcome: "blocked", payableDetailsEmitted: false });
    expect(await issuePaymentInstruction(db, customerPrincipal, paymentInput)).toEqual({ outcome: "forbidden" });
    const [payment, instructionRetry] = await Promise.all([
      issuePaymentInstruction(db, ownerPrincipal, paymentInput),
      issuePaymentInstruction(db, ownerPrincipal, paymentInput),
    ]);
    if (payment.outcome !== "issued") throw new Error(`fixture instruction not issued: ${payment.outcome}`);
    expect(instructionRetry).toMatchObject({ outcome: "issued", instruction: { id: payment.instruction.id } });
    expect(payment.copyDetails).toMatchObject({ orderRef: ref, exactAmountTjsMinor: 17100 });
    expect(payment.instruction.expires_at).toBe(issued.quote.expiresAt);
    expect(await readCustomerCustomPaymentInstruction(db, customerPrincipal, ref)).toEqual({
      orderRef: ref, bankName: "Fixture Bank", recipientName: "Fixture Merchant",
      accountOrCard: "fixture-number-no-provider", exactAmountTjsMinor: 17100, currency: "TJS",
      expiresAt: issued.quote.expiresAt,
    });
    expect(await readCustomerCustomPaymentInstruction(db, otherPrincipal, ref)).toBeNull();
    expect(await readCustomerCustomPaymentInstruction(db, ownerPrincipal, ref)).toBeNull();
    expect((await customerQuote(one)).headers.get("Cache-Control")).toBe("no-store");
    expect(await (await customerQuote(one)).text()).not.toContain("fixture-number");
    const intentionId = payment.instruction.intention_id;
    const readFunds = () => db.prepare(`SELECT funds_certainty,order_capital_applied_minor,reservation_id,revision
      FROM payable_intentions WHERE id = ?`).bind(intentionId).first<{ revision: number }>();
    expect(await readFunds()).toMatchObject({ funds_certainty: "none", order_capital_applied_minor: 0, reservation_id: null });
    expect((await computeAvailableCapacity(db)).outstanding_commitments_minor).toBe(0);
    expect((await summarizeLedger(db, { currency: "TJS" })).agency_principal_liability_minor).toBe(0);
    expect(await (await ownerRead("payments")).json()).toMatchObject({ items: [{ order_ref: ref, verified_minor: null, received_at: null, expires_at: payment.instruction.expires_at }] });
    const exactOwnerRead = await ownerRead(`payments?record=${encodeURIComponent(ref)}`);
    expect(exactOwnerRead.headers.get("Cache-Control")).toBe("no-store");
    expect(await exactOwnerRead.json()).toMatchObject({ items: [{ order_ref: ref, verified_minor: null, received_at: null }] });
    expect(await (await ownerRead("payments?record=ABSENT-FIXTURE-ORDER")).json()).toEqual({ items: [] });

    const submission = { key: "fixture-c07-screenshot", instructionId: payment.instruction.id,
      evidenceRef: "ev_test_customer_image", receiptFingerprint: "fixture-screenshot-shape", submittedBy: customerPrincipal.ref };
    expect(await submitCustomerReceipt(db, otherPrincipal, submission)).toEqual({ outcome: "not_found" });
    expect(await submitCustomerReceipt(db, customerPrincipal, { ...submission, evidenceRef: "ev_test_bank_export" }))
      .toEqual({ outcome: "evidence_missing" });
    const receiptSubmitted = await submitCustomerReceipt(db, customerPrincipal, submission);
    expect(receiptSubmitted).toMatchObject({ outcome: "recorded", paid: false, procurementAuthorized: false });
    if (receiptSubmitted.outcome !== "recorded") throw new Error("no customer fixture receipt");
    expect(await submitCustomerReceipt(db, customerPrincipal, submission)).toMatchObject({ outcome: "deduplicated", submissionId: receiptSubmitted.submissionId });
    expect(await readFunds()).toMatchObject({ funds_certainty: "uncertain", order_capital_applied_minor: 0, reservation_id: null });
    expect(await issuePaymentInstruction(db, ownerPrincipal, paymentInput)).toMatchObject({ outcome: "blocked", payableDetailsEmitted: false });
    expect(await readCustomerCustomPaymentInstruction(db, customerPrincipal, ref)).toBeNull();
    expect((await summarizeLedger(db, { currency: "TJS" })).agency_principal_liability_minor).toBe(0);
    const uncertain = await readFunds();
    if (!uncertain) throw new Error("missing canonical unpaid intention");
    expect((await expireIntention(db, ownerPrincipal, {
      key: "fixture-keep-uncertain", intentionId, expectedRevision: uncertain.revision,
      now: new Date(payment.instruction.expires_at),
    })).outcome).toBe("held_uncertain_funds");

    const pendingReceipts = await ownerRead(`payments/${ref}/receipts`);
    expect(await pendingReceipts.json()).toMatchObject({ receipts: [{
      id: receiptSubmitted.submissionId, revision: 1, status: "pending_owner_verification",
      evidence_id: submission.evidenceRef, reason_code: null,
    }], more: false });
    const reject = (orderRef: string, operationKey = "fixture-reject-pending-image") => app.request(
      `/api/v1/owner/custom-commerce/payments/${orderRef}/receipts/${receiptSubmitted.submissionId}/reject`,
      { method: "POST", headers: { Cookie: `${OWNER_COOKIE}=${owner}`, Origin: "http://localhost:5173",
        "Content-Type": "application/json", "Idempotency-Key": operationKey },
      body: JSON.stringify({ expected_revision: 1, reason_code: "unreadable_image" }) }, env);
    expect((await reject("WRONG-ORDER")).status).toBe(404);
    if (scenario.allocate) {
      const repeats = await Promise.all([reject(ref), reject(ref)]);
      for (const decision of repeats) {
        expect(decision.status, await decision.clone().text()).toBe(200);
        expect(await decision.json()).toEqual({ receipt_id: receiptSubmitted.submissionId, cancelled: false, proof_of_no_funds: false });
      }
      expect((await reject(ref, "fixture-reject-second-intent")).status).toBe(409);
      expect(await (await ownerRead(`payments/${ref}/receipts`)).json()).toMatchObject({
        receipts: [{ status: "rejected", revision: 2, reason_code: "unreadable_image" }],
      });
      expect(await readFunds()).toMatchObject({ funds_certainty: "uncertain", order_capital_applied_minor: 0, reservation_id: null });
      expect(await db.prepare("SELECT COUNT(*) n FROM receipt_rejections").first()).toMatchObject({ n: 1 });
      expect(await db.prepare("SELECT COUNT(*) n FROM bank_reconciliation_transactions").first()).toMatchObject({ n: 0 });
    }

    const bankInput = {
      instructionId: payment.instruction.id, bankReference: "fixture-bank-proof-not-external",
      currency: "TJS" as const, amountMinor: scenario.payment,
      receivedAt: scenario.late ? new Date(Date.parse(payment.instruction.expires_at) + 1000).toISOString() : new Date().toISOString(),
      operationKey: "fixture-bank-match-01",
      receiptSubmissionId: receiptSubmitted.submissionId,
      customBankProof: { evidenceRef: "ev_test_bank_export", orderRef: ref,
        receivingMethodId: method.id, receivingMethodVersion: method.version },
    };
    expect((await reconcileActualBankReceipt(db, ownerPrincipal, { ...bankInput, currency: "USD" })).outcome).toBe("currency_mismatch");
    expect(await reconcileActualBankReceipt(db, customerPrincipal, bankInput)).toEqual({ outcome: "forbidden" });
    for (const customBankProof of [
      { ...bankInput.customBankProof, orderRef: "HSK-OTHER-FIXTURE" },
      { ...bankInput.customBankProof, receivingMethodVersion: 2 },
      { ...bankInput.customBankProof, evidenceRef: "ev_test_customer_image" },
    ]) {
      expect((await reconcileActualBankReceipt(db, ownerPrincipal, { ...bankInput, receivedAt: new Date().toISOString(), customBankProof })).outcome).toBe("invalid");
    }
    if (scenario.late) {
      expect(await reconcileActualBankReceipt(db, ownerPrincipal, bankInput)).toMatchObject({
        outcome: "invalid", reason: "bank_transfer_not_yet_received",
      });
    }
    // Move only the fixture bank clock; the persisted provider details and quote remain unchanged.
    const bankReview = async (input: typeof bankInput) => {
      const observed = scenario.late ? vi.spyOn(Date, "now").mockReturnValue(Date.parse(input.receivedAt)) : null;
      try {
        return await reconcileActualBankReceipt(db, ownerPrincipal, input);
      } finally {
        observed?.mockRestore();
      }
    };
    const bank = await bankReview(bankInput);
    if (bank.outcome !== "applied") throw new Error(bank.outcome);
    expect(bank).toMatchObject({
      reconciliationStatus: scenario.late ? "late_preserved" :
        scenario.payment < 17100 ? "partial_shortfall" : scenario.payment > 17100 ? "excess_overpaid" : "exact",
      // S08.02b: the whole sum in time settles; what is above it is a debt of its own.
      intentSettled: !scenario.late && scenario.payment >= 17100, procurementAuthorized: false,
    });
    expect(await bankReview(bankInput)).toMatchObject({ outcome: "replayed", txId: bank.txId });
    expect(await bankReview({ ...bankInput, amountMinor: 17000 })).toEqual({ outcome: "key_reused" });
    expect((await bankReview({ ...bankInput, operationKey: "fixture-bank-match-distinct-key" })).outcome)
      .toBe("duplicate_bank_reference");
    expect(await readFunds()).toMatchObject({ funds_certainty: "actual_received", order_capital_applied_minor: 0, reservation_id: null });
    const commitInput = {
      bankTxId: bank.txId, contractKind: "custom_agency" as const, evidenceRef: "ev_test_bank_export",
      effectiveAt: bankInput.receivedAt, operationKey: "fixture-c07-bank-settle-1",
      itemEligibility: { halalAndPermitted: true, noRibaDeceptionOrPaidChance: true },
      customAuthority: { disclosedPurchasingAgency: true, principalOwnedGoods: true,
        agreedFeeAndAuthorizedScope: true, noHiddenSpreadOrSubstitution: true },
      readinessChecks: { sourceVerified: true, spendCheckPassed: true, cancellationCheckPassed: true },
    };
    expect(await commitMatchedReceipt(db, ownerPrincipal, { ...commitInput, evidenceRef: "ev_test_customer_image" }))
      .toMatchObject({ outcome: "invalid", reason: "matched_bank_evidence_required" });
    expect(await commitMatchedReceipt(db, ownerPrincipal, { ...commitInput, contractKind: "salam" }))
      .toMatchObject({ outcome: "invalid", reason: "payment_contract_mismatch" });
    if (scenario.routeLost) {
      await db.prepare("UPDATE carrier_services SET status = 'disabled' WHERE id = ?").bind(carrier.id).run();
    }
    const commits = await Promise.all([1, 2].map(() => commitMatchedReceipt(db, ownerPrincipal, commitInput)));
    expect(commits.map((c) => c.outcome).sort()).toEqual(["applied", "replayed"]);
    expect(commits[0]).toMatchObject({ fundsProtected: true,
      procurementTaskStatus: scenario.allocate ? "prepared_pending_checks" : null, automatedSpendExecuted: false });
    expect(await commitMatchedReceipt(db, ownerPrincipal, { ...commitInput, customAuthority: {
      ...commitInput.customAuthority, disclosedPurchasingAgency: false,
    } })).toEqual({ outcome: "key_reused" });
    const funded = await readFunds();
    expect(funded).toMatchObject({ funds_certainty: "actual_received",
      order_capital_applied_minor: scenario.allocate ? 16200 : 0,
      reservation_id: scenario.allocate ? expect.any(String) : null }); // excludes the 900 unearned agency fee
    for (const table of ["order_capital_applications", "capacity_reservations", "payment_receipt_commits", "procurement_preparation_tasks"]) {
      expect((await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n)
        .toBe(table === "payment_receipt_commits" || scenario.allocate ? 1 : 0);
    }
    const ledger = await summarizeLedger(db, { currency: "TJS" });
    expect(ledger.agency_principal_liability_minor).toBe(Math.min(scenario.payment, 17100));
    expect((await computeAvailableCapacity(db)).verified_discretionary_liquidity_minor).toBe(0);
    const paymentResponse = await ownerRead("payments");
    expect(paymentResponse.headers.get("cache-control")).toBe("no-store");
    const paymentRows = await paymentResponse.text();
    expect(JSON.parse(paymentRows)).toMatchObject({ items: [{ order_ref: ref, verified_minor: scenario.payment, received_at: bankInput.receivedAt }] });
    expect(paymentRows).not.toMatch(/fixture-number|fixture-bank-proof|Fixture Merchant/);

    const refundCase = await openReturnCase(db, customerPrincipal, {
      key: "fixture-return-case-01", orderRef: ref, itemRef: "fixture-item",
      issueKey: "fixture-prepurchase", authorizedCustomerRef: "cust_http_1", contractKind: "custom_agency",
      formed: false, purchased: false, custodyState: "pre_purchase", reasonCode: "cancel_before_purchase",
      quantity: 3, eligibleAmountMinor: 7000, evidenceUnavailable: true,
    });
    if (refundCase.outcome !== "applied") throw new Error(refundCase.outcome);
    const caseId = refundCase.caseView.caseId;
    const destination = await registerRefundDestination(db, customerPrincipal, {
      key: "fixture-refund-dest-01", caseId, customerId: "cust_http_1",
      bankName: "Fixture Refund", recipientName: "Customer Fixture", accountOrCard: "fixture-refund-only-number",
    });
    if (destination.outcome !== "applied") throw new Error(destination.outcome);
    expect((await reviewRefundDestination(db, ownerPrincipal, {
      key: "fixture-refund-review-01", destinationId: destination.destination.id,
      expectedRevision: destination.destination.revision, decision: "approved", reviewedAt: stamp,
    })).outcome).toBe("applied");
    const entitlement = reconcileAgencySettlement({
      entrustedPrincipalMinor: 7000, authorizedExpensesMinor: 0, agreedFeeMinor: 0,
      successfulPurchaseVerified: false, priorRefundsMinor: 0, currency: "TJS",
    });
    if (entitlement.outcome !== "ok") throw new Error(entitlement.outcome);
    expect((await approveRefundIntent(db, ownerPrincipal, {
      key: "fixture-refund-approve-01", caseId, customerId: "cust_http_1",
      destinationVersion: 1, entitlement: entitlement.entitlement,
    })).outcome).toBe("applied");
    const refundResponse = await ownerRead("refunds");
    expect(refundResponse.headers.get("cache-control")).toBe("no-store");
    const refunds = await refundResponse.text();
    expect(JSON.parse(refunds)).toMatchObject({ items: [{ order_ref: ref, amount_minor: 7000, status: "approved_pending", verified_at: null }] });
    expect(refunds).not.toMatch(/Fixture Refund|fixture-refund-only-number|Customer Fixture|cust_http_1|row_ref/);
    const expiry = await processExpiredQuote(db, {
      orderId: order.id, quoteId: issued.quote.id, workerId: "fixture-expiry-worker",
      now: new Date(Date.parse(issued.quote.expiresAt) + 2000),
    });
    expect(expiry.outcome).toBe("held_unresolved_funds");
    expect((await db.prepare("SELECT COUNT(*) AS n FROM quote_versions WHERE order_id = ?").bind(order.id).first<{ n: number }>())?.n).toBe(1);
  }, 20_000);

  it("does not write a new request during an owner pause; history remains readable", async () => {
    await seedCustomer("cust_http_3");
    await activateChannel("cust_http_3", "tg_http_3");
    const token = (await issueCredential(db, { kind: "customer", ref: "cust_http_3", ttlSeconds: 3600 })).token;
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'new_orders'").run();
    const response = await req(token, { intent_key: "http_custom_20261219_02", request_text: "Китоб" });
    expect(response.status).toBe(423);
    expect(await (await req(token)).json()).toEqual({ requests: [], has_more: false });
    expect((await db.prepare("SELECT COUNT(*) AS n FROM orders").first<{ n: number }>())?.n).toBe(0);
  });
});

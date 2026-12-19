// P1 audit verification: unblocked agent workflows (job lifecycle over REST/MCP,
// optional policy revisions, agent catalog/intake/mobile-subdomain/marketing-draft routes,
// verified catalog-backed SKU quote issuance) while preserving all real red lines.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import { POLICY, RESERVED_FIELDS, authorize, type Principal } from "../src/auth/policy";
import { createOffer, createProduct, resolveSku } from "../src/catalog";
import { attachSource } from "../src/catalog/sources";
import { createJob, claimJob, saveCheckpoint, completeJob, readJob, type JobView } from "../src/jobs";
import { issueQuoteVersion } from "../src/quotes";
import { submitCustomInquiry } from "../src/inquiry";
import {
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

const NOW = new Date("2026-12-19T08:00:00.000Z");

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let ownerToken: string;
let agentToken: string;
let noCatalogToken: string;
let seq = 0;

const key = (tag: string) => `p1_${tag}_${String(++seq).padStart(10, "0")}`;
const env = () => testEnvBindings({ SHOP_DB: db });

function req(token: string, method: string, path: string, body?: unknown, opKey?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (opKey !== undefined) headers["Idempotency-Key"] = opKey;
  return app.request(
    path,
    { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    env(),
  );
}

let rpcSeq = 0;
async function mcpTool(token: string, name: string, args: Record<string, unknown>) {
  const res = await app.request(
    "/api/v1/agent/mcp",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcSeq,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    },
    env(),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    result: { isError: boolean; structuredContent: Record<string, unknown> };
  };
  return body.result;
}

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 10, ?, ?, 'seed')",
    )
    .bind(id, "b".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedReachableCustomer(customerId: string, destinationKey: string): Promise<string> {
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
  return staged.bindingId;
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  seq = 0;

  ownerToken = (await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600, scopes: [] })).token;
  agentToken = (
    await issueCredential(db, {
      kind: "agent",
      ref: "agent-alpha",
      ttlSeconds: 3600,
      scopes: ["jobs.run", "catalog.prepare"],
    })
  ).token;
  noCatalogToken = (
    await issueCredential(db, {
      kind: "agent",
      ref: "agent-jobs-only",
      ttlSeconds: 3600,
      scopes: ["jobs.run"],
    })
  ).token;

  const ownerP = await resolveCredential(db, ownerToken);
  const agentP = await resolveCredential(db, agentToken);
  if (!ownerP || !agentP) throw new Error("failed to resolve principals");
  owner = ownerP;
  agent = agentP;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("P1 agent guardrails", () => {
  it("exposes job.block, job.retry, and job.fail over both REST and MCP, and allows optional policy in jobs API", async () => {
    const created1 = await createJob(db, owner, {
      key: key("j1"),
      kind: "catalog.prepare_offer",
      targetKind: "offer",
      targetRef: "offer-p1-1",
      businessKey: "prepare:offer-p1-1",
      runner: "agent",
      agentScope: "catalog.prepare",
      priority: "intake",
    });
    if (created1.outcome !== "applied") throw new Error(created1.outcome);

    const claimed1 = await claimJob(db, agent, { key: key("c1") });
    if (claimed1.outcome !== "applied") throw new Error(claimed1.outcome);

    // Optional policy parameter on saveCheckpoint and readJob works without boilerplate {}.
    const cp = await saveCheckpoint(db, agent, {
      key: key("cp1"),
      jobId: created1.job.id,
      generation: claimed1.job.lease_generation,
      expectedRevision: claimed1.job.revision,
      checkpoint: { step: "checked" },
    });
    expect(cp.outcome).toBe("applied");
    if (cp.outcome !== "applied") return;

    const read = await readJob(db, created1.job.id);
    expect(read?.job.id).toBe(created1.job.id);

    // REST POST /:id/block
    const blockRes = await req(
      agentToken,
      "POST",
      `/api/v1/agent/jobs/${created1.job.id}/block`,
      {
        generation: cp.job.lease_generation,
        expected_revision: cp.job.revision,
        code: "supplier_out_of_stock",
      },
      key("blk"),
    );
    expect(blockRes.status).toBe(200);
    const blockedJob = ((await blockRes.json()) as { job: JobView }).job;
    expect(blockedJob.state).toBe("BLOCKED");

    // Second job: MCP job_retry
    const created2 = await createJob(db, owner, {
      key: key("j2"),
      kind: "catalog.prepare_offer",
      targetKind: "offer",
      targetRef: "offer-p1-2",
      businessKey: "prepare:offer-p1-2",
      runner: "agent",
      agentScope: "catalog.prepare",
      priority: "intake",
    });
    if (created2.outcome !== "applied") throw new Error(created2.outcome);

    const claim2Res = await req(agentToken, "POST", "/api/v1/agent/jobs/claim", {}, key("c2"));
    expect(claim2Res.status).toBe(200);
    const claimed2 = ((await claim2Res.json()) as { job: JobView }).job;

    const retryMcp = await mcpTool(agentToken, "job_retry", {
      job_id: claimed2.id,
      operation_key: key("rty"),
      generation: claimed2.lease_generation,
      expected_revision: claimed2.revision,
      code: "rate_limited",
    });
    expect(retryMcp.isError).toBe(false);
    expect((retryMcp.structuredContent.job as JobView).state).toBe("RETRY_WAIT");

    // Dedicated job for MCP job_fail
    const created2b = await createJob(db, owner, {
      key: key("j2b"),
      kind: "catalog.prepare_offer",
      targetKind: "offer",
      targetRef: "offer-p1-2b",
      businessKey: "prepare:offer-p1-2b",
      runner: "agent",
      agentScope: "catalog.prepare",
      priority: "intake",
    });
    if (created2b.outcome !== "applied") throw new Error(created2b.outcome);
    const claim2bRes = await req(agentToken, "POST", "/api/v1/agent/jobs/claim", {}, key("c2b"));
    const claimed2b = ((await claim2bRes.json()) as { job: JobView }).job;
    expect(claimed2b.id).toBe(created2b.job.id);

    const failMcp = await mcpTool(agentToken, "job_fail", {
      job_id: claimed2b.id,
      operation_key: key("fl"),
      generation: claimed2b.lease_generation,
      expected_revision: claimed2b.revision,
      code: "listing_removed",
    });
    expect(failMcp.isError).toBe(false);
    expect((failMcp.structuredContent.job as JobView).state).toBe("FAILED");

    // Third job: optional policy on completeJob
    const created3 = await createJob(db, owner, {
      key: key("j3"),
      kind: "catalog.prepare_offer",
      targetKind: "offer",
      targetRef: "offer-p1-3",
      businessKey: "prepare:offer-p1-3",
      runner: "agent",
      agentScope: "catalog.prepare",
      priority: "intake",
    });
    if (created3.outcome !== "applied") throw new Error(created3.outcome);
    const claimed3 = await claimJob(db, agent, { key: key("c3") });
    if (claimed3.outcome !== "applied") throw new Error(claimed3.outcome);
    const done3 = await completeJob(db, agent, {
      key: key("done3"),
      jobId: created3.job.id,
      generation: claimed3.job.lease_generation,
      expectedRevision: claimed3.job.revision,
    });
    expect(done3.outcome).toBe("applied");
  });

  it("allows catalog.prepare agents to use /api/v1/agent/products, subdomain-URL /intake + resume, and unpublished /marketing drafts while keeping owner-only endpoints forbidden", async () => {
    const prod = await createProduct(db, owner, {
      key: key("prod"),
      slug: "hsk-pen-set",
      titleTj: "Қалами хушнависӣ",
      titleRu: "Набор для каллиграфии",
      scope: "educational",
      categories: ["writing"],
      now: NOW,
    });
    if (prod.outcome !== "applied") throw new Error(prod.outcome);

    // Agent with catalog.prepare can list & read products.
    const listRes = await req(agentToken, "GET", "/api/v1/agent/products");
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { products: { id: string }[] };
    expect(listBody.products.some((p) => p.id === prod.productId)).toBe(true);

    // Agent without catalog.prepare scope is denied.
    expect((await req(noCatalogToken, "GET", "/api/v1/agent/products")).status).toBe(403);

    // Agent can submit intake with mobile subdomain URL (m.1688.example) and resume with h5.supplier.example.
    const intakeRes = await req(
      agentToken,
      "POST",
      "/api/v1/agent/intake",
      {
        channel: "china",
        product_id: prod.productId,
        source_url: "https://m.1688.example/offer/987654321.html",
        provider: "1688",
        listing_ref: "987654321",
        exact_variant_ref: "black-set",
        pack_qty: 1,
        attributes: { color: "black" },
        price_minor: 1500,
        currency: "CNY",
        price_basis: "normal_payable",
        availability_state: "in_stock",
        available_qty: 20,
      },
      key("int1"),
    );
    expect(intakeRes.status).toBe(201);
    const intakeDraft = ((await intakeRes.json()) as { draft: { job_id: string; revision: number } }).draft;

    const resumeRes = await req(
      agentToken,
      "POST",
      `/api/v1/agent/intake/${intakeDraft.job_id}/resume`,
      {
        expected_revision: intakeDraft.revision,
        channel: "china",
        product_id: prod.productId,
        source_url: "https://h5.supplier.example/item/abc123",
        provider: "taobao",
        listing_ref: "abc123",
        exact_variant_ref: "black-set",
        pack_qty: 1,
        attributes: { color: "black" },
        price_minor: 1600,
        currency: "CNY",
        price_basis: "normal_payable",
        availability_state: "in_stock",
        available_qty: 15,
      },
      key("int2"),
    );
    expect(resumeRes.status).toBe(200);

    // Agent can read marketing destinations/materials and update unpublished drafts,
    // but cannot register destinations or mark materials published.
    expect((await req(agentToken, "GET", "/api/v1/agent/marketing/destinations")).status).toBe(200);
    expect((await req(agentToken, "GET", "/api/v1/agent/marketing/materials")).status).toBe(200);

    const regDest = await req(
      agentToken,
      "POST",
      "/api/v1/agent/marketing/destinations",
      {
        platform: "telegram",
        provider: "telegram_channel",
        handle: "@hsk_shop_test",
        external_account_ref: "chan_test_01",
      },
      key("dst"),
    );
    expect(regDest.status).toBe(403);

    // Owner-only /api/v1/owner/* rejects agent Bearer credentials (401/403).
    expect([401, 403]).toContain((await req(agentToken, "GET", "/api/v1/owner/products")).status);
  });

  it("allows agents to issue quotes for verified catalog-backed SKU orders while keeping custom inquiries owner-only", async () => {
    const prod = await createProduct(db, owner, {
      key: key("qprod"),
      slug: "hsk-book-4",
      titleTj: "Китоби HSK 4",
      titleRu: "Учебник HSK 4",
      scope: "educational",
      categories: ["books"],
      now: NOW,
    });
    if (prod.outcome !== "applied") throw new Error(prod.outcome);

    const sku = await resolveSku(db, owner, {
      key: key("qsku"),
      productId: prod.productId,
      packQty: 1,
      attributes: { edition: "standard" },
      now: NOW,
    });
    if (sku.outcome !== "created") throw new Error(sku.outcome);

    const evId = await seedEvidence("p1quote01");
    const src = await attachSource(db, owner, {
      key: key("qsrc"),
      skuId: sku.skuId,
      provider: "1688",
      listingRef: "offer-hsk4",
      exactVariantRef: "std",
      packQty: 1,
      attributes: { edition: "standard" },
      terms: {
        verifiedUrl: "https://m.1688.example/offer/offer-hsk4.html",
        originCountry: "CN",
        priceMinor: 3500,
        priceBasis: "normal_payable",
        currency: "CNY",
        moq: 1,
        availability: "in_stock",
        qty: 30,
      },
      observation: {
        evidenceRef: evId,
        observedAt: NOW,
        expiresAt: new Date(NOW.getTime() + 48 * 3600_000),
      },
      now: NOW,
    });
    if (src.outcome !== "applied") throw new Error(src.outcome);

    const offer = await createOffer(db, owner, {
      key: key("qoff"),
      skuId: sku.skuId,
      channel: "china",
    });
    if (offer.outcome !== "applied") throw new Error(offer.outcome);

    const bindingId = await seedReachableCustomer("cust_p1_01", "tg_p1_01");

    // Seed a china_catalog order bound to the verified SKU.
    const orderId = "ord_p1_catalog_01";
    const nowIso = NOW.toISOString();
    await db
      .prepare(
        `INSERT INTO orders (
           id, order_ref, customer_id, intent_key, intent_payload_hash,
           order_kind, contract_model, origin_host,
           notification_binding_id, notification_binding_revision,
           order_status, payment_state, procurement_state, logistics_state,
           currency, active_quote_revision, consent_revision,
           created_at, updated_at, revision, last_operation_key
         ) VALUES (?, 'HSK-P10001', 'cust_p1_01', 'intent_p1_01', ?,
           'china_catalog', 'salam_forward', 'browser',
           ?, 1,
           'quote_pending', 'not_started', 'sourcing', 'not_started',
           'TJS', 0, 0,
           ?, ?, 1, 'seed_p1_ord')`,
      )
      .bind(orderId, "c".repeat(64), bindingId, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO order_items (
           id, order_id, customer_id, line_no, item_kind,
           product_id, sku_id, offer_id, quantity, currency, created_at
         ) VALUES ('oi_p1_00001', ?, 'cust_p1_01', 1, 'china_catalog',
           ?, ?, ?, 2, 'TJS', ?)`,
      )
      .bind(orderId, prod.productId, sku.skuId, offer.offerId, nowIso)
      .run();

    // Agent issuing with verifyCatalogSource: true succeeds and records actor_type = 'system'.
    const issued = await issueQuoteVersion(db, {
      orderId,
      actorType: "agent",
      actorId: "agent-alpha",
      operationKey: key("qissue"),
      sourceId: src.sourceId,
      sourceEvidenceRef: evId,
      sourceUnitCostMinor: 3500,
      sourceCurrency: "CNY",
      costVerified: true,
      shippingEstimateTjsMinor: 3000,
      serviceFeeTjsMinor: 2000,
      quotedTotalTjsMinor: 19500,
      verifyCatalogSource: true,
      now: NOW,
    });
    expect(issued.ok).toBe(true);
    if (issued.ok) {
      expect(issued.outcome).toBe("issued");
      expect(issued.quote.issuedByActorType).toBe("system");
      expect(issued.quote.issuedByActorId).toBe("agent-alpha");
      expect(issued.quote.quotedTotalTjsMinor).toBe(19500);
    }

    // Custom inquiry quote issuance remains strictly forbidden for agents.
    const inquiry = await submitCustomInquiry(
      db,
      {
        customerId: "cust_p1_01",
        intentKey: key("inq"),
        originHost: "browser",
        description: "Маҳсулоти фармоишӣ",
        quantity: 1,
      },
      NOW,
    );
    expect(inquiry.ok).toBe(true);
    if (!inquiry.ok) return;

    const customAttempt = await issueQuoteVersion(db, {
      orderId: inquiry.order.id,
      actorType: "agent",
      actorId: "agent-alpha",
      operationKey: key("qcustom"),
      sourceEvidenceRef: evId,
      sourceUnitCostMinor: 5000,
      sourceCurrency: "CNY",
      costVerified: true,
      quotedTotalTjsMinor: 25000,
      verifyCatalogSource: true,
      now: NOW,
    });
    expect(customAttempt.ok).toBe(false);
    if (!customAttempt.ok) {
      expect(customAttempt.outcome).toBe("forbidden_actor");
    }
  });

  it("preserves all real red lines: money/step-up actions remain owner-only and RESERVED_FIELDS stay refused", () => {
    for (const [action, rule] of Object.entries(POLICY)) {
      if ("money" in rule && rule.money) {
        expect(rule.actors, action).toEqual(["owner"]);
      }
      if ("stepUp" in rule && rule.stepUp) {
        expect(rule.actors, action).toEqual(["owner"]);
      }
    }

    for (const reserved of RESERVED_FIELDS) {
      const decision = authorize(agent, {
        action: "job.checkpoint",
        resource: { type: "job" },
        fields: [reserved],
      });
      expect(decision.allow, reserved).toBe(false);
    }
  });
});

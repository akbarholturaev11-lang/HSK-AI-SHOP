// Full end-to-end verification of the HSK AI Admin Panel (https://hskai.app)
// <-> HSK AI SHOP owner bridge scenario across catalog, source monitoring,
// checkout terms, exchange rates, finance/LakLak/CSV, kits, marketing,
// analytics funnel, P7 rewards, binary CORS downloads, and Shop-only isolation.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { adminProductDetailSchema, evidenceRecordSchema, evidenceTicketSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { BRIDGE } from "../src/auth/bridge";
import { resolveCredential } from "../src/auth/credentials";
import { payloadHash } from "../src/auth/operator";
import { panelApprovalBody } from "../src/auth/owner-guard";
import { attachSource } from "../src/catalog/sources";
import { createStepUpBody } from "../src/db";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";

const OWNER = "akbarshoh";
const SUBJECT = "admin:1001";
const PARENT = "https://hskai.app";

const encText = (s: string) => new TextEncoder().encode(s);
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const encJson = (v: unknown) => b64(encText(JSON.stringify(v)));

// Minimal valid PDF and PNG bytes accepted by evidence/sniff.ts.
const PDF_BYTES = encText("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n");
function minimalPng(seed: number): Uint8Array {
  const bytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
    0x00, 0x00, 0x00, 0x04, 0x49, 0x44, 0x41, 0x54,
    0x08, 0xd7, seed & 0xff, (seed >> 8) & 0xff, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
  ]);
  return bytes;
}

let mf: Miniflare;
let db: D1Database;
let media: R2Bucket;
let keys: CryptoKeyPair;
let publicKeyB64: string;
let token: string;
let env: Record<string, unknown>;
let seq = 0;

const nextKey = () => `bridge-e2e-op-${String(++seq).padStart(8, "0")}`;

async function signAssertion(claims: Record<string, unknown>): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  const input = `${encJson({ alg: "EdDSA", typ: "JWT" })}.${encJson({
    iss: BRIDGE.issuer,
    aud: BRIDGE.audience,
    scope: BRIDGE.scope,
    sub: SUBJECT,
    iat,
    exp: iat + 60,
    jti: crypto.randomUUID(),
    ...claims,
  })}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, encText(input)));
  return `${input}.${b64(sig)}`;
}

async function bridgeCall(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
  customEnv: Record<string, unknown> = env,
) {
  return app.request(
    `/api/v1/owner${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: PARENT,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...extraHeaders,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
    customEnv,
  );
}

async function bridgeStepUpReceipt(action: string, target: string, body: unknown, customEnv = env): Promise<string> {
  const assertion = await signAssertion({
    scope: BRIDGE.stepUpScope,
    action,
    payload_hash: await payloadHash(action, target, body),
  });
  const res = await bridgeCall("POST", "/step-up/bridge", { assertion }, {}, customEnv);
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { receipt_id: string }).receipt_id;
}

async function uploadEvidenceViaBridge(
  kind: "supplier_document" | "delivery_proof" | "listing_capture" | "payment_receipt",
  bytes: Uint8Array,
  contentType: string,
): Promise<string> {
  const res = await app.request(
    `/api/v1/owner/evidence?kind=${kind}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: PARENT,
        "Content-Type": contentType,
        "Idempotency-Key": nextKey(),
      },
      body: bytes,
    },
    env,
  );
  expect(res.status, await res.clone().text()).toBe(201);
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
  return evidenceRecordSchema.parse(await res.json()).id;
}

beforeEach(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  await seedOperators(db, [OWNER]);
  await db.prepare("UPDATE operators SET parent_subject = ? WHERE id = ?").bind(SUBJECT, OWNER).run();

  keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  publicKeyB64 = b64(new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer));
  env = testEnvBindings({
    SHOP_DB: db,
    SHOP_MEDIA: media,
    PARENT_ADMIN_ORIGIN: PARENT,
    PARENT_BRIDGE_PUBLIC_KEY: publicKeyB64,
    RELEASE_FLAGS: JSON.stringify({ "p7.rewards": true }),
    SHOP_BANK_RATES: "off",
  });

  // 1. Exchange signed HSK AI assertion via /api/v1/owner-bridge.
  const exchanged = await app.request(
    "/api/v1/owner-bridge",
    {
      method: "POST",
      headers: { Origin: PARENT, "Content-Type": "application/json" },
      body: JSON.stringify({ assertion: await signAssertion({}) }),
    },
    env,
  );
  expect(exchanged.status).toBe(200);
  expect(exchanged.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
  token = ((await exchanged.json()) as { token: string }).token;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("HSK AI Admin Panel <-> HSK AI SHOP full bridge scenario", () => {
  it("runs catalog, source monitor cadence, binary evidence/QR CORS, kits, and replenishment via bridge", async () => {
    // Overview & CORS
    const ov = await bridgeCall("GET", "/overview");
    expect(ov.status).toBe(200);
    expect(ov.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
    expect(ov.headers.get("Access-Control-Expose-Headers")).toContain("Content-Disposition");

    // Create two products (component + kit) and variants
    const pComp = await bridgeCall(
      "POST",
      "/products",
      { slug: "qalam-hsk1", title_tj: "Қалам HSK1", title_ru: "Ручка HSK1", categories: ["writing"] },
      { "Idempotency-Key": nextKey() },
    );
    expect(pComp.status).toBe(201);
    const compProductId = ((await pComp.json()) as { product_id: string }).product_id;

    const pKit = await bridgeCall(
      "POST",
      "/products",
      { slug: "majmua-hsk1", title_tj: "Маҷмуа HSK1", title_ru: "Набор HSK1", categories: ["sets"] },
      { "Idempotency-Key": nextKey() },
    );
    expect(pKit.status).toBe(201);
    const kitProductId = ((await pKit.json()) as { product_id: string }).product_id;

    const compSkuRes = await bridgeCall(
      "POST",
      `/products/${compProductId}/variants`,
      { attributes: { color: "blue" }, pack_qty: 1 },
      { "Idempotency-Key": nextKey() },
    );
    const compSkuId = ((await compSkuRes.json()) as { sku_id: string }).sku_id;
    const kitSkuRes = await bridgeCall(
      "POST",
      `/products/${kitProductId}/variants`,
      { attributes: { edition: "starter" }, pack_qty: 1 },
      { "Idempotency-Key": nextKey() },
    );
    const kitSkuId = ((await kitSkuRes.json()) as { sku_id: string }).sku_id;

    // Upload real PNG & PDF evidence through bridge, redeem ticket & check CORS on binary stream
    const evTitle = await uploadEvidenceViaBridge("supplier_document", PDF_BYTES, "application/pdf");
    const evCustody = await uploadEvidenceViaBridge("delivery_proof", minimalPng(11), "image/png");
    const ticketRes = await bridgeCall("POST", `/evidence/${evCustody}/ticket`, {});
    expect(ticketRes.status).toBe(201);
    const ticket = evidenceTicketSchema.parse(await ticketRes.json());
    const binRes = await bridgeCall("GET", `/evidence/content/${ticket.token}`);
    expect(binRes.status).toBe(200);
    expect(binRes.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
    expect(binRes.headers.get("Content-Disposition")).toContain(evCustody);

    // Attach supplier source using the resolved real bridge principal, configure 12h monitoring via bridge, verify monitor_interval_hours is returned
    const bridgePrincipal = await resolveCredential(db, token);
    if (bridgePrincipal === null) throw new Error("bridge principal missing");
    const src = await attachSource(db, bridgePrincipal, {
      key: nextKey(),
      skuId: compSkuId,
      provider: "taobao",
      listingRef: "90012345",
      exactVariantRef: "blue-1",
      attributes: { color: "blue" },
      packQty: 1,
      terms: { verifiedUrl: "https://item.taobao.com/item.htm?id=90012345", originCountry: "CN", priceMinor: 1200, currency: "CNY", availability: "in_stock" },
      observation: { evidenceRef: evTitle, observedAt: new Date(Date.now() - 60_000) },
    });
    expect(src.outcome).toBe("applied");
    if (src.outcome !== "applied") throw new Error("source attach failed");

    const monitorRes = await bridgeCall(
      "POST",
      `/sources/${src.sourceId}/monitor`,
      { expected_revision: 1, monitor_interval_hours: 12 },
      { "Idempotency-Key": nextKey() },
    );
    expect(monitorRes.status, await monitorRes.clone().text()).toBe(200);

    const detailRes = await bridgeCall("GET", `/products/${compProductId}`);
    expect(detailRes.status).toBe(200);
    const detail = adminProductDetailSchema.parse(((await detailRes.json()) as { product: unknown }).product);
    expect(detail.skus[0]?.sources[0]?.monitor_interval_hours).toBe(12);

    // Schedule due checks via bridge
    const schedRes = await bridgeCall("POST", "/sources/schedule-checks", { sku_id: compSkuId }, { "Idempotency-Key": nextKey() });
    expect(schedRes.status).toBe(200);

    // Stock intake + kit composition + physical packing + replenishment via bridge
    const intakeRes = await bridgeCall(
      "POST",
      `/skus/${compSkuId}/stock-ledger/intake`,
      {
        title_evidence: evTitle,
        custody_evidence: evCustody,
        quantity: 6,
        unit_cost_minor: 1500,
        currency: "TJS",
        intake_at: new Date(Date.now() - 120_000).toISOString(),
        confirmed_shop_title_and_actual_sellable_custody: true,
      },
      { "Idempotency-Key": nextKey() },
    );
    expect(intakeRes.status, await intakeRes.clone().text()).toBe(200);

    const bundleRes = await bridgeCall(
      "POST",
      `/skus/${kitSkuId}/bundle`,
      { expected_revision: 1, components: [{ sku_id: compSkuId, quantity: 2 }] },
      { "Idempotency-Key": nextKey() },
    );
    expect(bundleRes.status, await bundleRes.clone().text()).toBe(200);

    const packRes = await bridgeCall(
      "POST",
      `/skus/${kitSkuId}/stock-ledger/pack`,
      {
        pack_key: "bridge-pack-01",
        kit_qty: 2,
        location: "dushanbe_warehouse",
        occurred_at: new Date(Date.now() - 60_000).toISOString(),
        currency: "TJS",
      },
      { "Idempotency-Key": nextKey() },
    );
    expect(packRes.status, await packRes.clone().text()).toBe(200);
    expect(await packRes.json()).toMatchObject({ kit_qty: 2, unit_cost_minor: 3000 });

    const repRes = await bridgeCall("GET", `/skus/${kitSkuId}/replenishment`);
    expect(repRes.status).toBe(200);

    // Create QR link with verified packaging rights & verify CORS on SVG print export
    const linkRes = await bridgeCall("POST", "/links", {
      slug: "qalam-qr-01",
      target_kind: "product",
      product_id: compProductId,
      destination: "/p/qalam-hsk1",
      packaging_rights_verified: true,
      rights_evidence_ref: evTitle,
    });
    expect(linkRes.status).toBe(201);
    const linkId = ((await linkRes.json()) as { link: { id: string } }).link.id;
    const printRes = await bridgeCall("GET", `/links/${linkId}/product-print?product=${compProductId}&side=front`);
    expect(printRes.status, await printRes.clone().text()).toBe(200);
    expect(printRes.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
    expect(printRes.headers.get("Content-Disposition")).toContain("qr-qalam-qr-01-front.svg");
    const svgRes = await bridgeCall("GET", `/links/${linkId}/export?format=svg`);
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
  });

  it("runs checkout terms, FX rates, finance settings, LakLak facts/commission, CSV export CORS, P7 rewards, and blocks Shop-only agent routes", async () => {
    const evReview = await uploadEvidenceViaBridge("supplier_document", PDF_BYTES, "application/pdf");
    const evSeller = await uploadEvidenceViaBridge("supplier_document", minimalPng(22), "image/png");
    const evRate = await uploadEvidenceViaBridge("supplier_document", minimalPng(33), "image/png");

    // 1. Checkout terms record & end with bridge step-up
    const termsBody = {
      expected_version: 0,
      seller_legal_name: "HSK AI Shop LLC",
      terms_tj: "Шартҳои санҷишӣ",
      terms_ru: "Тестовые условия",
      review_evidence_ref: evReview,
      seller_evidence_ref: evSeller,
      payment_collection_approved: true,
      entrusted_freight_approved: false,
      valid_until: "2027-12-31T23:59:00.000Z",
      reviewed_by_scholar_and_lawyer: true as const,
    };
    const termsReceipt = await bridgeStepUpReceipt("checkout_terms.record", "shop-checkout-terms", termsBody);
    const savedTerms = await bridgeCall("POST", "/checkout-terms", termsBody, {
      "Idempotency-Key": nextKey(),
      "X-Step-Up-Receipt": termsReceipt,
    });
    expect(savedTerms.status, await savedTerms.clone().text()).toBe(200);
    const readTerms = await bridgeCall("GET", "/checkout-terms");
    expect(await readTerms.json()).toMatchObject({ terms: { version: 1, state: "active" } });

    const endBody = { expected_version: 1 };
    const endReceipt = await bridgeStepUpReceipt("checkout_terms.end", "shop-checkout-terms", endBody);
    const endedTerms = await bridgeCall("POST", "/checkout-terms/end", endBody, {
      "Idempotency-Key": nextKey(),
      "X-Step-Up-Receipt": endReceipt,
    });
    expect(endedTerms.status).toBe(200);

    // 2. Manual fallback FX rate via bridge
    const rateRes = await bridgeCall(
      "POST",
      "/finance/rates",
      {
        currency: "CNY",
        rate_micros: 1_510_000,
        evidence_ref: evRate,
        observed_at: new Date(Date.now() - 60_000).toISOString(),
      },
      { "Idempotency-Key": nextKey() },
    );
    expect(rateRes.status, await rateRes.clone().text()).toBe(200);
    const ratesList = await bridgeCall("GET", "/finance/rates");
    expect(await ratesList.json()).toMatchObject({ rates: [{ currency: "CNY", rate_micros: 1_510_000 }] });

    // 3. Finance settings with guarded_create step-up + LakLak facts & commission profile + CSV export CORS
    const finKey = nextKey();
    const finBody = {
      expected_version: 0,
      budget_tjs_minor: 600_00,
      protected_reserve_tjs_minor: 150_00,
      min_margin_bps: 2000,
      target_margin_bps: 3000,
    };
    const finReceipt = await bridgeStepUpReceipt("finance.settings_update", "shop-finance-settings", createStepUpBody(finKey, finBody));
    const finRes = await bridgeCall("POST", "/finance/settings", finBody, {
      "Idempotency-Key": finKey,
      "X-Step-Up-Receipt": finReceipt,
    });
    expect(finRes.status, await finRes.clone().text()).toBe(200);

    const factRes = await bridgeCall(
      "POST",
      "/marketplace/laklak/facts",
      {
        fact_kind: "sale",
        external_key: "ll-bridge-sale-1",
        qty: 1,
        gross_amount_minor: 95_00,
        fee_amount_minor: 0,
        net_amount_minor: 95_00,
        currency: "TJS",
        event_at: new Date(Date.now() - 300_000).toISOString(),
        evidence_ref: evRate,
      },
      { "Idempotency-Key": nextKey() },
    );
    expect(factRes.status).toBe(201);

    const commKey = nextKey();
    const commBody = {
      profile_code: "LL-2027-H2",
      category_key: "books",
      rate_bps: 500,
      basis: "gross_sale" as const,
      effective_from: "2027-07-01T00:00:00.000Z",
      evidence_ref: evReview,
    };
    const commReceipt = await bridgeStepUpReceipt(
      "laklak.commission_profile",
      "laklak-commission-profile",
      panelApprovalBody(commKey, commBody),
    );
    const commRes = await bridgeCall("POST", "/marketplace/laklak/commission-profiles", commBody, {
      "Idempotency-Key": commKey,
      "X-Step-Up-Receipt": commReceipt,
    });
    expect(commRes.status, await commRes.clone().text()).toBe(201);

    const sumRes = await bridgeCall("GET", "/finance/shop-summary?period=week&channel=all&currency=TJS");
    expect(sumRes.status).toBe(200);
    const workGet = await bridgeCall("GET", "/finance/owner-work-time");
    expect(workGet.status).toBe(200);
    const workJson = (await workGet.json()) as { week_monday: string; version: number };
    const workPost = await bridgeCall(
      "POST",
      "/finance/owner-work-time",
      { week_monday: workJson.week_monday, expected_version: workJson.version, worked_minutes: 120, hourly_value_tjs_minor: 5000 },
      { "Idempotency-Key": nextKey() },
    );
    expect(workPost.status, await workPost.clone().text()).toBe(200);
    const sumWithTime = await bridgeCall("GET", "/finance/shop-summary?period=week&channel=all&currency=TJS");
    expect(sumWithTime.status).toBe(200);
    expect(await sumWithTime.json()).toMatchObject({ report: { ownerTimeCostMinor: 10000 } });
    const csvRes = await bridgeCall("GET", "/finance/export?period=week&channel=all&currency=TJS");
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Access-Control-Allow-Origin")).toBe(PARENT);
    expect(csvRes.headers.get("Content-Disposition")).toContain("shop-finance-week-all.csv");

    // 4. Analytics funnel-sources returns productViews & boundOrders
    const end = new Date(Date.now() - 60_000).toISOString();
    const start = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const funnelRes = await bridgeCall("GET", `/analytics/funnel-sources?from=${encodeURIComponent(start)}&until=${encodeURIComponent(end)}`);
    expect(funnelRes.status).toBe(200);
    expect(await funnelRes.json()).toMatchObject({ counts: { productViews: 0, boundOrders: 0 } });

    // 5. P7 Reward campaign create + activate with bridge step-up + mint rawCode
    const campRes = await bridgeCall(
      "POST",
      "/rewards/campaigns",
      {
        campaign_kind: "per_unit_pro_qr",
        title_tj: "Рамзи PRO",
        title_ru: "Код PRO",
        benefit_summary_tj: "30 рӯз PRO барои харидор",
        benefit_summary_ru: "30 дней PRO для покупателя",
        benefit_type: "pro_days",
        benefit_value: 30,
        eligibility_rule: "new_or_free",
        max_grants: 100,
        budget_tjs_minor: 500_00,
        unit_cost_tjs_minor: 5_00,
        valid_from: "2026-12-01T00:00:00.000Z",
        valid_until: "2027-12-31T23:59:59.000Z",
        evidence_ref: evReview,
      },
      { "Idempotency-Key": nextKey() },
    );
    expect(campRes.status, await campRes.clone().text()).toBe(201);
    const campId = ((await campRes.json()) as { campaign: { id: string } }).campaign.id;

    const actKey = nextKey();
    const actBody = { expected_revision: 1, state: "ACTIVE" as const, owner_approval_ref: `panel_passkey:${campId}` };
    const actReceipt = await bridgeStepUpReceipt("rewards.campaign_activate", campId, panelApprovalBody(actKey, actBody));
    const actRes = await bridgeCall("POST", `/rewards/campaigns/${campId}/state`, actBody, {
      "Idempotency-Key": actKey,
      "X-Step-Up-Receipt": actReceipt,
    });
    expect(actRes.status, await actRes.clone().text()).toBe(200);
    const listCampRes = await bridgeCall("GET", "/rewards/campaigns");
    expect(listCampRes.status).toBe(200);
    expect(await listCampRes.json()).toMatchObject({ campaigns: [{ id: campId, granted_count: 0, state: "ACTIVE" }] });
    const mintRes = await bridgeCall("POST", `/rewards/campaigns/${campId}/unit-codes`, { count: 2 }, { "Idempotency-Key": nextKey() });
    expect(mintRes.status, await mintRes.clone().text()).toBe(201);
    const minted = (await mintRes.json()) as { codes: Array<{ id: string; rawCode: string }> };
    expect(minted.codes).toHaveLength(2);
    expect(minted.codes[0]?.rawCode).toMatch(/^HSKP-/);

    // 5b. Feedback PATCH + reviewed daily report for yesterday (completed day)
    const fbRes = await bridgeCall("PATCH", "/feedback/config", { enabled: true }, { "Idempotency-Key": nextKey() });
    expect(fbRes.status, await fbRes.clone().text()).toBe(200);
    expect(await fbRes.json()).toMatchObject({ config: { enabled: true } });
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const repRes = await bridgeCall("POST", "/reports/generate-reviewed", { grain: "daily", date: yesterday }, { "Idempotency-Key": nextKey() });
    expect(repRes.status, await repRes.clone().text()).toBe(200);
    expect(await repRes.json()).toMatchObject({ report: { period_key: yesterday, sales: { verifiedSalesCount: 0 } } });

    // 6. Shop-only agent connection routes stay strictly forbidden over the bridge
    expect((await bridgeCall("GET", "/agent-access/catalog")).status).toBe(403);
    expect((await bridgeCall("GET", "/mcp-oauth/grants")).status).toBe(403);
  });
});

// Step 13.3. Manual LakLak marketplace facts, stable external key idempotency,
// receivable settlement without second sale, unknown fee handling, and actual 0 vs unknown stock tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { ownerLakLakSnapshotSchema } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import {
  createLakLakCommissionProfile,
  getLakLakReconciliationSummary,
  ingestLakLakFact,
} from "../src/laklak";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let ownerToken: string;

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);

  const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  ownerToken = ownerCred.token;
  const o = await resolveCredential(db, ownerToken);
  if (!o) throw new Error("failed to resolve owner credential");
  owner = o;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("Step 13.3 — Manual LakLak evidence ingestion & reconciliation", () => {
  it("imports duplicate sale once, settles receivable without a second sale, and preserves channel & event time", async () => {
    const sale1 = await ingestLakLakFact(db, owner, {
      key: "k_ll_s1_0000000000000001",
      factKind: "sale",
      externalKey: "ll-order-2026-001",
      channel: "laklak_market",
      sku: "HSK1-BOOK",
      qty: 2,
      grossAmountMinor: 10000,
      feeAmountMinor: 1000,
      eventAt: "2026-12-10T09:15:00.000Z",
      evidenceRef: "stmt-2026-12-10",
    });
    expect(sale1.outcome).toBe("applied");
    if (sale1.outcome !== "applied") return;
    expect(sale1.shopCheckoutTriggered).toBe(false);
    expect(sale1.externalMarketplaceMutated).toBe(false);
    expect(sale1.fact.channel).toBe("laklak_market");
    expect(sale1.fact.event_at).toBe("2026-12-10T09:15:00.000Z");

    // Duplicate sale under same externalKey imports ONCE
    const dupSale = await ingestLakLakFact(db, owner, {
      key: "k_ll_s1d_000000000000002",
      factKind: "sale",
      externalKey: "ll-order-2026-001",
      channel: "laklak_market",
      sku: "HSK1-BOOK",
      qty: 2,
      grossAmountMinor: 10000,
      feeAmountMinor: 1000,
      eventAt: "2026-12-10T09:15:00.000Z",
      evidenceRef: "stmt-2026-12-10-dup",
    });
    expect(dupSale.outcome).toBe("duplicate_external_key");

    // Settlement payout settles receivable WITHOUT creating a second sale
    const payout = await ingestLakLakFact(db, owner, {
      key: "k_ll_pay_000000000000003",
      factKind: "settlement",
      externalKey: "ll-payout-2026-01",
      netAmountMinor: 9000,
      eventAt: "2026-12-15T14:00:00.000Z",
      evidenceRef: "bank-in-9000",
    });
    expect(payout.outcome).toBe("applied");

    const summary = await getLakLakReconciliationSummary(db);
    expect(summary.saleCount).toBe(1);
    expect(summary.settlementCount).toBe(1);
    expect(summary.totalGrossSalesMinor).toBe(10000);
    expect(summary.totalKnownFeesMinor).toBe(1000);
    expect(summary.totalSettlementsMinor).toBe(9000);
    expect(summary.receivableOutstandingMinor).toBe(0);
    expect(summary.profitStatus).toBe("reconciled");
  });

  it("leaves profit pending when fee is unknown and distinguishes verified 0 stock from unknown stock", async () => {
    const before = await getLakLakReconciliationSummary(db, "HSK2-BOOK");
    expect(before.latestStockProjection.isUnknown).toBe(true);
    expect(before.latestStockProjection.qty).toBeNull();

    // Sale with unknown fee (feeAmountMinor omitted / null)
    await ingestLakLakFact(db, owner, {
      key: "k_ll_uf_0000000000000001",
      factKind: "sale",
      externalKey: "ll-order-unknown-fee",
      sku: "HSK2-BOOK",
      qty: 1,
      grossAmountMinor: 5000,
      feeAmountMinor: null,
      eventAt: "2026-12-12T11:00:00.000Z",
      evidenceRef: "stmt-partial-1",
    });

    // Verified stock snapshot of actual 0
    await ingestLakLakFact(db, owner, {
      key: "k_ll_z0_0000000000000002",
      factKind: "stock",
      externalKey: "ll-stock-2026-12-12",
      sku: "HSK2-BOOK",
      qty: 0,
      eventAt: "2026-12-12T12:00:00.000Z",
      evidenceRef: "seller-app-snap-0",
    });

    const summary = await getLakLakReconciliationSummary(db, "HSK2-BOOK");
    expect(summary.hasUnknownFee).toBe(true);
    expect(summary.profitStatus).toBe("pending_unknown_fee");
    expect(summary.receivableOutstandingMinor).toBeNull();
    expect(summary.latestStockProjection.isUnknown).toBe(false);
    expect(summary.latestStockProjection.qty).toBe(0);

    // Effective-dated commission profile preserves history
    const cp = await createLakLakCommissionProfile(db, owner, {
      key: "k_ll_cp_0000000000000003",
      profileCode: "books-2026-promo",
      categoryKey: "books",
      rateBps: 0,
      basis: "gross_sale",
      effectiveFrom: "2026-07-01T00:00:00.000Z",
      effectiveTo: "2026-12-31T23:59:59.000Z",
      evidenceRef: "seller-promo-notice-2026",
    });
    expect(cp.outcome).toBe("applied");
  });
});


it("exposes only authenticated, verified LakLak D1 evidence, not fake zero stock or raw references", async () => {
  const path = "/api/v1/owner/marketplace/laklak/summary";
  const env = testEnvBindings({ SHOP_DB: db });
  const get = async (token?: string) => app.request(path, {
    headers: token ? { Cookie: `${OWNER_COOKIE}=${token}` } : {},
  }, env);
  expect((await get()).status).toBe(401);
  const other = await issueCredential(db, { kind: "agent", ref: "laklak-agent-fixture", ttlSeconds: 3600, scopes: ["catalog.prepare"] });
  expect((await get(other.token)).status).toBe(403);
  const empty = await get(ownerToken);
  expect(empty.status).toBe(200);
  expect(empty.headers.get("Cache-Control")).toBe("no-store");
  expect(ownerLakLakSnapshotSchema.parse(await empty.json())).toMatchObject({
    sale_count: 0, gross_sales_minor: null, receivable_minor: null, latest_stock: null,
  });
  const prior = new Date("2026-12-12T10:00:00.000Z").toISOString();
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const add = async (data: Parameters<typeof ingestLakLakFact>[2]) => {
    const result = await ingestLakLakFact(db, owner, data);
    expect(result.outcome).toBe("applied");
  };
  await add({ key: "owner_fact_sale_000000", factKind: "sale", externalKey: "ll000", evidenceRef: "must-not-render", sku: "HSK3", grossAmountMinor: 6500, feeAmountMinor: null, eventAt: prior });
  await add({ key: "owner_fact_stock_00000", factKind: "stock", externalKey: "ll001", evidenceRef: "must-not-render", sku: "HSK3", qty: 0, eventAt: prior });
  await add({ key: "owner_fact_future_0000", factKind: "stock", externalKey: "ll002", evidenceRef: "must-not-render", sku: "FUTURE", qty: 99, eventAt: future });
  const response = await get(ownerToken);
  const raw = await response.text();
  expect(raw).not.toContain("must-not-render");
  expect(raw).not.toMatch(/cac|ltv|cohort|contribution|owner.work.time/i);
  expect(ownerLakLakSnapshotSchema.parse(JSON.parse(raw))).toMatchObject({
    sale_count: 1, gross_sales_minor: 6500, has_unknown_fee: true,
    receivable_minor: null, latest_stock: { sku: "HSK3", quantity: 0, observed_at: prior },
  });
  expect((await app.request(path, { method: "POST", headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}`, Origin: "http://localhost:5173" } }, env)).status).toBe(404);
});

it("limits owner finance period to recorded TJS evidence without presenting in-period payouts as a balance", async () => {
  const now = new Date();
  const latest = new Date(now.getTime() - 1000).toISOString();
  const outside = new Date(now.getTime() - 9 * 86_400_000).toISOString();
  for (const [key, eventAt, grossAmountMinor] of [
    ["finance_period_recent", latest, 1500],
    ["finance_period_outside", outside, 9700],
  ] as const) {
    expect((await ingestLakLakFact(db, owner, {
      key, externalKey: key, factKind: "sale", sku: "FIN-BOUNDARY", grossAmountMinor, feeAmountMinor: 0,
      eventAt, evidenceRef: "synthetic-statement",
    })).outcome).toBe("applied");
  }
  const path = "/api/v1/owner/marketplace/laklak/summary";
  const env = testEnvBindings({ SHOP_DB: db });
  const read = (query = "", cookie = `${OWNER_COOKIE}=${ownerToken}`) => app.request(`${path}${query}`, { headers: { Cookie: cookie } }, env);
  expect((await read("?period=year")).status).toBe(400);
  expect((await read("?period=week", "")).status).toBe(401);
  expect(ownerLakLakSnapshotSchema.parse(await (await read("?period=week")).json())).toMatchObject({
    gross_sales_minor: 1500, sale_count: 1, known_fees_minor: 0, receivable_minor: null, latest_financial_fact_at: latest,
  });
  expect(ownerLakLakSnapshotSchema.parse(await (await read()).json())).toMatchObject({
    gross_sales_minor: 11200, sale_count: 2, known_fees_minor: 0, receivable_minor: 11200,
  });
});

it("S07.04a preserves historical commission evidence and never prices an unmapped fee", async () => {
  const now = Date.now();
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
  const env = testEnvBindings({ SHOP_DB: db });
  const path = "/api/v1/owner/marketplace/laklak/summary";
  const read = async (query = "") => {
    const response = await app.request(`${path}${query}`, { headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}` } }, env);
    expect(response.status).toBe(200);
    return ownerLakLakSnapshotSchema.parse(await response.json());
  };
  const firstInput = {
    key: "fixture_commission_first_182", profileCode: "fixture-book-category", categoryKey: "fixture-books",
    rateBps: 300, basis: "gross_sale", effectiveFrom: at(125), effectiveTo: at(49), evidenceRef: "fixture-original-profile",
  } as const;
  const first = await createLakLakCommissionProfile(db, owner, firstInput);
  if (first.outcome !== "applied") throw new Error(`first fixture profile: ${first.outcome}`);
  const historicalSale = {
    key: "fixture_commission_sale_182", externalKey: "fixture-historical-statement-sale", factKind: "sale", sku: "FIXTURE-BOOK",
    qty: 1, grossAmountMinor: 10000, feeAmountMinor: 700, eventAt: at(96), evidenceRef: "fixture-historical-statement",
  } as const;
  const recorded = await ingestLakLakFact(db, owner, historicalSale);
  if (recorded.outcome !== "applied") throw new Error(`historical fixture sale: ${recorded.outcome}`);
  expect(recorded).toMatchObject({ shopCheckoutTriggered: false, externalMarketplaceMutated: false });
  expect((await ingestLakLakFact(db, owner, {
    key: "fixture_commission_settlement_182", externalKey: "fixture-historical-settlement", factKind: "settlement",
    netAmountMinor: 9300, eventAt: at(72), evidenceRef: "fixture-historical-settlement-statement",
  })).outcome).toBe("applied");
  const readPostedSale = () => db.prepare("SELECT * FROM laklak_facts WHERE id = ?").bind(recorded.fact.id).first();
  const posted = await readPostedSale();
  const before = await read();
  const historicalPeriod = await read("?period=week");
  expect(before).toMatchObject({ sale_count: 1, settlement_count: 1, gross_sales_minor: 10000,
    known_fees_minor: 700, settlements_minor: 9300, receivable_minor: 0, has_unknown_fee: false, latest_stock: null });
  expect(historicalPeriod).toMatchObject({ sale_count: 1, known_fees_minor: 700, settlements_minor: 9300, receivable_minor: null });

  const nextInput = { ...firstInput, key: "fixture_commission_next_182", rateBps: 1100,
    effectiveFrom: at(48), effectiveTo: null, evidenceRef: "fixture-new-profile" };
  const agentToken = await issueCredential(db, { kind: "agent", ref: "fixture-commission-agent", ttlSeconds: 3600,
    scopes: ["catalog.prepare"] });
  const agent = await resolveCredential(db, agentToken.token);
  if (agent === null) throw new Error("missing synthetic agent");
  expect(await createLakLakCommissionProfile(db, agent, nextInput)).toEqual({ outcome: "forbidden" });
  const next = await createLakLakCommissionProfile(db, owner, nextInput);
  if (next.outcome !== "applied") throw new Error(`second fixture profile: ${next.outcome}`);
  expect(next.profile.id).not.toBe(first.profile.id);
  expect(await createLakLakCommissionProfile(db, owner, nextInput)).toEqual({ outcome: "replayed", profile: next.profile });
  const profiles = await db.prepare("SELECT * FROM laklak_commission_profiles ORDER BY effective_from").all();
  expect(profiles.results).toEqual([first.profile, next.profile]);
  expect(profiles.results).toMatchObject([
    { rate_bps: 300, effective_to: at(49), revision: 1 },
    { rate_bps: 1100, effective_from: at(48), effective_to: null, revision: 1 },
  ]);

  expect((await ingestLakLakFact(db, owner, {
    ...historicalSale, key: "fixture_commission_duplicate_182", feeAmountMinor: 1100, evidenceRef: "fixture-late-duplicate",
  })).outcome).toBe("duplicate_external_key");
  expect(await readPostedSale()).toEqual(posted);
  expect(posted).toMatchObject({ fee_amount_minor: 700, evidence_ref: "fixture-historical-statement", revision: 1 });
  expect(await read()).toEqual(before);
  expect(await read("?period=week")).toEqual(historicalPeriod);

  const unmappedSku = "FIXTURE-UNMAPPED";
  const unpriced = await ingestLakLakFact(db, owner, {
    key: "fixture_commission_unmapped_182", externalKey: "fixture-unmapped-statement-sale", factKind: "sale", sku: unmappedSku,
    qty: 1, grossAmountMinor: 5000, feeAmountMinor: null, eventAt: at(24), evidenceRef: "fixture-missing-statement-fee",
  });
  if (unpriced.outcome !== "applied") throw new Error(`unmapped fixture sale: ${unpriced.outcome}`);
  expect(unpriced).toMatchObject({ fact: { fee_amount_minor: null }, shopCheckoutTriggered: false, externalMarketplaceMutated: false });
  expect(await getLakLakReconciliationSummary(db, unmappedSku)).toMatchObject({ saleCount: 1, hasUnknownFee: true,
    profitStatus: "pending_unknown_fee", receivableOutstandingMinor: null, latestStockProjection: { qty: null, isUnknown: true } });
  expect(await read()).toMatchObject({ sale_count: 2, gross_sales_minor: 15000, known_fees_minor: 700,
    settlements_minor: 9300, receivable_minor: null, has_unknown_fee: true, latest_stock: null });
  expect(await db.prepare(`SELECT (SELECT COUNT(*) FROM orders) orders,
    (SELECT COUNT(*) FROM payment_instructions) instructions, (SELECT COUNT(*) FROM ledger_entries) shop_entries`).first())
    .toEqual({ orders: 0, instructions: 0, shop_entries: 0 });
});

it("exposes owner HTTP routes for manual LakLak fact ingestion and commission profiles", async () => {
  const env = testEnvBindings({ SHOP_DB: db });
  const headers = (idempotencyKey?: string) => ({
    Cookie: `${OWNER_COOKIE}=${ownerToken}`,
    Origin: "http://localhost:5173",
    "Content-Type": "application/json",
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
  });

  const saleRes = await app.request(
    "/api/v1/owner/marketplace/laklak/facts",
    {
      method: "POST",
      headers: headers("k_http_ll_sale_0000000001"),
      body: JSON.stringify({
        fact_kind: "sale",
        external_key: "ll-http-order-101",
        sku: "HSK1-BOOK",
        qty: 2,
        gross_amount_minor: 12000,
        fee_amount_minor: null,
        event_at: "2026-12-28T09:00:00.000Z",
        evidence_ref: "stmt-http-01",
      }),
    },
    env,
  );
  expect(saleRes.status, await saleRes.clone().text()).toBe(201);
  const saleBody = (await saleRes.json()) as {
    duplicate: boolean;
    shop_checkout_triggered: boolean;
    external_marketplace_mutated: boolean;
    fact: { id: string; fee_amount_minor: number | null };
  };
  expect(saleBody).toMatchObject({
    duplicate: false,
    shop_checkout_triggered: false,
    external_marketplace_mutated: false,
    fact: { fee_amount_minor: null },
  });

  // Duplicate external key returns the first fact once with duplicate: true
  const dupRes = await app.request(
    "/api/v1/owner/marketplace/laklak/facts",
    {
      method: "POST",
      headers: headers("k_http_ll_sale_0000000002"),
      body: JSON.stringify({
        fact_kind: "sale",
        external_key: "ll-http-order-101",
        sku: "HSK1-BOOK",
        qty: 2,
        gross_amount_minor: 12000,
        fee_amount_minor: 900,
        event_at: "2026-12-28T09:00:00.000Z",
        evidence_ref: "stmt-http-02",
      }),
    },
    env,
  );
  expect(dupRes.status).toBe(200);
  expect((await dupRes.json()) as { duplicate: boolean; fact: { id: string; fee_amount_minor: number | null } }).toMatchObject({
    duplicate: true,
    fact: { id: saleBody.fact.id, fee_amount_minor: null },
  });

  const listFacts = await app.request(
    "/api/v1/owner/marketplace/laklak/facts?kind=sale",
    { headers: headers() },
    env,
  );
  expect(listFacts.status).toBe(200);
  expect(((await listFacts.json()) as { facts: unknown[] }).facts).toHaveLength(1);

  const profileRes = await app.request(
    "/api/v1/owner/marketplace/laklak/commission-profiles",
    {
      method: "POST",
      headers: headers("k_http_ll_prof_0000000001"),
      body: JSON.stringify({
        profile_code: "LL-2027-ZERO",
        category_key: "books",
        rate_bps: 0,
        basis: "gross_sale",
        effective_from: "2027-01-01T00:00:00.000Z",
        evidence_ref: "laklak-seller-promo-2027",
      }),
    },
    env,
  );
  expect(profileRes.status, await profileRes.clone().text()).toBe(201);

  const listProfiles = await app.request(
    "/api/v1/owner/marketplace/laklak/commission-profiles",
    { headers: headers() },
    env,
  );
  expect(listProfiles.status).toBe(200);
  expect(((await listProfiles.json()) as { profiles: Array<{ profile_code: string; rate_bps: number }> }).profiles).toMatchObject([
    { profile_code: "LL-2027-ZERO", rate_bps: 0 },
  ]);
});

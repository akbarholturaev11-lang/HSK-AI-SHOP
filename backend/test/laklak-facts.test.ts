// Step 13.3. Manual LakLak marketplace facts, stable external key idempotency,
// receivable settlement without second sale, unknown fee handling, and actual 0 vs unknown stock tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  createLakLakCommissionProfile,
  getLakLakReconciliationSummary,
  ingestLakLakFact,
} from "../src/laklak";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);

  const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  const o = await resolveCredential(db, ownerCred.token);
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

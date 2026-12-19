// P2 audit verification: shared ID utilities, unified D1-to-A06.1 LakLak
// reconciliation bridge, and bridged Salam pricing -> versioned quote issuance.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  prefixedBase64UrlId,
  prefixedHexId,
  randomBase64Url,
  randomHex,
} from "../src/lib/ids";
import { computeLakLakReconciliationStatus, ingestLakLakFact } from "../src/laklak";
import { reconcileLakLakFromD1 } from "../src/admin/laklak";
import { issueQuoteFromSalamEvaluation } from "../src/quotes";
import { applyMigrations, localD1, seedOperators } from "./helpers";

const NOW = new Date("2026-12-19T10:00:00.000Z");

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let seq = 0;

const key = (tag: string) => `p2_${tag}_${String(++seq).padStart(10, "0")}`;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  seq = 0;

  const { token } = await issueCredential(db, {
    kind: "owner",
    ref: "akbarshoh",
    ttlSeconds: 3600,
    scopes: [],
  });
  const p = await resolveCredential(db, token);
  if (!p) throw new Error("failed to resolve owner");
  owner = p;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("P2 simplifications", () => {
  it("generates unique formatted IDs from shared lib/ids.ts", () => {
    expect(randomHex(8)).toMatch(/^[0-9a-f]{16}$/);
    expect(prefixedHexId("qtv", 12)).toMatch(/^qtv_[0-9a-f]{24}$/);
    expect(randomBase64Url(12)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(prefixedBase64UrlId("job", 16)).toMatch(/^job_[A-Za-z0-9_-]+$/);
    expect(prefixedHexId("ord", 12)).not.toBe(prefixedHexId("ord", 12));
  });

  it("bridges D1 laklak_facts directly into LakLakChannelSummary via reconcileLakLakFromD1", async () => {
    expect(computeLakLakReconciliationStatus(false, 4500)).toEqual({
      hasUnknownFee: false,
      profitStatus: "reconciled",
      receivableOutstandingMinor: 4500,
    });
    expect(computeLakLakReconciliationStatus(true, 4500)).toEqual({
      hasUnknownFee: true,
      profitStatus: "pending_unknown_fee",
      receivableOutstandingMinor: null,
    });

    const sale1 = await ingestLakLakFact(db, owner, {
      key: key("ll_s1"),
      factKind: "sale",
      externalKey: "LL-SALE-P2-01",
      sku: "SKU-HSK1",
      lotId: "lot_p2_1",
      qty: 2,
      grossAmountMinor: 10000,
      feeAmountMinor: 1000,
      eventAt: "2026-12-19T08:00:00.000Z",
      evidenceRef: "ev_ll_p2_01",
    });
    expect(sale1.outcome).toBe("applied");

    const payout1 = await ingestLakLakFact(db, owner, {
      key: key("ll_p1"),
      factKind: "settlement",
      externalKey: "LL-PAYOUT-P2-01",
      sku: "SKU-HSK1",
      netAmountMinor: 5000,
      eventAt: "2026-12-19T09:00:00.000Z",
      evidenceRef: "ev_ll_p2_02",
    });
    expect(payout1.outcome).toBe("applied");

    // Prior-day sales must not become today’s revenue, but may still affect
    // the channel payout balance. An unallocated fee cannot be charged per SKU.
    await ingestLakLakFact(db, owner, {
      key: key("ll_prior"),
      factKind: "sale",
      externalKey: "LL-PRIOR-P2-01",
      sku: "SKU-OTHER",
      grossAmountMinor: 3000,
      feeAmountMinor: 0,
      eventAt: "2026-12-18T08:00:00.000Z",
      evidenceRef: "ev_ll_prior_01",
    });
    await ingestLakLakFact(db, owner, {
      key: key("ll_return"),
      factKind: "return",
      externalKey: "LL-RETURN-P2-01",
      sku: "SKU-HSK1",
      lotId: "lot_p2_1",
      qty: 1,
      grossAmountMinor: 2000,
      eventAt: "2026-12-19T09:10:00.000Z",
      evidenceRef: "ev_ll_ret_01",
    });
    await ingestLakLakFact(db, owner, {
      key: key("ll_fee"),
      factKind: "fee",
      externalKey: "LL-FEE-P2-01",
      feeAmountMinor: 400,
      eventAt: "2026-12-19T09:20:00.000Z",
      evidenceRef: "ev_ll_fee_01",
    });

    const window = { from: new Date("2026-12-19T00:00:00.000Z"), to: new Date("2026-12-20T00:00:00.000Z") };
    const reconciled = await reconcileLakLakFromD1(db, "today", window);
    expect(reconciled.independentOfChinaCheckout).toBe(true);
    expect(reconciled.saleCount).toBe(1);
    expect(reconciled.payoutCount).toBe(1);
    expect(reconciled.returnCount).toBe(1);
    expect(reconciled.returnsTrace).toEqual([]);
    expect(reconciled.profitStatus).toBe("pending_unverified_cost");
    expect(reconciled.outstandingPayoutMinor).toBe(4600);
    expect(reconciled.report).toMatchObject({
      recognizedRevenueMinor: 8000,
      recognizedCostMinor: null,
      inventoryValueMinor: null,
      netProfitMinor: null,
      partial: true,
    });
    const skuSummary = await reconcileLakLakFromD1(db, "today", { ...window, sku: "SKU-HSK1" });
    expect(skuSummary.outstandingPayoutMinor).toBeNull();

    // Adding a sale with unknown fee (null) switches summary to pending_unknown_fee
    const saleUnknownFee = await ingestLakLakFact(db, owner, {
      key: key("ll_s2"),
      factKind: "sale",
      externalKey: "LL-SALE-P2-02",
      sku: "SKU-HSK1",
      lotId: "lot_p2_1",
      qty: 1,
      grossAmountMinor: 5000,
      feeAmountMinor: null,
      eventAt: "2026-12-19T09:30:00.000Z",
      evidenceRef: "ev_ll_p2_03",
    });
    expect(saleUnknownFee.outcome).toBe("applied");

    const pending = await reconcileLakLakFromD1(db, "today", window);
    expect(pending.hasUnknownFee).toBe(true);
    expect(pending.profitStatus).toBe("pending_unknown_fee");
    expect(pending.outstandingPayoutMinor).toBeNull();
  });

  it("blocks quote issuance cleanly via issueQuoteFromSalamEvaluation when pricing prerequisites are missing", async () => {
    const blocked = await issueQuoteFromSalamEvaluation(db, {
      orderId: "ord_p2_missing_fx",
      actorType: "owner",
      actorId: "akbarshoh",
      operationKey: key("qsal"),
      sourceEvidenceRef: "ev_p2_src_01",
      evaluation: {
        quantity: 1,
        localityId: "loc_nonexistent",
        serviceMode: "ordinary",
        explicitSourceCost: {
          sourceRef: "src_p2_1",
          unitCostMinor: 1200,
          quantity: 1,
          currency: "CNY",
          priceBasis: "normal_payable",
          evidenceRef: "ev_p2_src_01",
          observedAt: "2026-12-19T08:00:00.000Z",
          expiresAt: "2026-12-20T08:00:00.000Z",
        },
      },
      now: NOW,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.outcome).toBe("pricing_blocked");
    }
  });
});

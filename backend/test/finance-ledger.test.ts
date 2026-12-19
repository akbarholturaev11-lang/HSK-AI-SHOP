// Step 10.1. Append-only financial ledger acceptance tests
// (PLAN S08.04a, S08.04e, L495).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  correctLedgerEntry,
  getLedgerHistory,
  postAgencyPrincipalReceipt,
  postCarrierDirectFeeInfo,
  postCustomerAdvance,
  postLakLakSettlement,
  postLedgerEntry,
  summarizeLedger,
} from "../src/finance/ledger";
import { applyMigrations, localD1, seedOperators } from "./helpers";

const T1 = "2026-12-18T10:00:00.000Z";
const T2 = "2026-12-18T11:00:00.000Z";
const T3 = "2026-12-18T12:00:00.000Z";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let seq = 0;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'payment_receipt', 'owner', 'akbarshoh', 'image/png', 120, ?, ?, 'seed')",
    )
    .bind(id, "b".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

beforeEach(async () => {
  seq = 0;
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const ownerTok = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 * 24, scopes: [] });
  const agentTok = await issueCredential(db, { kind: "agent", ref: "catalog_bot", ttlSeconds: 3600 * 24, scopes: ["catalog.write"] });
  const o = await resolveCredential(db, ownerTok.token);
  const a = await resolveCredential(db, agentTok.token);
  if (o === null || a === null) throw new Error("failed to issue test credentials");
  owner = o;
  agent = a;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 10.1 append-only financial ledger", () => {
  it("records a customer advance as cash + liability, never recognized revenue or profit", async () => {
    const ev = await seedEvidence("adv1");
    const res = await postCustomerAdvance(db, owner, {
      key: key("adv"),
      direction: "china_catalog",
      sourceRef: "bank_txn_1001",
      amountMinor: 25000,
      currency: "TJS",
      orderId: "ord_1001",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    expect(res.outcome).toBe("applied");

    const sum = await summarizeLedger(db, { currency: "TJS", direction: "china_catalog" });
    expect(sum.cash_minor).toBe(25000);
    expect(sum.actual_cash_inflows_minor).toBe(25000);
    expect(sum.customer_advances_liability_minor).toBe(25000);
    expect(sum.recognized_revenue_minor).toBe(0);
    expect(sum.contribution_profit_minor).toBe(0);
    expect(sum.net_profit_minor).toBe(0);
  });

  it("separates agency principal funds from earned agency fee revenue", async () => {
    const evPrincipal = await seedEvidence("ag_prin");
    const evFee = await seedEvidence("ag_fee");

    const pRes = await postAgencyPrincipalReceipt(db, owner, {
      key: key("prin"),
      sourceRef: "bank_txn_2001",
      amountMinor: 100000,
      currency: "TJS",
      orderId: "ord_custom_1",
      evidenceRef: evPrincipal,
      effectiveAt: T1,
    });
    expect(pRes.outcome).toBe("applied");

    const fRes = await postLedgerEntry(db, owner, {
      key: key("fee"),
      direction: "custom_agency",
      sourceKind: "agency_fee",
      sourceRef: "ord_custom_1_fee",
      category: "agency_fee_revenue",
      signedAmountMinor: 8000,
      currency: "TJS",
      orderId: "ord_custom_1",
      evidenceRef: evFee,
      effectiveAt: T2,
    });
    expect(fRes.outcome).toBe("applied");

    const sum = await summarizeLedger(db, { currency: "TJS", direction: "custom_agency" });
    expect(sum.cash_minor).toBe(100000);
    expect(sum.agency_principal_liability_minor).toBe(100000);
    expect(sum.retail_revenue_minor).toBe(0);
    expect(sum.agency_fee_revenue_minor).toBe(8000);
    expect(sum.recognized_revenue_minor).toBe(8000);
  });

  it("keeps pending LakLak payout as receivable and settles it to cash without double-counting revenue", async () => {
    const evSale = await seedEvidence("ll_sale");
    const evSettle = await seedEvidence("ll_settle");

    // LakLak sale: recognized revenue + pending receivable (not bank cash yet).
    expect(
      (
        await postLedgerEntry(db, owner, {
          key: key("ll_rev"),
          direction: "laklak",
          sourceKind: "laklak_sale",
          sourceRef: "laklak_ord_55",
          category: "recognized_revenue",
          signedAmountMinor: 12000,
          currency: "TJS",
          evidenceRef: evSale,
          effectiveAt: T1,
        })
      ).outcome,
    ).toBe("applied");
    expect(
      (
        await postLedgerEntry(db, owner, {
          key: key("ll_rec"),
          direction: "laklak",
          sourceKind: "laklak_sale",
          sourceRef: "laklak_ord_55",
          category: "receivable",
          signedAmountMinor: 12000,
          currency: "TJS",
          evidenceRef: evSale,
          effectiveAt: T1,
        })
      ).outcome,
    ).toBe("applied");

    const beforePayout = await summarizeLedger(db, { currency: "TJS", direction: "laklak" });
    expect(beforePayout.cash_minor).toBe(0);
    expect(beforePayout.receivables_minor).toBe(12000);
    expect(beforePayout.recognized_revenue_minor).toBe(12000);

    // Settlement arrives in bank: cash +12000, receivable -12000, revenue unchanged!
    const settle = await postLakLakSettlement(db, owner, {
      key: key("ll_pay"),
      sourceRef: "laklak_payout_batch_9",
      amountMinor: 12000,
      currency: "TJS",
      evidenceRef: evSettle,
      effectiveAt: T2,
    });
    expect(settle.outcome).toBe("applied");

    const afterPayout = await summarizeLedger(db, { currency: "TJS", direction: "laklak" });
    expect(afterPayout.cash_minor).toBe(12000);
    expect(afterPayout.receivables_minor).toBe(0);
    expect(afterPayout.recognized_revenue_minor).toBe(12000);
  });

  it("keeps carrier-direct optional fees informational and records negative margin truthfully", async () => {
    const ev = await seedEvidence("salam1");
    // Salam sale revenue 9000, COGS 8000, seller freight 2500 => contribution -1500.
    await postLedgerEntry(db, owner, {
      key: key("sal_rev"),
      direction: "china_catalog",
      sourceKind: "salam_sale",
      sourceRef: "ord_sal_1",
      category: "recognized_revenue",
      signedAmountMinor: 9000,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    await postLedgerEntry(db, owner, {
      key: key("sal_cogs"),
      direction: "china_catalog",
      sourceKind: "supplier_purchase",
      sourceRef: "ord_sal_1",
      category: "cogs",
      signedAmountMinor: 8000,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    await postLedgerEntry(db, owner, {
      key: key("sal_frt"),
      direction: "china_catalog",
      sourceKind: "salam_freight",
      sourceRef: "ord_sal_1",
      category: "seller_freight_expense",
      signedAmountMinor: 2500,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    await postCarrierDirectFeeInfo(db, owner, {
      key: key("driver_fee"),
      direction: "china_catalog",
      sourceRef: "ord_sal_1_driver",
      amountMinor: 1500,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });

    const sum = await summarizeLedger(db, { currency: "TJS", direction: "china_catalog" });
    expect(sum.contribution_profit_minor).toBe(-1500);
    expect(sum.net_profit_minor).toBe(-1500);
    expect(sum.cash_minor).toBe(0);
    expect(sum.informational_carrier_fees_minor).toBe(1500);
  });

  it("enforces append-only triggers and reverses mistaken postings idempotently without creating a cash refund", async () => {
    const evOrig = await seedEvidence("orig_post");
    const evRev = await seedEvidence("rev_post");

    const orig = await postLedgerEntry(db, owner, {
      key: key("exp_orig"),
      direction: "china_catalog",
      sourceKind: "operating_expense",
      sourceRef: "inv_999",
      category: "operating_expense",
      signedAmountMinor: 4500,
      currency: "TJS",
      evidenceRef: evOrig,
      effectiveAt: T1,
    });
    expect(orig.outcome).toBe("applied");
    if (orig.outcome !== "applied") throw new Error("expected applied");

    // DB triggers block destructive UPDATE and DELETE.
    await expect(
      db.prepare("UPDATE ledger_entries SET signed_amount_minor = 100 WHERE id = ?").bind(orig.entryId).run(),
    ).rejects.toThrow(/append-only/);
    await expect(
      db.prepare("DELETE FROM ledger_entries WHERE id = ?").bind(orig.entryId).run(),
    ).rejects.toThrow(/append-only/);

    // Reverse mistaken posting via linked append-only entry.
    const revKey = key("exp_rev");
    const rev1 = await correctLedgerEntry(db, owner, {
      key: revKey,
      originalEntryId: orig.entryId,
      kind: "reversal",
      reason: "Duplicate invoice entered twice",
      evidenceRef: evRev,
      effectiveAt: T2,
    });
    expect(rev1.outcome).toBe("applied");

    // Replay of the exact same reversal key is idempotent.
    const revReplay = await correctLedgerEntry(db, owner, {
      key: revKey,
      originalEntryId: orig.entryId,
      kind: "reversal",
      reason: "Duplicate invoice entered twice",
      evidenceRef: evRev,
      effectiveAt: T2,
    });
    expect(revReplay.outcome).toBe("replayed");
    if (rev1.outcome === "applied" && revReplay.outcome === "replayed") {
      expect(revReplay.entryId).toBe(rev1.entryId);
    }

    // Second reversal under a different key is rejected.
    const revDup = await correctLedgerEntry(db, owner, {
      key: key("exp_rev_dup"),
      originalEntryId: orig.entryId,
      kind: "reversal",
      reason: "Attempted second reversal",
      evidenceRef: evRev,
      effectiveAt: T3,
    });
    expect(revDup.outcome).toBe("already_reversed");

    // History retains original intact; effective amount reconciles to 0; zero cash movement.
    const hist = await getLedgerHistory(db, orig.entryId);
    expect(hist.original?.signed_amount_minor).toBe(4500);
    expect(hist.adjustments).toHaveLength(1);
    expect(hist.adjustments[0]?.is_cash_movement).toBe(0);
    expect(hist.adjustments[0]?.correction_reason).toBe("Duplicate invoice entered twice");
    expect(hist.effectiveAmountMinor).toBe(0);

    const sum = await summarizeLedger(db, { currency: "TJS", direction: "china_catalog" });
    expect(sum.operating_expenses_minor).toBe(0);
    expect(sum.actual_cash_inflows_minor).toBe(0);
    expect(sum.actual_cash_outflows_minor).toBe(0);
    expect(sum.reversal_count).toBe(1);
  });

  it("refuses non-owner actors and missing evidence", async () => {
    const ev = await seedEvidence("auth_chk");
    const denied = await postLedgerEntry(db, agent, {
      key: key("agent_try"),
      direction: "laklak",
      sourceKind: "operating_expense",
      sourceRef: "x1",
      category: "operating_expense",
      signedAmountMinor: 500,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    expect(denied.outcome).toBe("forbidden");

    const missingEv = await postLedgerEntry(db, owner, {
      key: key("no_ev"),
      direction: "laklak",
      sourceKind: "operating_expense",
      sourceRef: "x2",
      category: "operating_expense",
      signedAmountMinor: 500,
      currency: "TJS",
      evidenceRef: "ev_does_not_exist_000000",
      effectiveAt: T1,
    });
    expect(missingEv.outcome).toBe("evidence_missing");
  });
});

// Step 10.2. Owner-only finance settings, reserve formula A=max(0,B-R-C) and
// atomic discretionary capacity reservation tests (PLAN S08.05a, A06.5).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  computeAvailableCapacity,
  evaluateExposureCapacity,
  getCurrentFinanceSettings,
  releaseCapacityReservation,
  reserveCapacityAtomically,
  runLiquidityStressTest,
  updateFinanceSettings,
} from "../src/finance/capacity";
import { postAgencyPrincipalReceipt, postCustomerAdvance, postLedgerEntry } from "../src/finance/ledger";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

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
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'payment_receipt', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "c".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedDiscretionaryCash(amountMinor: number, tag = "cash") {
  const ev = await seedEvidence(tag);
  const res = await postLedgerEntry(db, owner, {
    key: key(tag),
    direction: "shared_unallocated",
    sourceKind: "bank_receipt",
    sourceRef: `owner_fund_${tag}`,
    category: "cash",
    signedAmountMinor: amountMinor,
    currency: "TJS",
    isCashMovement: true,
    evidenceRef: ev,
    effectiveAt: T1,
  });
  expect(res.outcome).toBe("applied");
}

beforeEach(async () => {
  seq = 0;
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const ownerTok = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 * 24, scopes: [] });
  const agentTok = await issueCredential(db, { kind: "agent", ref: "ops_bot", ttlSeconds: 3600 * 24, scopes: ["catalog.write"] });
  const o = await resolveCredential(db, ownerTok.token);
  const a = await resolveCredential(db, agentTok.token);
  if (o === null || a === null) throw new Error("failed to issue test credentials");
  owner = o;
  agent = a;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 10.2 A06.5 finance settings and atomic capacity", () => {
  it("defaults to 20%/30% margin with unset budget/reserve and holds new owner exposure until configured", async () => {
    await seedDiscretionaryCash(1000_00);
    const defaults = await getCurrentFinanceSettings(db);
    expect(defaults.version).toBe(0);
    expect(defaults.budget_tjs_minor).toBeNull();
    expect(defaults.protected_reserve_tjs_minor).toBeNull();
    expect(defaults.min_margin_bps).toBe(2000);
    expect(defaults.target_margin_bps).toBe(3000);

    const snap = await computeAvailableCapacity(db);
    expect(snap.funding_ready).toBe(false);
    expect(snap.available_tjs_minor).toBe(0);
    expect(snap.hold_reason).toBe("missing_funding_or_reserve");

    const blocked = await reserveCapacityAtomically(db, owner, {
      key: key("res_unset"),
      expectedPoolRevision: snap.pool_revision,
      purpose: "china_catalog_exposure",
      fundingSource: "owner_discretionary",
      referenceId: "prop_unset_1",
      amountTjsMinor: 100_00,
    });
    expect(blocked.outcome).toBe("missing_funding_config");
  });

  it("computes A=max(0,B-R-C) accurately as R moves 200 -> 400 -> 800 with B=1000, C=300", async () => {
    const env = testEnvBindings({ SHOP_DB: db });
    const ownerCredential = await issueCredential(db, { kind: "owner", ref: owner.ref, ttlSeconds: 3600 });
    async function expectProjectedShortage(version: number, reserve: number, shortage: boolean) {
      const response = await app.request("/api/v1/owner/finance/settings?include=capacity", {
        headers: { Cookie: `${OWNER_COOKIE}=${ownerCredential.token}` },
      }, env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ settings: {
        version, budget_tjs_minor: 1000_00, protected_reserve_tjs_minor: reserve,
        min_margin_bps: 2000, target_margin_bps: 3000, effective_at: [T1, T2, T3][version - 1],
      }, liquidity_shortage: shortage });
    }

    await seedDiscretionaryCash(1000_00, "b1000");

    const ev = await seedEvidence("excl");
    await postCustomerAdvance(db, owner, {
      key: key("adv"),
      direction: "china_catalog",
      sourceRef: "adv_1",
      amountMinor: 500_00,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    await postAgencyPrincipalReceipt(db, owner, {
      key: key("agp"),
      sourceRef: "agp_1",
      amountMinor: 700_00,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    await postLedgerEntry(db, owner, {
      key: key("rec"),
      direction: "laklak",
      sourceKind: "laklak_sale",
      sourceRef: "ll_rec_1",
      category: "receivable",
      signedAmountMinor: 400_00,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });
    await postLedgerEntry(db, owner, {
      key: key("inv"),
      direction: "china_catalog",
      sourceKind: "supplier_purchase",
      sourceRef: "lot_1",
      category: "inventory",
      signedAmountMinor: 600_00,
      currency: "TJS",
      evidenceRef: ev,
      effectiveAt: T1,
    });

    const s1 = await updateFinanceSettings(db, owner, {
      key: key("set1"),
      expectedVersion: 0,
      budgetTjsMinor: 1000_00,
      protectedReserveTjsMinor: 200_00,
      minMarginBps: 2000,
      targetMarginBps: 3000,
      effectiveAt: T1,
    });
    expect(s1.outcome).toBe("applied");

    const snap0 = await computeAvailableCapacity(db);
    expect(snap0.verified_discretionary_liquidity_minor).toBe(1000_00);
    expect(snap0.excluded_receivables_minor).toBe(400_00);
    expect(snap0.excluded_inventory_minor).toBe(600_00);
    expect(snap0.protected_customer_funds_minor).toBe(1200_00);

    const r300 = await reserveCapacityAtomically(db, owner, {
      key: key("c300"),
      expectedPoolRevision: snap0.pool_revision,
      purpose: "owner_procurement",
      fundingSource: "owner_discretionary",
      referenceId: "batch_300",
      amountTjsMinor: 300_00,
    });
    expect(r300.outcome).toBe("applied");

    const snapR200 = await computeAvailableCapacity(db);
    expect(snapR200.available_tjs_minor).toBe(500_00);
    expect(snapR200.shortage_alert).toBe(false);
    await expectProjectedShortage(1, 200_00, false);

    expect(
      (
        await updateFinanceSettings(db, owner, {
          key: key("set2"),
          expectedVersion: 1,
          budgetTjsMinor: 1000_00,
          protectedReserveTjsMinor: 400_00,
          minMarginBps: 2000,
          targetMarginBps: 3000,
          effectiveAt: T2,
        })
      ).outcome,
    ).toBe("applied");
    const snapR400 = await computeAvailableCapacity(db);
    expect(snapR400.outstanding_commitments_minor).toBe(300_00);
    expect(snapR400.available_tjs_minor).toBe(300_00);
    expect(snapR400.shortage_alert).toBe(false);
    await expectProjectedShortage(2, 400_00, false);

    expect(
      (
        await updateFinanceSettings(db, owner, {
          key: key("set3"),
          expectedVersion: 2,
          budgetTjsMinor: 1000_00,
          protectedReserveTjsMinor: 800_00,
          minMarginBps: 2000,
          targetMarginBps: 3000,
          effectiveAt: T3,
        })
      ).outcome,
    ).toBe("applied");
    const snapR800 = await computeAvailableCapacity(db);
    expect(snapR800.outstanding_commitments_minor).toBe(300_00);
    expect(snapR800.available_tjs_minor).toBe(0);
    expect(snapR800.shortage_alert).toBe(true);
    await expectProjectedShortage(3, 800_00, true);
  });

  it("allows a fully funded eligible Custom agency expense even when owner available capacity is 0", async () => {
    const snap = await computeAvailableCapacity(db);
    expect(snap.available_tjs_minor).toBe(0);

    const check = evaluateExposureCapacity(snap, {
      fundingSource: "customer_agency_principal",
      amountTjsMinor: 450_00,
      verifiedAgencyFundsMinor: 450_00,
    });
    expect(check).toEqual({ allowed: true, usesOwnerPool: false });

    const res = await reserveCapacityAtomically(db, owner, {
      key: key("ag_funded"),
      expectedPoolRevision: snap.pool_revision,
      purpose: "agency_funded_expense",
      fundingSource: "customer_agency_principal",
      referenceId: "custom_ord_9",
      amountTjsMinor: 450_00,
      verifiedAgencyFundsMinor: 450_00,
    });
    expect(res.outcome).toBe("applied");

    const after = await computeAvailableCapacity(db);
    expect(after.outstanding_commitments_minor).toBe(0);
  });

  it("prevents two competing proposals from double-allocating the same discretionary funds", async () => {
    await seedDiscretionaryCash(1000_00, "race");
    await updateFinanceSettings(db, owner, {
      key: key("set_race"),
      expectedVersion: 0,
      budgetTjsMinor: 1000_00,
      protectedReserveTjsMinor: 700_00,
      minMarginBps: 2000,
      targetMarginBps: 3000,
      effectiveAt: T1,
    });

    const snap = await computeAvailableCapacity(db);
    expect(snap.available_tjs_minor).toBe(300_00);

    const first = await reserveCapacityAtomically(db, owner, {
      key: key("prop_a"),
      expectedPoolRevision: snap.pool_revision,
      purpose: "china_catalog_exposure",
      fundingSource: "owner_discretionary",
      referenceId: "prop_A",
      amountTjsMinor: 250_00,
    });
    expect(first.outcome).toBe("applied");

    const secondStale = await reserveCapacityAtomically(db, owner, {
      key: key("prop_b_stale"),
      expectedPoolRevision: snap.pool_revision,
      purpose: "china_catalog_exposure",
      fundingSource: "owner_discretionary",
      referenceId: "prop_B",
      amountTjsMinor: 250_00,
    });
    expect(secondStale.outcome).toBe("conflict");

    const freshSnap = await computeAvailableCapacity(db);
    expect(freshSnap.available_tjs_minor).toBe(50_00);
    const secondFresh = await reserveCapacityAtomically(db, owner, {
      key: key("prop_b_fresh"),
      expectedPoolRevision: freshSnap.pool_revision,
      purpose: "china_catalog_exposure",
      fundingSource: "owner_discretionary",
      referenceId: "prop_B",
      amountTjsMinor: 250_00,
    });
    expect(secondFresh).toEqual({ outcome: "insufficient_capacity", availableTjsMinor: 50_00 });

    if (first.outcome !== "applied") throw new Error("expected applied");
    const rel = await releaseCapacityReservation(db, owner, {
      key: key("rel_a"),
      reservationId: first.reservationId,
      expectedRevision: 1,
      toState: "released",
      resolvedAt: T2,
    });
    expect(rel.outcome).toBe("applied");
    expect((await computeAvailableCapacity(db)).available_tjs_minor).toBe(300_00);
  });

  it("enforces owner-only settings updates, valid margin bounds and stress test", async () => {
    const denied = await updateFinanceSettings(db, agent, {
      key: key("agent_set"),
      expectedVersion: 0,
      budgetTjsMinor: 1000_00,
      protectedReserveTjsMinor: 200_00,
      minMarginBps: 2000,
      targetMarginBps: 3000,
      effectiveAt: T1,
    });
    expect(denied.outcome).toBe("forbidden");

    const badMargin = await updateFinanceSettings(db, owner, {
      key: key("bad_m"),
      expectedVersion: 0,
      budgetTjsMinor: 1000_00,
      protectedReserveTjsMinor: 200_00,
      minMarginBps: 3500,
      targetMarginBps: 3000,
      effectiveAt: T1,
    });
    expect(badMargin).toEqual({ outcome: "invalid", reason: "target_margin_out_of_range" });

    const stress = runLiquidityStressTest({
      verifiedLiquidityMinor: 1000_00,
      protectedReserveMinor: 400_00,
      outstandingCommitmentsMinor: 300_00,
      dueRefundsMinor: 200_00,
      fxShockMinor: 100_00,
      supplierAndFreightShockMinor: 150_00,
      expectedLossMinor: 50_00,
    });
    expect(stress.baseline_available_minor).toBe(300_00);
    expect(stress.stressed_liquidity_minor).toBe(500_00);
    expect(stress.stressed_available_minor).toBe(0);
    expect(stress.refunds_fully_covered).toBe(true);
    expect(stress.reserve_breached).toBe(true);
    expect(stress.shortfall_minor).toBe(200_00);
  });
});

it("shows only the saved owner finance settings, without defaults, notes or actor references", async () => {
  const path = "/api/v1/owner/finance/settings";
  const env = testEnvBindings({ SHOP_DB: db });
  const ownerCredential = await issueCredential(db, { kind: "owner", ref: owner.ref, ttlSeconds: 3600 });
  const agentCredential = await issueCredential(db, { kind: "agent", ref: agent.ref, ttlSeconds: 3600, scopes: ["catalog.prepare"] });
  const get = (token?: string) => app.request(path, { headers: token ? { Cookie: `${OWNER_COOKIE}=${token}` } : {} }, env);
  expect((await get()).status).toBe(401);
  expect((await get(agentCredential.token)).status).toBe(403);
  const empty = await get(ownerCredential.token);
  expect(empty.headers.get("Cache-Control")).toBe("no-store");
  expect(await empty.json()).toEqual({settings:null});
  expect((await updateFinanceSettings(db, owner, {
    key: key("finance_snapshot"), expectedVersion: 0, budgetTjsMinor: 0, protectedReserveTjsMinor: null,
    minMarginBps: 2600, targetMarginBps: 3500, note: "private-synthetic-note", effectiveAt: T2,
  })).outcome).toBe("applied");
  const raw = await (await get(ownerCredential.token)).text();
  expect(raw).not.toMatch(/private-synthetic-note|akbarshoh|fin_settings/);
  expect(JSON.parse(raw)).toEqual({settings:{
    version:1, budget_tjs_minor:0, protected_reserve_tjs_minor:null,
    min_margin_bps:2600, target_margin_bps:3500, effective_at:T2,
  }});
  // A save needs an operation key, a full body and a passkey receipt.
  const response = await app.request(path,{method:"POST",headers:{ Cookie:`${OWNER_COOKIE}=${ownerCredential.token}`, Origin:"http://localhost:5173" }},env);
  expect(response.status).toBe(400);
});

it("reports unknown liquidity on the opt-in owner read until recorded TJS cash and saved limits exist", async () => {
  const path = "/api/v1/owner/finance/settings?include=capacity";
  const env = testEnvBindings({ SHOP_DB: db });
  const ownerCredential = await issueCredential(db, { kind: "owner", ref: owner.ref, ttlSeconds: 3600 });
  const agentCredential = await issueCredential(db, { kind: "agent", ref: agent.ref, ttlSeconds: 3600, scopes: ["catalog.prepare"] });
  const get = (token?: string) => app.request(path, { headers: token ? { Cookie: `${OWNER_COOKIE}=${token}` } : {} }, env);
  expect((await get()).status).toBe(401);
  expect((await get(agentCredential.token)).status).toBe(403);
  expect(await (await get(ownerCredential.token)).json()).toEqual({ settings: null, liquidity_shortage: null });

  const ev = await seedEvidence("unusable_capacity");
  expect((await postLedgerEntry(db, owner, {
    key: key("receivable_not_cash"), direction: "laklak", sourceKind: "laklak_sale", sourceRef: "fixture_pending_payout",
    category: "receivable", signedAmountMinor: 1000_00, currency: "TJS", evidenceRef: ev, effectiveAt: T1,
  })).outcome).toBe("applied");
  expect((await postLedgerEntry(db, owner, {
    key: key("unconverted_cash"), direction: "shared_unallocated", sourceKind: "bank_receipt", sourceRef: "fixture_cny_deposit",
    category: "cash", signedAmountMinor: 1500_00, currency: "CNY", evidenceRef: ev, effectiveAt: T1,
  })).outcome).toBe("applied");
  expect((await updateFinanceSettings(db, owner, {
    key: key("settings_without_cash"), expectedVersion: 0, budgetTjsMinor: 1000_00, protectedReserveTjsMinor: 200_00,
    minMarginBps: 2000, targetMarginBps: 3000, effectiveAt: T2,
  })).outcome).toBe("applied");
  const response = await get(ownerCredential.token);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ settings: {
    version: 1, budget_tjs_minor: 1000_00, protected_reserve_tjs_minor: 200_00,
    min_margin_bps: 2000, target_margin_bps: 3000, effective_at: T2,
  }, liquidity_shortage: null });
  expect((await app.request(path, {
    method: "POST", headers: { Cookie: `${OWNER_COOKIE}=${ownerCredential.token}`, Origin: "http://localhost:5173" },
  }, env)).status).toBe(400);
});

it.each(["future cash", "quarantined cash", "malformed cash", "future settings"] as const)(
  "does not turn recorded shortage into apparent coverage with %s",
  async (mode) => {
    const env = testEnvBindings({ SHOP_DB: db });
    const ownerCredential = await issueCredential(db, { kind: "owner", ref: owner.ref, ttlSeconds: 3600 });
    const headers = { Cookie: `${OWNER_COOKIE}=${ownerCredential.token}` };
    const read = async (): Promise<unknown> => {
      const response = await app.request("/api/v1/owner/finance/settings?include=capacity", { headers }, env);
      expect(response.status).toBe(200);
      return response.json();
    };
    const observed = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    await seedDiscretionaryCash(100_00, "recorded_for_shortage");
    expect((await updateFinanceSettings(db, owner, {
      key: key("current_reserve"), expectedVersion: 0, budgetTjsMinor: 1000_00, protectedReserveTjsMinor: 200_00,
      minMarginBps: 2000, targetMarginBps: 3000, effectiveAt: T2,
    })).outcome).toBe("applied");
    expect(await read()).toMatchObject({ liquidity_shortage: true });

    const ev = await seedEvidence("pending_capacity_fact");
    expect((await postLedgerEntry(db, owner, {
      key: key("future_receivable"), direction: "laklak", sourceKind: "laklak_sale", sourceRef: "fixture_future_payout",
      category: "receivable", signedAmountMinor: 900_00, currency: "TJS", evidenceRef: ev, effectiveAt: future,
    })).outcome).toBe("applied");
    expect(await read()).toMatchObject({ liquidity_shortage: true });

    if (mode === "future settings") {
      expect((await updateFinanceSettings(db, owner, {
        key: key("future_reserve"), expectedVersion: 1, budgetTjsMinor: 1000_00, protectedReserveTjsMinor: 0,
        minMarginBps: 2000, targetMarginBps: 3000, effectiveAt: future,
      })).outcome).toBe("applied");
    } else if (mode === "malformed cash") {
      // Simulate a malformed append-only fact in a restored fixture, not an
      // accepted write through the canonical API.
      await db.prepare(`INSERT INTO ledger_entries (id,posting_key,direction,source_kind,source_ref,category,
        accounting_effect,signed_amount_minor,currency,entry_kind,is_cash_movement,evidence_ref,actor_ref,effective_at,last_operation_key)
        VALUES ('led_fixture_bad_effective','fixture-malformed-effective','shared_unallocated','bank_receipt','fixture_restored_deposit',
          'cash','increase',50000,'TJS','original',1,?,'akbarshoh','unparseable','fixture-malformed-effective')`).bind(ev).run();
    } else {
      const added = await postLedgerEntry(db, owner, {
        key: key("uncertain_cash"), direction: "shared_unallocated", sourceKind: "bank_receipt", sourceRef: "fixture_uncertain_deposit",
        category: "cash", signedAmountMinor: 500_00, currency: "TJS", evidenceRef: ev,
        effectiveAt: mode === "future cash" ? future : observed,
      });
      expect(added.outcome).toBe("applied");
      if (added.outcome !== "applied") throw new Error("failed to post isolated deposit");
      if (mode === "quarantined cash") {
        expect(await read()).toMatchObject({ liquidity_shortage: false });
        await db.prepare(`INSERT INTO recovery_runs (id,fixture_sha256,fixture_version,backup_at,restored_at,restored_by,state,unlocked_by,unlocked_at)
          VALUES ('rcv_cap_fixture',?,1,?,?,'akbarshoh','UNLOCKED','akbarshoh',?)`).bind("5".repeat(64),T1,T2,T2).run();
        await db.prepare(`INSERT INTO recovery_quarantine (id,run_id,kind,ref_type,ref_id,created_at)
          VALUES ('rq_cap_fixture','rcv_cap_fixture','missing_media','evidence',?,?)`).bind(ev,T2).run();
        const ledger = await app.request("/api/v1/owner/finance/shop-ledger?days=90&filter=cash", { headers }, env);
        expect(ledger.status).toBe(200);
        expect(await ledger.json()).toMatchObject({ items: expect.arrayContaining([
          expect.objectContaining({ id: added.entryId, proof_available: 0, amount_minor: null }),
        ]) });
      }
    }
    expect(await read()).toMatchObject({ liquidity_shortage: null });
    if (mode === "quarantined cash") {
      await db.prepare(`UPDATE recovery_quarantine SET state='RESOLVED',resolution='verified',resolved_by='akbarshoh',resolved_at=?
        WHERE id='rq_cap_fixture'`).bind(T3).run();
      expect(await read()).toMatchObject({ liquidity_shortage: false });
    }
  },
);

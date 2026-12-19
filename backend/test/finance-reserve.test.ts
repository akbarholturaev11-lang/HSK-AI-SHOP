// Step 10.5. Single-transaction conditional reserve, single-use order capital,
// stock-funded work guard, idempotent retries, and safe expiry tests
// (PLAN S08.05a).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { computeAvailableCapacity, updateFinanceSettings } from "../src/finance/capacity";
import { postLedgerEntry } from "../src/finance/ledger";
import {
  createAtomicReserveIntention,
  disposeIntention,
  expireIntention,
  getPayableIntention,
  markIntentionFundsState,
} from "../src/finance/reserve";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let seq = 0;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

const NOW_ISO = "2026-12-19T10:00:00.000Z";
const EXPIRES_ISO = "2026-12-19T12:00:00.000Z";
const AFTER_EXPIRY = new Date("2026-12-19T13:00:00.000Z");

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "e".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedFreeCapacity(budget: number, reserve: number): Promise<void> {
  const ev = await seedEvidence("cap_seed");
  const cash = await postLedgerEntry(db, owner, {
    key: key("cash"),
    direction: "shared_unallocated",
    sourceKind: "bank_receipt",
    sourceRef: "bank_pool_seed",
    category: "cash",
    signedAmountMinor: budget,
    currency: "TJS",
    isCashMovement: true,
    effectiveAt: NOW_ISO,
    evidenceRef: ev,
  });
  expect(cash.outcome).toBe("applied");

  const fin = await updateFinanceSettings(db, owner, {
    key: key("fin"),
    expectedVersion: 0,
    budgetTjsMinor: budget,
    protectedReserveTjsMinor: reserve,
    minMarginBps: 2000,
    targetMarginBps: 3000,
    effectiveAt: NOW_ISO,
  });
  expect(fin.outcome).toBe("applied");
}

beforeEach(async () => {
  seq = 0;
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const ownerTok = await issueCredential(db, {
    kind: "owner",
    ref: "akbarshoh",
    ttlSeconds: 3600 * 24,
    scopes: [],
  });
  const agentTok = await issueCredential(db, {
    kind: "agent",
    ref: "ops_bot",
    ttlSeconds: 3600 * 24,
    scopes: ["catalog.write"],
  });
  const o = await resolveCredential(db, ownerTok.token);
  const a = await resolveCredential(db, agentTok.token);
  if (!o || !a) throw new Error("failed to issue test credentials");
  owner = o;
  agent = a;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 10.5 atomic conditional reserve, single-use order capital and safe expiry", () => {
  it("races two 400 exposures against 500 free: only one wins, retry does not hold twice, and stock-funded work shares the same guard", async () => {
    // B = 700, R = 200 -> A = 500 free
    await seedFreeCapacity(700, 200);
    const snap0 = await computeAvailableCapacity(db);
    expect(snap0.available_tjs_minor).toBe(500);

    const k1 = key("race_a");
    const k2 = key("race_b");

    // Race two simultaneous 400 exposures against 500 free at the same pool revision
    const [r1, r2] = await Promise.all([
      createAtomicReserveIntention(db, owner, {
        key: k1,
        expectedPoolRevision: snap0.pool_revision,
        intentionKind: "salam_order_instruction",
        referenceId: "ord_race_1",
        totalExposureTjsMinor: 400,
        expiresAt: EXPIRES_ISO,
      }),
      createAtomicReserveIntention(db, owner, {
        key: k2,
        expectedPoolRevision: snap0.pool_revision,
        intentionKind: "salam_order_instruction",
        referenceId: "ord_race_2",
        totalExposureTjsMinor: 400,
        expiresAt: EXPIRES_ISO,
      }),
    ]);

    const outcomes = [r1.outcome, r2.outcome];
    expect(outcomes.filter((o) => o === "applied")).toHaveLength(1);
    expect(outcomes.some((o) => o === "conflict" || o === "insufficient_capacity")).toBe(true);

    // Retry of the winning key replays idempotently without holding twice
    const winKey = r1.outcome === "applied" ? k1 : k2;
    const winRef = r1.outcome === "applied" ? "ord_race_1" : "ord_race_2";
    const retry = await createAtomicReserveIntention(db, owner, {
      key: winKey,
      expectedPoolRevision: snap0.pool_revision,
      intentionKind: "salam_order_instruction",
      referenceId: winRef,
      totalExposureTjsMinor: 400,
      expiresAt: EXPIRES_ISO,
    });
    expect(retry.outcome).toBe("replayed");

    const snap1 = await computeAvailableCapacity(db);
    expect(snap1.available_tjs_minor).toBe(100);
    expect(snap1.outstanding_commitments_minor).toBe(400);

    // Stock-funded work uses the exact same guard: 200 exceeds remaining 100
    const stockTooBig = await createAtomicReserveIntention(db, owner, {
      key: key("stock_big"),
      expectedPoolRevision: snap1.pool_revision,
      intentionKind: "stock_funded_work",
      referenceId: "stock_batch_01",
      totalExposureTjsMinor: 200,
      expiresAt: EXPIRES_ISO,
    });
    expect(stockTooBig).toEqual({ outcome: "insufficient_capacity", availableTjsMinor: 100 });

    // Stock-funded work of 100 succeeds cleanly, bringing free capacity to 0
    const stockOk = await createAtomicReserveIntention(db, owner, {
      key: key("stock_ok"),
      expectedPoolRevision: snap1.pool_revision,
      intentionKind: "stock_funded_work",
      referenceId: "stock_batch_02",
      totalExposureTjsMinor: 100,
      expiresAt: EXPIRES_ISO,
    });
    expect(stockOk.outcome).toBe("applied");

    const snap2 = await computeAvailableCapacity(db);
    expect(snap2.available_tjs_minor).toBe(0);
    expect(snap2.outstanding_commitments_minor).toBe(500);
  });

  it("applies single-use order capital once, blocks unrelated principal and customer capital on stock, and allows fully funded Custom at 0 owner capacity", async () => {
    // B = 300, R = 100 -> A = 200 free
    await seedFreeCapacity(300, 100);
    const snap0 = await computeAvailableCapacity(db);
    expect(snap0.available_tjs_minor).toBe(200);

    // Non-owner cannot reserve
    const denied = await createAtomicReserveIntention(db, agent, {
      key: key("denied"),
      expectedPoolRevision: snap0.pool_revision,
      intentionKind: "salam_order_instruction",
      referenceId: "ord_x",
      totalExposureTjsMinor: 100,
      expiresAt: EXPIRES_ISO,
    });
    expect(denied).toEqual({ outcome: "forbidden" });

    // Unrelated principal funding rejected
    const unrelated = await createAtomicReserveIntention(db, owner, {
      key: key("unrelated"),
      expectedPoolRevision: snap0.pool_revision,
      intentionKind: "salam_order_instruction",
      referenceId: "ord_salam_10",
      totalExposureTjsMinor: 400,
      orderCapital: {
        sourceOrderRef: "ord_other_99",
        capitalSource: "salam_order_deposit",
        amountTjsMinor: 250,
      },
      expiresAt: EXPIRES_ISO,
    });
    expect(unrelated).toEqual({ outcome: "invalid", reason: "unrelated_principal_forbidden" });

    // Stock-funded work cannot use customer capital
    const stockCap = await createAtomicReserveIntention(db, owner, {
      key: key("stock_cap"),
      expectedPoolRevision: snap0.pool_revision,
      intentionKind: "stock_funded_work",
      referenceId: "stock_01",
      totalExposureTjsMinor: 200,
      orderCapital: {
        sourceOrderRef: "stock_01",
        capitalSource: "salam_order_deposit",
        amountTjsMinor: 100,
      },
      expiresAt: EXPIRES_ISO,
    });
    expect(stockCap).toEqual({ outcome: "invalid", reason: "customer_capital_forbidden_for_stock" });

    // Valid Salam: 400 exposure with 250 own order deposit -> only 150 residual owner reserve
    const salam = await createAtomicReserveIntention(db, owner, {
      key: key("salam_10"),
      expectedPoolRevision: snap0.pool_revision,
      intentionKind: "salam_order_instruction",
      referenceId: "ord_salam_10",
      totalExposureTjsMinor: 400,
      orderCapital: {
        sourceOrderRef: "ord_salam_10",
        capitalSource: "salam_order_deposit",
        amountTjsMinor: 250,
      },
      expiresAt: EXPIRES_ISO,
    });
    expect(salam.outcome).toBe("applied");
    if (salam.outcome !== "applied") return;
    expect(salam.orderCapitalAppliedMinor).toBe(250);
    expect(salam.residualOwnerReserveMinor).toBe(150);
    expect(salam.remainingAvailableMinor).toBe(50);

    // Exhaust remaining 50 free with stock work -> owner discretionary capacity is now 0
    const snap1 = await computeAvailableCapacity(db);
    const drain = await createAtomicReserveIntention(db, owner, {
      key: key("drain_50"),
      expectedPoolRevision: snap1.pool_revision,
      intentionKind: "stock_funded_work",
      referenceId: "stock_drain",
      totalExposureTjsMinor: 50,
      expiresAt: EXPIRES_ISO,
    });
    expect(drain.outcome).toBe("applied");

    const snapZero = await computeAvailableCapacity(db);
    expect(snapZero.available_tjs_minor).toBe(0);

    // Eligible fully funded Custom agency instruction succeeds even when owner available capacity is 0
    const custom = await createAtomicReserveIntention(db, owner, {
      key: key("custom_funded"),
      expectedPoolRevision: snapZero.pool_revision,
      intentionKind: "custom_agency_instruction",
      referenceId: "ord_custom_01",
      totalExposureTjsMinor: 600,
      orderCapital: {
        sourceOrderRef: "ord_custom_01",
        capitalSource: "custom_agency_principal",
        amountTjsMinor: 600,
      },
      expiresAt: EXPIRES_ISO,
    });
    expect(custom.outcome).toBe("applied");
    if (custom.outcome === "applied") {
      expect(custom.residualOwnerReserveMinor).toBe(0);
      expect(custom.orderCapitalAppliedMinor).toBe(600);
    }
  });

  it("blocks release on expiry when funds are uncertain, and releases cleanly on expiry or disposition when no funds exist", async () => {
    // B = 700, R = 200 -> A = 500 free
    await seedFreeCapacity(700, 200);
    const snap0 = await computeAvailableCapacity(db);

    // Intention 1: 300 exposure, funds become uncertain -> expiry CANNOT release
    const res1 = await createAtomicReserveIntention(db, owner, {
      key: key("int_uncertain"),
      expectedPoolRevision: snap0.pool_revision,
      intentionKind: "salam_order_instruction",
      referenceId: "ord_uncertain_01",
      totalExposureTjsMinor: 300,
      expiresAt: EXPIRES_ISO,
    });
    expect(res1.outcome).toBe("applied");
    if (res1.outcome !== "applied") return;

    const marked = await markIntentionFundsState(db, owner, {
      key: key("mark_uncertain"),
      intentionId: res1.intentionId,
      expectedRevision: 1,
      fundsCertainty: "uncertain",
    });
    expect(marked.outcome).toBe("applied");

    // Expiry past deadline holds capacity instead of releasing!
    const expUncertain = await expireIntention(db, owner, {
      key: key("exp_uncertain"),
      intentionId: res1.intentionId,
      expectedRevision: 2,
      now: AFTER_EXPIRY,
    });
    expect(expUncertain).toEqual({
      outcome: "held_uncertain_funds",
      fundsCertainty: "uncertain",
      reservationStillActive: true,
    });

    // Free capacity MUST still be 200 (the 300 reservation is still active)
    const snapHeld = await computeAvailableCapacity(db);
    expect(snapHeld.available_tjs_minor).toBe(200);

    // Cannot cancel-release while funds are uncertain
    const blockedCancel = await disposeIntention(db, owner, {
      key: key("bad_cancel"),
      intentionId: res1.intentionId,
      expectedRevision: 3,
      disposition: "cancelled_no_funds",
      dispositionRef: "cancel_attempt_1",
      resolvedAt: AFTER_EXPIRY.toISOString(),
    });
    expect(blockedCancel).toEqual({
      outcome: "cannot_release_uncertain_or_actual_funds",
      fundsCertainty: "uncertain",
    });

    // Actual committed disposition resolves it cleanly
    const committed = await disposeIntention(db, owner, {
      key: key("commit_1"),
      intentionId: res1.intentionId,
      expectedRevision: 3,
      disposition: "committed",
      dispositionRef: "receipt_confirmed_01",
      resolvedAt: AFTER_EXPIRY.toISOString(),
    });
    expect(committed).toEqual({
      outcome: "applied",
      state: "committed",
      reservationState: "consumed",
    });

    // Intention 2: 200 exposure, funds_certainty === 'none' -> expiry safely releases capacity
    const snapBefore2 = await computeAvailableCapacity(db);
    const res2 = await createAtomicReserveIntention(db, owner, {
      key: key("int_clean_exp"),
      expectedPoolRevision: snapBefore2.pool_revision,
      intentionKind: "salam_order_instruction",
      referenceId: "ord_clean_exp_02",
      totalExposureTjsMinor: 200,
      expiresAt: EXPIRES_ISO,
    });
    expect(res2.outcome).toBe("applied");
    if (res2.outcome !== "applied") return;

    const expClean = await expireIntention(db, owner, {
      key: key("exp_clean"),
      intentionId: res2.intentionId,
      expectedRevision: 1,
      now: AFTER_EXPIRY,
    });
    expect(expClean).toEqual({
      outcome: "expired_released",
      reservationReleased: true,
    });

    const row2 = await getPayableIntention(db, res2.intentionId);
    expect(row2?.state).toBe("expired_released");

    const snapAfterClean = await computeAvailableCapacity(db);
    expect(snapAfterClean.available_tjs_minor).toBe(500);
  });
});

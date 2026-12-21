// Step 13.1. Shop-owned stock lots, deterministic FIFO provenance, concurrent last-unit guard,
// shared automatic/manual idempotency, and A02.4 position tests (S09.04a, S09.04b).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  allocateStockFifo,
  freezeDisputedLot,
  getStockPositionForA024,
  postStockLot,
} from "../src/stock";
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

describe("Step 13.1 — Shop-owned stock lots, FIFO provenance & A02.4", () => {
  it("excludes missing title, unconfirmed buyout B, and principal-owned goods; deduplicates intake evidence", async () => {
    const noTitle = await postStockLot(db, owner, {
      key: "k_st_nt_0000000000000001",
      sku: "HSK1-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: false,
      qty: 5,
      unitCostMinor: 2000,
      intakeAt: "2026-12-01T10:00:00.000Z",
      evidenceRef: "ev-nt-1",
    });
    expect(noTitle).toEqual({ outcome: "blocked", reason: "missing_verified_title" });

    const unconfirmedB = await postStockLot(db, owner, {
      key: "k_st_ub_0000000000000002",
      sku: "HSK1-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      buyoutConfirmed: false,
      qty: 5,
      unitCostMinor: 2000,
      intakeAt: "2026-12-01T10:00:00.000Z",
      evidenceRef: "ev-ub-1",
    });
    expect(unconfirmedB).toEqual({ outcome: "blocked", reason: "unconfirmed_buyout_b" });

    const principalGoods = await postStockLot(db, owner, {
      key: "k_st_pg_0000000000000003",
      sku: "HSK1-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "principal_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 5,
      unitCostMinor: 2000,
      intakeAt: "2026-12-01T10:00:00.000Z",
      evidenceRef: "ev-pg-1",
    });
    expect(principalGoods).toEqual({
      outcome: "blocked",
      reason: "principal_owned_excluded_from_shop_stock",
    });

    const ok = await postStockLot(db, owner, {
      key: "k_st_ok_0000000000000004",
      sku: "HSK1-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 5,
      unitCostMinor: 2000,
      intakeAt: "2026-12-01T10:00:00.000Z",
      evidenceRef: "ev-ok-unique-1",
    });
    expect(ok.outcome).toBe("applied");
    if (ok.outcome !== "applied") return;

    const dup = await postStockLot(db, owner, {
      key: "k_st_dp_0000000000000005",
      sku: "HSK1-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 5,
      unitCostMinor: 2000,
      intakeAt: "2026-12-01T10:00:00.000Z",
      evidenceRef: "ev-ok-unique-1",
    });
    expect(dup).toEqual({ outcome: "duplicate_evidence", existingLotId: ok.lot.id });
  });

  it("consumes 12 units across 10@20 and 10@35 in deterministic FIFO (270 cost), excludes damaged/future/frozen lots, and deduplicates shared movementKey", async () => {
    await postStockLot(db, owner, {
      key: "k_st_l1_0000000000000001",
      sku: "HSK2-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 10,
      unitCostMinor: 20,
      intakeAt: "2026-12-01T08:00:00.000Z",
      evidenceRef: "ev-lot-1",
    });
    await postStockLot(db, owner, {
      key: "k_st_l2_0000000000000002",
      sku: "HSK2-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 10,
      unitCostMinor: 35,
      intakeAt: "2026-12-05T08:00:00.000Z",
      evidenceRef: "ev-lot-2",
    });
    // Damaged + future + disputed lots must stay excluded
    await postStockLot(db, owner, {
      key: "k_st_dm_0000000000000003",
      sku: "HSK2-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "damaged",
      titleVerified: true,
      qty: 3,
      unitCostMinor: 10,
      intakeAt: "2026-11-01T08:00:00.000Z",
      evidenceRef: "ev-lot-damaged",
    });
    const toFreeze = await postStockLot(db, owner, {
      key: "k_st_fr_0000000000000004",
      sku: "HSK2-BOOK",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 4,
      unitCostMinor: 5,
      intakeAt: "2026-11-15T08:00:00.000Z",
      evidenceRef: "ev-lot-freeze",
    });
    if (toFreeze.outcome !== "applied") throw new Error("unexpected");
    await freezeDisputedLot(db, owner, {
      key: "k_st_frz_000000000000005",
      lotId: toFreeze.lot.id,
      expectedRevision: toFreeze.lot.revision,
    });

    const sale = await allocateStockFifo(db, owner, {
      movementKey: "sale-order-12-units",
      sku: "HSK2-BOOK",
      qty: 12,
      mode: "consume",
      sourcePath: "automatic",
      referenceId: "ord-12",
      occurredAt: "2026-12-10T10:00:00.000Z",
    });
    expect(sale.outcome).toBe("applied");
    if (sale.outcome !== "applied") return;
    expect(sale.totalCostMinor).toBe(270); // 10*20 + 2*35
    expect(sale.allocations.map((a) => ({ qty: a.qty, unit: a.unitCostMinor }))).toEqual([
      { qty: 10, unit: 20 },
      { qty: 2, unit: 35 },
    ]);

    // Manual correction repeating the exact same movementKey replays once (no double movement)
    const replay = await allocateStockFifo(db, owner, {
      movementKey: "sale-order-12-units",
      sku: "HSK2-BOOK",
      qty: 12,
      mode: "consume",
      sourcePath: "manual_owner",
      referenceId: "ord-12",
      occurredAt: "2026-12-10T10:05:00.000Z",
    });
    expect(replay.outcome).toBe("replayed");

    // A02.4 position shows 8 sellable, 3 damaged, 4 disputed_frozen
    const pos = await getStockPositionForA024(db, "HSK2-BOOK");
    expect(pos.sellableQty).toBe(8);
    expect(pos.damagedQty).toBe(3);
    expect(pos.disputedFrozenQty).toBe(4);
  });

  it("yields exactly ONE movement on two concurrent attempts against the last unit", async () => {
    await postStockLot(db, owner, {
      key: "k_st_last_00000000000001",
      sku: "HSK3-LAST",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 1,
      unitCostMinor: 4000,
      intakeAt: "2026-12-01T08:00:00.000Z",
      evidenceRef: "ev-last-unit-1",
    });

    const [a, b] = await Promise.all([
      allocateStockFifo(db, owner, {
        movementKey: "race-attempt-A",
        sku: "HSK3-LAST",
        qty: 1,
        mode: "consume",
        sourcePath: "automatic",
        referenceId: "ord-race-a",
        occurredAt: "2026-12-12T10:00:00.000Z",
      }),
      allocateStockFifo(db, owner, {
        movementKey: "race-attempt-B",
        sku: "HSK3-LAST",
        qty: 1,
        mode: "consume",
        sourcePath: "a02_4",
        referenceId: "ord-race-b",
        occurredAt: "2026-12-12T10:00:00.000Z",
      }),
    ]);

    const outcomes = [a.outcome, b.outcome].sort();
    expect(outcomes).toEqual(["applied", "insufficient_stock"]);

    const pos = await getStockPositionForA024(db, "HSK3-LAST");
    expect(pos.sellableQty).toBe(0);
    expect(pos.lots[0]?.qty_consumed).toBe(1);
  });
});

it("rolls back every FIFO slice if the later lot changes inside the batch and then permits exact retry once",async()=>{
  const location="dushanbe_warehouse" as const,occurredAt="2026-12-10T10:00:00.000Z";
  for(const [i,time] of [[1,"2026-12-01T00:00:00.000Z"],[2,"2026-12-02T00:00:00.000Z"]] as const){
    expect((await postStockLot(db,owner,{key:`atomic-fifo-lot-${i}`,sku:"FIFO-RACE",location,ownershipKind:"shop_owned",
      custodyState:"sellable",titleVerified:true,qty:3,unitCostMinor:125,intakeAt:time,evidenceRef:`fifo-title-proof-${i}`})).outcome).toBe("applied");
  }
  await db.prepare(`CREATE TRIGGER fixture_fail_second_fifo BEFORE INSERT ON stock_movements
    WHEN NEW.movement_key='fifo-stock-fixture:1' BEGIN
      UPDATE stock_lots SET revision=revision+1 WHERE id=NEW.lot_id;
    END`).run();
  const input={movementKey:"fifo-stock-fixture",sku:"FIFO-RACE",qty:4,mode:"reserve" as const,sourcePath:"manual_owner" as const,location,
    referenceId:"order-fixture-for-race",occurredAt};
  expect(await allocateStockFifo(db,owner,input)).toEqual({outcome:"invalid",reason:"fifo_changed_retry"});
  expect(await db.prepare("SELECT SUM(qty_available) available,SUM(qty_reserved) reserved FROM stock_lots WHERE sku='FIFO-RACE'").first())
    .toEqual({available:6,reserved:0});
  expect(await db.prepare("SELECT count(*) n FROM stock_movements WHERE sku='FIFO-RACE'").first("n")).toBe(0);
  expect(await db.prepare("SELECT count(*) n FROM operation_journal WHERE action='stock.fifo_allocate'").first("n")).toBe(0);
  await db.prepare("DROP TRIGGER fixture_fail_second_fifo").run();
  const results=await Promise.all([allocateStockFifo(db,owner,input),allocateStockFifo(db,owner,input)]);
  expect(results.map(r=>r.outcome).sort()).toEqual(["applied","replayed"]);
  expect(await allocateStockFifo(db,owner,{...input,qty:3})).toEqual({outcome:"invalid",reason:"movement_key_reused"});
  expect(await db.prepare("SELECT SUM(qty_available) available,SUM(qty_reserved) reserved FROM stock_lots WHERE sku='FIFO-RACE'").first())
    .toEqual({available:2,reserved:4});
});

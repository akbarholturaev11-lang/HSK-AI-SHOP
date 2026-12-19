// Step 2.5: migration runner and guarded-write race against real local D1
// (Miniflare's D1, the same SQLite engine wrangler uses locally).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { guardedWrite, type GuardedWrite } from "../src/db";
import { applyMigrations, journalLookupBarrier, localD1 } from "./helpers";

let mf: Miniflare;
let db: D1Database;

// Disposable fixture tables, created by the test only (not a domain schema).
async function seedFixture(revision: number) {
  await db.batch([
    db.prepare("DROP TABLE IF EXISTS fixture_dependent"),
    db.prepare("DROP TABLE IF EXISTS fixture_item"),
    db.prepare(
      "CREATE TABLE fixture_item (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, last_operation_key TEXT, label TEXT)",
    ),
    db.prepare(
      "CREATE TABLE fixture_dependent (id INTEGER PRIMARY KEY, operation_key TEXT NOT NULL, note TEXT NOT NULL)",
    ),
    db.prepare("INSERT INTO fixture_item (id, revision, label) VALUES ('item-1', ?, 'start')").bind(
      revision,
    ),
  ]);
}

function write(key: string, label: string, expectedRevision = 4): GuardedWrite {
  return {
    table: "fixture_item",
    id: "item-1",
    expectedRevision,
    operation: { key, actor: "test-actor", action: "fixture.relabel", payloadHash: `h:${label}` },
    credentialId: null,
    set: { label },
    dependents: [{ table: "fixture_dependent", values: { operation_key: key, note: label } }],
  };
}

async function counts() {
  const item = await db
    .prepare("SELECT revision, label, last_operation_key FROM fixture_item WHERE id = 'item-1'")
    .first<{ revision: number; label: string; last_operation_key: string | null }>();
  const journal = await db.prepare("SELECT COUNT(*) AS n FROM operation_journal").first<{ n: number }>();
  const deps = await db.prepare("SELECT COUNT(*) AS n FROM fixture_dependent").first<{ n: number }>();
  return { item, journal: journal?.n, deps: deps?.n };
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

// Dispose every instance created in beforeEach, not only the last one.
afterEach(async () => {
  await mf?.dispose();
});

describe("2.5 migrations", () => {
  it("applies on a fresh database and is a no-op on rerun", async () => {
    const { db: fresh, mf: m } = await localD1();
    expect(await applyMigrations(fresh)).toEqual(["0001_operation_journal.sql", "0002_auth_credentials.sql", "0003_operator_auth.sql", "0004_evidence_audit.sql", "0005_operation_results_outbox.sql", "0006_dispatch_queue.sql", "0007_agent_jobs.sql", "0008_recovery.sql", "0009_catalog.sql", "0010_catalog_sources.sql", "0011_catalog_bundles.sql", "0012_offer_destination.sql", "0013_owner_bridge.sql", "0014_sku_media.sql", "0015_source_costing.sql", "0016_customer_auth.sql", "0017_customer_auth_reconcile.sql", "0018_miniapp_launch_replay.sql", "0019_notification_channels.sql", "0020_bot_chat_pairing.sql", "0021_web_push_subscriptions.sql", "0022_customer_profile_favorites_addresses.sql", "0023_account_deletion_lifecycle.sql", "0024_notification_inbox.sql", "0025_bot_menu_support.sql", "0026_order_intents.sql", "0027_quotes.sql", "0028_payment_receipts.sql", "0040_finance_ledger.sql", "0041_finance_capacity.sql", "0042_carriers.sql", "0043_fx_and_quotes.sql", "0044_atomic_reserve_intentions.sql", "0045_receiving_and_instructions.sql", "0046_payment_reconciliation.sql", "0047_payment_commit_and_procurement_guard.sql", "0048_procurement_purchases.sql", "0049_logistics_batches.sql", "0050_logistics_release.sql", "0051_logistics_delivery.sql", "0052_logistics_receipt.sql", "0053_return_cases.sql", "0054_refund_payouts.sql", "0055_stock_lots.sql", "0056_laklak_facts.sql"]);
    expect(await applyMigrations(fresh)).toEqual([]);
    const t = await fresh
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'operation_journal'")
      .first();
    expect(t).not.toBeNull();
    await m.dispose();
  });

  it("starts empty", async () => {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM operation_journal").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });
});

describe("2.5 guarded write", () => {
  it("same-key race, same payload: one applies, the other replays", async () => {
    await seedFixture(4);
    const wrap = journalLookupBarrier(2);
    const clientA = wrap((await mf.getD1Database("SHOP_DB")) as unknown as D1Database);
    const clientB = wrap((await mf.getD1Database("SHOP_DB")) as unknown as D1Database);
    const [a, b] = await Promise.all([
      guardedWrite(clientA, write("op_samekey00000000", "same")),
      guardedWrite(clientB, write("op_samekey00000000", "same")),
    ]);
    expect([a.outcome, b.outcome].sort()).toEqual(["applied", "replayed"]);
    expect(a.outcome === "applied" ? b : a).toEqual({ outcome: "replayed", revision: 5 });
    const c = await counts();
    expect(c.item).toEqual({ revision: 5, label: "same", last_operation_key: "op_samekey00000000" });
    expect(c.journal).toBe(1);
    expect(c.deps).toBe(1);
  });

  it("same-key race, different payload: one applies, the other is key_reused", async () => {
    await seedFixture(4);
    const wrap = journalLookupBarrier(2);
    const clientA = wrap((await mf.getD1Database("SHOP_DB")) as unknown as D1Database);
    const clientB = wrap((await mf.getD1Database("SHOP_DB")) as unknown as D1Database);
    const [a, b] = await Promise.all([
      guardedWrite(clientA, write("op_samekey00000000", "from-a")),
      guardedWrite(clientB, write("op_samekey00000000", "from-b")),
    ]);
    expect([a.outcome, b.outcome].sort()).toEqual(["applied", "key_reused"]);
    const winnerLabel = a.outcome === "applied" ? "from-a" : "from-b";
    const c = await counts();
    expect(c.item).toEqual({
      revision: 5,
      label: winnerLabel,
      last_operation_key: "op_samekey00000000",
    });
    expect(c.journal).toBe(1);
    expect(c.deps).toBe(1);
  });

  it.each(["", "short", "op with spaces 0000", "x".repeat(129)])(
    "rejects invalid operation key %j before touching the database",
    async (key) => {
      await seedFixture(4);
      let touched = 0;
      const spy = new Proxy(db, {
        get(target, prop, receiver) {
          if (prop === "prepare" || prop === "batch" || prop === "exec") touched += 1;
          return Reflect.get(target, prop, receiver) as unknown;
        },
      });
      await expect(guardedWrite(spy, write(key, "bad"))).rejects.toThrow(/invalid operation key/);
      expect(touched).toBe(0);
      const c = await counts();
      expect(c.item?.revision).toBe(4);
      expect(c.journal).toBe(0);
      expect(c.deps).toBe(0);
    },
  );

  it("race: two operations against revision 4 from independent clients, one wins", async () => {
    await seedFixture(4);
    const clientA = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const clientB = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const [a, b] = await Promise.all([
      guardedWrite(clientA, write("op_aaaaaaaaaaaaaaaa", "from-a")),
      guardedWrite(clientB, write("op_bbbbbbbbbbbbbbbb", "from-b")),
    ]);
    const outcomes = [a.outcome, b.outcome].sort();
    expect(outcomes).toEqual(["applied", "conflict"]);
    const winner = a.outcome === "applied" ? "op_aaaaaaaaaaaaaaaa" : "op_bbbbbbbbbbbbbbbb";
    const c = await counts();
    expect(c.item?.revision).toBe(5);
    expect(c.item?.last_operation_key).toBe(winner);
    expect(c.journal).toBe(1);
    expect(c.deps).toBe(1);
  });

  it("a losing guard commits zero dependent rows", async () => {
    await seedFixture(4);
    const stale = await guardedWrite(db, write("op_stale000000000000", "stale", 3));
    expect(stale).toEqual({ outcome: "conflict" });
    const c = await counts();
    expect(c).toEqual({
      item: { revision: 4, label: "start", last_operation_key: null },
      journal: 0,
      deps: 0,
    });
  });

  it("a replay of the winner returns the prior result and adds nothing", async () => {
    await seedFixture(4);
    const first = await guardedWrite(db, write("op_winner0000000000", "x"));
    expect(first).toEqual({ outcome: "applied", revision: 5 });
    const again = await guardedWrite(db, write("op_winner0000000000", "x"));
    expect(again).toEqual({ outcome: "replayed", revision: 5 });
    const c = await counts();
    expect(c.item?.revision).toBe(5);
    expect(c.journal).toBe(1);
    expect(c.deps).toBe(1);
  });

  it("a changed payload under the same key conflicts with no effect", async () => {
    await seedFixture(4);
    await guardedWrite(db, write("op_winner0000000000", "x"));
    const changed = await guardedWrite(db, write("op_winner0000000000", "y"));
    expect(changed).toEqual({ outcome: "key_reused" });
    const c = await counts();
    expect(c.item?.label).toBe("x");
    expect(c.deps).toBe(1);
  });

  it("an empty state (missing row) is a conflict with no writes", async () => {
    await seedFixture(4);
    const res = await guardedWrite(db, { ...write("op_missing000000000", "z"), id: "item-404" });
    expect(res).toEqual({ outcome: "conflict" });
    const c = await counts();
    expect(c.journal).toBe(0);
    expect(c.deps).toBe(0);
  });

  it("rejects unsafe identifiers before touching the database", async () => {
    await seedFixture(4);
    await expect(
      guardedWrite(db, { ...write("op_inject00000000000", "z"), table: "fixture_item; DROP TABLE x" }),
    ).rejects.toThrow(/unsafe identifier/);
  });
});

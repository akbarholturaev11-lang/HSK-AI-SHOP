import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import { projectCommittedShopOrderNotices } from "../src/notifications/order-projector";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { planDeliveries, RESOLVERS } from "../src/outbox/dispatch";

let mf: Miniflare;
let db: D1Database;
const BEFORE = "2026-12-19T08:00:00.000Z";
const DURING = "2026-12-19T10:00:00.000Z";
const NOW = new Date("2026-12-19T11:00:00.000Z");

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});
afterEach(async () => { await mf?.dispose(); });

it("never projects a missing canonical business fact or backfills before the cutoff", async () => {
  const allKinds = ["quote_ready", "funds_confirmed", "purchased", "parcel_dispatched",
    "delivery_delayed", "ready_for_pickup", "refund_completed"];
  for (const [i, kind] of allKinds.entries()) {
    const op = `source_fixture_${i}`;
    const resource = `fixture_${i}`;
    await db.batch([
      db.prepare(`INSERT INTO operation_journal
        (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
        VALUES (?, 'fixture', 'fixture', 'fixture', 'fixture', ?, 0, 1)`).bind(op, resource),
      db.prepare(`INSERT INTO outbox_events (operation_key, event_type, resource_type, resource_id, payload, created_at)
        VALUES (?, ?, 'fixture', ?, ?, ?)`).bind(op, SHOP_CUSTOMER_NOTICE_SOURCE, resource, JSON.stringify({ kind }), i === 0 ? BEFORE : DURING),
    ]);
  }
  expect(await planDeliveries(db, RESOLVERS, NOW, 25)).toBe(0);
  expect(await projectCommittedShopOrderNotices(db, NOW, BEFORE)).toEqual({ projected: 0, withheld: allKinds.length });
  expect(await projectCommittedShopOrderNotices(db, NOW, BEFORE)).toEqual({ projected: 0, withheld: 0 });
  expect(await db.prepare("SELECT count(*) n FROM customer_inbox_notifications").first("n")).toBe(0);

  const lateFlag = "before_cutoff_fixture";
  await db.batch([
    db.prepare(`INSERT INTO operation_journal
      (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
      VALUES (?, 'fixture', 'fixture', 'fixture', 'fixture', ?, 0, 1)`).bind(lateFlag, lateFlag),
    db.prepare(`INSERT INTO outbox_events (operation_key, event_type, resource_type, resource_id, payload, created_at)
      VALUES (?, ?, 'fixture', ?, ?, ?)`).bind(lateFlag, SHOP_CUSTOMER_NOTICE_SOURCE, lateFlag, '{"kind":"quote_ready"}', BEFORE),
  ]);
  expect(await projectCommittedShopOrderNotices(db, NOW, DURING)).toEqual({ projected: 0, withheld: 0 });
  expect(await db.prepare("SELECT planned_at FROM outbox_events WHERE operation_key = ?").bind(lateFlag).first("planned_at")).toBeNull();
});

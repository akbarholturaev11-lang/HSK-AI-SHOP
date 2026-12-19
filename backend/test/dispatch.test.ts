// Step 3.5: shared dispatch queue. Real local D1 (Miniflare); senders are
// in-test fakes that count provider calls.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import {
  RESOLVERS,
  backoffMs,
  claim,
  complete,
  dueDeliveries,
  planDeliveries,
  runDispatch,
  type Delivery,
  type LookupOutcome,
  type Resolver,
  type SendOutcome,
  type Sender,
} from "../src/outbox/dispatch";
import { applyMigrations, localD1 } from "./helpers";

let mf: Miniflare;
let db: D1Database;
const T0 = new Date("2026-12-18T00:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});
afterEach(async () => {
  await mf?.dispose();
});

async function seedEvent(n: number): Promise<number> {
  const key = `op-key-${String(n).padStart(4, "0")}-xxxxxxxx`;
  await db
    .prepare(
      "INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision) VALUES (?, 'owner:op-1', 'shop.set_pause', 'h', 'pause', 'new_orders', 0, 1)",
    )
    .bind(key)
    .run();
  const row = await db
    .prepare("INSERT INTO outbox_events (operation_key, event_type, resource_type, resource_id, payload) VALUES (?, 'shop.pause_changed', 'pause', 'new_orders', '{}') RETURNING id")
    .bind(key)
    .first<{ id: number }>();
  if (row === null) throw new Error("seed failed");
  return row.id;
}

const toOwner: Record<string, Resolver> = {
  "shop.pause_changed": () => [
    { recipient: "owner:op-1", channel: "telegram" },
    { recipient: "owner:op-1", channel: "web" },
  ],
};

class FakeSender implements Sender {
  sends: string[] = [];
  lookups: string[] = [];
  delivered = new Set<string>();
  constructor(
    private onSend: (d: Delivery, n: number) => SendOutcome | "hang" | "throw-after-delivery" = () => ({ status: "sent", receipt: "r-1" }),
    private onLookup: (d: Delivery) => LookupOutcome | null = () => null,
  ) {}
  send(d: Delivery, signal: AbortSignal): Promise<SendOutcome> {
    this.sends.push(d.operation_key);
    const out = this.onSend(d, this.sends.length);
    if (out === "hang") {
      // The provider received it, then the answer never came back.
      this.delivered.add(d.operation_key);
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    if (out === "throw-after-delivery") {
      this.delivered.add(d.operation_key);
      return Promise.reject(new Error("socket closed"));
    }
    if (out.status === "sent") this.delivered.add(d.operation_key);
    return Promise.resolve(out);
  }
  lookup(d: Delivery): Promise<LookupOutcome> {
    this.lookups.push(d.operation_key);
    const forced = this.onLookup(d);
    if (forced !== null) return Promise.resolve(forced);
    return Promise.resolve(this.delivered.has(d.operation_key) ? { status: "sent", receipt: "r-found" } : { status: "not_sent" });
  }
}

async function states(): Promise<Record<string, string>> {
  const rows = await db.prepare("SELECT channel, state FROM dispatch_deliveries ORDER BY channel").all<{ channel: string; state: string }>();
  return Object.fromEntries(rows.results.map((r) => [r.channel, r.state]));
}

describe("planning", () => {
  it("plans one delivery per event, recipient and channel, even when planned twice", async () => {
    const id = await seedEvent(1);
    expect(await planDeliveries(db, toOwner, T0, 10)).toBe(1);
    await db.prepare("UPDATE outbox_events SET planned_at = NULL WHERE id = ?").bind(id).run();
    expect(await planDeliveries(db, toOwner, T0, 10)).toBe(1);
    const n = await db.prepare("SELECT COUNT(*) AS n FROM dispatch_deliveries").first<{ n: number }>();
    expect(n?.n).toBe(2);
    await expect(
      db
        .prepare("INSERT INTO dispatch_deliveries (id, event_id, recipient, channel, operation_key, next_attempt_at) VALUES ('dl_duplicate_row', ?, 'owner:op-1', 'web', 'dlk_other_key_000000', ?)")
        .bind(id, T0.toISOString())
        .run(),
    ).rejects.toThrow(/UNIQUE/);
  });

  it("marks an event planned when nobody is to be told, and every event type has a resolver", async () => {
    await seedEvent(1);
    await planDeliveries(db, RESOLVERS, T0, 10);
    const e = await db.prepare("SELECT planned_at FROM outbox_events").first<{ planned_at: string | null }>();
    expect(e?.planned_at).toBe(T0.toISOString());
    expect(await db.prepare("SELECT COUNT(*) AS n FROM dispatch_deliveries").first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("with no sender registered, nothing is claimed or sent", async () => {
    await seedEvent(1);
    const s = await runDispatch(db, { senders: {}, resolvers: toOwner, now: T0 });
    expect(s.planned).toBe(1);
    expect(s.sent).toBe(0);
    expect(await states()).toEqual({ telegram: "PENDING", web: "PENDING" });
  });
});

describe("sending", () => {
  it("sends each delivery once and keeps the provider receipt", async () => {
    await seedEvent(1);
    const tg = new FakeSender();
    const web = new FakeSender();
    const s = await runDispatch(db, { senders: { telegram: tg, web }, resolvers: toOwner, now: T0 });
    expect(s.sent).toBe(2);
    expect(await states()).toEqual({ telegram: "SENT", web: "SENT" });
    await runDispatch(db, { senders: { telegram: tg, web }, resolvers: toOwner, now: at(3_600_000) });
    expect(tg.sends.length + web.sends.length).toBe(2);
    const r = await db.prepare("SELECT provider_receipt_ref, attempts FROM dispatch_deliveries WHERE channel = 'web'").first();
    expect(r).toEqual({ provider_receipt_ref: "r-1", attempts: 1 });
  });

  it("retries a retryable failure with backoff and stops at the attempt limit", async () => {
    await seedEvent(1);
    const tg = new FakeSender(() => ({ status: "retryable", code: "rate_limited" }));
    let now = T0;
    for (let i = 0; i < 8; i += 1) {
      await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now });
      now = new Date(now.getTime() + backoffMs(i + 1));
    }
    expect(tg.sends.length).toBe(5);
    const r = await db.prepare("SELECT state, attempts, last_error_code FROM dispatch_deliveries WHERE channel = 'telegram'").first();
    expect(r).toEqual({ state: "FAILED", attempts: 5, last_error_code: "rate_limited" });
  });

  it("does not retry before the backoff has passed", async () => {
    await seedEvent(1);
    const tg = new FakeSender(() => ({ status: "retryable", code: "rate_limited" }));
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: T0 });
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(backoffMs(1) - 1) });
    expect(tg.sends.length).toBe(1);
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(backoffMs(1)) });
    expect(tg.sends.length).toBe(2);
  });

  it("a permanent failure is final and keeps no free-text error", async () => {
    await seedEvent(1);
    const tg = new FakeSender(() => ({ status: "failed", code: "Chat not found: owner said hi" }));
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: T0 });
    const r = await db.prepare("SELECT state, last_error_code FROM dispatch_deliveries WHERE channel = 'telegram'").first();
    expect(r).toEqual({ state: "FAILED", last_error_code: "provider_error" });
  });

  it("one failing channel does not resend a channel that already succeeded", async () => {
    await seedEvent(1);
    const tg = new FakeSender(() => ({ status: "retryable", code: "timeout" }));
    const web = new FakeSender();
    await runDispatch(db, { senders: { telegram: tg, web }, resolvers: toOwner, now: T0 });
    await runDispatch(db, { senders: { telegram: tg, web }, resolvers: toOwner, now: at(backoffMs(1)) });
    expect(web.sends.length).toBe(1);
    expect(tg.sends.length).toBe(2);
  });

  it("a delivery that is no longer eligible is suppressed, never sent", async () => {
    await seedEvent(1);
    const web = new FakeSender();
    const s = await runDispatch(db, { senders: { web }, resolvers: toOwner, now: T0, eligible: () => false });
    expect(s.suppressed).toBe(1);
    expect(web.sends.length).toBe(0);
    expect((await states()).web).toBe("SUPPRESSED");
  });
});

describe("unknown results", () => {
  it("a timeout after the provider received it enters reconciliation, which finds it without a second send", async () => {
    await seedEvent(1);
    const tg = new FakeSender(() => "hang");
    const s = await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: T0, sendTimeoutMs: 20 });
    expect(s.unknown).toBe(1);
    expect((await states()).telegram).toBe("UNKNOWN");
    const next = await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(60_000) });
    expect(next.reconciled).toBe(1);
    expect(tg.sends.length).toBe(1);
    expect(tg.lookups.length).toBe(1);
    const r = await db.prepare("SELECT state, provider_receipt_ref FROM dispatch_deliveries WHERE channel = 'telegram'").first();
    expect(r).toEqual({ state: "SENT", provider_receipt_ref: "r-found" });
  });

  it("an exception after submission is unknown, and an unclear lookup keeps holding", async () => {
    await seedEvent(1);
    const tg = new FakeSender(() => "throw-after-delivery", () => ({ status: "unknown" }));
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: T0 });
    for (let i = 1; i <= 3; i += 1) await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(i * 3_600_000) });
    expect(tg.sends.length).toBe(1);
    expect(tg.lookups.length).toBe(3);
    expect((await states()).telegram).toBe("UNKNOWN");
  });

  it("an unknown the provider confirms was not sent goes back to the queue", async () => {
    await seedEvent(1);
    let first = true;
    const tg = new FakeSender(() => {
      if (first) {
        first = false;
        return "hang";
      }
      return { status: "sent", receipt: "r-2" };
    }, () => ({ status: "not_sent" }));
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: T0, sendTimeoutMs: 20 });
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(60_000) });
    expect(tg.sends.length).toBe(2);
    expect((await states()).telegram).toBe("SENT");
  });

  it("a restart mid-send never sends a second time: the stuck send becomes unknown", async () => {
    await seedEvent(1);
    await planDeliveries(db, toOwner, T0, 10);
    const [d] = await dueDeliveries(db, ["telegram"], T0, 10);
    if (d === undefined) throw new Error("no delivery");
    // Claimed and handed to the provider, then the worker died.
    expect(await claim(db, d, T0)).not.toBeNull();
    const tg = new FakeSender();
    tg.delivered.add(d.operation_key);
    const early = await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(60_000) });
    expect(early.expired).toBe(0);
    expect(tg.sends.length).toBe(0);
    const late = await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(10 * 60_000) });
    expect(late.expired).toBe(1);
    await runDispatch(db, { senders: { telegram: tg }, resolvers: toOwner, now: at(11 * 60_000) });
    expect(tg.sends.length).toBe(0);
    const r = await db.prepare("SELECT state, provider_receipt_ref FROM dispatch_deliveries WHERE channel = 'telegram'").first();
    expect(r).toEqual({ state: "SENT", provider_receipt_ref: "r-found" });
  });

  it("the claim token fences a late or duplicate completion", async () => {
    await seedEvent(1);
    await planDeliveries(db, toOwner, T0, 10);
    const [d] = await dueDeliveries(db, ["telegram"], T0, 10);
    if (d === undefined) throw new Error("no delivery");
    const token = await claim(db, d, T0);
    if (token === null) throw new Error("no claim");
    expect(await claim(db, d, T0)).toBeNull();
    expect(await complete(db, d, "clm_stale", { status: "sent", receipt: "r-x" }, T0)).toBe(false);
    expect(await complete(db, d, token, { status: "sent", receipt: "r-1" }, T0)).toBe(true);
    expect(await complete(db, d, token, { status: "failed", code: "late" }, T0)).toBe(false);
    expect((await states()).telegram).toBe("SENT");
  });
});

describe("bounded work", () => {
  it("a run touches at most one batch and leaves deliveries that are not due alone", async () => {
    for (let i = 0; i < 30; i += 1) await seedEvent(i);
    const web = new FakeSender();
    const first = await runDispatch(db, { senders: { web }, resolvers: toOwner, now: T0, batch: 10 });
    expect(first.planned).toBe(10);
    expect(first.sent).toBe(10);
    await db.prepare("UPDATE dispatch_deliveries SET next_attempt_at = ? WHERE state = 'PENDING'").bind(at(3_600_000).toISOString()).run();
    const second = await runDispatch(db, { senders: { web }, resolvers: toOwner, now: at(1), batch: 10 });
    expect(second.planned).toBe(10);
    expect(second.sent).toBe(10);
    expect(web.sends.length).toBe(20);
  });

  it("due, sending, unknown and unplanned reads use their partial indexes, not a table scan", async () => {
    const plans: string[] = [];
    const explain = async (sql: string, ...args: unknown[]) => {
      const rows = await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...args).all<{ detail: string }>();
      plans.push(rows.results.map((r) => r.detail).join(" | "));
    };
    await explain("SELECT id FROM dispatch_deliveries WHERE state = 'PENDING' AND next_attempt_at <= ? ORDER BY next_attempt_at, id LIMIT 10", T0.toISOString());
    await explain("SELECT id FROM dispatch_deliveries WHERE state = 'SENDING' AND sending_since <= ? ORDER BY sending_since, id LIMIT 10", T0.toISOString());
    await explain("SELECT id FROM dispatch_deliveries WHERE state = 'UNKNOWN' ORDER BY updated_at, id LIMIT 10");
    await explain("SELECT id FROM outbox_events WHERE planned_at IS NULL ORDER BY id LIMIT 10");
    expect(plans[0]).toMatch(/dispatch_due/);
    expect(plans[1]).toMatch(/dispatch_sending/);
    expect(plans[2]).toMatch(/dispatch_unknown/);
    expect(plans[3]).toMatch(/outbox_events_unplanned/);
    for (const p of plans) expect(p).not.toMatch(/^SCAN dispatch_deliveries$|^SCAN outbox_events$/);
  });

  it("the database refuses a sending row without a claim and a sent row without a time", async () => {
    const id = await seedEvent(1);
    const insert = (state: string, extra = "") =>
      db
        .prepare(`INSERT INTO dispatch_deliveries (id, event_id, recipient, channel, operation_key, next_attempt_at, state${extra ? ", " + extra : ""}) VALUES ('dl_constraint_row', ?, 'r', 'web', 'dlk_constraint_test_0', ?, ?${extra ? ", 'x'" : ""})`)
        .bind(id, T0.toISOString(), state)
        .run();
    await expect(insert("SENDING")).rejects.toThrow(/CHECK/);
    await expect(insert("SENT")).rejects.toThrow(/CHECK/);
    await expect(insert("DONE")).rejects.toThrow(/CHECK/);
    await insert("PENDING");
  });
});

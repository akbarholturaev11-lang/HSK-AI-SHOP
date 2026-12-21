import { Hono } from "hono";
import { expect, it } from "vitest";
import type { AppEnv } from "../src/http";
import { ownerCommerce } from "../src/routes/owner-commerce";
import { localD1, testEnvBindings } from "./helpers";

// Reader regression fixture only. It projects already-existing facts; separate
// integration tests use actual auth/issue guards to create C07 instructions.
it("filters an exact older Custom instruction before the recent limit and stays owner-only", async () => {
  const { mf, db } = await localD1();
  const route = "/api/v1/owner/custom-commerce/payments";
  try {
    await db.batch([
      db.prepare("CREATE TABLE orders (order_ref TEXT PRIMARY KEY, order_kind TEXT NOT NULL)"),
      db.prepare("CREATE TABLE payment_instructions (id TEXT PRIMARY KEY, order_ref TEXT NOT NULL UNIQUE, currency TEXT NOT NULL, exact_amount_tjs_minor INTEGER NOT NULL, payment_state TEXT NOT NULL, expires_at TEXT NOT NULL, issued_at TEXT NOT NULL, screen_code TEXT NOT NULL, snap_account_or_card TEXT NOT NULL)"),
      db.prepare("CREATE TABLE bank_reconciliation_transactions (instruction_id TEXT NOT NULL, currency TEXT NOT NULL, amount_minor INTEGER NOT NULL, received_at TEXT NOT NULL, bank_reference TEXT NOT NULL)"),
    ]);
    const row = (i: number) => {
      const ref = `HSK-READER-${i}`;
      return [
        db.prepare("INSERT INTO orders VALUES (?, ?)").bind(ref, i === 52 ? "china_catalog" : "custom_inquiry"),
        db.prepare("INSERT INTO payment_instructions VALUES (?, ?, 'TJS', ?, 'receipt_submitted_pending_owner', ?, ?, 'C07', 'PRIVATE-FIXTURE-ACCOUNT')").bind("pin_reader_" + i, ref, 1000 + i, "2030-01-02", new Date(Date.UTC(2026, 11, 19, 10, 0, i)).toISOString()),
      ];
    };
    await db.batch(Array.from({ length: 53 }, (_, i) => row(i)).flat());
    await db.prepare("INSERT INTO bank_reconciliation_transactions VALUES ('pin_reader_0', 'TJS', 300, '2026-12-20T01:00:00Z', 'PRIVATE-FIXTURE-REFERENCE')").run();

    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      const kind = c.req.header("X-Fixture-Principal");
      if (kind === "owner" || kind === "agent") c.set("principal", {
        kind, ref: "fixture_reader", credentialId: "fixture_read_only", expiresAt: "2030-01-01T00:00:00Z", scopes: [],
      });
      await next();
    });
    app.route("/api/v1/owner", ownerCommerce);
    const read = (query: string, kind = "owner") => app.request(route + query, {
      headers: { "X-Fixture-Principal": kind },
    }, testEnvBindings({ SHOP_DB: db }));

    expect((await read("?record=HSK-READER-0", "agent")).status).toBe(403);
    const list = await (await read("")).json() as { items: { order_ref: string }[] };
    expect(list.items).toHaveLength(50);
    expect(list.items.some(({ order_ref }) => order_ref === "HSK-READER-0")).toBe(false);

    const exact = await read("?record=HSK-READER-0");
    expect(exact.status).toBe(200);
    const raw = await exact.text();
    expect(JSON.parse(raw)).toEqual({ items: [{
      order_ref: "HSK-READER-0", currency: "TJS", due_minor: 1000, payment_state: "receipt_submitted_pending_owner",
      expires_at: "2030-01-02", verified_minor: 300, received_at: "2026-12-20T01:00:00Z",
    }] });
    expect(raw).not.toMatch(/PRIVATE-FIXTURE|pin_reader/);
    expect(await (await read("?record=HSK-READER-52")).json()).toEqual({ items: [] });
    expect((await read("?record=bad%2Fref")).status).toBe(400);
    expect((await read("?record=HSK-READER-0&record=HSK-READER-1")).status).toBe(400);
  } finally {
    await mf.dispose();
  }
});

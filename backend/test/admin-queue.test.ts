// Step 14.3. A03.1 Single owner actionable queue projection tests (S11.03a, S07.03a).
import { describe, expect, it } from "vitest";
import type { Principal } from "../src/auth/policy";
import { OwnerActionQueue } from "../src/admin/queue";

const OWNER: Principal = {
  kind: "owner",
  ref: "akbarshoh",
  credentialId: "c_owner",
  expiresAt: "2027-01-01T00:00:00.000Z",
  scopes: [],
};

const AGENT: Principal = {
  kind: "agent",
  ref: "ops-agent",
  credentialId: "c_agent",
  expiresAt: "2027-01-01T00:00:00.000Z",
  scopes: [],
};

describe("Step 14.3 — A03.1 Single owner actionable queue", () => {
  it("deduplicates repeated events into one row and orders by urgency then age", () => {
    const q = new OwnerActionQueue();

    q.ingest({
      actionableId: "pay:ord-2",
      category: "payment_confirm",
      urgency: "normal",
      occurredAt: "2026-12-19T08:00:00.000Z",
      title: "Confirm receipt ord-2",
      domainHandlerId: "payments.reconcile",
      entityRef: "ord-2",
    });
    // Repeated event for same actionableId creates ONE row (increments eventCount)
    q.ingest({
      actionableId: "pay:ord-2",
      category: "payment_confirm",
      urgency: "normal",
      occurredAt: "2026-12-19T08:05:00.000Z",
      title: "Confirm receipt ord-2",
      domainHandlerId: "payments.reconcile",
      entityRef: "ord-2",
    });
    q.ingest({
      actionableId: "exc:rf-1",
      category: "exception_reconcile",
      urgency: "critical",
      occurredAt: "2026-12-19T09:00:00.000Z",
      title: "Refund payout rf-1",
      domainHandlerId: "refunds.confirm_transfer",
      entityRef: "rf-1",
    });
    q.ingest({
      actionableId: "buy:ord-1",
      category: "procurement_buy",
      urgency: "high",
      occurredAt: "2026-12-19T07:00:00.000Z",
      title: "Purchase ord-1",
      domainHandlerId: "procurement.record_purchase",
      entityRef: "ord-1",
    });

    const open = q.listOpen();
    expect(open).toHaveLength(3);
    expect(open.map((i) => i.actionableId)).toEqual(["exc:rf-1", "buy:ord-1", "pay:ord-2"]);
    expect(q.get("pay:ord-2")?.eventCount).toBe(2);
    expect(q.get("pay:ord-2")?.isSecondFinancialAuthority).toBe(false);
  });

  it("retains item on failure, advances once on success, and rejects non-owner or wrong domain handler", async () => {
    const q = new OwnerActionQueue();
    q.ingest({
      actionableId: "pay:ord-9",
      category: "payment_confirm",
      urgency: "high",
      occurredAt: "2026-12-19T08:00:00.000Z",
      title: "Confirm receipt ord-9",
      domainHandlerId: "payments.reconcile",
      entityRef: "ord-9",
    });

    // Non-owner blocked
    expect(
      await q.execute("pay:ord-9", AGENT, "payments.reconcile", async () => ({ ok: true }), "2026-12-19T08:10:00.000Z"),
    ).toEqual({ outcome: "forbidden" });

    // Wrong domain handler rejected
    expect(
      await q.execute("pay:ord-9", OWNER, "procurement.record_purchase", async () => ({ ok: true }), "2026-12-19T08:10:00.000Z"),
    ).toEqual({ outcome: "invalid_handler" });

    // Failure retains item in open queue
    const failed = await q.execute(
      "pay:ord-9",
      OWNER,
      "payments.reconcile",
      async () => ({ ok: false, reason: "bank_statement_pending" }),
      "2026-12-19T08:11:00.000Z",
    );
    expect(failed.outcome).toBe("retained_on_failure");
    expect(q.listOpen()).toHaveLength(1);
    expect(q.get("pay:ord-9")?.lastFailureReason).toBe("bank_statement_pending");

    // Success advances ONCE
    let handlerCalls = 0;
    const ok = await q.execute(
      "pay:ord-9",
      OWNER,
      "payments.reconcile",
      async () => {
        handlerCalls += 1;
        return { ok: true };
      },
      "2026-12-19T08:12:00.000Z",
    );
    expect(ok.outcome).toBe("completed");
    expect(q.listOpen()).toHaveLength(0);

    // Replay returns already_completed without invoking domain handler a second time
    const second = await q.execute(
      "pay:ord-9",
      OWNER,
      "payments.reconcile",
      async () => {
        handlerCalls += 1;
        return { ok: true };
      },
      "2026-12-19T08:13:00.000Z",
    );
    expect(second.outcome).toBe("already_completed");
    expect(handlerCalls).toBe(1);
  });
});

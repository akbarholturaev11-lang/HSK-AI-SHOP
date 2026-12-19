// Step 9.4: Quote expiry deadline, ON/OFF renewal, concurrent worker race,
// and unresolved-funds hold D1 tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import {
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import { submitCustomInquiry } from "../src/inquiry";
import {
  acceptQuoteVersion,
  issueQuoteVersion,
  listQuoteVersionsForOrder,
  processExpiredQuote,
  setQuoteAutoRenew,
} from "../src/quotes";

let mf: Miniflare;
let db: D1Database;

const BASE_NOW = new Date("2026-12-19T08:00:00.000Z");

async function seedCustomerAndQuote(
  customerId: string,
  intentKey: string,
  autoRenew = true,
) {
  const nowIso = BASE_NOW.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (
         id, status, terms_version, privacy_version, acknowledged_at,
         min_revocation_epoch, created_at, updated_at
       ) VALUES (?, 'active', 'terms-v1', 'privacy-v1', ?, 0, ?, ?)`,
    )
    .bind(customerId, nowIso, nowIso, nowIso)
    .run();

  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "telegram",
      destinationKey: `tg_${customerId}`,
      evidenceRef: `ev_${customerId}`,
      evidenceProof: `proof_${customerId}`,
    },
    BASE_NOW,
  );
  if (!staged.staged) throw new Error(`stage failed: ${staged.errorCode}`);
  const verified = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `ver_${customerId}`,
      verificationProof: `vproof_${customerId}`,
    },
    BASE_NOW,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);

  const inquiry = await submitCustomInquiry(
    db,
    {
      customerId,
      intentKey,
      originHost: "browser",
      description: "Китоби HSK 5",
      quantity: 1,
    },
    new Date("2026-12-19T09:00:00.000Z"),
  );
  if (!inquiry.ok) throw new Error(`inquiry failed: ${inquiry.errorCode}`);

  const issued = await issueQuoteVersion(db, {
    orderId: inquiry.order.id,
    actorType: "owner",
    actorId: "owner_1",
    operationKey: `op_issue_${intentKey}`,
    sourceEvidenceRef: "ev_sup_94",
    sourceUnitCostMinor: 3000,
    sourceCurrency: "CNY",
    costVerified: true,
    quotedTotalTjsMinor: 15000,
    expiryHours: 24,
    autoRenew,
    now: new Date("2026-12-19T10:00:00.000Z"),
  });
  if (!issued.ok) throw new Error(`issue failed: ${issued.outcome}`);
  return { orderId: inquiry.order.id, quote: issued.quote };
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.4 Quote expiry, ON/OFF renewal and unresolved-funds hold", () => {
  it("keeps the original 24h deadline after acceptance and creates at most one revision when two renewal workers race", async () => {
    const { orderId, quote } = await seedCustomerAndQuote("cust_q94_01", "iq_q94_race_01", true);
    expect(quote.issuedAt).toBe("2026-12-19T10:00:00.000Z");
    expect(quote.expiresAt).toBe("2026-12-20T10:00:00.000Z");

    // Accept at 22:00 UTC -> deadline MUST stay 2026-12-20T10:00:00.000Z.
    const accepted = await acceptQuoteVersion(db, {
      orderId,
      quoteId: quote.id,
      customerId: "cust_q94_01",
      operationKey: "op_accept_q94_01",
      now: new Date("2026-12-19T22:00:00.000Z"),
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.quote.status).toBe("accepted");
    expect(accepted.quote.acceptedAt).toBe("2026-12-19T22:00:00.000Z");
    expect(accepted.quote.expiresAt).toBe("2026-12-20T10:00:00.000Z");

    // Race two renewal workers after 10:00 UTC next day.
    const dbA = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const dbB = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const expiryNow = new Date("2026-12-20T10:05:00.000Z");

    const [resA, resB] = await Promise.all([
      processExpiredQuote(dbA, { orderId, quoteId: quote.id, workerId: "worker_a", now: expiryNow }),
      processExpiredQuote(dbB, { orderId, quoteId: quote.id, workerId: "worker_b", now: expiryNow }),
    ]);

    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    if (resA.ok && resB.ok) {
      expect([resA.outcome, resB.outcome].sort()).toEqual(["already_renewed", "renewed"]);
    }

    const versions = await listQuoteVersionsForOrder(db, orderId);
    expect(versions).toHaveLength(2);
    expect(versions[0]?.quoteRevision).toBe(2);
    expect(versions[0]?.status).toBe("issued");
    expect(versions[0]?.supersedesQuoteId).toBe(quote.id);
    expect(versions[1]?.quoteRevision).toBe(1);
    expect(versions[1]?.status).toBe("expired");
  });

  it("waits for manual continuation under OFF policy and stops renewal when late actual funds exist", async () => {
    // Case A: auto_renew toggled OFF -> expires without creating v2.
    const offCase = await seedCustomerAndQuote("cust_q94_02", "iq_q94_off_02", true);
    const toggled = await setQuoteAutoRenew(db, {
      orderId: offCase.orderId,
      quoteId: offCase.quote.id,
      autoRenew: false,
      actorId: "owner_1",
      operationKey: "op_toggle_off_94",
      now: new Date("2026-12-19T12:00:00.000Z"),
    });
    expect(toggled.ok).toBe(true);
    if (toggled.ok) expect(toggled.quote.autoRenew).toBe(false);

    const expiredOff = await processExpiredQuote(db, {
      orderId: offCase.orderId,
      quoteId: offCase.quote.id,
      workerId: "worker_off",
      now: new Date("2026-12-20T10:01:00.000Z"),
    });
    expect(expiredOff.ok).toBe(true);
    if (expiredOff.ok) {
      expect(expiredOff.outcome).toBe("expired_awaiting_manual");
    }
    expect(await listQuoteVersionsForOrder(db, offCase.orderId)).toHaveLength(1);

    // Case B: auto_renew is ON, but late unresolved funds arrive -> renewal MUST stop.
    const fundsCase = await seedCustomerAndQuote("cust_q94_03", "iq_q94_funds_03", true);
    const held = await processExpiredQuote(db, {
      orderId: fundsCase.orderId,
      quoteId: fundsCase.quote.id,
      workerId: "worker_funds",
      hasUnresolvedFunds: true,
      now: new Date("2026-12-20T10:01:00.000Z"),
    });
    expect(held.ok).toBe(true);
    if (held.ok) {
      expect(held.outcome).toBe("held_unresolved_funds");
    }
    const versions = await listQuoteVersionsForOrder(db, fundsCase.orderId);
    expect(versions).toHaveLength(1);
    expect(versions[0]?.status).toBe("held_unresolved_funds");
  });
});

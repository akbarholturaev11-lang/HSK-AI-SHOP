// Step 7.7: Issuer-outage local Telegram access, pending linkage, fresh-proof
// recheck, and outbox-backed revision reconciliation tests (Miniflare D1).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import {
  reconcilePendingLinkage,
  revokeCustomerIdentityMapping,
  signInLocalTelegramDuringOutage,
} from "../src/auth/reconcile";
import { applyMigrations, localD1 } from "./helpers";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const PROOF_VERIFIED = "2026-12-18T11:58:00.000Z";
const PROOF_EXPIRES = "2026-12-18T12:10:00.000Z";
const LATER_EXPIRED = new Date("2026-12-18T12:15:00.000Z");

let mf: Miniflare;
let db: D1Database;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("7.7 issuer-outage local Telegram access and pending linkage", () => {
  it("refuses parent-only and failed-issuer-exchange offline bootstrap", async () => {
    const parentOnly = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "parent_only",
        verifiedTelegramSub: null,
        proofVerifiedAt: PROOF_VERIFIED,
        proofExpiresAt: PROOF_EXPIRES,
        deliberateFirstUse: true,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(parentOnly.accepted).toBe(false);
    expect(parentOnly.errorCode).toBe("offline_parent_bootstrap_forbidden");

    const failedExchange = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "failed_issuer_exchange",
        verifiedTelegramSub: "tg_failed_001",
        proofVerifiedAt: PROOF_VERIFIED,
        proofExpiresAt: PROOF_EXPIRES,
        deliberateFirstUse: true,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(failedExchange.accepted).toBe(false);
    expect(failedExchange.errorCode).toBe("offline_parent_bootstrap_forbidden");

    // Zero provisional customers or sessions created.
    const count = await db.prepare("SELECT COUNT(*) AS cnt FROM customers").first<{ cnt: number }>();
    expect(count?.cnt).toBe(0);
  });

  it("allows independently verified Telegram provisional local access, writes pending link + outbox event, and reconciles once without creating sessions or moving orders", async () => {
    const signIn = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "verified_shop_telegram",
        verifiedTelegramSub: "tg_outage_buyer_001",
        proofVerifiedAt: PROOF_VERIFIED,
        proofExpiresAt: PROOF_EXPIRES,
        deliberateFirstUse: true,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(signIn.accepted).toBe(true);
    if (!signIn.accepted || !signIn.pendingLinkId || signIn.bindingRevision === null) return;

    expect(signIn.outcome).toBe("allow_provisional_local");
    expect(signIn.bindingRevision).toBe(1);

    // Outbox recorded the reconcile_requested event.
    const reqEvents = (
      await db
        .prepare("SELECT event_type, resource_id FROM outbox_events WHERE resource_id = ?")
        .bind(signIn.pendingLinkId)
        .all<{ event_type: string; resource_id: string }>()
    ).results;
    expect(reqEvents.map((e) => e.event_type)).toEqual(["customer_identity.reconcile_requested"]);

    // Capture credential count before reconciliation (must NOT change!).
    const credsBefore = await db
      .prepare("SELECT COUNT(*) AS cnt FROM auth_credentials")
      .first<{ cnt: number }>();

    // 1. If proof expired by recovery time without fresh proof -> holds pending.
    const held = await reconcilePendingLinkage(
      db,
      {
        pendingLinkId: signIn.pendingLinkId,
        expectedBindingRevision: 1,
        verifiedIssuerSub: "sub_hsk_reconciled_001",
        revocationEpoch: 1,
      },
      LATER_EXPIRED,
    );
    expect(held.outcome).toBe("held_pending_expired_proof");
    expect(held.sessionCreated).toBe(false);
    expect(held.ordersMoved).toBe(false);

    // 2. With fresh proof -> maps once to existing local customerId, emits outbox event, creates NO session.
    const verified = await reconcilePendingLinkage(
      db,
      {
        pendingLinkId: signIn.pendingLinkId,
        expectedBindingRevision: 1,
        verifiedIssuerSub: "sub_hsk_reconciled_001",
        revocationEpoch: 1,
        freshProofVerifiedAt: "2026-12-18T12:14:00.000Z",
        freshProofExpiresAt: "2026-12-18T12:25:00.000Z",
      },
      LATER_EXPIRED,
    );
    expect(verified).toEqual({
      outcome: "verified",
      customerId: signIn.customerId,
      bindingRevision: 2,
      sessionCreated: false,
      ordersMoved: false,
    });

    // 3. Replay of stale revision 1 -> ignored_stale_revision.
    const stale = await reconcilePendingLinkage(
      db,
      {
        pendingLinkId: signIn.pendingLinkId,
        expectedBindingRevision: 1,
        verifiedIssuerSub: "sub_hsk_reconciled_001",
        revocationEpoch: 1,
      },
      LATER_EXPIRED,
    );
    expect(stale.outcome).toBe("ignored_stale_revision");

    // 4. Replay at current revision 2 -> already_verified (maps once!).
    const replay = await reconcilePendingLinkage(
      db,
      {
        pendingLinkId: signIn.pendingLinkId,
        expectedBindingRevision: 2,
        verifiedIssuerSub: "sub_hsk_reconciled_001",
        revocationEpoch: 1,
      },
      LATER_EXPIRED,
    );
    expect(replay.outcome).toBe("already_verified");

    // Verify zero sessions were minted by reconciliation and exactly 1 local customer exists.
    const credsAfter = await db
      .prepare("SELECT COUNT(*) AS cnt FROM auth_credentials")
      .first<{ cnt: number }>();
    expect(credsAfter?.cnt).toBe(credsBefore?.cnt);

    const custCount = await db
      .prepare("SELECT COUNT(*) AS cnt FROM customers")
      .first<{ cnt: number }>();
    expect(custCount?.cnt).toBe(1);

    const allEvents = (
      await db
        .prepare("SELECT event_type FROM outbox_events WHERE resource_id = ? ORDER BY id")
        .bind(signIn.pendingLinkId)
        .all<{ event_type: string }>()
    ).results;
    expect(allEvents.map((e) => e.event_type)).toEqual([
      "customer_identity.reconcile_requested",
      "customer_identity.reconciled",
    ]);
  });

  it("keeps a revoked mapping permanently revoked and marks conflicting issuer subjects as conflict without merging", async () => {
    // 1. Revoked mapping stays revoked.
    const revokedFlow = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "verified_shop_telegram",
        verifiedTelegramSub: "tg_revoked_002",
        proofVerifiedAt: PROOF_VERIFIED,
        proofExpiresAt: PROOF_EXPIRES,
        deliberateFirstUse: true,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    if (!revokedFlow.accepted || !revokedFlow.pendingLinkId) throw new Error("setup failed");

    await revokeCustomerIdentityMapping(
      db,
      {
        customerId: revokedFlow.customerId,
        kind: "verified_telegram",
        newRevocationEpoch: 5,
      },
      NOW,
    );

    const reconcileRevoked = await reconcilePendingLinkage(
      db,
      {
        pendingLinkId: revokedFlow.pendingLinkId,
        expectedBindingRevision: 2,
        verifiedIssuerSub: "sub_hsk_after_revoke",
        revocationEpoch: 6,
      },
      NOW,
    );
    expect(reconcileRevoked.outcome).toBe("kept_revoked");
    expect(reconcileRevoked.sessionCreated).toBe(false);

    // Offline retry with revoked Telegram subject is also denied.
    const retryRevoked = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "verified_shop_telegram",
        verifiedTelegramSub: "tg_revoked_002",
        proofVerifiedAt: PROOF_VERIFIED,
        proofExpiresAt: PROOF_EXPIRES,
        deliberateFirstUse: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(retryRevoked.accepted).toBe(false);
    expect(retryRevoked.errorCode).toBe("revoked_epoch");

    // 2. Conflict: issuer subject already bound to another active customer -> conflict, never merges.
    await db
      .prepare(
        `INSERT INTO customers (id, status, acknowledged_at, created_at, updated_at)
         VALUES ('cust_existing_owner', 'active', ?, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString(), NOW.toISOString())
      .run();
    await db
      .prepare(
        `INSERT INTO customer_identities (id, customer_id, kind, subject, status, min_revocation_epoch, created_at, updated_at)
         VALUES ('cid_existing_iss', 'cust_existing_owner', 'hsk_ai_issuer', 'sub_already_taken', 'active', 1, ?, ?)`,
      )
      .bind(NOW.toISOString(), NOW.toISOString())
      .run();

    const conflictFlow = await signInLocalTelegramDuringOutage(
      db,
      {
        proofKind: "verified_shop_telegram",
        verifiedTelegramSub: "tg_conflict_003",
        proofVerifiedAt: PROOF_VERIFIED,
        proofExpiresAt: PROOF_EXPIRES,
        deliberateFirstUse: true,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    if (!conflictFlow.accepted || !conflictFlow.pendingLinkId) throw new Error("conflict setup failed");

    const conflictRes = await reconcilePendingLinkage(
      db,
      {
        pendingLinkId: conflictFlow.pendingLinkId,
        expectedBindingRevision: 1,
        verifiedIssuerSub: "sub_already_taken",
        revocationEpoch: 2,
      },
      NOW,
    );
    expect(conflictRes.outcome).toBe("conflict");
    expect(conflictRes.sessionCreated).toBe(false);
    expect(conflictRes.ordersMoved).toBe(false);
  });
});

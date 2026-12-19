// Step 7.16: Shop logout, global logout, method unlink, membership deletion,
// monotonic revocations, device binding invalidation, and final-method guard.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import {
  lookupCustomerSession,
  resolveOrCreateLocalOwner,
} from "../src/auth/exchange";
import {
  applyGlobalLogout,
  deleteShopMembership,
  shopLocalLogout,
  unlinkCustomerMethod,
} from "../src/auth/revoke";
import {
  checkNotificationReadiness,
  encodeBoundRecipient,
  hashNotificationDestination,
  isDeliveryRecipientEligible,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";

const NOW = new Date("2026-12-18T18:00:00.000Z");

async function seedCustomerWithBothIdentities(db: D1Database, issuerSub: string, tgSub: string) {
  const owner = await resolveOrCreateLocalOwner(
    db,
    {
      issuerSub,
      verifiedTelegramSub: tgSub,
      revocationEpoch: 1,
      accountStatus: "active",
      activeShopCustomerId: null,
      explicitSwitchConfirmed: false,
      acknowledgementsAccepted: true,
      termsVersion: "2026-12-17",
      privacyVersion: "2026-12-17",
    },
    NOW,
  );
  if (owner.customerId === null) throw new Error("failed to seed customer");
  return owner.customerId;
}

async function bindActiveWebPush(db: D1Database, customerId: string, deviceTag: string) {
  const destinationKey = await hashNotificationDestination("web", `https://${deviceTag}.push.example.test/send/1`);
  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "web",
      destinationKey,
      evidenceRef: `dev:${deviceTag}`,
      evidenceProof: `proof-${deviceTag}`,
    },
    NOW,
  );
  if (!staged.staged) throw new Error("failed to stage binding");
  const switched = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `receipt:${deviceTag}`,
      verificationProof: `receipt-proof-${deviceTag}`,
    },
    NOW,
  );
  if (!switched.switched) throw new Error("failed to switch binding");
  return switched;
}

describe("7.16 Shop logout, global logout, method unlink, and membership deletion", () => {
  let mf: Miniflare | undefined;
  let db: D1Database;

  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
  });

  afterEach(async () => {
    await mf?.dispose();
  });

  it("separates Shop local logout from global logout and keeps other devices active", async () => {
    const customerId = await seedCustomerWithBothIdentities(db, "hsk_sub_716_a", "tg_716_a");
    const sessionA = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600, now: NOW });
    const sessionB = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600, now: NOW });
    const pushBinding = await bindActiveWebPush(db, customerId, "device-a");

    const localOut = await shopLocalLogout(
      db,
      { sessionToken: sessionA.token, deviceBindingId: pushBinding.activeBindingId },
      NOW,
    );
    expect(localOut.ok).toBe(true);
    expect(localOut.scope).toBe("shop_local");
    expect(localOut.invalidatedBindingId).toBe(pushBinding.activeBindingId);
    expect(localOut.suppressAutoReentry).toBe(true);

    // Session A is revoked; Session B remains valid.
    expect(await lookupCustomerSession(db, sessionA.token, NOW)).toBeNull();
    expect((await lookupCustomerSession(db, sessionB.token, NOW))?.customerId).toBe(customerId);
    // Device A push binding is invalidated.
    expect((await checkNotificationReadiness(db, customerId)).ready).toBe(false);
  });

  it("enforces monotonic global logout, invalidates all sessions/bindings, and rejects late stale events", async () => {
    const customerId = await seedCustomerWithBothIdentities(db, "hsk_sub_716_b", "tg_716_b");
    const session1 = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600, now: NOW });
    const session2 = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600, now: NOW });
    const pushBinding = await bindActiveWebPush(db, customerId, "device-b");
    const queuedRecipient = encodeBoundRecipient({
      customerId,
      bindingId: pushBinding.activeBindingId,
      bindingRevision: pushBinding.bindingRevision,
      destinationKey: pushBinding.destinationKey,
    });

    const globalOut = await applyGlobalLogout(
      db,
      { customerId, revocationEpoch: 5, reason: "sign_out_everywhere" },
      NOW,
    );
    expect(globalOut.ok).toBe(true);
    expect(globalOut.applied).toBe(true);
    expect(globalOut.effectiveEpoch).toBe(5);
    expect(globalOut.revokedSessions).toBe(2);
    expect(globalOut.invalidatedBindingId).toBe(pushBinding.activeBindingId);
    expect(globalOut.membershipPreserved).toBe(true);

    // Both sessions revoked, queued delivery suppressed.
    expect(await lookupCustomerSession(db, session1.token, NOW)).toBeNull();
    expect(await lookupCustomerSession(db, session2.token, NOW)).toBeNull();
    expect(
      await isDeliveryRecipientEligible(db, {
        channel: "web",
        recipient: queuedRecipient,
        payload: JSON.stringify({ customer_id: customerId }),
      }),
    ).toBe(false);

    // Late/stale event with lower epoch (3 < 5) is ignored and never lowers epoch.
    const stale = await applyGlobalLogout(db, { customerId, revocationEpoch: 3 }, NOW);
    expect(stale.staleEvent).toBe(true);
    expect(stale.applied).toBe(false);
    expect(stale.effectiveEpoch).toBe(5);

    // Restored assertion with old epoch 4 cannot resurrect access.
    const oldAssertion = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "hsk_sub_716_b",
        verifiedTelegramSub: null,
        revocationEpoch: 4,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(oldAssertion.outcome).toBe("deny");
    expect(oldAssertion.errorCode).toBe("revoked_epoch");
  });

  it("allows unlinking a secondary method while keeping the final sign-in method recoverable", async () => {
    const customerId = await seedCustomerWithBothIdentities(db, "hsk_sub_716_c", "tg_716_c");

    // Unlinking Telegram succeeds because hsk_ai_issuer remains active.
    const firstUnlink = await unlinkCustomerMethod(
      db,
      { customerId, kind: "verified_telegram", subject: "tg_716_c" },
      NOW,
    );
    expect(firstUnlink.ok).toBe(true);
    expect(firstUnlink.remainingActiveMethods).toBe(1);

    // Attempting to unlink the final remaining method is denied.
    const lastUnlink = await unlinkCustomerMethod(
      db,
      { customerId, kind: "hsk_ai_issuer", subject: "hsk_sub_716_c" },
      NOW,
    );
    expect(lastUnlink.ok).toBe(false);
    expect(lastUnlink.errorCode).toBe("cannot_unlink_last_method");
    expect(lastUnlink.remainingActiveMethods).toBe(1);
  });

  it("handles Shop-only deletion (pending obligations vs completed) without touching parent PRO and blocks resurrection", async () => {
    const customerId = await seedCustomerWithBothIdentities(db, "hsk_sub_716_d", "tg_716_d");
    const session = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600, now: NOW });
    const pushBinding = await bindActiveWebPush(db, customerId, "device-d");

    // Phase 1: Active refund obligation -> restricted status, outreach stopped, parent PRO untouched.
    const restricted = await deleteShopMembership(
      db,
      { customerId, hasActiveObligations: true },
      NOW,
    );
    expect(restricted.ok).toBe(true);
    expect(restricted.mode).toBe("pending_obligations_restricted");
    expect(restricted.customerStatus).toBe("restricted");
    expect(restricted.invalidatedBindingId).toBe(pushBinding.activeBindingId);
    expect(restricted.parentProUntouched).toBe(true);
    expect((await lookupCustomerSession(db, session.token, NOW))?.status).toBe("restricted");
    expect((await checkNotificationReadiness(db, customerId)).ready).toBe(false);

    // Phase 2: Obligations clear -> completed deletion revokes sessions and blocks resurrection.
    const deleted = await deleteShopMembership(
      db,
      { customerId, hasActiveObligations: false },
      NOW,
    );
    expect(deleted.ok).toBe(true);
    expect(deleted.mode).toBe("completed_deleted");
    expect(deleted.customerStatus).toBe("deleted");
    expect(deleted.revokedSessions).toBe(1);
    expect(deleted.parentAccountUntouched).toBe(true);
    expect(deleted.parentProUntouched).toBe(true);

    // Restored session or late issuer callback cannot resurrect deleted Shop account.
    expect(await lookupCustomerSession(db, session.token, NOW)).toBeNull();
    const lateLogin = await resolveOrCreateLocalOwner(
      db,
      {
        issuerSub: "hsk_sub_716_d",
        verifiedTelegramSub: "tg_716_d",
        revocationEpoch: deleted.effectiveEpoch + 10,
        accountStatus: "active",
        activeShopCustomerId: null,
        explicitSwitchConfirmed: false,
        acknowledgementsAccepted: true,
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      NOW,
    );
    expect(lateLogin.outcome).toBe("deny");
    expect(lateLogin.errorCode).toBe("account_deleted");
  });
});

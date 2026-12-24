// Step 8.2: Backend Miniflare D1 tests for customer settings, obligation-aware
// account deletion lifecycle, automatic completion when pending refunds clear,
// binding/session revocation, and fresh re-registration history isolation.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import { issueCredential } from "../src/auth/credentials";
import {
  lookupCustomerSession,
  resolveOrCreateLocalOwner,
} from "../src/auth/exchange";
import {
  checkNotificationReadiness,
  hashNotificationDestination,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import {
  assertCustomerCanStartNewActivity,
  canAccessRestrictedService,
  getAccountDeletionStatus,
  getCustomerSettings,
  listOpenAccountObligations,
  listRetainedOrderSnapshotsForCustomer,
  registerAccountObligation,
  registerFreshCustomerAfterDeletion,
  requestAccountDeletion,
  resolveAccountObligationAndFinalizeDeletion,
} from "../src/account";
import { saveSettings } from "../src/account/writes";
import { resolveCredential } from "../src/auth/credentials";

const T0 = new Date("2026-12-19T10:00:00.000Z");
const T1 = new Date("2026-12-19T11:00:00.000Z");
const T2 = new Date("2026-12-19T12:00:00.000Z");

async function seedCustomer(db: D1Database, issuerSub: string) {
  const owner = await resolveOrCreateLocalOwner(
    db,
    {
      issuerSub,
      verifiedTelegramSub: null,
      revocationEpoch: 1,
      accountStatus: "active",
      activeShopCustomerId: null,
      explicitSwitchConfirmed: false,
      acknowledgementsAccepted: true,
      termsVersion: "2026-12-17",
      privacyVersion: "2026-12-17",
    },
    T0,
  );
  if (owner.customerId === null) throw new Error("failed to seed customer");
  return owner.customerId;
}

async function bindActiveWebPush(db: D1Database, customerId: string, tag: string) {
  const destinationKey = await hashNotificationDestination(
    "web",
    `https://${tag}.push.example.test/send/1`,
  );
  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel: "web",
      destinationKey,
      evidenceRef: `dev:${tag}`,
      evidenceProof: `proof-${tag}`,
    },
    T0,
  );
  if (!staged.staged) throw new Error("failed to stage binding");
  const switched = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision: 0,
      verificationEvidenceRef: `receipt:${tag}`,
      verificationProof: `receipt-proof-${tag}`,
    },
    T0,
  );
  if (!switched.switched) throw new Error("failed to switch binding");
  return switched;
}

async function seedCustomerProfileAndOrderSnapshot(db: D1Database, customerId: string) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO customer_addresses (
           id, customer_id, label, recipient_name, contact_phone, locality_id, street_details, is_default
         ) VALUES ('addr_1', ?, 'Хона', 'Алишер', '+992900000001', 'loc_dushanbe', 'к. Рудакӣ 10', 1)`,
      )
      .bind(customerId),
    db
      .prepare(
        `INSERT INTO accepted_order_address_snapshots (
           order_id, customer_id, source_address_id, label, recipient_name, contact_phone,
           locality_id, locality_label_tj, locality_label_ru, street_details
         ) VALUES (
           'ord_9001', ?, 'addr_1', 'Хона', 'Алишер', '+992900000001',
           'loc_dushanbe', 'Душанбе', 'Душанбе', 'к. Рудакӣ 10'
         )`,
      )
      .bind(customerId),
  ]);
}

describe("8.2 Account settings & obligation-aware deletion lifecycle", () => {
  let mf: Miniflare | undefined;
  let db: D1Database;

  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
  });

  afterEach(async () => {
    await mf?.dispose();
  });

  it("defaults promotional notifications OFF and blocks setting updates once deletion is pending", async () => {
    const customerId = await seedCustomer(db, "hsk_sub_82_settings");

    const defaults = await getCustomerSettings(db, customerId);
    expect(defaults.locale).toBe("tj");
    expect(defaults.promotionalNotificationsEnabled).toBe(false);
    expect(defaults.orderNotificationsEnabled).toBe(true);

    const session = await issueCredential(db, { kind: "customer", ref: customerId, ttlSeconds: 3600 });
    const buyer = await resolveCredential(db, session.token);
    if (buyer === null) throw new Error("session missing");
    const updated = await saveSettings(db, buyer, { key: "settings-save-0001", body: {
      expected_revision: 1, locale: "ru", promotional_notifications_enabled: true } });
    expect(updated).toEqual({ outcome: "applied", revision: 2 });
    expect(await getCustomerSettings(db, customerId)).toMatchObject({ locale: "ru", promotionalNotificationsEnabled: true });

    await registerAccountObligation(
      db,
      { customerId, kind: "pending_refund", refId: "refund_82_1" },
      T0,
    );
    await requestAccountDeletion(db, { customerId }, T1);

    // Promotional notifications were forced OFF immediately on deletion request.
    const afterReq = await getCustomerSettings(db, customerId);
    expect(afterReq.promotionalNotificationsEnabled).toBe(false);

    // Restricted account cannot mutate settings or start new activity.
    expect((await assertCustomerCanStartNewActivity(db, customerId)).reason).toBe("account_deletion_pending");
    expect((await getCustomerSettings(db, customerId)).promotionalNotificationsEnabled).toBe(false);
  });

  it("keeps minimal restricted access on pending refund, auto-completes when refund clears, revokes bindings, and isolates fresh re-registration", async () => {
    const oldCustomerId = await seedCustomer(db, "hsk_sub_82_refund");
    const session = await issueCredential(db, {
      kind: "customer",
      ref: oldCustomerId,
      ttlSeconds: 7200,
      now: T0,
    });
    const binding = await bindActiveWebPush(db, oldCustomerId, "dev-82");
    await seedCustomerProfileAndOrderSnapshot(db, oldCustomerId);

    // Register an open pending refund obligation (e.g., from P4 case).
    await registerAccountObligation(
      db,
      { customerId: oldCustomerId, kind: "pending_refund", refId: "refund_9001" },
      T0,
    );

    // Request deletion -> stops new activity, keeps restricted minimal service access.
    const reqResult = await requestAccountDeletion(
      db,
      { customerId: oldCustomerId, reasonSummary: "user_requested" },
      T1,
    );
    expect(reqResult.ok).toBe(true);
    expect(reqResult.status).toBe("pending_obligations");
    expect(reqResult.canStartNewActivity).toBe(false);
    expect(reqResult.canAccessRestrictedService).toBe(true);
    expect(reqResult.openObligations).toHaveLength(1);
    expect(reqResult.openObligations[0]?.kind).toBe("pending_refund");
    expect(reqResult.parentAccountUntouched).toBe(true);
    expect(reqResult.parentProUntouched).toBe(true);
    expect(reqResult.membershipResult?.invalidatedBindingId).toBe(binding.activeBindingId);

    // New activity is blocked, while minimal restricted service access remains open.
    expect(await assertCustomerCanStartNewActivity(db, oldCustomerId)).toEqual({
      allowed: false,
      reason: "account_deletion_pending",
    });
    expect(await canAccessRestrictedService(db, oldCustomerId)).toEqual({
      allowed: true,
      status: "restricted",
      minimalRecoveryOnly: true,
    });
    // Session still resolves in restricted mode for checking the pending refund,
    // while external notification binding is already revoked.
    expect((await lookupCustomerSession(db, session.token, T1))?.status).toBe("restricted");
    expect((await checkNotificationReadiness(db, oldCustomerId)).ready).toBe(false);

    // Resolve the pending refund -> deletion finishes AUTOMATICALLY without second confirmation.
    const resolved = await resolveAccountObligationAndFinalizeDeletion(
      db,
      { customerId: oldCustomerId, kind: "pending_refund", refId: "refund_9001" },
      T2,
    );
    expect(resolved.ok).toBe(true);
    expect(resolved.resolved).toBe(true);
    expect(resolved.remainingOpenObligations).toBe(0);
    expect(resolved.autoCompletedDeletion).toBe(true);
    expect(resolved.request?.status).toBe("completed");
    expect(resolved.request?.completedAt).toBe(T2.toISOString());
    expect(resolved.deletionResult?.customerStatus).toBe("deleted");
    expect(resolved.deletionResult?.revokedSessions).toBe(1);
    expect(resolved.deletionResult?.parentAccountUntouched).toBe(true);
    expect(resolved.deletionResult?.parentProUntouched).toBe(true);

    // Session is now revoked and restricted access is closed.
    expect(await lookupCustomerSession(db, session.token, T2)).toBeNull();
    expect(await canAccessRestrictedService(db, oldCustomerId)).toEqual({
      allowed: false,
      status: "deleted",
      minimalRecoveryOnly: false,
    });

    // Non-retained profile data is purged, while lawful order snapshot stays retained under oldCustomerId.
    const favCount = await db
      .prepare("SELECT COUNT(*) AS n FROM customer_favorites WHERE customer_id = ?")
      .bind(oldCustomerId)
      .first<{ n: number }>();
    const addrCount = await db
      .prepare("SELECT COUNT(*) AS n FROM customer_addresses WHERE customer_id = ?")
      .bind(oldCustomerId)
      .first<{ n: number }>();
    expect(favCount?.n).toBe(0);
    expect(addrCount?.n).toBe(0);
    expect(await listRetainedOrderSnapshotsForCustomer(db, oldCustomerId)).toHaveLength(1);

    // Fresh re-registration under the exact same external HSK AI subject gets a brand-new
    // customer_id and CANNOT view retained history of the deleted account.
    const fresh = await registerFreshCustomerAfterDeletion(
      db,
      {
        kind: "hsk_ai_issuer",
        subject: "hsk_sub_82_refund",
        termsVersion: "2026-12-17",
        privacyVersion: "2026-12-17",
      },
      T2,
    );
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) throw new Error("expected fresh registration to succeed");
    expect(fresh.customerId).not.toBe(oldCustomerId);
    expect(fresh.previousDeletedCustomerIds).toContain(oldCustomerId);

    const freshCustomerId = fresh.customerId;
    expect(await listRetainedOrderSnapshotsForCustomer(db, freshCustomerId)).toEqual([]);
    expect(await listOpenAccountObligations(db, freshCustomerId)).toEqual([]);
    expect(await assertCustomerCanStartNewActivity(db, freshCustomerId)).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it("waits until all multiple obligations clear before auto-completing deletion", async () => {
    const customerId = await seedCustomer(db, "hsk_sub_82_multi");
    await registerAccountObligation(
      db,
      { customerId, kind: "pending_refund", refId: "ref_a" },
      T0,
    );
    await registerAccountObligation(
      db,
      { customerId, kind: "open_dispute", refId: "disp_b" },
      T0,
    );

    const req = await requestAccountDeletion(db, { customerId }, T1);
    expect(req.status).toBe("pending_obligations");
    expect(req.openObligations).toHaveLength(2);

    // Clearing only the first obligation keeps pending_obligations.
    const step1 = await resolveAccountObligationAndFinalizeDeletion(
      db,
      { customerId, kind: "pending_refund", refId: "ref_a" },
      T1,
    );
    expect(step1.autoCompletedDeletion).toBe(false);
    expect(step1.remainingOpenObligations).toBe(1);
    expect((await getAccountDeletionStatus(db, customerId)).customerStatus).toBe("restricted");

    // Clearing the final obligation auto-completes deletion.
    const step2 = await resolveAccountObligationAndFinalizeDeletion(
      db,
      { customerId, kind: "open_dispute", refId: "disp_b" },
      T2,
    );
    expect(step2.autoCompletedDeletion).toBe(true);
    expect(step2.remainingOpenObligations).toBe(0);
    expect((await getAccountDeletionStatus(db, customerId)).customerStatus).toBe("deleted");
  });

  it("completes deletion immediately when no obligations exist", async () => {
    const customerId = await seedCustomer(db, "hsk_sub_82_clean");
    const session = await issueCredential(db, {
      kind: "customer",
      ref: customerId,
      ttlSeconds: 3600,
      now: T0,
    });
    const binding = await bindActiveWebPush(db, customerId, "dev-82-clean");

    const res = await requestAccountDeletion(db, { customerId }, T1);
    expect(res.ok).toBe(true);
    expect(res.status).toBe("completed");
    expect(res.canStartNewActivity).toBe(false);
    expect(res.canAccessRestrictedService).toBe(false);
    expect(res.membershipResult?.revokedSessions).toBe(1);
    expect(res.membershipResult?.invalidatedBindingId).toBe(binding.activeBindingId);
    expect(await lookupCustomerSession(db, session.token, T1)).toBeNull();
  });
});

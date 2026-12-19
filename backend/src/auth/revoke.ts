// Step 7.16. Separate Shop local logout, global logout, method unlink, and
// Shop-only membership deletion with monotonic revocation epochs, device
// binding invalidation, and final sign-in method recoverability
// (PLAN §3A, S15.03a, S13.04a, ID-06).
import {
  resolveCredential,
  revokeCredential,
  revokePrincipal,
} from "./credentials";
import { revokeNotificationBinding } from "../notifications/channels";

export interface ShopLocalLogoutInput {
  sessionToken: string;
  /** Optional active Web Push binding on this specific device to invalidate on logout. */
  deviceBindingId?: string | null;
}

export interface ShopLocalLogoutResult {
  ok: boolean;
  scope: "shop_local";
  customerId: string | null;
  revokedSessionId: string | null;
  invalidatedBindingId: string | null;
  suppressAutoReentry: true;
  /** Local Shop logout NEVER touches global epoch, other devices, or parent account. */
  globalEpochUnchanged: true;
}

/**
 * Ends ONLY the current Shop browser/host session and optionally invalidates
 * that device's Web Push binding. Leaves other devices, login identities, and
 * parent HSK AI sessions untouched.
 */
export async function shopLocalLogout(
  db: D1Database,
  input: ShopLocalLogoutInput,
  now: Date = new Date(),
): Promise<ShopLocalLogoutResult> {
  const principal = await resolveCredential(db, input.sessionToken, now);
  if (principal === null || principal.kind !== "customer") {
    return {
      ok: false,
      scope: "shop_local",
      customerId: null,
      revokedSessionId: null,
      invalidatedBindingId: null,
      suppressAutoReentry: true,
      globalEpochUnchanged: true,
    };
  }

  await revokeCredential(db, principal.credentialId, now);

  let invalidatedBindingId: string | null = null;
  if (input.deviceBindingId) {
    const revoked = await revokeNotificationBinding(
      db,
      {
        customerId: principal.ref,
        bindingId: input.deviceBindingId,
        reason: "shop_logout",
        status: "invalidated",
      },
      now,
    );
    if (revoked.revoked) {
      invalidatedBindingId = revoked.revokedBindingId;
      await db
        .prepare(
          `UPDATE web_push_subscriptions
           SET status = 'invalidated',
               invalidation_reason = 'shop_logout'
           WHERE binding_id = ? AND customer_id = ? AND status IN ('pending', 'verified')`,
        )
        .bind(invalidatedBindingId, principal.ref)
        .run();
    }
  }

  return {
    ok: true,
    scope: "shop_local",
    customerId: principal.ref,
    revokedSessionId: principal.credentialId,
    invalidatedBindingId,
    suppressAutoReentry: true,
    globalEpochUnchanged: true,
  };
}

export interface GlobalLogoutInput {
  customerId: string;
  /** Monotonic revocation epoch from parent HSK AI issuer or global revoke event. */
  revocationEpoch: number;
  reason?: string;
}

export interface GlobalLogoutResult {
  ok: boolean;
  scope: "global";
  customerId: string;
  applied: boolean;
  staleEvent: boolean;
  effectiveEpoch: number;
  revokedSessions: number;
  invalidatedTransactions: number;
  invalidatedBindingId: string | null;
  /** Global logout NEVER deletes Shop or parent membership (ID-06). */
  membershipPreserved: true;
}

/**
 * Applies an authenticated global logout / monotonic revocation epoch.
 * - Late/stale events (revocationEpoch <= current min_revocation_epoch) are
 *   ignored without rolling back the epoch so access can never be resurrected.
 * - Revokes all live Shop customer sessions, invalidates in-flight auth
 *   transactions, and invalidates active device/chat notification bindings.
 * - Preserves Shop membership and login identities.
 */
export async function applyGlobalLogout(
  db: D1Database,
  input: GlobalLogoutInput,
  now: Date = new Date(),
): Promise<GlobalLogoutResult> {
  if (!Number.isInteger(input.revocationEpoch) || input.revocationEpoch < 1) {
    return {
      ok: false,
      scope: "global",
      customerId: input.customerId,
      applied: false,
      staleEvent: true,
      effectiveEpoch: 0,
      revokedSessions: 0,
      invalidatedTransactions: 0,
      invalidatedBindingId: null,
      membershipPreserved: true,
    };
  }

  const customer = await db
    .prepare("SELECT id, status, min_revocation_epoch FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{
      id: string;
      status: "active" | "restricted" | "deleted";
      min_revocation_epoch: number;
    }>();

  if (customer === null) {
    return {
      ok: false,
      scope: "global",
      customerId: input.customerId,
      applied: false,
      staleEvent: true,
      effectiveEpoch: 0,
      revokedSessions: 0,
      invalidatedTransactions: 0,
      invalidatedBindingId: null,
      membershipPreserved: true,
    };
  }

  if (input.revocationEpoch <= customer.min_revocation_epoch) {
    return {
      ok: true,
      scope: "global",
      customerId: input.customerId,
      applied: false,
      staleEvent: true,
      effectiveEpoch: customer.min_revocation_epoch,
      revokedSessions: 0,
      invalidatedTransactions: 0,
      invalidatedBindingId: null,
      membershipPreserved: true,
    };
  }

  const nowIso = now.toISOString();

  // Monotonically advance customer and active identity epochs.
  await db.batch([
    db
      .prepare(
        `UPDATE customers
         SET min_revocation_epoch = ?, updated_at = ?
         WHERE id = ? AND min_revocation_epoch < ?`,
      )
      .bind(input.revocationEpoch, nowIso, input.customerId, input.revocationEpoch),
    db
      .prepare(
        `UPDATE customer_identities
         SET min_revocation_epoch = ?, updated_at = ?
         WHERE customer_id = ? AND status = 'active' AND min_revocation_epoch < ?`,
      )
      .bind(input.revocationEpoch, nowIso, input.customerId, input.revocationEpoch),
  ]);

  const revokedSessions = await revokePrincipal(db, "customer", input.customerId, now);

  const txInvalidate = await db
    .prepare(
      `UPDATE customer_auth_transactions
       SET consumed_at = ?
       WHERE expected_customer_id = ? AND consumed_at IS NULL`,
    )
    .bind(nowIso, input.customerId)
    .run();

  let invalidatedBindingId: string | null = null;
  const revokedBinding = await revokeNotificationBinding(
    db,
    {
      customerId: input.customerId,
      reason: "global_logout",
      status: "invalidated",
    },
    now,
  );
  if (revokedBinding.revoked) {
    invalidatedBindingId = revokedBinding.revokedBindingId;
  }

  await db
    .prepare(
      `UPDATE web_push_subscriptions
       SET status = 'invalidated',
           invalidation_reason = 'global_logout'
       WHERE customer_id = ? AND status IN ('pending', 'verified')`,
    )
    .bind(input.customerId)
    .run();

  return {
    ok: true,
    scope: "global",
    customerId: input.customerId,
    applied: true,
    staleEvent: false,
    effectiveEpoch: input.revocationEpoch,
    revokedSessions,
    invalidatedTransactions: txInvalidate.meta.changes ?? 0,
    invalidatedBindingId,
    membershipPreserved: true,
  };
}

export type UnlinkMethodKind = "hsk_ai_issuer" | "verified_telegram";

export interface UnlinkMethodInput {
  customerId: string;
  kind: UnlinkMethodKind;
  subject: string;
  revokeSessions?: boolean;
}

export type UnlinkMethodResult =
  | {
      ok: true;
      customerId: string;
      unlinkedIdentityId: string;
      remainingActiveMethods: number;
      errorCode: null;
    }
  | {
      ok: false;
      customerId: string;
      unlinkedIdentityId: null;
      remainingActiveMethods: number;
      errorCode: "customer_not_found" | "identity_not_found" | "cannot_unlink_last_method";
    };

/**
 * Unlinks one verified sign-in method from a Shop customer while strictly
 * refusing to unlink the final remaining active sign-in method so the owner
 * always retains a recoverable way back into their account (ID-06).
 */
export async function unlinkCustomerMethod(
  db: D1Database,
  input: UnlinkMethodInput,
  now: Date = new Date(),
): Promise<UnlinkMethodResult> {
  const customer = await db
    .prepare("SELECT id, min_revocation_epoch FROM customers WHERE id = ? AND status <> 'deleted'")
    .bind(input.customerId)
    .first<{ id: string; min_revocation_epoch: number }>();

  if (customer === null) {
    return {
      ok: false,
      customerId: input.customerId,
      unlinkedIdentityId: null,
      remainingActiveMethods: 0,
      errorCode: "customer_not_found",
    };
  }

  const activeRows = await db
    .prepare(
      `SELECT id, kind, subject, min_revocation_epoch
       FROM customer_identities
       WHERE customer_id = ? AND status = 'active'`,
    )
    .bind(input.customerId)
    .all<{
      id: string;
      kind: UnlinkMethodKind;
      subject: string;
      min_revocation_epoch: number;
    }>();

  const target = activeRows.results.find(
    (r) => r.kind === input.kind && r.subject === input.subject,
  );
  if (!target) {
    return {
      ok: false,
      customerId: input.customerId,
      unlinkedIdentityId: null,
      remainingActiveMethods: activeRows.results.length,
      errorCode: "identity_not_found",
    };
  }

  if (activeRows.results.length <= 1) {
    return {
      ok: false,
      customerId: input.customerId,
      unlinkedIdentityId: null,
      remainingActiveMethods: activeRows.results.length,
      errorCode: "cannot_unlink_last_method",
    };
  }

  const nowIso = now.toISOString();
  const nextIdentityEpoch = Math.max(customer.min_revocation_epoch, target.min_revocation_epoch) + 1;

  await db
    .prepare(
      `UPDATE customer_identities
       SET status = 'revoked',
           min_revocation_epoch = ?,
           revoked_at = ?,
           updated_at = ?
       WHERE id = ? AND customer_id = ? AND status = 'active'`,
    )
    .bind(nextIdentityEpoch, nowIso, nowIso, target.id, input.customerId)
    .run();

  if (input.revokeSessions) {
    await revokePrincipal(db, "customer", input.customerId, now);
  }

  return {
    ok: true,
    customerId: input.customerId,
    unlinkedIdentityId: target.id,
    remainingActiveMethods: activeRows.results.length - 1,
    errorCode: null,
  };
}

export interface DeleteShopMembershipInput {
  customerId: string;
  /** True when active orders, pending refunds, or custody obligations still exist (S15.03a). */
  hasActiveObligations: boolean;
  nextRevocationEpoch?: number;
}

export interface DeleteShopMembershipResult {
  ok: boolean;
  customerId: string;
  mode: "pending_obligations_restricted" | "completed_deleted" | "not_found";
  customerStatus: "restricted" | "deleted" | null;
  effectiveEpoch: number;
  revokedSessions: number;
  invalidatedBindingId: string | null;
  /** Shop membership deletion NEVER deletes or alters parent HSK AI account or PRO. */
  parentAccountUntouched: true;
  parentProUntouched: true;
}

/**
 * Deletes Shop membership with S15.03a obligation awareness:
 * - Always advances min_revocation_epoch monotonically and invalidates active
 *   notification/device bindings so outreach stops immediately.
 * - With active obligations: moves customer to 'restricted' (stops new orders
 *   and outreach while keeping minimum recovery access for refunds/orders).
 * - Without obligations: marks customer and all identities 'deleted', clears
 *   contact fields, and revokes all sessions so restored sessions or late
 *   events cannot resurrect deleted Shop data.
 * - Never deletes or modifies parent HSK AI account or PRO subscription.
 */
export async function deleteShopMembership(
  db: D1Database,
  input: DeleteShopMembershipInput,
  now: Date = new Date(),
): Promise<DeleteShopMembershipResult> {
  const customer = await db
    .prepare("SELECT id, status, min_revocation_epoch FROM customers WHERE id = ?")
    .bind(input.customerId)
    .first<{
      id: string;
      status: "active" | "restricted" | "deleted";
      min_revocation_epoch: number;
    }>();

  if (customer === null) {
    return {
      ok: false,
      customerId: input.customerId,
      mode: "not_found",
      customerStatus: null,
      effectiveEpoch: 0,
      revokedSessions: 0,
      invalidatedBindingId: null,
      parentAccountUntouched: true,
      parentProUntouched: true,
    };
  }

  const nowIso = now.toISOString();
  const nextEpoch = Math.max(
    customer.min_revocation_epoch + 1,
    input.nextRevocationEpoch ?? customer.min_revocation_epoch + 1,
  );

  // Stop all external outreach immediately regardless of obligation state.
  let invalidatedBindingId: string | null = null;
  const revokedBinding = await revokeNotificationBinding(
    db,
    {
      customerId: input.customerId,
      reason: "shop_deleted",
      status: "revoked",
    },
    now,
  );
  if (revokedBinding.revoked) {
    invalidatedBindingId = revokedBinding.revokedBindingId;
  }

  await db
    .prepare(
      `UPDATE web_push_subscriptions
       SET status = 'invalidated',
           invalidation_reason = 'shop_deleted'
       WHERE customer_id = ? AND status IN ('pending', 'verified')`,
    )
    .bind(input.customerId)
    .run();

  await db
    .prepare(
      `UPDATE customer_auth_transactions
       SET consumed_at = ?
       WHERE expected_customer_id = ? AND consumed_at IS NULL`,
    )
    .bind(nowIso, input.customerId)
    .run();

  if (input.hasActiveObligations) {
    await db
      .prepare(
        `UPDATE customers
         SET status = 'restricted',
             min_revocation_epoch = ?,
             updated_at = ?
         WHERE id = ? AND status <> 'deleted'`,
      )
      .bind(nextEpoch, nowIso, input.customerId)
      .run();

    return {
      ok: true,
      customerId: input.customerId,
      mode: "pending_obligations_restricted",
      customerStatus: "restricted",
      effectiveEpoch: nextEpoch,
      revokedSessions: 0,
      invalidatedBindingId,
      parentAccountUntouched: true,
      parentProUntouched: true,
    };
  }

  const revokedSessions = await revokePrincipal(db, "customer", input.customerId, now);

  await db.batch([
    db
      .prepare(
        `UPDATE customers
         SET status = 'deleted',
             min_revocation_epoch = ?,
             contact_phone = NULL,
             contact_email = NULL,
             updated_at = ?
         WHERE id = ?`,
      )
      .bind(nextEpoch, nowIso, input.customerId),
    db
      .prepare(
        `UPDATE customer_identities
         SET status = 'deleted',
             min_revocation_epoch = ?,
             revoked_at = COALESCE(revoked_at, ?),
             updated_at = ?
         WHERE customer_id = ?`,
      )
      .bind(nextEpoch, nowIso, nowIso, input.customerId),
  ]);

  return {
    ok: true,
    customerId: input.customerId,
    mode: "completed_deleted",
    customerStatus: "deleted",
    effectiveEpoch: nextEpoch,
    revokedSessions,
    invalidatedBindingId,
    parentAccountUntouched: true,
    parentProUntouched: true,
  };
}
